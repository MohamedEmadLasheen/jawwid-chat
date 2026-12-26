/**
 * PD-91 "Mark as unread" (WhatsApp), on the real database.
 *
 *   - Every account that can read a chat can mark it: the primary supervisor, her standing backup, a manager, the super admin,
 *     a teacher and a parent (a person who cannot read the chat cannot -- and it writes nothing for them).
 *   - It is personal: only the marker's own row changes, and only the marker's devices are told.
 *   - It touches no receipt (the sender's ticks never move) and sends no push / notification.
 *   - Opening the chat (read), or answering in it, clears it; the explicit "mark as read" reads the chat to its end.
 *   - The primary and her standing backup are two readers: one's opening never clears the other's unread.
 */
import { CommEvent } from '@communication/contracts/events';
import { buildGraph, seed, seedSuperAdmin, activateBackup, supervise, truncate, Scenario } from './harness';
import { randomUUID } from 'node:crypto';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
let groupId: string;
let superId: string;
let backupId: string;
const ORG = '00000000-0000-0000-0000-000000000001';

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  superId = await seedSuperAdmin(g.prisma);
  backupId = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${backupId}'::uuid, '${ORG}'::uuid, 'Standing Backup', 'admin')`);
  await supervise(g.prisma, backupId, []);
  await activateBackup(g.prisma, s.ownerId, backupId);
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
});

const markedOf = async (who: string, chat = groupId) => !!(await g.conversations.viewerStates([chat], who)).get(chat)?.markedUnreadAt;
const unread = async (who: string, chat = groupId) => (await g.messages.unreadCountsFor([chat], who)).get(chat) ?? 0;
const lastSeq = async () => String((await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId }, orderBy: { seq: 'desc' } })).seq);
const events = async (type: string) => (await g.prisma.outboxEvent.findMany({ where: { type }, orderBy: { createdAt: 'asc' } })).map((r) => r.payload as Record<string, unknown>);

describe('who can mark a chat unread', () => {
  it.each([
    ['the primary supervisor', () => s.ownerId],
    ['her standing backup supervisor', () => backupId],
    ['the manager', () => s.managerId],
    ['the super admin', () => superId],
    ['the teacher', () => s.teacherId],
    ['the parent', () => s.parentId],
  ])('%s marks it, sees it marked, and opening the chat clears it', async (_name, who) => {
    const me = who();
    await g.messages.send({ conversationId: groupId, senderId: s.parentId, body: 'hello' });
    await g.messages.markReadUpTo(groupId, me, await lastSeq());
    expect(await markedOf(me)).toBe(false);

    await g.messages.setMarkedUnread(groupId, me, true);
    expect(await markedOf(me)).toBe(true);
    // Marking it again changes nothing (idempotent).
    await g.messages.setMarkedUnread(groupId, me, true);
    expect(await markedOf(me)).toBe(true);

    await g.messages.markReadUpTo(groupId, me, await lastSeq()); // opening it
    expect(await markedOf(me)).toBe(false);
  });

  it('a person who cannot read the chat cannot mark it, and nothing is written for them', async () => {
    await expect(g.messages.setMarkedUnread(groupId, s.unrelatedTeacherId, true)).rejects.toBeDefined();
    await expect(g.messages.setMarkedUnread(groupId, s.otherParentId, true).then(() => 'ok')).resolves.toBeDefined(); // a seated member of the family: allowed
    const row = await g.prisma.conversationParticipantState.findUnique({ where: { conversationId_actorId: { conversationId: groupId, actorId: s.unrelatedTeacherId } } });
    expect(row?.markedUnreadAt ?? null).toBeNull();
    await expect(g.messages.setMarkedUnread(randomUUID(), s.ownerId, true)).rejects.toBeDefined();
  });
});

