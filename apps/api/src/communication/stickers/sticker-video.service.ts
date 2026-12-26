import { Inject, Injectable } from '@nestjs/common';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommError, CommErrorCode } from '../../platform/errors';
import { OBJECT_STORAGE } from '../../platform/tokens';
import type { ObjectStorage } from '../attachments/object-storage';
import { AttachmentService } from '../attachments/attachment.service';
import { buildObjectKey, conversationPrefix } from '../attachments/object-key';
import { StickerService } from './sticker.service';
import { OVERLAY_MAX_BYTES, StickerVideoProcessor, VIDEO_MAX_MS, VIDEO_MIME, VIDEO_SOURCE_MAX_BYTES, VideoInputError } from './sticker-video';

export interface ConvertedClipDto {
  objectKey: string;
  mimeType: string;
  byteSize: number;
  durationMs: number;
  width: number;
  height: number;
  hasAudio: boolean;
}

/**
 * PD-90 PR 5: turns the video a person recorded or picked into a sticker clip. The ORIGINAL is uploaded exactly like any other
 * video (the same authorized upload, into the chat's own namespace, the existing 100 MB video limit), then this reads it,
 * cuts the chosen 6 seconds, writes the one clip format with no metadata, removes the original, and returns the clip to send
 * with the sticker. The server -- never the client -- decides what the clip is.
 */
@Injectable()
export class StickerVideoService {
  constructor(
    private readonly stickers: StickerService,
    private readonly attachments: AttachmentService,
    private readonly processor: StickerVideoProcessor,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  async convert(
    actorId: string,
    input: { conversationId: string; objectKey: string; startMs: number; overlayObjectKey?: string | null },
  ): Promise<ConvertedClipDto> {
    await this.stickers.assertEnabled(actorId);
    if (!Number.isFinite(input.startMs) || !Number.isInteger(input.startMs) || input.startMs < 0 || input.startMs > 24 * 3600_000) {
      throw new CommError(CommErrorCode.VALIDATION, 'startMs must be a whole number of milliseconds', 400);
    }
    const conv = await this.attachments.assertMaySend(input.conversationId, actorId);
    const keys = [input.objectKey, ...(input.overlayObjectKey ? [input.overlayObjectKey] : [])];
    this.attachments.assertAttachmentsBelongTo(conv.id, keys.map((objectKey) => ({ objectKey })));
    if (!this.storage.put) throw new CommError(CommErrorCode.STICKER_INVALID, 'this deployment cannot make video stickers', 503);

    const head = await this.storage.readHead(input.objectKey, 16);
    if (!head) throw new CommError(CommErrorCode.ATTACHMENT_NOT_UPLOADED, 'upload the video first', 409);
    if (head.byteSize > VIDEO_SOURCE_MAX_BYTES) throw new CommError(CommErrorCode.ATTACHMENT_TOO_LARGE, 'this video is too large', 400);

    const dir = await mkdtemp(join(tmpdir(), 'jawwid-vsticker-'));
    try {
      const source = join(dir, 'in');
      await this.download(input.objectKey, source);
      let overlay: string | null = null;
      if (input.overlayObjectKey) {
        const oh = await this.storage.readHead(input.overlayObjectKey, 8);
        if (!oh || oh.byteSize > OVERLAY_MAX_BYTES || oh.head.toString('hex', 0, 4) !== '89504e47') {
          throw new CommError(CommErrorCode.STICKER_INVALID, 'the words picture must be a PNG file', 400);
        }
        overlay = join(dir, 'overlay.png');
        await this.download(input.overlayObjectKey, overlay);
      }
      const out = join(dir, 'out.mp4');
      let probe;
      try {
        probe = await this.processor.convert(source, out, input.startMs, overlay);
      } catch (e) {
        if (e instanceof VideoInputError) throw new CommError(CommErrorCode.STICKER_INVALID, e.message, 400);
        throw e;
      }
      const bytes = await readFile(out);
      const why = this.processor.verifyConverted(probe, bytes.length);
      if (why) throw new CommError(CommErrorCode.STICKER_INVALID, why, 400);
      const objectKey = buildObjectKey(conversationPrefix(conv.id));
      await this.storage.put(objectKey, VIDEO_MIME, bytes);
      // The original (and the words picture) are never kept: they may carry the person's location and device.
      for (const k of keys) await this.storage.delete(k).catch(() => undefined);
      return {
        objectKey,
        mimeType: VIDEO_MIME,
        byteSize: bytes.length,
        durationMs: Math.min(probe.durationMs, VIDEO_MAX_MS),
        width: probe.width,
        height: probe.height,
        hasAudio: probe.audioCodec !== null,
      };
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private async download(objectKey: string, to: string): Promise<void> {
    const stored = await this.storage.read(objectKey);
    if (!stored || stored === 'unsatisfiable') throw new CommError(CommErrorCode.ATTACHMENT_NOT_UPLOADED, 'upload the video first', 409);
    if (Buffer.isBuffer(stored.body)) return writeFile(to, stored.body);
    const { createWriteStream } = await import('node:fs');
    const { pipeline } = await import('node:stream/promises');
    const { Readable } = await import('node:stream');
    await pipeline(Readable.from(stored.body), createWriteStream(to));
  }
}
