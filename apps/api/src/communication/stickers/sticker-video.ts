import { Injectable, Logger } from '@nestjs/common';
import { spawn } from 'node:child_process';

/**
 * PD-90 PR 5: video stickers. ONE format for every client: MP4, H.264 (Main, yuv420p) + AAC mono, square 480x480, 24 fps,
 * at most 6 seconds, `faststart`, no metadata of any kind. That is what iPhone Safari, Mac Safari, Chrome, Android and the
 * app's own player all decode in hardware, and at ~0.7 Mbit/s a clip is 0.5 MB, so a chat of them stays light.
 */
export const VIDEO_MAX_MS = 6000;
/** A little slack over 6 s: the encoder rounds the last frame and the audio packet up. */
export const VIDEO_MAX_PROBED_MS = 6500;
export const VIDEO_EDGE = 480;
/** The converted clip. 6 s at the target rate is ~0.55 MB; the cap leaves room for noisy footage without letting a chat get heavy. */
export const VIDEO_MAX_BYTES = 1536 * 1024;
/** The ORIGINAL a person uploads to be converted: the existing video attachment limit (100 MB), reused on purpose. */
export const VIDEO_SOURCE_MAX_BYTES = 100 * 1024 * 1024;
export const VIDEO_MIME = 'video/mp4';
/** The words overlay (a transparent PNG the client draws, so Arabic is shaped by the browser/OS, never by the server). */
export const OVERLAY_MAX_BYTES = 512 * 1024;

export interface VideoProbe {
  container: string;
  videoCodec: string | null;
  audioCodec: string | null;
  durationMs: number;
  width: number;
  height: number;
  /** Every metadata tag found anywhere (format, streams). A converted clip has none. */
  tags: string[];
}

/** A rejected input (not a video, too short, undecodable): the person's file is the problem, not the server. */
export class VideoInputError extends Error {}

/** `ftyp` at byte 4 is how every MP4/MOV starts. Nothing else is a clip, whatever its declared type. */
export function isMp4(head: Buffer): boolean {
  return head.length >= 12 && head.toString('ascii', 4, 8) === 'ftyp';
}

/**
 * Runs ffmpeg/ffprobe for video stickers. A conversion is CPU work, so at most `VIDEO_CONVERT_CONCURRENCY` (default 2) run
 * at once -- the rest wait their turn -- each is killed after `VIDEO_CONVERT_TIMEOUT_MS` (default 40 s), and ffmpeg runs
 * niced with two threads. The binaries are `FFMPEG_PATH` / `FFPROBE_PATH` or the ones on PATH.
 */
@Injectable()
export class StickerVideoProcessor {
  private readonly log = new Logger(StickerVideoProcessor.name);
  private running = 0;
  private readonly waiting: Array<() => void> = [];

  private get ffmpeg() {
    return process.env.FFMPEG_PATH || 'ffmpeg';
  }
  private get ffprobe() {
    return process.env.FFPROBE_PATH || 'ffprobe';
  }
  private get limit() {
    return Math.max(1, Number(process.env.VIDEO_CONVERT_CONCURRENCY ?? 2));
  }
  private get timeoutMs() {
    return Math.max(5_000, Number(process.env.VIDEO_CONVERT_TIMEOUT_MS ?? 40_000));
  }

  /** How many conversions are running now (for the load figure and tests). */
  get active(): number {
    return this.running;
  }

  private async slot<T>(work: () => Promise<T>): Promise<T> {
    if (this.running >= this.limit) await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.running += 1;
    try {
      return await work();
    } finally {
      this.running -= 1;
      this.waiting.shift()?.();
    }
  }

  private run(cmd: string, args: string[], timeoutMs: number): Promise<{ code: number | null; out: string; err: string }> {
    return new Promise((resolve, reject) => {
      const child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      let err = '';
      child.stdout.on('data', (d: Buffer) => { if (out.length < 1_000_000) out += d.toString('utf8'); });
      child.stderr.on('data', (d: Buffer) => { if (err.length < 20_000) err += d.toString('utf8'); });
      const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('close', (code) => { clearTimeout(timer); resolve({ code, out, err }); });
    });
  }

