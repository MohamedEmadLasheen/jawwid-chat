/**
 * Ready stickers by the account that SENDS: staff the whole library, a teacher all but the "not for the teacher" ones,
 * a parent or student only the family list. Enforced on the server for the sections, the home, favourites, most used,
 * sending, saving and reading the bytes. Sent stickers stay visible to everyone; stickers a person makes or saves stay open.
 * Synthetic people only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CommError, CommErrorCode } from '@platform/errors';
import { buildObjectKey, conversationPrefix } from '@communication/attachments/object-key';
import { MessageService } from '@communication/messages/message.service';
import { StickerService } from '@communication/stickers/sticker.service';
import { ShieldService } from '../../src/contact-shield/shield.service';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const originalRoot = process.env.STORAGE_LOCAL_ROOT;
const root = mkdtempSync(join(tmpdir(), 'jawwid-stkrole-'));
process.env.STORAGE_LOCAL_ROOT = root;
const g = buildGraph();
const shield = new ShieldService(g.prisma, g.outbox, g.audit, g.identity, { get: () => g.pipeline } as never);
const stickers = new StickerService(g.prisma, g.storage);
const messages = new MessageService(
  g.prisma, g.authz, g.conversations, g.outbox, g.config, g.attachments, g.audit, g.identity, undefined, g.contentFilter, shield, stickers,
);
const webp = (size = 600) => Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(Math.max(0, size - 16), 7)]);

let s: Scenario;
let groupId: string;
const refusal = async (p: Promise<unknown>) => {
  try { await p; return null; } catch (e) { if (e instanceof CommError) return e; throw e; }
};
const reset = async () => g.prisma.$executeRaw`truncate chat.sticker_usage, chat.sticker_favourite, chat.sticker, chat.sticker_section, chat.sticker_shape cascade`;

/** Section A: for everyone (1, 2, 3). Section B: 115 (teacher yes, family no) and 126 (staff only) and 126-a. Section C: only ones a teacher and a family may not use. Section D: a brand-new sticker. */
const seedLibrary = async () => {
  const mk = async (name: string, order: number) => g.prisma.stickerSection.create({ data: { slug: `s-${randomUUID()}`, nameAr: name, sortOrder: order } });
  const [a, b, c, d] = [await mk('عام', 1), await mk('واجب', 2), await mk('دفع', 3), await mk('جديد', 4)];
  const rows: Record<string, { id: string }> = {};
  const add = async (key: string, section: { id: string }, order: number) => {
    const objectKey = `stickers/library/${randomUUID()}`;
    await g.storage.put(objectKey, 'image/webp', webp());
    rows[key] = await g.prisma.sticker.create({
      data: { kind: 'library', libraryKey: key, sectionId: section.id, sortOrder: order, text: `t-${key}`, version: 'both', objectKey, byteSize: 600, width: 512, height: 512 },
    });
  };
  await add('1', a, 1); await add('2', a, 2); await add('3', a, 3);
  await add('115', b, 1); await add('126', b, 2); await add('126-a', b, 3); await add('1-a', a, 4);
  await add('127', c, 1); await add('128', c, 2);
  await add('brand-new', d, 1);
  return { sections: { a, b, c, d }, rows };
};
const sendReady = (senderId: string, id: string) => messages.send({ conversationId: groupId, senderId, sticker: { id }, clientMessageId: randomUUID() });
const create = (senderId: string, text: string) => {
  const objectKey = buildObjectKey(conversationPrefix(groupId));
  return g.storage.put(objectKey, 'image/webp', webp()).then(() =>
    messages.send({
      conversationId: groupId, senderId, body: text, sticker: { create: true }, clientMessageId: randomUUID(),
      attachments: [{ kind: 'image', objectKey, mimeType: 'image/webp', byteSize: 600, width: 512, height: 512 }],
    }),
  );
};
const keysOf = async (actorId: string, sectionId: string) => {
  const ids = (await stickers.section(actorId, sectionId)).stickers.map((x) => x.id);
  const rows = await g.prisma.sticker.findMany({ where: { id: { in: ids } }, select: { id: true, libraryKey: true } });
  return ids.map((id) => rows.find((r) => r.id === id)!.libraryKey);
};

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await truncate(g.prisma);
  await reset();
  await g.prisma.$disconnect();
  rmSync(root, { recursive: true, force: true });
  if (originalRoot === undefined) delete process.env.STORAGE_LOCAL_ROOT; else process.env.STORAGE_LOCAL_ROOT = originalRoot;
});
beforeEach(async () => {
  await truncate(g.prisma);
  await reset();
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
  await g.prisma.$executeRaw`update chat.config set value = '{"all": true}'::jsonb where key = 'feature.stickers'`;
});

