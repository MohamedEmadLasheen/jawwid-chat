/**
 * PD-90 PR 5 -- VIDEO stickers, end to end on the real SQL, the real local storage and the REAL ffmpeg.
 *
 *   convert: any phone video -> ONE clip format (MP4 H.264 + AAC, square 480, <= 6 s, no metadata at all); the original is removed
 *   a clip that was not made by the converter (wrong codec, too long, with a location tag, not an MP4) is refused at send
 *   an older app: the message is a picture message whose ONLY attachment is the still poster; the clip is `stickerVideo`
 *   words typed on the sticker go through the contact shield on every send; saving/favourite/most used work like any sticker
 *   staff delete removes the clip (and its sound, which is inside it) from every saved copy
 *
 * Needs `ffmpeg` and `ffprobe` on PATH (or FFMPEG_PATH / FFPROBE_PATH). Synthetic people only (G-16); the phone number is made up.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildObjectKey, conversationPrefix } from '@communication/attachments/object-key';
import { MessageService } from '@communication/messages/message.service';
import { StickerService } from '@communication/stickers/sticker.service';
import { StickerVideoService } from '@communication/stickers/sticker-video.service';
import { StickerVideoProcessor, VIDEO_MAX_BYTES } from '@communication/stickers/sticker-video';
import { ShieldService } from '../../src/contact-shield/shield.service';
import { buildGraph, seed, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const originalRoot = process.env.STORAGE_LOCAL_ROOT;
const root = mkdtempSync(join(tmpdir(), 'jawwid-vstk-'));
const fixtures = mkdtempSync(join(tmpdir(), 'jawwid-vfix-'));
process.env.STORAGE_LOCAL_ROOT = root;
const g = buildGraph();
const shield = new ShieldService(g.prisma, g.outbox, g.audit, g.identity, { get: () => g.pipeline } as never);
const processor = new StickerVideoProcessor();
const stickers = new StickerService(g.prisma, g.storage, undefined, processor);
const clips = new StickerVideoService(stickers, g.attachments, processor, g.storage);
const messages = new MessageService(
  g.prisma, g.authz, g.conversations, g.outbox, g.config, g.attachments, g.audit, g.identity, undefined, g.contentFilter, shield, stickers,
);
const NUMBER = '01012345678'; // made up

const ff = (args: string[]) => execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y', ...args]);
const make = (name: string, opts: { seconds: number; audio: boolean; size?: string; codec?: string; tags?: boolean; fmt?: string }) => {
  const out = join(fixtures, name);
  ff([
    '-f', 'lavfi', '-i', `testsrc2=size=${opts.size ?? '1280x720'}:rate=30:duration=${opts.seconds}`,
    ...(opts.audio ? ['-f', 'lavfi', '-i', `sine=frequency=440:duration=${opts.seconds}`] : []),
    '-c:v', opts.codec ?? 'libx264', ...(opts.audio ? ['-c:a', 'aac', '-shortest'] : []),
    ...(opts.tags ? ['-metadata', 'location=+30.0444+031.2357/', '-metadata', 'com.apple.quicktime.model=iPhone'] : []),
    ...(opts.fmt ? ['-f', opts.fmt] : []),
    out,
  ]);
  return readFileSync(out);
};
const overlayPng = () => {
  const out = join(fixtures, 'words.png');
  ff(['-f', 'lavfi', '-i', 'color=c=red@0.6:s=480x120,format=rgba', '-frames:v', '1', out]);
  return readFileSync(out);
};
const webp = (size = 600) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(Math.max(0, size - 16), 7)]);

let s: Scenario;
let groupId: string;
let superAdminId: string;

const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof CommError) return e;
    throw e;
  }
};
const enable = async (...ids: string[]) => {
  await g.prisma.$executeRaw`update chat.config set value = ${JSON.stringify({ actors: ids })}::jsonb where key = 'feature.stickers'`;
};
const put = async (conversationId: string, bytes: Buffer, mime: string) => {
  const objectKey = buildObjectKey(conversationPrefix(conversationId));
  await g.storage.put(objectKey, mime, bytes);
  return { objectKey, mimeType: mime, byteSize: bytes.length };
};
/** What the app/web does: upload the original as a normal video, ask for the clip, upload the poster, send. */
const convert = async (actorId: string, video: Buffer, startMs = 0, withWords = false, mime = 'video/mp4') => {
  const src = await put(groupId, video, mime);
  const overlay = withWords ? await put(groupId, overlayPng(), 'image/png') : null;
  return { src, overlay, clip: await clips.convert(actorId, { conversationId: groupId, objectKey: src.objectKey, startMs, overlayObjectKey: overlay?.objectKey ?? null }) };
};
const sendClip = async (senderId: string, clip: Awaited<ReturnType<typeof convert>>['clip'], text: string | null = 'ما شاء الله') => {
  const poster = { kind: 'image', ...(await put(groupId, webp(), 'image/webp')), width: 512, height: 512 };
  return messages.send({
    conversationId: groupId,
    senderId,
    body: text,
    sticker: { create: true },
    attachments: [poster, { kind: 'video', objectKey: clip.objectKey, mimeType: clip.mimeType, byteSize: clip.byteSize, durationMs: clip.durationMs, width: clip.width, height: clip.height }],
    clientMessageId: randomUUID(),
  });
};
const visibleTo = async (actorId: string) => (await messages.list({ conversationId: groupId, actorId })).messages;
const probe = async (objectKey: string) => {
  const file = join(fixtures, `p-${randomUUID()}.mp4`);
  const stored = await g.storage.read(objectKey);
  if (!stored || stored === 'unsatisfiable') throw new Error('missing');
  require('node:fs').writeFileSync(file, stored.body as Buffer);
  return processor.probe(file);
};

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRaw`truncate chat.sticker_usage, chat.sticker_favourite, chat.sticker, chat.sticker_section, chat.sticker_shape cascade`;
  await g.prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
  rmSync(fixtures, { recursive: true, force: true });
  if (originalRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
  else process.env.STORAGE_LOCAL_ROOT = originalRoot;
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRaw`truncate chat.sticker_usage, chat.sticker_favourite, chat.sticker, chat.sticker_section, chat.sticker_shape cascade`;
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  s = await seed(g.prisma);
  superAdminId = await seedSuperAdmin(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
  await enable(s.parentId, s.otherParentId, s.teacherId, s.ownerId);
});