  /** What is really in the file (never what the client said). */
  async probe(path: string): Promise<VideoProbe> {
    const r = await this.run(this.ffprobe, ['-v', 'error', '-protocol_whitelist', 'file', '-print_format', 'json', '-show_format', '-show_streams', path], 15_000);
    if (r.code !== 0) throw new VideoInputError('not a video file');
    let j: { format?: { format_name?: string; duration?: string; tags?: Record<string, string> }; streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number; tags?: Record<string, string> }> };
    try {
      j = JSON.parse(r.out);
    } catch {
      throw new VideoInputError('not a video file');
    }
    const streams = j.streams ?? [];
    const v = streams.find((s) => s.codec_type === 'video');
    const a = streams.find((s) => s.codec_type === 'audio');
    const tags = [
      // The container's brand and the tracks' labels (handler, language, the encoder's own settings string) are structure, not
      // metadata about the person or the phone. Anything else -- location, make, model, dates, title -- is.
      ...Object.keys(j.format?.tags ?? {}).filter((k) => !['major_brand', 'minor_version', 'compatible_brands'].includes(k)),
      ...streams.flatMap((s) => Object.keys(s.tags ?? {})).filter((k) => !['handler_name', 'vendor_id', 'language', 'encoder'].includes(k)),
    ];
    return {
      container: j.format?.format_name ?? '',
      videoCodec: v?.codec_name ?? null,
      audioCodec: a?.codec_name ?? null,
      durationMs: Math.round(Number(j.format?.duration ?? 0) * 1000),
      width: v?.width ?? 0,
      height: v?.height ?? 0,
      tags,
    };
  }

  /**
   * Cut `[startMs, startMs + 6 s)` of `input`, centre-crop to a square, encode, drop all metadata, optionally lay the words
   * overlay over the picture, and write `output`. Resolves with the probe of what was written.
   */
  async convert(input: string, output: string, startMs: number, overlay: string | null): Promise<VideoProbe> {
    const src = await this.probe(input);
    if (!src.videoCodec || src.width < 16 || src.height < 16) throw new VideoInputError('no picture in this video');
    if (src.durationMs > 0 && startMs >= src.durationMs) throw new VideoInputError('the start is past the end of the video');
    const hasAudio = src.audioCodec !== null;
    const startS = (Math.max(0, startMs) / 1000).toFixed(3);
    const square = `crop=min(iw\\,ih):min(iw\\,ih),scale=${VIDEO_EDGE}:${VIDEO_EDGE}:flags=bicubic,setsar=1,fps=24,format=yuv420p`;
    const graph = overlay
      ? `[0:v:0]${square}[b];[1:v]scale=${VIDEO_EDGE}:${VIDEO_EDGE},format=rgba[o];[b][o]overlay=0:0:format=auto,format=yuv420p[v]`
      : `[0:v:0]${square}[v]`;
    const args = [
      '-nostdin', '-hide_banner', '-loglevel', 'error', '-y', '-protocol_whitelist', 'file',
      '-ss', startS, '-t', String(VIDEO_MAX_MS / 1000), '-i', input,
      ...(overlay ? ['-protocol_whitelist', 'file', '-i', overlay] : []),
      '-filter_complex', graph, '-map', '[v]', ...(hasAudio ? ['-map', '0:a:0'] : []),
      '-c:v', 'libx264', '-profile:v', 'main', '-level', '3.1', '-preset', 'veryfast', '-crf', '27', '-maxrate', '800k', '-bufsize', '1600k',
      '-g', '48', '-threads', '2',
      ...(hasAudio ? ['-c:a', 'aac', '-b:a', '56k', '-ac', '1', '-ar', '44100', '-af', 'aresample=async=1:first_pts=0'] : ['-an']),
      // No metadata of any kind: location, device, dates, rotation tags, encoder name.
      '-map_metadata', '-1', '-map_chapters', '-1', '-fflags', '+bitexact', '-flags:v', '+bitexact', '-flags:a', '+bitexact',
      '-movflags', '+faststart', '-t', String(VIDEO_MAX_MS / 1000), '-f', 'mp4', output,
    ];
    const nice = process.platform === 'win32' ? null : '/usr/bin/nice';
    const r = await this.slot(() =>
      nice ? this.run(nice, ['-n', '10', this.ffmpeg, ...args], this.timeoutMs) : this.run(this.ffmpeg, args, this.timeoutMs),
    );
    if (r.code !== 0) {
      this.log.warn(`ffmpeg failed (${r.code}): ${r.err.slice(0, 400)}`);
      throw new VideoInputError('this video could not be read');
    }
    return this.probe(output);
  }

  /** Is this probe of an uploaded clip exactly what a converted sticker clip looks like? (the server never trusts a client's clip.) */
  verifyConverted(p: VideoProbe, byteSize: number): string | null {
    if (byteSize > VIDEO_MAX_BYTES) return `a sticker clip is at most ${Math.round(VIDEO_MAX_BYTES / 1024)} KB`;
    if (!/\bmp4\b/.test(p.container)) return 'a sticker clip is an MP4 file';
    if (p.videoCodec !== 'h264') return 'a sticker clip is H.264';
    if (p.audioCodec !== null && p.audioCodec !== 'aac') return 'a sticker clip has AAC sound';
    if (p.durationMs <= 0 || p.durationMs > VIDEO_MAX_PROBED_MS) return 'a sticker clip is at most 6 seconds';
    if (p.width < 16 || p.width > VIDEO_EDGE || p.height < 16 || p.height > VIDEO_EDGE) return 'the clip size is not valid';
    if (p.tags.length > 0) return 'a sticker clip carries no metadata';
    return null;
  }
}
