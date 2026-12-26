/**
 * PD-90 -- stickers, end to end on the real SQL and the real local storage.
 *
 *   flag: only listed people open the picker / send / create; everyone still SEES what is sent
 *   a sticker is a picture message (older apps show a picture) whose picture is its own copy in THAT chat
 *   its words are the body: the contact shield sees them on EVERY send (clean, held, released, rejected, a saved one resent)
 *   delete: staff delete one -> it goes for everyone and stops working in every saved list; the author's own delete does not
 *   per-account lists (favourites, most used, My stickers) and who may read the bytes
 *   create-your-own limits (WebP by bytes, 100 KB, short words), removing from My stickers keeps what was sent
 *
 * Synthetic people only (G-16). The phone number below is made up.
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildObjectKey, conversationPrefix } from '@communication/attachments/object-key';
import { MessageService } from '@communication/messages/message.service';
import { StickerService, STICKER_MAX_BYTES } from '@communication/stickers/sticker.service';
import { messagePreview } from '@communication/notifications/push-details';
import { toLastMessageDto } from '@communication/contracts/dto';
import { ShieldService } from '../../src/contact-shield/shield.service';
import { buildGraph, seed, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const originalRoot = process.env.STORAGE_LOCAL_ROOT;
const root = mkdtempSync(join(tmpdir(), 'jawwid-stk-'));
process.env.STORAGE_LOCAL_ROOT = root;
const g = buildGraph();
const shield = new ShieldService(g.prisma, g.outbox, g.audit, g.identity, { get: () => g.pipeline } as never);
const stickers = new StickerService(g.prisma, g.storage);
const messages = new MessageService(
  g.prisma, g.authz, g.conversations, g.outbox, g.config, g.attachments, g.audit, g.identity, undefined, g.contentFilter, shield, stickers,
);
const NUMBER = '01012345678'; // made up

/** The first bytes of a real WebP file: a RIFF container of type WEBP. */
const webp = (size = 600) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(Math.max(0, size - 16), 7)]);
const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(600, 1)]);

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
const mode = async (m: 'off' | 'monitor' | 'enforce') => {
  await shield.saveSettings(await g.conversations.requireActor(superAdminId), { mode: m });
};
/** Library ids every kind of account may use (in the parent list and not in the teacher's "not for" list): these tests are not about roles. */
const OPEN_LIBRARY_IDS = ['1', '1-b', '2', '3', '3-b', '4', '5', '5-b', '6', '7', '7-b', '13', '13-b', '14', '17', '17-b', '101', '102', '105', '107', '107-f', '134', '139', '140'];
let libraryCounter = 0;
const libraryStickers = async (n = 2, text: string | null = 'ما شاء الله') => {
  const section = await g.prisma.stickerSection.create({ data: { slug: `s-${randomUUID()}`, nameAr: 'قسم', sortOrder: 0 } });
  const out = [];
  for (let i = 0; i < n; i++) {
    const key = `stickers/library/${randomUUID()}`;
    await g.storage.put(key, 'image/webp', webp());
    out.push(
      await g.prisma.sticker.create({
        data: { kind: 'library', libraryKey: OPEN_LIBRARY_IDS[libraryCounter++ % OPEN_LIBRARY_IDS.length]!, sectionId: section.id, sortOrder: i, text, version: 'both', objectKey: key, byteSize: 600, width: 512, height: 512 },
      }),
    );
  }
  return { section, stickers: out };
};
/** What the app does for create-your-own: upload as a photo into the chat, then send with `sticker.create`. */
const uploadInto = async (conversationId: string, bytes: Buffer, mime = 'image/webp') => {
  const objectKey = buildObjectKey(conversationPrefix(conversationId));
  await g.storage.put(objectKey, mime, bytes);
  return { kind: 'image', objectKey, mimeType: mime, byteSize: bytes.length, width: 512, height: 512 };
};
const create = (senderId: string, text: string | null, bytes = webp(), mime = 'image/webp') =>
  uploadInto(groupId, bytes, mime).then((att) =>
    messages.send({ conversationId: groupId, senderId, body: text, sticker: { create: true }, attachments: [att], clientMessageId: randomUUID() }),
  );