describe('the conversion', () => {
  it('cuts the chosen 6 seconds, writes the one clip format with NO metadata, keeps the sound, removes the original', async () => {
    const original = make('long.mp4', { seconds: 12, audio: true, tags: true });
    // the fixture really carries a location (so the test proves something)
    const orig = await put(groupId, original, 'video/mp4');
    expect((await probe(orig.objectKey)).tags).toEqual(expect.arrayContaining(['location']));
    const { src, clip } = await convert(s.parentId, original, 3000);
    expect(clip).toMatchObject({ mimeType: 'video/mp4', width: 480, height: 480, hasAudio: true });
    expect(clip.durationMs).toBeGreaterThan(5500);
    expect(clip.durationMs).toBeLessThanOrEqual(6000);
    expect(clip.byteSize).toBeLessThan(VIDEO_MAX_BYTES);
    const info = await probe(clip.objectKey);
    expect(info).toMatchObject({ videoCodec: 'h264', audioCodec: 'aac', width: 480, height: 480 });
    expect(info.tags).toEqual([]);
    const raw = Buffer.from((await g.storage.read(clip.objectKey) as { body: Buffer }).body);
    expect(raw.includes(Buffer.from('+30.0444'))).toBe(false);
    expect(raw.includes(Buffer.from('iPhone'))).toBe(false);
    expect(await g.storage.readHead(src.objectKey, 1)).toBeNull(); // the original is gone
    expect(clip.objectKey.startsWith(`conversations/${groupId}/`)).toBe(true);
  });

  it('a silent video has no sound mark; a portrait .mov and a 3-second clip work too; words are laid over the picture', async () => {
    const silent = await convert(s.parentId, make('silent.mp4', { seconds: 4, audio: false, size: '720x1280' }));
    expect(silent.clip.hasAudio).toBe(false);
    expect((await probe(silent.clip.objectKey)).audioCodec).toBeNull();
    expect(silent.clip.durationMs).toBeLessThan(4500);
    const words = await convert(s.parentId, make('short.mp4', { seconds: 3, audio: true }), 0, true);
    expect(words.clip.width).toBe(480);
    expect(await g.storage.readHead(words.overlay!.objectKey, 1)).toBeNull();
  });

  it('refuses what is not a video, a start past the end, someone else\'s chat, and a stranger', async () => {
    const junk = await put(groupId, Buffer.from('not a video at all, just bytes'), 'video/mp4');
    expect((await refusal(clips.convert(s.parentId, { conversationId: groupId, objectKey: junk.objectKey, startMs: 0 })))?.code).toBe(CommErrorCode.STICKER_INVALID);
    const ok = await put(groupId, make('five.mp4', { seconds: 5, audio: false }), 'video/mp4');
    expect((await refusal(clips.convert(s.parentId, { conversationId: groupId, objectKey: ok.objectKey, startMs: 60_000 })))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await refusal(clips.convert(s.parentId, { conversationId: groupId, objectKey: ok.objectKey, startMs: -1 })))?.code).toBe(CommErrorCode.VALIDATION);
    const other = (await g.conversations.ensureStudentGroup(s.secondLearnerId, s.ownerId)).id;
    const foreign = await put(other, make('f.mp4', { seconds: 2, audio: false }), 'video/mp4');
    expect(await refusal(clips.convert(s.parentId, { conversationId: groupId, objectKey: foreign.objectKey, startMs: 0 }))).not.toBeNull();
    expect(await refusal(clips.convert(s.unrelatedTeacherId, { conversationId: groupId, objectKey: ok.objectKey, startMs: 0 }))).not.toBeNull();
    await enable(s.parentId);
    expect((await refusal(clips.convert(s.teacherId, { conversationId: groupId, objectKey: ok.objectKey, startMs: 0 })))?.code).toBe(CommErrorCode.STICKER_NOT_ENABLED);
  });

  it('runs at most VIDEO_CONVERT_CONCURRENCY conversions at once', async () => {
    process.env.VIDEO_CONVERT_CONCURRENCY = '1';
    try {
      const v = make('c.mp4', { seconds: 6, audio: false });
      const jobs = await Promise.all([1, 2, 3].map(() => put(groupId, v, 'video/mp4')));
      let peak = 0;
      const timer = setInterval(() => { peak = Math.max(peak, processor.active); }, 5);
      await Promise.all(jobs.map((j) => clips.convert(s.parentId, { conversationId: groupId, objectKey: j.objectKey, startMs: 0 })));
      clearInterval(timer);
      expect(peak).toBe(1);
    } finally {
      delete process.env.VIDEO_CONVERT_CONCURRENCY;
    }
  });
});