describe('it is personal and invisible to everyone else', () => {
  it('changes only the marker, sends no receipt change, no notification, and tells only the marker\'s own room', async () => {
    const m = await g.messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'a question' });
    await g.messages.markReadUpTo(groupId, s.parentId, m.seq!);
    const receiptsBefore = await g.prisma.messageReceipt.findMany({ orderBy: [{ messageId: 'asc' }, { actorId: 'asc' }] });
    const notificationsBefore = await g.prisma.notification.count();
    const outboxBefore = (await g.prisma.outboxEvent.findMany()).length;

    await g.messages.setMarkedUnread(groupId, s.parentId, true);

    expect(await markedOf(s.parentId)).toBe(true);
    for (const other of [s.ownerId, s.teacherId, s.otherParentId, s.managerId, superId, backupId]) expect(await markedOf(other)).toBe(false);
    expect(await g.prisma.messageReceipt.findMany({ orderBy: [{ messageId: 'asc' }, { actorId: 'asc' }] })).toEqual(receiptsBefore); // the sender's ticks never change
    expect(await g.prisma.notification.count()).toBe(notificationsBefore);
    const added = (await g.prisma.outboxEvent.findMany()).slice(outboxBefore);
    expect(added.map((e) => e.type)).toEqual([CommEvent.CONVERSATION_UNREAD_MARKED]);
    expect(added[0].payload).toMatchObject({ conversationId: groupId, actorId: s.parentId, marked: true });
    // The number stays what it was: a plain dot, not a count.
    expect(await unread(s.parentId)).toBe(0);
  });

  it('real new messages after the mark show their number as usual, and reading them clears the mark', async () => {
    await g.messages.markReadUpTo(groupId, s.parentId, await lastSeq());
    await g.messages.setMarkedUnread(groupId, s.parentId, true);
    await g.messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'one' });
    await g.messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'two' });
    expect(await unread(s.parentId)).toBe(2);
    expect(await markedOf(s.parentId)).toBe(true);
    await g.messages.markReadUpTo(groupId, s.parentId, await lastSeq());
    expect(await unread(s.parentId)).toBe(0);
    expect(await markedOf(s.parentId)).toBe(false);
  });

  it('answering in the chat clears the sender\'s own mark, not anyone else\'s', async () => {
    await g.messages.setMarkedUnread(groupId, s.teacherId, true);
    await g.messages.setMarkedUnread(groupId, s.parentId, true);
    await g.messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'I answer' });
    expect(await markedOf(s.teacherId)).toBe(false);
    expect(await markedOf(s.parentId)).toBe(true);
  });

  it('"mark as read" takes the mark off and reads the chat to its newest message, and tells the devices', async () => {
    await g.messages.send({ conversationId: groupId, senderId: s.teacherId, body: 'one' });
    await g.messages.setMarkedUnread(groupId, s.parentId, true);
    expect(await unread(s.parentId)).toBe(1);
    await g.messages.setMarkedUnread(groupId, s.parentId, false);
    expect(await markedOf(s.parentId)).toBe(false);
    expect(await unread(s.parentId)).toBe(0);
    const told = await events(CommEvent.CONVERSATION_UNREAD_MARKED);
    expect(told.at(-1)).toMatchObject({ actorId: s.parentId, marked: false });
  });
});

describe('the primary supervisor, her backup, the manager and the super admin are separate readers', () => {
  it('one\'s opening never clears another\'s unread (the primary and her backup count the same messages; a manager or the super admin count none of their own)', async () => {
    await g.messages.send({ conversationId: groupId, senderId: s.parentId, body: 'a question' });
    expect(await unread(s.ownerId)).toBe(1);
    expect(await unread(backupId)).toBe(1);

    // The backup, the manager and the super admin each open it: the primary's unread stays.
    for (const opener of [backupId, s.managerId, superId]) {
      await g.messages.markReadUpTo(groupId, opener, await lastSeq());
      expect(await unread(opener)).toBe(0);
      expect(await unread(s.ownerId)).toBe(1); // the primary has not opened it herself
    }
    // ... and the other way round: the primary opening it leaves a new message unread for the backup.
    await g.messages.send({ conversationId: groupId, senderId: s.parentId, body: 'another' });
    await g.messages.markReadUpTo(groupId, backupId, await lastSeq());
    await g.messages.send({ conversationId: groupId, senderId: s.parentId, body: 'a third' });
    expect(await unread(backupId)).toBe(1);
    await g.messages.markReadUpTo(groupId, s.ownerId, await lastSeq());
    expect(await unread(s.ownerId)).toBe(0);
    expect(await unread(backupId)).toBe(1); // still unread for her
  });

  it('a mark by the backup does not mark the primary', async () => {
    await g.messages.setMarkedUnread(groupId, backupId, true);
    expect(await markedOf(backupId)).toBe(true);
    expect(await markedOf(s.ownerId)).toBe(false);
  });
});