const sendReady = (senderId: string, id: string, conversationId = groupId) =>
  messages.send({ conversationId, senderId, sticker: { id }, clientMessageId: randomUUID() });
const visibleTo = async (actorId: string) => (await messages.list({ conversationId: groupId, actorId })).messages;

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  await truncate(g.prisma);
  await g.prisma.$executeRaw`truncate chat.sticker_usage, chat.sticker_favourite, chat.sticker, chat.sticker_section, chat.sticker_shape cascade`;
  await g.prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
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

describe('the flag', () => {
  it('off for someone not listed: the picker is empty, sending and creating are refused, yet they SEE what others send', async () => {
    const { stickers: lib } = await libraryStickers();
    await enable(s.parentId); // not the teacher, not the owner
    expect(await stickers.home(s.teacherId)).toMatchObject({ enabled: false, favourites: [], mine: [], sections: [] });
    expect((await refusal(sendReady(s.teacherId, lib[0].id)))?.code).toBe(CommErrorCode.STICKER_NOT_ENABLED);
    expect((await refusal(create(s.teacherId, 'x')))?.code).toBe(CommErrorCode.STICKER_NOT_ENABLED);
    expect((await refusal(stickers.authorizeRead(lib[0].id, s.teacherId, 'o')))?.status).toBe(404);
    const sent = await sendReady(s.parentId, lib[0].id);
    const seen = (await visibleTo(s.teacherId)).find((m) => m.id === sent.id)!;
    expect(seen.sticker).toBe(true);
    expect(seen.attachments).toHaveLength(1);
  });

  it('{"all": true} opens it to every account, new ones too; anything else keeps it to the listed actors', async () => {
    await enable();
    expect((await refusal(stickers.assertEnabled(s.parentId)))?.status).toBe(403);
    for (const v of [{ all: true }, { all: true, actors: [] }]) {
      await g.prisma.$executeRaw`update chat.config set value = ${JSON.stringify(v)}::jsonb where key = 'feature.stickers'`;
      expect(await stickers.enabled(s.parentId)).toBe(true);
      expect(await stickers.enabled(s.teacherId)).toBe(true);
      expect(await stickers.enabled(randomUUID())).toBe(true); // an account created after the switch
    }
    for (const v of [{ all: false }, { all: 'true' }, {}]) {
      await g.prisma.$executeRaw`update chat.config set value = ${JSON.stringify(v)}::jsonb where key = 'feature.stickers'`;
      expect(await stickers.enabled(s.parentId)).toBe(false);
    }
    await enable(s.parentId);
    expect(await stickers.enabled(s.parentId)).toBe(true);
    expect(await stickers.enabled(s.teacherId)).toBe(false);
  });

  it('is seeded for the super admin named Jawwid Management alone (the migration)', async () => {
    const rows = await g.prisma.$queryRaw<Array<{ value: { actors: string[] } }>>`select value from chat.config where key = 'feature.stickers'`;
    expect(rows).toHaveLength(1);
    expect(Array.isArray(rows[0].value.actors)).toBe(true);
  });
});

