/**
 * PD-95: message drafts kept on the server.
 *
 * What these tests pin, above all: WHO CAN SEE A DRAFT. A teacher or a parent sees only their own and never a staff draft
 * (list, action, media link or realtime audience); staff drafts are shared among staff who already may open the chat, except
 * the super admin's (alone) and drafts in a private chat between staff (the writer alone). Then: nothing is lost on a
 * stale save, send happens once as the person who pressed it, and unsent media is queued for removal.
 */
import { randomUUID } from 'node:crypto';
import { CommErrorCode } from '@platform/errors';
import { LocalFsBlobStore } from '@communication/attachments/blob-store';
import { MessageDraftService } from '../../src/communication/drafts/message-draft.service';
import { Scenario, activateBackup, buildGraph, seed, seedSuperAdmin, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
const published: Array<{ to: string[]; event: string; payload: unknown }> = [];
const realtime = { toUsers: async (to: string[], event: string, payload: unknown) => void published.push({ to, event, payload }) };
const drafts = new MessageDraftService(g.prisma, g.conversations, g.messages, g.attachments, g.storage, realtime as never);
let s: Scenario;
let groupId: string;
let superId: string;
let backupId: string;

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  published.length = 0;
  await truncate(g.prisma);
  await g.prisma.draftMediaCleanup.deleteMany();
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
  superId = await seedSuperAdmin(g.prisma);
  backupId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'backup_k', 'coverage', true)`, backupId);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'supervisor')`,
    backupId,
    s.departmentId,
  );
  await activateBackup(g.prisma, s.ownerId, backupId);
});

/** The realtime poke is sent a moment after the write, off the request: wait for it. */
const settled = async (min = 1) => {
  for (let i = 0; i < 100 && published.length < min; i += 1) await new Promise((r) => setTimeout(r, 50));
  // Pokes of one write can land at different moments: wait until nothing new arrives for a while,
  // so a late poke of an earlier write never leaks into the next assertion.
  let seen = -1;
  while (seen !== published.length) {
    seen = published.length;
    await new Promise((r) => setTimeout(r, 300));
  }
};
/** The pokes of one draft: wait until a poke of that draft has arrived (a quick save and removal can coalesce into one) (matched by draft id, not by timing). */
const pokesOf = async (draftId: string, n = 1) => {
  const of = () => published.filter((x) => (x.payload as { draftId?: string }).draftId === draftId);
  for (let i = 0; i < 200 && of().length < n; i += 1) await new Promise((r) => setTimeout(r, 50));
  expect(of().length).toBeGreaterThanOrEqual(n);
  return of();
};
const code = (c: CommErrorCode) => expect.objectContaining({ code: c });
const idsFor = async (who: string, conversationId = groupId) => (await drafts.list(who, conversationId)).items.map((i) => i.id);
const write = (who: string, text: string, conversationId = groupId, extra: Record<string, unknown> = {}) =>
  drafts.saveOwn(who, conversationId, { text, ...extra }).then((r) => r.draft);