describe('what each account sees', () => {
  it('staff (the supervisor) sees every section and every sticker', async () => {
    const lib = await seedLibrary();
    const home = await stickers.home(s.ownerId);
    expect(home.sections.map((x) => [x.id, x.count])).toEqual([[lib.sections.a.id, 4], [lib.sections.b.id, 3], [lib.sections.c.id, 2], [lib.sections.d.id, 1]]);
    expect(await keysOf(s.ownerId, lib.sections.c.id)).toEqual(['127', '128']);
    expect(await keysOf(s.ownerId, lib.sections.d.id)).toEqual(['brand-new']);
  });

  it('a teacher sees all but the not-for-teacher ones; a section with none left disappears; a new sticker is hidden', async () => {
    const lib = await seedLibrary();
    const home = await stickers.home(s.teacherId);
    expect(home.sections.map((x) => [x.id, x.count])).toEqual([[lib.sections.a.id, 4], [lib.sections.b.id, 1]]); // 115 only; C and D hidden
    expect(await keysOf(s.teacherId, lib.sections.b.id)).toEqual(['115']);
    expect((await refusal(stickers.section(s.teacherId, lib.sections.c.id)))?.status).toBe(404);
    expect((await refusal(stickers.section(s.teacherId, lib.sections.d.id)))?.status).toBe(404);
  });

  it('a parent (and so a student, the same kind of login) sees only the family list', async () => {
    const lib = await seedLibrary();
    const home = await stickers.home(s.parentId);
    expect(home.sections.map((x) => [x.id, x.count])).toEqual([[lib.sections.a.id, 4]]);
    expect(await keysOf(s.parentId, lib.sections.a.id)).toEqual(['1', '2', '3', '1-a']);
    for (const sec of [lib.sections.b, lib.sections.c, lib.sections.d]) expect((await refusal(stickers.section(s.parentId, sec.id)))?.status).toBe(404);
  });

  it('favourites and most used hide what the account may not use any more, and keep the rest', async () => {
    const lib = await seedLibrary();
    // A parent somehow holding a favourite and a use of a sticker outside the family list (e.g. from before this rule).
    for (const k of ['1', '126']) {
      await g.prisma.stickerFavourite.create({ data: { actorId: s.parentId, stickerId: lib.rows[k]!.id } });
      await g.prisma.stickerUsage.create({ data: { actorId: s.parentId, stickerId: lib.rows[k]!.id, useCount: 3 } });
    }
    const home = await stickers.home(s.parentId);
    expect(home.favourites.map((x) => x.id)).toEqual([lib.rows['1']!.id]);
    expect(home.mostUsed.map((x) => x.id)).toEqual([lib.rows['1']!.id]);
    // The same two rows for staff: nothing is hidden.
    for (const k of ['1', '126']) await g.prisma.stickerFavourite.create({ data: { actorId: s.ownerId, stickerId: lib.rows[k]!.id } });
    expect((await stickers.home(s.ownerId)).favourites).toHaveLength(2);
  });
});