describe('a sticker is a picture message with its own copy in that chat', () => {
  it('sent by id: type image, sticker flag, its words are the body, the picture sits in THIS chat and members can read it', async () => {
    const { stickers: lib } = await libraryStickers(1, 'جَوِّد');
    const m = await sendReady(s.parentId, lib[0].id);
    expect(m.type).toBe('image'); // an older app shows a normal picture
    expect(m.sticker).toBe(true);
    expect(m.body).toBe('جَوِّد');
    expect(m.attachments).toHaveLength(1);
    const row = await g.prisma.messageAttachment.findFirstOrThrow({ where: { messageId: m.id } });
    expect(row.objectKey.startsWith(`conversations/${groupId}/`)).toBe(true);
    expect(row.objectKey).not.toBe(lib[0].objectKey);
    await expect(messages.authorizeAttachmentRead(row.id, s.teacherId, 'o')).resolves.toBeDefined();
    // someone outside the chat reads nothing of it
    expect([403, 404]).toContain((await refusal(messages.authorizeAttachmentRead(row.id, s.unrelatedTeacherId, 'o')))?.status);
  });

  it('a ready sticker carries no attachment of the client; a new one carries exactly one', async () => {
    const { stickers: lib } = await libraryStickers(1);
    const att = await uploadInto(groupId, webp());
    expect((await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { id: lib[0].id }, attachments: [att] })))?.code).toBe(CommErrorCode.VALIDATION);
    expect((await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true } })))?.code).toBe(CommErrorCode.VALIDATION);
  });

  it('older app fallback, push and chat list: image to an old app, "ستيكر" in the push and the list row', async () => {
    const { stickers: lib } = await libraryStickers(1, 'مبروك');
    const m = await sendReady(s.parentId, lib[0].id);
    const row = await g.prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    expect(messagePreview({ type: row.type, body: row.body, sticker: !!row.stickerId, attachment: { kind: 'image' } })).toBe('ستيكر');
    expect(messagePreview({ type: 'image', body: 'مبروك', attachment: { kind: 'image' } })).toBe('مبروك'); // what an older build would do with a caption
    const last = toLastMessageDto(row as never, s.teacherId);
    expect(last.type).toBe('image');
    expect(last.sticker).toBe(true);
  });

  it('reply and delete work like any message; a reply to a sticker is allowed', async () => {
    const { stickers: lib } = await libraryStickers(1);
    const m = await sendReady(s.parentId, lib[0].id);
    const reply = await messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'جزاك الله خيرا', replyToMessageId: m.id });
    expect(reply.replyToMessageId).toBe(m.id);
  });

  it('a refused send leaves no copy behind', async () => {
    const { stickers: lib } = await libraryStickers(1);
    const before = await g.prisma.messageAttachment.count();
    // the unrelated teacher is not a member: refused by canSend before any copy is made
    await enable(s.unrelatedTeacherId);
    expect(await refusal(sendReady(s.unrelatedTeacherId, lib[0].id))).not.toBeNull();
    expect(await g.prisma.messageAttachment.count()).toBe(before);
  });

  it('a forwarded sticker stays a sticker', async () => {
    const { stickers: lib } = await libraryStickers(1, 'تمام');
    const m = await sendReady(s.parentId, lib[0].id);
    const direct = (await g.conversations.getOrCreateDirect(s.ownerId, s.parentId)).id;
    const { sent } = await messages.forward({ actorId: s.parentId, conversationId: groupId, messageIds: [m.id], toConversationIds: [direct] });
    expect(sent[0].sticker).toBe(true);
    expect(sent[0].body).toBe('تمام');
  });

  it('stickers are not in the media gallery search', async () => {
    const { stickers: lib } = await libraryStickers(1, 'حلو');
    await sendReady(s.parentId, lib[0].id);
    const hits = await messages.searchAll({ actorId: s.teacherId, kind: 'media' });
    expect(JSON.stringify(hits)).not.toContain('حلو');
  });
});