describe('who sees whose draft (the server decides)', () => {
  it('a parent\'s draft is the parent\'s alone: no teacher, no staff, not even the super admin', async () => {
    const d = await write(s.parentId, 'I will be late');
    expect(await idsFor(s.parentId)).toEqual([d.id]);
    for (const other of [s.teacherId, s.ownerId, s.managerId, superId, backupId, s.otherParentId]) {
      expect(await idsFor(other)).toEqual([]);
    }
  });

  it('a teacher\'s draft is the teacher\'s alone', async () => {
    const d = await write(s.teacherId, 'homework is on page 4');
    expect(await idsFor(s.teacherId)).toEqual([d.id]);
    for (const other of [s.parentId, s.ownerId, s.managerId, superId, backupId]) expect(await idsFor(other)).toEqual([]);
  });

  it('a supervisor\'s draft is shared with the backup supervisor, the manager and the super admin, never with the teacher or the parent', async () => {
    const d = await write(s.ownerId, 'remind them about the report');
    for (const colleague of [s.ownerId, backupId, s.managerId, superId]) expect(await idsFor(colleague)).toEqual([d.id]);
    expect(await idsFor(s.teacherId)).toEqual([]);
    expect(await idsFor(s.parentId)).toEqual([]);
    // Staff with no right to open this chat see nothing (access is never widened).
    expect(await idsFor(s.otherAdminId)).toEqual([]);
    // And the reverse: a draft by the backup or the manager reaches the primary.
    const b = await write(backupId, 'I called them');
    const m = await write(s.managerId, 'please follow up');
    expect((await idsFor(s.ownerId)).sort()).toEqual([d.id, b.id, m.id].sort());
    expect(await idsFor(s.teacherId)).toEqual([]);
    expect(await idsFor(s.parentId)).toEqual([]);
  });

  it('the chat list view (no conversation given) follows the same rules', async () => {
    const d = await write(s.ownerId, 'for the manager');
    await write(s.parentId, 'private to the parent');
    expect((await drafts.list(s.managerId)).items.map((i) => i.id)).toEqual([d.id]);
    expect((await drafts.list(s.teacherId)).items).toEqual([]);
    const forParent = (await drafts.list(s.parentId)).items;
    expect(forParent.map((i) => i.text)).toEqual(['private to the parent']);
  });

  it('the super admin\'s own draft is the super admin\'s alone', async () => {
    const d = await write(superId, 'note to self');
    expect(await idsFor(superId)).toEqual([d.id]);
    for (const other of [s.ownerId, s.managerId, backupId, s.teacherId, s.parentId]) expect(await idsFor(other)).toEqual([]);
  });

  it('a draft in a private chat between staff is the writer\'s alone, even for the super admin', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.managerId);
    const d = await write(s.ownerId, 'surprise for the manager', direct.id);
    expect(await idsFor(s.ownerId, direct.id)).toEqual([d.id]);
    expect(await idsFor(s.managerId, direct.id)).toEqual([]);
    expect(await idsFor(superId, direct.id)).toEqual([]);
    expect(await drafts.audienceOf({ conversationId: direct.id, ownerId: s.ownerId, ownerKind: 'staff' })).toEqual([s.ownerId]);
  });

  it('a person cannot read a draft in a chat they cannot open', async () => {
    await write(s.ownerId, 'x');
    await expect(drafts.list(s.unrelatedTeacherId, groupId)).resolves.toEqual({ items: [] });
    await expect(drafts.saveOwn(s.unrelatedTeacherId, groupId, { text: 'hi' })).rejects.toEqual(code(CommErrorCode.CONVERSATION_NOT_FOUND));
  });

  it('a teacher or a parent cannot act on a staff draft: read, edit, delete, send all read as "no such draft"', async () => {
    const d = await write(s.ownerId, 'staff only');
    for (const who of [s.teacherId, s.parentId, s.unrelatedTeacherId]) {
      await expect(drafts.saveItem(who, d.id, { text: 'mine' })).rejects.toEqual(code(CommErrorCode.DRAFT_NOT_FOUND));
      await expect(drafts.remove(who, d.id, d.rev)).rejects.toEqual(code(CommErrorCode.DRAFT_NOT_FOUND));
      await expect(drafts.send(who, d.id, d.rev)).rejects.toEqual(code(CommErrorCode.DRAFT_NOT_FOUND));
    }
    expect(await g.prisma.message.count({ where: { conversationId: groupId, type: 'text' } })).toBe(0);
  });

  it('realtime pokes go only to the writer and to staff who may see the draft: never the teacher or the parent', async () => {
    const d = await write(s.ownerId, 'poke test');
    await drafts.remove(s.ownerId, d.id, d.rev);
    await settled();
    const audience = new Set((await pokesOf(d.id)).flatMap((p) => p.to));
    expect(audience.has(s.teacherId)).toBe(false);
    expect(audience.has(s.parentId)).toBe(false);
    expect(audience.has(s.otherParentId)).toBe(false);
    expect(audience.has(s.ownerId)).toBe(true);
    expect(audience.has(s.managerId)).toBe(true);
    expect(JSON.stringify(published)).not.toContain('poke test');
    // A parent's own draft pokes the parent alone.
    const p = await write(s.parentId, 'parent draft');
    await drafts.remove(s.parentId, p.id, p.rev);
    await settled();
    expect(new Set((await pokesOf(p.id)).flatMap((x) => x.to))).toEqual(new Set([s.parentId]));
  });
});