describe('sending and favouriting', () => {
  it('a refused send leaves nothing behind and says "not found"', async () => {
    const lib = await seedLibrary();
    const before = await g.prisma.message.count({ where: { conversationId: groupId } });
    expect((await refusal(sendReady(s.parentId, lib.rows['126']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.parentId, lib.rows['115']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.parentId, lib.rows['brand-new']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.teacherId, lib.rows['126']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.teacherId, lib.rows['126-a']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect((await refusal(sendReady(s.teacherId, lib.rows['brand-new']!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    expect(await g.prisma.message.count({ where: { conversationId: groupId } })).toBe(before);
    expect(await g.prisma.stickerUsage.count()).toBe(0);
  });

  it('allowed sends go through: family 1 and 1-a, teacher 115, staff everything', async () => {
    const lib = await seedLibrary();
    await expect(sendReady(s.parentId, lib.rows['1']!.id)).resolves.toBeDefined();
    await expect(sendReady(s.parentId, lib.rows['1-a']!.id)).resolves.toBeDefined();
    await expect(sendReady(s.teacherId, lib.rows['115']!.id)).resolves.toBeDefined();
    await expect(sendReady(s.ownerId, lib.rows['126']!.id)).resolves.toBeDefined();
    await expect(sendReady(s.ownerId, lib.rows['brand-new']!.id)).resolves.toBeDefined();
  });

  it('a library sticker outside the list cannot be favourited', async () => {
    const lib = await seedLibrary();
    expect((await refusal(stickers.favourite(s.parentId, lib.rows['126']!.id, true)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
    await stickers.favourite(s.parentId, lib.rows['1']!.id, true);
    await stickers.favourite(s.teacherId, lib.rows['115']!.id, true);
    expect((await stickers.home(s.teacherId)).favourites).toHaveLength(1);
  });

  it('the bytes of a ready sticker follow the same list', async () => {
    const lib = await seedLibrary();
    await expect(stickers.authorizeRead(lib.rows['1']!.id, s.parentId, 'o')).resolves.toBeDefined();
    expect((await refusal(stickers.authorizeRead(lib.rows['126']!.id, s.parentId, 'o')))?.status).toBe(404);
    expect((await refusal(stickers.authorizeRead(lib.rows['126']!.id, s.teacherId, 'o')))?.status).toBe(404);
    await expect(stickers.authorizeRead(lib.rows['126']!.id, s.ownerId, 'o')).resolves.toBeDefined();
  });
});

describe('money stickers are for staff only (owner, 2026-12-26)', () => {
  it('"تم الدفع" (221) and "أرسلت صورة التحويل" (222): a parent never sees, favourites, uses, sends or downloads them; staff do; the rest of the section stays', async () => {
    const sec = await g.prisma.stickerSection.create({ data: { slug: `s-${randomUUID()}`, nameAr: 'ردود ولي الأمر', sortOrder: 1 } });
    const rows: Record<string, { id: string }> = {};
    for (const [i, key] of ['1', '221', '222'].entries()) {
      const objectKey = `stickers/library/${randomUUID()}`;
      await g.storage.put(objectKey, 'image/webp', webp());
      rows[key] = await g.prisma.sticker.create({
        data: { kind: 'library', libraryKey: key, sectionId: sec.id, sortOrder: i, text: `t-${key}`, version: 'both', objectKey, byteSize: 600, width: 512, height: 512 },
      });
    }
    // A parent who had them as a favourite and as most used from before the rule.
    for (const k of ['1', '221', '222']) {
      await g.prisma.stickerFavourite.create({ data: { actorId: s.parentId, stickerId: rows[k]!.id } });
      await g.prisma.stickerUsage.create({ data: { actorId: s.parentId, stickerId: rows[k]!.id, useCount: 2 } });
    }
    const home = await stickers.home(s.parentId);
    expect(home.sections.map((x) => [x.id, x.count])).toEqual([[sec.id, 1]]);
    expect(await keysOf(s.parentId, sec.id)).toEqual(['1']);
    expect(home.favourites.map((x) => x.id)).toEqual([rows['1']!.id]);
    expect(home.mostUsed.map((x) => x.id)).toEqual([rows['1']!.id]);
    for (const k of ['221', '222']) {
      expect((await refusal(sendReady(s.parentId, rows[k]!.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
      expect((await refusal(stickers.favourite(s.parentId, rows[k]!.id, true)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
      expect((await refusal(stickers.authorizeRead(rows[k]!.id, s.parentId, 'o')))?.status).toBe(404);
      expect((await refusal(stickers.authorizeRead(rows[k]!.id, s.teacherId, 'o')))?.status).toBe(404);
      await expect(sendReady(s.ownerId, rows[k]!.id)).resolves.toBeDefined();
    }
    expect(await keysOf(s.ownerId, sec.id)).toEqual(['1', '221', '222']);
  });
});

describe('a payment sticker received from management (owner, 2026-12-26)', () => {
  const addMoney = async () => {
    const sec = await g.prisma.stickerSection.create({ data: { slug: `s-${randomUUID()}`, nameAr: 'تذكير الدفع', sortOrder: 1 } });
    const row = async (key: string, order: number) => {
      const objectKey = `stickers/library/${randomUUID()}`;
      await g.storage.put(objectKey, 'image/webp', webp());
      return g.prisma.sticker.create({
        data: { kind: 'library', libraryKey: key, sectionId: sec.id, sortOrder: order, text: `t-${key}`, version: 'both', objectKey, byteSize: 600, width: 512, height: 512 },
      });
    };
    return { reminder: await row('149', 1), paid: await row('221', 2), reminderAnimated: await row('149-a', 3) };
  };

  it('a teacher or parent still SEES it in the chat, but cannot save it, so it never reaches favourites, most used or sending', async () => {
    const m = await addMoney();
    for (const sticker of [m.reminder, m.paid, m.reminderAnimated]) {
      const sent = await sendReady(s.ownerId, sticker.id);
      for (const viewer of [s.parentId, s.teacherId]) {
        const seen = (await messages.list({ conversationId: groupId, actorId: viewer })).messages.find((x) => x.id === sent.id)!;
        expect(seen.sticker).toBe(true);
        expect(seen.attachments[0]?.url).toBeTruthy();
        expect((await refusal(stickers.saveReceived(viewer, await messages.stickerSource(sent.id, viewer))))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
        expect((await stickers.home(viewer)).mine).toHaveLength(0);
      }
      // Management may keep it.
      const kept = await stickers.saveReceived(s.ownerId, await messages.stickerSource(sent.id, s.ownerId));
      expect(kept.kind).toBe('user');
    }
  });

  it('a copy saved BEFORE this rule is hidden from a teacher or parent, cannot be favourited or sent or read; management still has theirs', async () => {
    const m = await addMoney();
    for (const who of [s.parentId, s.teacherId]) {
      const copy = await g.prisma.sticker.create({
        data: { kind: 'user', ownerId: who, rootId: m.reminder.id, text: 'old copy', objectKey: `stickers/user/${who}/${randomUUID()}`, byteSize: 600, width: 512, height: 512 },
      });
      await g.prisma.stickerFavourite.create({ data: { actorId: who, stickerId: copy.id } });
      await g.prisma.stickerUsage.create({ data: { actorId: who, stickerId: copy.id, useCount: 4 } });
      const home = await stickers.home(who);
      expect([home.mine.length, home.favourites.length, home.mostUsed.length]).toEqual([0, 0, 0]);
      expect((await refusal(sendReady(who, copy.id)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
      expect((await refusal(stickers.favourite(who, copy.id, true)))?.code).toBe(CommErrorCode.STICKER_NOT_FOUND);
      expect((await refusal(stickers.authorizeRead(copy.id, who, 'o')))?.status).toBe(404);
    }
    const staffKey = `stickers/user/${s.ownerId}/${randomUUID()}`;
    await g.storage.put(staffKey, 'image/webp', webp());
    const mine = await g.prisma.sticker.create({
      data: { kind: 'user', ownerId: s.ownerId, rootId: m.reminder.id, text: 'staff copy', objectKey: staffKey, byteSize: 600, width: 512, height: 512 },
    });
    expect((await stickers.home(s.ownerId)).mine.map((x) => x.id)).toEqual([mine.id]);
    await expect(sendReady(s.ownerId, mine.id)).resolves.toBeDefined();
  });

  it('a made sticker of the same words is not a money sticker: it stays open', async () => {
    await addMoney();
    await create(s.parentId, 'تم الدفع');
    expect((await stickers.home(s.parentId)).mine).toHaveLength(1);
  });
});

describe('what stays open', () => {
  it('a sticker already sent stays visible to everyone in the chat, whoever sent it', async () => {
    const lib = await seedLibrary();
    const sent = await sendReady(s.ownerId, lib.rows['126']!.id); // staff only
    for (const viewer of [s.parentId, s.teacherId, s.ownerId]) {
      const seen = (await messages.list({ conversationId: groupId, actorId: viewer })).messages.find((m) => m.id === sent.id)!;
      expect(seen.sticker).toBe(true);
      expect(seen.attachments[0]?.url).toBeTruthy();
    }
  });

  it('creating your own sticker works for a parent and a teacher, and sending it again from My stickers too', async () => {
    await seedLibrary();
    for (const who of [s.parentId, s.teacherId]) {
      await create(who, 'خاص بي');
      const mine = (await stickers.home(who)).mine;
      expect(mine).toHaveLength(1);
      await expect(sendReady(who, mine[0]!.id)).resolves.toBeDefined();
    }
  });

  it('TODAY: a parent who saves a received staff-only library sticker gets their own copy in My stickers and can send it', async () => {
    const lib = await seedLibrary();
    const sent = await sendReady(s.ownerId, lib.rows['126']!.id);
    const saved = await stickers.saveReceived(s.parentId, await messages.stickerSource(sent.id, s.parentId));
    expect(saved.kind).toBe('user');
    expect((await stickers.home(s.parentId)).mine.map((x) => x.id)).toEqual([saved.id]);
    expect((await stickers.home(s.parentId)).sections.map((x) => x.id)).not.toContain(lib.sections.b.id); // the library list itself did not grow
    await expect(sendReady(s.parentId, saved.id)).resolves.toBeDefined();
  });
});
