/**
 * Animated library stickers (PD-90): they sit in the same section right beside their still twin, in their own group; a
 * library file may be up to 500 KB while a sticker a person makes stays at 100 KB; an animated one sends like any other.
 * Synthetic data only.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildObjectKey, conversationPrefix } from '@communication/attachments/object-key';
import { newScratch, StickerService, STICKER_LIBRARY_MAX_BYTES, STICKER_MAX_BYTES } from '@communication/stickers/sticker.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const originalRoot = process.env.STORAGE_LOCAL_ROOT;
const root = mkdtempSync(join(tmpdir(), 'jawwid-stk-anim-'));
process.env.STORAGE_LOCAL_ROOT = root;
const g = buildGraph();
const stickers = new StickerService(g.prisma, g.storage);
const webp = (size = 600) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(Math.max(0, size - 16), 7)]);
const wipe = () => g.prisma.$executeRaw`truncate chat.sticker_usage, chat.sticker_favourite, chat.sticker, chat.sticker_section, chat.sticker_shape cascade`;

let s: Scenario;
beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await wipe();
  await truncate(g.prisma);
  await g.prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
  if (originalRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT;
  else process.env.STORAGE_LOCAL_ROOT = originalRoot;
});
beforeEach(async () => {
  await truncate(g.prisma);
  await wipe();
  s = await seed(g.prisma);
  await g.prisma.$executeRaw`update chat.config set value = ${JSON.stringify({ all: true })}::jsonb where key = 'feature.stickers'`;
});

/** Still ids and their animated twins, with the order the converted import list gives (a twin has its still's order). */
async function library() {
  const section = await g.prisma.stickerSection.create({ data: { slug: 'قسم', nameAr: 'قسم', sortOrder: 0 } });
  const rows: Array<[string, number, number]> = [
    ['1', 1, 600], ['1-a', 1, 300 * 1024],
    ['18', 2, 600], ['18-a', 2, 300 * 1024],
    ['18-f', 3, 600], ['18-f-a', 3, 300 * 1024],
    ['18-b', 4, 600], ['18-b-a', 4, 300 * 1024],
    ['19', 5, 600],
  ];
  for (const [key, order, size] of rows) {
    const objectKey = `stickers/library/${randomUUID()}`;
    await g.storage.put(objectKey, 'image/webp', webp(size));
    await g.prisma.sticker.create({ data: { kind: 'library', libraryKey: key, sectionId: section.id, sortOrder: order, text: 'مبروك', version: 'both', objectKey, byteSize: size, width: 512, height: 512 } });
  }
  return section;
}

// These are about order, pairing and size, not about who may use which sticker (stickers-by-role.spec.ts): the supervisor sees the whole library.
describe('animated library stickers', () => {
  it('each animated sticker sits right after its still twin in the same section; boy and girl pair; still and animated never share a group', async () => {
    const section = await library();
    const opened = await stickers.section(s.ownerId, section.id);
    const ids = new Map((await g.prisma.sticker.findMany({ where: { kind: 'library' } })).map((r) => [r.id, r.libraryKey!]));
    const keys = opened.stickers.map((x) => ids.get(x.id));
    expect(keys).toEqual(['1', '1-a', '18', '18-a', '18-f', '18-f-a', '18-b', '18-b-a', '19']);
    const groupOf = (k: string) => opened.stickers.find((x) => ids.get(x.id) === k)!.group;
    expect(groupOf('18')).toBe(groupOf('18-f'));
    expect(groupOf('18')).toBe(groupOf('18-b'));
    expect(groupOf('18-a')).toBe(groupOf('18-f-a'));
    expect(groupOf('18-a')).toBe(groupOf('18-b-a'));
    expect(groupOf('18-a')).not.toBe(groupOf('18'));
    expect(groupOf('1-a')).not.toBe(groupOf('1'));
    // the section still counts every sticker once (one section, no new one)
    expect(await g.prisma.stickerSection.count()).toBe(1);
  });

  it('an animated sticker (over 100 KB) is sent like any other: its own copy in the chat, moving bytes kept whole', async () => {
    await library();
    const anim = (await g.prisma.sticker.findUnique({ where: { libraryKey: '18-a' } }))!;
    const conv = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
    const scratch = newScratch();
    const out = await stickers.prepareSend(s.ownerId, anim.id, conv, scratch);
    expect(out.attachments[0]).toMatchObject({ kind: 'image', mimeType: 'image/webp', byteSize: 300 * 1024 });
    const copied = await g.storage.readHead(out.attachments[0]!.objectKey, 16);
    expect(copied).toBeTruthy();
  });

  it('a sticker a person makes is still refused above 100 KB; the library limit is 500 KB', async () => {
    expect(STICKER_MAX_BYTES).toBe(100 * 1024);
    expect(STICKER_LIBRARY_MAX_BYTES).toBe(500 * 1024);
    const conv = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
    const objectKey = buildObjectKey(conversationPrefix(conv));
    await g.storage.put(objectKey, 'image/webp', webp(STICKER_MAX_BYTES + 1));
    const att = { kind: 'image', objectKey, mimeType: 'image/webp', byteSize: STICKER_MAX_BYTES + 1, width: 512, height: 512 };
    let err: unknown;
    try { await stickers.prepareCreate(s.parentId, conv, [att], 'x', newScratch()); } catch (e) { err = e; }
    expect(err).toBeInstanceOf(CommError);
    expect((err as CommError).code).toBe(CommErrorCode.STICKER_INVALID);
  });
});