describe('nothing is lost', () => {
  it('a save from an older copy is merged with the newer text; both survive', async () => {
    const first = await write(s.ownerId, 'line from the laptop');
    const edited = await drafts.saveItem(s.managerId, first.id, { text: 'line from the laptop, edited by the manager', baseRev: first.rev });
    expect(edited.merged).toBe(false);
    // The phone still has rev 1 and saves its own different text.
    const stale = await drafts.saveOwn(s.ownerId, groupId, { text: 'a different thought', baseRev: first.rev });
    expect(stale.merged).toBe(true);
    expect(stale.draft.text).toContain('line from the laptop, edited by the manager');
    expect(stale.draft.text).toContain('a different thought');
    expect(stale.draft.rev).toBeGreaterThan(edited.draft.rev);
  });

  it('an old empty or shorter copy never wipes newer text', async () => {
    const d = await write(s.ownerId, 'a long careful text');
    const newer = await drafts.saveOwn(s.ownerId, groupId, { text: 'a long careful text, and more', baseRev: d.rev });
    await expect(drafts.remove(s.ownerId, d.id, d.rev)).rejects.toEqual(code(CommErrorCode.DRAFT_STALE));
    const stale = await drafts.saveOwn(s.ownerId, groupId, { text: 'a long careful text', baseRev: d.rev });
    expect(stale.draft.text).toBe('a long careful text, and more');
    expect(stale.draft.rev).toBe(newer.draft.rev);
  });

  it('a draft lives on: no time limit, and a second device sees it as the same one', async () => {
    const d = await write(s.ownerId, 'still here');
    await g.prisma.$transaction([
      g.prisma.$executeRawUnsafe(`set local session_replication_role = replica`),
      g.prisma.$executeRawUnsafe(`update chat.message_draft set created_at = now() - interval '400 days', updated_at = now() - interval '400 days'`),
    ]);
    expect((await drafts.list(s.ownerId)).items.map((i) => i.id)).toEqual([d.id]);
    const again = await drafts.saveOwn(s.ownerId, groupId, { text: 'still here' });
    expect(again.draft.id).toBe(d.id);
  });

  it('a draft keeps the message being replied to, and an internal note stays internal for a colleague who sends it', async () => {
    const m = await g.messages.send({ conversationId: groupId, senderId: s.parentId, type: 'text', body: 'question?', clientMessageId: 'q1' });
    const d = await write(s.ownerId, 'the answer', groupId, { replyToMessageId: m.id, visibility: 'internal' });
    expect(d).toMatchObject({ replyToMessageId: m.id, visibility: 'internal' });
    await drafts.send(s.managerId, d.id, d.rev);
    const sent = await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId, body: 'the answer' } });
    expect(sent).toMatchObject({ replyToMessageId: m.id, visibility: 'internal', authorId: s.managerId });
  });
});