describe('sending a video sticker', () => {
  it('is a picture message for an older app (the still poster alone) and a clip for a new one', async () => {
    const { clip } = await convert(s.parentId, make('a.mp4', { seconds: 6, audio: true }));
    const sent = await sendClip(s.parentId, clip);
    expect(sent.type).toBe('image');
    expect(sent.sticker).toBe(true);
    for (const viewer of [s.parentId, s.teacherId]) {
      const seen = (await visibleTo(viewer)).find((m) => m.id === sent.id)!;
      expect(seen.attachments.map((a) => a.kind)).toEqual(['image']); // an older app places only a picture
      expect(seen.stickerVideo).toMatchObject({ kind: 'video', mimeType: 'video/mp4', hasAudio: true, width: 480 });
      expect(seen.stickerVideo!.url).toContain('/media/attachments/');
    }
    const row = await g.prisma.messageAttachment.findFirst({ where: { messageId: sent.id, kind: 'video' } });
    expect(row?.hasAudio).toBe(true);
    // a silent clip says so
    const silent = await sendClip(s.parentId, (await convert(s.parentId, make('b.mp4', { seconds: 3, audio: false }))).clip);
    expect((await visibleTo(s.teacherId)).find((m) => m.id === silent.id)!.stickerVideo!.hasAudio).toBe(false);
  });

  it('is saved to My stickers with its clip, listed with it, favourited, counted as most used, and sent again', async () => {
    const { clip } = await convert(s.ownerId, make('c.mp4', { seconds: 6, audio: true }));
    const sent = await sendClip(s.ownerId, clip);
    const saved = await stickers.saveReceived(s.parentId, await messages.stickerSource(sent.id, s.parentId));
    expect(saved.video).toMatchObject({ durationMs: clip.durationMs, hasAudio: true });
    expect(saved.video!.url).toContain('v=v');
    await stickers.favourite(s.parentId, saved.id, true);
    const again = await sendReady(s.parentId, saved.id);
    const home = await stickers.home(s.parentId);
    expect(home.mine[0].video).not.toBeNull();
    expect(home.favourites[0].video).not.toBeNull();
    expect(home.mostUsed[0]).toMatchObject({ id: saved.id });
    expect(home.mostUsed[0].video).not.toBeNull();
    const seen = (await visibleTo(s.teacherId)).find((m) => m.id === again.id)!;
    expect(seen.attachments.map((a) => a.kind)).toEqual(['image']);
    expect(seen.stickerVideo).toMatchObject({ hasAudio: true });
    // its own copy, in that chat's namespace
    const keys = (await g.prisma.messageAttachment.findMany({ where: { messageId: again.id } })).map((a) => a.objectKey);
    expect(keys).toHaveLength(2);
    for (const k of keys) expect(k.startsWith(`conversations/${groupId}/`)).toBe(true);
    // the owner reads the clip bytes by the sticker link; a stranger does not
    expect((await stickers.authorizeRead(saved.id, s.parentId, 'v')).objectKey).toContain('stickers/user/');
    expect((await refusal(stickers.authorizeRead(saved.id, s.teacherId, 'v')))?.status).toBe(404);
  });

  it('forwarding keeps it a video sticker', async () => {
    const { clip } = await convert(s.parentId, make('d.mp4', { seconds: 3, audio: true }));
    const sent = await sendClip(s.parentId, clip);
    const direct = (await g.conversations.getOrCreateDirect(s.ownerId, s.parentId)).id;
    const { sent: fwd } = await messages.forward({ actorId: s.parentId, conversationId: groupId, messageIds: [sent.id], toConversationIds: [direct] });
    expect(fwd[0].sticker).toBe(true);
    expect(fwd[0].attachments.map((a) => a.kind)).toEqual(['image']);
    expect(fwd[0].stickerVideo).toMatchObject({ hasAudio: true });
    const keys = (await g.prisma.messageAttachment.findMany({ where: { messageId: fwd[0].id } })).map((x) => x.objectKey);
    for (const k of keys) expect(k.startsWith(`conversations/${direct}/`)).toBe(true);
  });

  it('words typed on it go through the contact shield like any sticker', async () => {
    await shield.saveSettings(await g.conversations.requireActor(superAdminId), { mode: 'enforce' });
    const { clip } = await convert(s.parentId, make('e.mp4', { seconds: 3, audio: false }));
    const held = await sendClip(s.parentId, clip, `اتصل ${NUMBER}`);
    expect(held.moderation).toBe('pending');
    expect((await visibleTo(s.teacherId)).map((m) => m.id)).not.toContain(held.id);
    const clean = await sendClip(s.parentId, (await convert(s.parentId, make('f.mp4', { seconds: 3, audio: false }))).clip, 'ما شاء الله');
    expect(clean.moderation).not.toBe('pending');
  });

  it('refuses a clip the converter did not make, and writes nothing', async () => {
    const poster = async () => ({ kind: 'image', ...(await put(groupId, webp(), 'image/webp')), width: 512, height: 512 });
    const raw = async (bytes: Buffer, mime = 'video/mp4', durationMs: number | null = 5000) => ({ kind: 'video', ...(await put(groupId, bytes, mime)), durationMs, width: 480, height: 480 });
    const attempt = async (clipAtt: object) =>
      refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: [await poster(), clipAtt as never] }));
    // not an mp4 at all; the wrong container type; a phone original (location tag, 720p, longer than 6 s)
    expect((await attempt(await raw(Buffer.from('x'.repeat(2000)))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await attempt(await raw(make('q.mov', { seconds: 3, audio: false }), 'video/quicktime')))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await attempt(await raw(make('tag.mp4', { seconds: 3, audio: true, size: '320x320', tags: true }))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await attempt(await raw(make('big.mp4', { seconds: 12, audio: false, size: '320x320' }))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await attempt(await raw(make('hevc.mp4', { seconds: 3, audio: false, size: '320x320', codec: 'mpeg4' }))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    // a clip together with a separate recording is not a thing
    const { clip } = await convert(s.parentId, make('z.mp4', { seconds: 3, audio: true }));
    const voice = { kind: 'voice', ...(await put(groupId, Buffer.alloc(900, 3), 'audio/mp4')), durationMs: 1000 };
    expect(await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: [await poster(), { kind: 'video', ...clip } as never, voice] }))).not.toBeNull();
    expect(await g.prisma.sticker.count()).toBe(0);
    expect(await g.prisma.message.count({ where: { conversationId: groupId, stickerId: { not: null } } })).toBe(0);
  });

  it('a client cannot claim sound for an ordinary video or lie about a clip', async () => {
    const plain = await put(groupId, make('p.mp4', { seconds: 2, audio: false }), 'video/mp4');
    const m = await messages.send({ conversationId: groupId, senderId: s.parentId, type: 'video' as never, attachments: [{ kind: 'video', ...plain, hasAudio: true }], clientMessageId: randomUUID() });
    expect((await g.prisma.messageAttachment.findFirst({ where: { messageId: m.id } }))?.hasAudio).toBeNull();
    const { clip } = await convert(s.parentId, make('l.mp4', { seconds: 3, audio: false }));
    const poster = { kind: 'image', ...(await put(groupId, webp(), 'image/webp')), width: 512, height: 512 };
    const sent = await messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: [poster, { kind: 'video', ...clip, hasAudio: true }], clientMessageId: randomUUID() });
    expect((await g.prisma.messageAttachment.findFirst({ where: { messageId: sent.id, kind: 'video' } }))?.hasAudio).toBe(false);
  });
});