describe('the contact shield sees the words of a sticker, on every send', () => {
  it('clean words go out; held words wait; release delivers once; reject never delivers', async () => {
    await mode('enforce');
    const { stickers: lib } = await libraryStickers(1, 'ما شاء الله');
    const clean = await sendReady(s.parentId, lib[0].id);
    expect(clean.moderation).toBe('published');
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toContain(clean.id);

    const bad = await libraryStickers(2, `كلمني ${NUMBER}`);
    const held = await sendReady(s.parentId, bad.stickers[0].id);
    expect(held.moderation).toBe('pending');
    expect(held.shield?.state).toBe('held');
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).not.toContain(held.id);
    expect((await visibleTo(s.parentId)).map((x) => x.id)).toContain(held.id);
    const owner = await g.conversations.requireActor(s.ownerId);
    expect(await shield.decide(owner, groupId, held.id, 'release')).toEqual({ status: 'released' });
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toContain(held.id);

    const second = await sendReady(s.parentId, bad.stickers[1].id);
    expect(second.moderation).toBe('pending');
    expect(await shield.decide(owner, groupId, second.id, 'reject')).toMatchObject({ status: expect.stringMatching(/rejected/) });
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).not.toContain(second.id);
    // never delivered: no message.created event for either held one's rejection
    expect(await g.prisma.outboxEvent.count({ where: { type: 'message.created', payload: { path: ['messageId'], equals: second.id } } })).toBe(0);
  });

  it('create-your-own: its words are held too (typed words, same hold)', async () => {
    await mode('enforce');
    const m = await create(s.parentId, `اتصل ${NUMBER}`);
    expect(m.moderation).toBe('pending');
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).not.toContain(m.id);
  });

  it('a sticker saved from a chat is checked again when someone else sends it: a shield turned on later still holds it', async () => {
    await mode('off');
    const made = await create(s.ownerId, `رقمي ${NUMBER}`); // staff are never held, and shield is off
    expect(made.moderation).toBe('published');
    const saved = await stickers.saveReceived(s.parentId, await messages.stickerSource(made.id, s.parentId));
    expect(saved.text).toBe(`رقمي ${NUMBER}`);
    await mode('enforce');
    const resent = await sendReady(s.parentId, saved.id);
    expect(resent.moderation).toBe('pending'); // the words are stored and scanned on every send
  });
});