describe('sending', () => {
  it('a colleague sends it as themselves, once, even if two press together; the draft is gone for everyone', async () => {
    const d = await write(s.ownerId, 'please confirm tomorrow');
    const results = await Promise.allSettled([drafts.send(s.managerId, d.id, d.rev), drafts.send(backupId, d.id, d.rev)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const sent = await g.prisma.message.findMany({ where: { conversationId: groupId, body: 'please confirm tomorrow' } });
    expect(sent).toHaveLength(1);
    expect([s.managerId, backupId]).toContain(sent[0].authorId);
    expect(sent[0].authorId).not.toBe(s.ownerId);
    for (const who of [s.ownerId, s.managerId, backupId, superId]) expect(await idsFor(who)).toEqual([]);
    expect(await g.prisma.draftMediaCleanup.count()).toBe(0);
  });

  it('send is refused from a stale copy and sends nothing', async () => {
    const d = await write(s.teacherId, 'a note');
    await expect(drafts.send(s.teacherId, d.id, d.rev + 5)).rejects.toEqual(code(CommErrorCode.DRAFT_STALE));
    expect(await g.prisma.message.count({ where: { conversationId: groupId, type: 'text' } })).toBe(0);
    expect(await idsFor(s.teacherId)).toEqual([d.id]);
  });

  it('a refused send leaves the draft in place and usable', async () => {
    const d = await write(s.parentId, 'hello');
    await g.prisma.conversation.update({ where: { id: groupId }, data: { archivedAt: new Date() } });
    await expect(drafts.send(s.parentId, d.id, d.rev)).rejects.toBeDefined();
    expect(await idsFor(s.parentId)).toEqual([d.id]);
    await g.prisma.conversation.update({ where: { id: groupId }, data: { archivedAt: null } });
    await drafts.send(s.parentId, d.id, d.rev);
    expect(await idsFor(s.parentId)).toEqual([]);
  });

  it('a draft is never sent by itself', async () => {
    await write(s.parentId, 'unsent');
    await write(s.ownerId, 'unsent too');
    expect(await g.prisma.message.count({ where: { conversationId: groupId, type: 'text' } })).toBe(0);
  });
});

describe('edit and delete by a colleague', () => {
  it('a colleague edits the same draft and the writer sees the new version; deleting needs the version seen', async () => {
    const d = await write(s.ownerId, 'first');
    const e = await drafts.saveItem(backupId, d.id, { text: 'first, improved', baseRev: d.rev });
    expect(e.draft.id).toBe(d.id);
    expect((await drafts.list(s.ownerId, groupId)).items[0]).toMatchObject({ text: 'first, improved', mine: true, ownerName: 'admin_a' });
    expect((await drafts.list(backupId, groupId)).items[0]).toMatchObject({ mine: false, ownerName: 'admin_a' });
    await expect(drafts.remove(s.managerId, d.id, d.rev)).rejects.toEqual(code(CommErrorCode.DRAFT_STALE));
    await drafts.remove(s.managerId, d.id, e.draft.rev);
    for (const who of [s.ownerId, s.managerId, backupId, superId]) expect(await idsFor(who)).toEqual([]);
  });
});

describe('media', () => {
  async function upload(who: string, conversationId = groupId) {
    const auth = await g.attachments.authorizeUpload({ conversationId, actorId: who, kind: 'image', mimeType: 'image/png', byteSize: 1024 });
    await new LocalFsBlobStore().put(auth.objectKey, 'image/png', Buffer.alloc(1024, 7));
    return { kind: 'image', objectKey: auth.objectKey, mimeType: 'image/png', byteSize: 1024, originalName: 'p.png' };
  }

  it('a draft holds a photo; its link opens only for people who may see the draft, and never shows the object key', async () => {
    const att = await upload(s.ownerId);
    const d = await write(s.ownerId, '', groupId, { attachments: [att] });
    expect(d.attachments).toHaveLength(1);
    expect(JSON.stringify(d)).not.toContain(att.objectKey);
    const ref = `${d.id}.${d.attachments[0].id}`;
    await expect(drafts.authorizeMediaRead(ref, s.managerId, 'o')).resolves.toEqual({ objectKey: att.objectKey });
    for (const who of [s.teacherId, s.parentId, s.otherAdminId]) {
      await expect(drafts.authorizeMediaRead(ref, who, 'o')).rejects.toEqual(code(CommErrorCode.DRAFT_NOT_FOUND));
    }
  });

  it('a draft refuses media that belongs to another chat or was never uploaded', async () => {
    const other = await g.conversations.ensureStudentGroup(s.secondLearnerId, s.ownerId);
    const foreign = await upload(s.ownerId, other.id);
    await expect(write(s.ownerId, 'x', groupId, { attachments: [foreign] })).rejects.toBeDefined();
    const ghost = { kind: 'image', objectKey: `conversations/${groupId}/${randomUUID()}`, mimeType: 'image/png', byteSize: 1024 };
    await expect(write(s.ownerId, 'x', groupId, { attachments: [ghost] })).rejects.toBeDefined();
  });

  it('deleting the draft queues its unsent media for removal; the sweep removes the object', async () => {
    const att = await upload(s.ownerId);
    const d = await write(s.ownerId, 'caption', groupId, { attachments: [att] });
    await drafts.remove(s.ownerId, d.id, d.rev);
    expect(await g.prisma.draftMediaCleanup.findMany()).toEqual([expect.objectContaining({ objectKey: att.objectKey })]);
    expect(await drafts.sweepMedia()).toBe(1);
    expect(await g.prisma.draftMediaCleanup.count()).toBe(0);
    expect(await g.storage.readHead(att.objectKey, 1)).toBeNull();
  });

  it('the same attachment named twice in one save is stored once, and the draft can still be sent', async () => {
    const a = await upload(s.ownerId);
    const first = await write(s.ownerId, '', groupId, { attachments: [a] });
    const id = first.attachments[0].id;
    // A client that lists a kept attachment twice, or a fresh upload together with its kept id.
    const again = await drafts.saveOwn(s.ownerId, groupId, { text: '', baseRev: first.rev, attachments: [{ id }, { id }, a] });
    expect(again.draft.attachments).toHaveLength(1);
    const sent = await drafts.send(s.managerId, again.draft.id, again.draft.rev);
    expect(sent.ok).toBe(true);
    const msg = await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId, type: 'image' }, include: { attachments: true } });
    expect(msg.attachments.map((x) => x.objectKey)).toEqual([a.objectKey]);
  });

  it('dropping a photo from a draft queues it too; sending keeps the media for the message', async () => {
    const a = await upload(s.ownerId);
    const b = await upload(s.ownerId);
    const d = await write(s.ownerId, 'two', groupId, { attachments: [a, b] });
    const kept = await drafts.saveOwn(s.ownerId, groupId, { text: 'two', baseRev: d.rev, attachments: [{ id: d.attachments[0].id }] });
    expect(kept.draft.attachments).toHaveLength(1);
    expect((await g.prisma.draftMediaCleanup.findMany()).map((r) => r.objectKey)).toEqual([b.objectKey]);
    await drafts.send(s.managerId, d.id, kept.draft.rev);
    expect(await g.prisma.draftMediaCleanup.count()).toBe(1); // only the dropped one
    const msg = await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId, type: 'image' }, include: { attachments: true } });
    expect(msg.attachments.map((x) => x.objectKey)).toEqual([a.objectKey]);
  });

  it('removing the chat queues the media of every draft in it', async () => {
    const att = await upload(s.ownerId);
    await write(s.ownerId, '', groupId, { attachments: [att] });
    await g.prisma.$executeRawUnsafe(`delete from chat.message_draft where conversation_id = $1::uuid`, groupId);
    expect((await g.prisma.draftMediaCleanup.findMany()).map((r) => r.objectKey)).toEqual([att.objectKey]);
  });
});