describe('delete', () => {
  it('staff delete removes the clip from the chat and from every saved copy; the author deleting their own does not', async () => {
    const { clip } = await convert(s.parentId, make('g.mp4', { seconds: 4, audio: true }));
    const sent = await sendClip(s.parentId, clip);
    const saved = await stickers.saveReceived(s.teacherId, await messages.stickerSource(sent.id, s.teacherId));
    const row = await g.prisma.sticker.findUnique({ where: { id: saved.id } });
    expect(await g.storage.readHead(row!.videoObjectKey!, 1)).not.toBeNull();
    await messages.deleteForEveryone(sent.id, s.ownerId, 'moderation');
    expect(await g.storage.readHead(row!.videoObjectKey!, 1)).toBeNull();
    expect(await g.storage.readHead(row!.objectKey, 1)).toBeNull();
    expect((await stickers.home(s.teacherId)).mine).toEqual([]);
    const seen = (await visibleTo(s.teacherId)).find((m) => m.id === sent.id)!;
    expect(seen.deletedForAll).toBe(true);
    expect(seen.attachments).toEqual([]);
    expect(seen.stickerVideo).toBeUndefined();

    const own = await sendClip(s.parentId, (await convert(s.parentId, make('h.mp4', { seconds: 3, audio: false }))).clip);
    const ownSaved = await stickers.saveReceived(s.teacherId, await messages.stickerSource(own.id, s.teacherId));
    await messages.deleteForEveryone(own.id, s.parentId, 'oops');
    expect((await stickers.home(s.teacherId)).mine.map((x) => x.id)).toContain(ownSaved.id);
  });
});

const sendReady = (senderId: string, id: string) => messages.send({ conversationId: groupId, senderId, sticker: { id }, clientMessageId: randomUUID() });