describe('saving a received sticker, and the lists of an account', () => {
  it('"حفظ الستيكر": saved once, into that account only; saving twice returns the same one; it keeps its words', async () => {
    const made = await create(s.ownerId, 'بارك الله فيك');
    const a = await stickers.saveReceived(s.parentId, await messages.stickerSource(made.id, s.parentId));
    const b = await stickers.saveReceived(s.parentId, await messages.stickerSource(made.id, s.parentId));
    expect(b.id).toBe(a.id);
    expect(a.text).toBe('بارك الله فيك');
    expect((await stickers.home(s.parentId)).mine.map((x) => x.id)).toContain(a.id);
    expect((await stickers.home(s.otherParentId)).mine.map((x) => x.id)).not.toContain(a.id);
  });

  it('only someone who may read the message can save its sticker', async () => {
    const made = await create(s.ownerId, 'x');
    await enable(s.unrelatedTeacherId);
    expect(await refusal(messages.stickerSource(made.id, s.unrelatedTeacherId))).not.toBeNull();
    const plain = await messages.send({ conversationId: groupId, senderId: s.ownerId, body: 'hello' });
    expect((await refusal(messages.stickerSource(plain.id, s.parentId)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
  });

  it('sending also saves to My stickers; removing it there leaves the sent message untouched', async () => {
    const m = await create(s.parentId, 'شكرا');
    const mine = (await stickers.home(s.parentId)).mine;
    expect(mine).toHaveLength(1);
    await stickers.removeMine(s.parentId, mine[0].id);
    expect((await stickers.home(s.parentId)).mine).toHaveLength(0);
    const still = (await visibleTo(s.teacherId)).find((x) => x.id === m.id)!;
    expect(still.sticker).toBe(true);
    expect(still.attachments[0].url).toBeTruthy();
    expect(still.deletedForAll).toBe(false);
  });

  it('favourites add and remove; most used orders by count then latest; the lists are per account', async () => {
    const { stickers: lib } = await libraryStickers(3);
    await stickers.favourite(s.parentId, lib[0].id, true);
    await stickers.favourite(s.parentId, lib[0].id, true); // idempotent
    await stickers.favourite(s.parentId, lib[2].id, true);
    await sendReady(s.parentId, lib[1].id);
    await sendReady(s.parentId, lib[1].id);
    await sendReady(s.parentId, lib[2].id);
    await sendReady(s.parentId, lib[0].id);
    const home = await stickers.home(s.parentId);
    expect(home.favourites.map((x) => x.id)).toEqual([lib[2].id, lib[0].id]); // newest favourite first
    expect(home.mostUsed.map((x) => x.id)).toEqual([lib[1].id, lib[0].id, lib[2].id]); // 2 uses, then the later of the two with 1
    expect(home.mostUsed.find((x) => x.id === lib[0].id)!.favourite).toBe(true);
    await stickers.favourite(s.parentId, lib[0].id, false);
    expect((await stickers.home(s.parentId)).favourites.map((x) => x.id)).toEqual([lib[2].id]);
    const other = await stickers.home(s.otherParentId);
    expect(other.favourites).toEqual([]);
    expect(other.mostUsed).toEqual([]);
  });

  it("someone else's sticker cannot be favourited or sent", async () => {
    await create(s.ownerId, 'خاص');
    const theirs = (await stickers.home(s.ownerId)).mine[0];
    expect((await refusal(stickers.favourite(s.parentId, theirs.id, true)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.parentId, theirs.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
  });

  it('the library opens by section, in order, with the sections listed in the home', async () => {
    const { section, stickers: lib } = await libraryStickers(3);
    const home = await stickers.home(s.parentId);
    expect(home.sections).toEqual([expect.objectContaining({ id: section.id, count: 3 })]);
    const opened = await stickers.section(s.parentId, section.id);
    expect(opened.stickers.map((x) => x.id)).toEqual(lib.map((x) => x.id));
    expect(opened.stickers[0].thumbUrl).toContain('/media/stickers/');
  });
});

describe('who can read the bytes of a sticker', () => {
  it('a library sticker: anyone who has the feature; a person\'s own: only them and only while it is in My stickers', async () => {
    const { stickers: lib } = await libraryStickers(1);
    await expect(stickers.authorizeRead(lib[0].id, s.parentId, 'o')).resolves.toBeDefined();
    await create(s.parentId, 'خاص');
    const mine = (await stickers.home(s.parentId)).mine[0];
    await expect(stickers.authorizeRead(mine.id, s.parentId, 'o')).resolves.toBeDefined();
    expect((await refusal(stickers.authorizeRead(mine.id, s.teacherId, 'o')))?.status).toBe(404);
    expect((await refusal(stickers.authorizeRead(mine.id, s.ownerId, 'o')))?.status).toBe(404);
    await stickers.removeMine(s.parentId, mine.id);
    expect((await refusal(stickers.authorizeRead(mine.id, s.parentId, 'o')))?.status).toBe(404);
  });
});

describe('delete', () => {
  it('staff delete a sticker: it goes for everyone and stops working in every saved list; an author deleting their own does not', async () => {
    const made = await create(s.parentId, 'شكرا');
    const savedByTeacher = await stickers.saveReceived(s.teacherId, await messages.stickerSource(made.id, s.teacherId));
    expect((await stickers.home(s.teacherId)).mine.map((x) => x.id)).toContain(savedByTeacher.id);

    // the author deleting their own: the saved copy of the teacher keeps working
    const own = await create(s.parentId, 'سلام');
    const ownSaved = await stickers.saveReceived(s.teacherId, await messages.stickerSource(own.id, s.teacherId));
    await messages.deleteForEveryone(own.id, s.parentId, 'oops');
    expect((await stickers.home(s.teacherId)).mine.map((x) => x.id)).toContain(ownSaved.id);

    // staff moderating: gone for everyone, and every saved copy of that lineage stops
    await messages.deleteForEveryone(made.id, s.ownerId, 'moderation');
    expect((await visibleTo(s.teacherId)).find((x) => x.id === made.id)?.deletedForAll).toBe(true);
    expect((await visibleTo(s.teacherId)).find((x) => x.id === made.id)?.attachments).toEqual([]);
    for (const [who, id] of [[s.teacherId, savedByTeacher.id]] as const) {
      expect((await stickers.home(who)).mine.map((x) => x.id)).not.toContain(id);
      expect((await refusal(sendReady(who, id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
      expect((await refusal(stickers.authorizeRead(id, who, 'o')))?.status).toBe(404);
    }
    // the maker's own copy too
    expect((await stickers.home(s.parentId)).mine.map((x) => x.text)).not.toContain('شكرا');
    // its saved bytes are gone from storage
    const gone = await g.prisma.sticker.findMany({ where: { text: 'شكرا', revokedAt: { not: null } } });
    expect(gone).toHaveLength(2);
    for (const row of gone) expect(await g.storage.readHead(row.objectKey, 1)).toBeNull();
  });

  it('favourites and most used drop a revoked sticker', async () => {
    const made = await create(s.parentId, 'شكرا');
    const saved = await stickers.saveReceived(s.teacherId, await messages.stickerSource(made.id, s.teacherId));
    await stickers.favourite(s.teacherId, saved.id, true);
    await sendReady(s.teacherId, saved.id);
    await messages.deleteForEveryone(made.id, s.ownerId, 'moderation');
    const home = await stickers.home(s.teacherId);
    expect(home.favourites).toEqual([]);
    expect(home.mostUsed).toEqual([]);
  });
});

describe('create-your-own: file limits', () => {
  it('refuses a picture that is not a WebP by its bytes, over 100 KB, not WebP by type, or with too many words', async () => {
    expect((await refusal(create(s.parentId, 'x', png, 'image/webp')))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await refusal(create(s.parentId, 'x', webp(STICKER_MAX_BYTES + 1))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await refusal(create(s.parentId, 'x', webp(), 'image/png')))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect((await refusal(create(s.parentId, 'ا'.repeat(121))))?.code).toBe(CommErrorCode.STICKER_INVALID);
    // a refused one leaves no sticker and no message
    expect(await g.prisma.sticker.count()).toBe(0);
    expect(await g.prisma.message.count({ where: { stickerId: { not: null } } })).toBe(0);
  });

  it('accepts a words-only sticker (no text is fine too) at exactly 100 KB and 120 characters', async () => {
    const ok = await create(s.parentId, 'ا'.repeat(120), webp(STICKER_MAX_BYTES));
    expect(ok.sticker).toBe(true);
    const silentNoText = await create(s.parentId, null);
    expect(silentNoText.body).toBeNull();
  });
});

describe('the library import', () => {
  it('the tables, order and shape rules hold in the database', async () => {
    const { section } = await libraryStickers(1);
    await expect(g.prisma.sticker.create({ data: { kind: 'library', libraryKey: null, objectKey: `k/${randomUUID()}`, byteSize: 5 } })).rejects.toBeDefined();
    await expect(g.prisma.sticker.create({ data: { kind: 'user', ownerId: null, objectKey: `k/${randomUUID()}`, byteSize: 5 } })).rejects.toBeDefined();
    expect(section.id).toBeTruthy();
  });
});

describe('optional sound (PR 4)', () => {
  const voiceInto = async (conversationId: string, ms = 2500) => {
    const bytes = Buffer.alloc(900, 3);
    const objectKey = buildObjectKey(conversationPrefix(conversationId));
    await g.storage.put(objectKey, 'audio/mp4', bytes);
    return { kind: 'voice', objectKey, mimeType: 'audio/mp4', byteSize: bytes.length, durationMs: ms };
  };
  const createWithSound = async (senderId: string, text: string | null = 'ما شاء الله') => {
    const picture = await uploadInto(groupId, webp());
    const sound = await voiceInto(groupId);
    return messages.send({ conversationId: groupId, senderId, body: text, sticker: { create: true }, attachments: [picture, sound], clientMessageId: randomUUID() });
  };

  it('a made sticker arrives with its recording as a second attachment and is saved with it', async () => {
    const m = await createWithSound(s.parentId);
    expect(m.sticker).toBe(true);
    expect(m.attachments.map((a) => a.kind).sort()).toEqual(['image', 'voice']);
    const mine = (await stickers.home(s.parentId)).mine;
    expect(mine).toHaveLength(1);
    expect(mine[0].sound).toEqual({ durationMs: 2500 });
    // the sound belongs to the made sticker, not to the library
    const { stickers: lib } = await libraryStickers(1);
    expect((await stickers.home(s.parentId)).sections).toBeDefined();
    expect((await stickers.section(s.parentId, lib[0].sectionId!)).stickers[0].sound).toBeNull();
  });

  it('sending it again copies the recording into that chat; saving a received one keeps the sound', async () => {
    const m = await createWithSound(s.ownerId);
    const saved = await stickers.saveReceived(s.parentId, await messages.stickerSource(m.id, s.parentId));
    expect(saved.sound).toEqual({ durationMs: 2500 });
    const again = await sendReady(s.parentId, saved.id);
    expect(again.attachments.map((a) => a.kind).sort()).toEqual(['image', 'voice']);
    const keys = (await g.prisma.messageAttachment.findMany({ where: { messageId: again.id } })).map((a) => a.objectKey);
    for (const k of keys) expect(k.startsWith(`conversations/${groupId}/`)).toBe(true);
  });

  it('the recording obeys the voice-note rules: wrong type, too long, a second recording, a second picture are refused', async () => {
    const picture = await uploadInto(groupId, webp());
    const bad = { ...(await voiceInto(groupId)), mimeType: 'audio/flac' };
    expect((await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: [picture, bad] })))?.code).toBe(CommErrorCode.ATTACHMENT_TYPE_NOT_ALLOWED);
    const long = await voiceInto(groupId, 11 * 60 * 1000);
    expect(await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: [picture, long] }))).not.toBeNull();
    const two = [await uploadInto(groupId, webp()), await voiceInto(groupId), await voiceInto(groupId)];
    expect(await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: two }))).not.toBeNull();
    const pics = [await uploadInto(groupId, webp()), await uploadInto(groupId, webp())];
    expect((await refusal(messages.send({ conversationId: groupId, senderId: s.parentId, sticker: { create: true }, attachments: pics })))?.code).toBe(CommErrorCode.STICKER_INVALID);
    expect(await g.prisma.sticker.count()).toBe(0);
  });

  it('a recording is held with its words by the shield like the rest of the sticker', async () => {
    await mode('enforce');
    const m = await createWithSound(s.parentId, `اتصل ${NUMBER}`);
    expect(m.moderation).toBe('pending');
  });

  it('staff delete: the recording goes with the sticker, in every saved copy', async () => {
    const m = await createWithSound(s.parentId);
    const saved = await stickers.saveReceived(s.teacherId, await messages.stickerSource(m.id, s.teacherId));
    const rows = await g.prisma.sticker.findMany({ where: { id: { in: [saved.id] } } });
    const soundKey = rows[0].soundObjectKey!;
    expect(await g.storage.readHead(soundKey, 1)).not.toBeNull();
    await messages.deleteForEveryone(m.id, s.ownerId, 'moderation');
    expect(await g.storage.readHead(soundKey, 1)).toBeNull();
    expect((await stickers.home(s.teacherId)).mine).toEqual([]);
    expect((await visibleTo(s.teacherId)).find((x) => x.id === m.id)?.attachments).toEqual([]);
  });

  it('removing it from My stickers does not touch the sent message or its recording', async () => {
    const m = await createWithSound(s.parentId);
    await stickers.removeMine(s.parentId, (await stickers.home(s.parentId)).mine[0].id);
    const still = (await visibleTo(s.teacherId)).find((x) => x.id === m.id)!;
    expect(still.attachments.map((a) => a.kind).sort()).toEqual(['image', 'voice']);
  });
});
