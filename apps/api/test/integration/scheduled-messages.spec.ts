/**
 * PD-81: "send later" for staff and teachers.
 *
 * What these tests pin: only staff and teachers hold a scheduled message (a parent is refused on every route); the
 * worker sends it AT its time through the ordinary send path, as its author (a real message with a seq, notifications
 * and receipts), exactly once; a send the rules no longer allow is not made and its author is told; quiet hours apply
 * only when the author chose that.
 */
import { randomUUID } from 'node:crypto';
import { CommErrorCode } from '@platform/errors';
import { LocalFsBlobStore } from '@communication/attachments/blob-store';
import { MISSED_AFTER_MS, ScheduledMessageService } from '../../src/scheduled-messages/scheduled-message.service';
import { ACADEMY_ZONE, localDate, wallClockToInstant } from '@platform/time-zone';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const NEUTRAL = { ar: ['برتقالة'], en: ['pineapple'] };
const g = buildGraph(undefined, undefined, { contentWords: NEUTRAL });
const scheduled = new ScheduledMessageService(g.prisma, g.conversations, g.messages, g.attachments, g.notifications, g.config);
let s: Scenario;
let groupId: string;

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
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
});

const inMinutes = (m: number, from = Date.now()) => new Date(from + m * 60_000);
const code = (c: CommErrorCode) => expect.objectContaining({ code: c });

function schedule(actorId: string, over: Record<string, unknown> = {}) {
  return scheduled.create(actorId, { conversationId: groupId, body: 'see you at five', sendAt: inMinutes(30).toISOString(), ...over });
}

const messagesIn = (conversationId: string) =>
  g.prisma.message.findMany({ where: { conversationId, type: 'text' }, orderBy: { seq: 'asc' } });

// =========================================================================
describe('who may schedule', () => {
  it('an admin and a teacher schedule a message; the server stores the time as chosen (UTC)', async () => {
    const at = inMinutes(30);
    for (const who of [s.ownerId, s.teacherId]) {
      const row = await schedule(who, { sendAt: at.toISOString() });
      expect(row).toMatchObject({ conversationId: groupId, body: 'see you at five', status: 'pending', respectQuietHours: false });
      expect(row.sendAt).toBe(at.toISOString());
      expect(row.dueAt).toBe(at.toISOString());
    }
    expect(await g.prisma.scheduledMessage.count()).toBe(2);
    // Nothing is a message until its time.
    expect(await messagesIn(groupId)).toHaveLength(0);
  });

  it('a parent is refused on every route, and nothing is stored', async () => {
    const mine = await schedule(s.ownerId);
    const denied = code(CommErrorCode.SCHEDULED_MESSAGE_DENIED);
    await expect(schedule(s.parentId)).rejects.toEqual(denied);
    await expect(scheduled.list(s.parentId, groupId)).rejects.toEqual(denied);
    await expect(scheduled.edit(s.parentId, mine.id, { body: 'x' })).rejects.toEqual(denied);
    await expect(scheduled.sendNow(s.parentId, mine.id)).rejects.toEqual(denied);
    await expect(scheduled.cancel(s.parentId, mine.id)).rejects.toEqual(denied);
    expect(await g.prisma.scheduledMessage.count()).toBe(1);
  });

  it('a person sees and changes only their own; another is told it does not exist', async () => {
    const row = await schedule(s.ownerId);
    expect((await scheduled.list(s.teacherId, groupId)).items).toEqual([]);
    expect((await scheduled.list(s.ownerId, groupId)).items.map((i) => i.id)).toEqual([row.id]);
    for (const op of [
      () => scheduled.edit(s.teacherId, row.id, { body: 'mine now' }),
      () => scheduled.sendNow(s.teacherId, row.id),
      () => scheduled.cancel(s.teacherId, row.id),
    ]) {
      await expect(op()).rejects.toEqual(code(CommErrorCode.SCHEDULED_MESSAGE_NOT_FOUND));
    }
  });

  it('cannot schedule where a send would be refused now (not a member; archived chat)', async () => {
    await expect(schedule(s.unrelatedTeacherId)).rejects.toMatchObject({ code: CommErrorCode.NOT_CONVERSATION_MEMBER });
    await g.prisma.conversation.update({ where: { id: groupId }, data: { archivedAt: new Date() } });
    await expect(schedule(s.ownerId)).rejects.toEqual(code(CommErrorCode.CONVERSATION_ARCHIVED));
    expect(await g.prisma.scheduledMessage.count()).toBe(0);
  });

  it('refuses a past time, a far-future time and an empty message', async () => {
    await expect(schedule(s.ownerId, { sendAt: inMinutes(-10).toISOString() })).rejects.toEqual(code(CommErrorCode.VALIDATION));
    await expect(schedule(s.ownerId, { sendAt: inMinutes(60 * 24 * 400).toISOString() })).rejects.toEqual(code(CommErrorCode.VALIDATION));
    await expect(schedule(s.ownerId, { body: '   ' })).rejects.toEqual(code(CommErrorCode.EMPTY_MESSAGE));
  });
});

// =========================================================================
describe('the worker sends it at its time, through the normal send path', () => {
  it('not before its time; at its time, one real message by its author, ticks and notifications as for any message', async () => {
    const at = inMinutes(30);
    const row = await schedule(s.teacherId, { sendAt: at.toISOString() });

    expect(await scheduled.sendDue(inMinutes(29))).toBe(0);
    expect(await messagesIn(groupId)).toHaveLength(0);

    expect(await scheduled.sendDue(inMinutes(31))).toBe(1);
    const sent = await messagesIn(groupId);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ authorId: s.teacherId, body: 'see you at five', moderation: 'published', origin: 'user' });
    expect(sent[0].clientMessageId).toBe(`scheduled:${row.id}`);
    // The ordinary pipeline ran: the message is in the outbox like any other, and the parent can read it.
    expect(await g.prisma.outboxEvent.count({ where: { type: 'message.created' } })).toBeGreaterThanOrEqual(1);
    const page = await g.messages.list({ conversationId: groupId, actorId: s.parentId });
    expect(page.messages.map((m) => m.body)).toContain('see you at five');

    const after = await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } });
    expect(after).toMatchObject({ status: 'sent', sentMessageId: sent[0].id });
    // Exactly once, however often the sweep runs.
    expect(await scheduled.sendDue(inMinutes(40))).toBe(0);
    expect(await messagesIn(groupId)).toHaveLength(1);
  });

  it('two sweeps at once send it once', async () => {
    await schedule(s.ownerId, { sendAt: inMinutes(1).toISOString() });
    const results = await Promise.all([scheduled.sendDue(inMinutes(2)), scheduled.sendDue(inMinutes(2))]);
    expect(results.reduce((a, b) => a + b, 0)).toBe(1);
    expect(await messagesIn(groupId)).toHaveLength(1);
  });

  it('a crash between the send and its record cannot make a second message', async () => {
    const row = await schedule(s.ownerId, { sendAt: inMinutes(1).toISOString() });
    // The message exists (sent under the row's own client id) but the row still says "sending", claimed long ago.
    await g.messages.send({ conversationId: groupId, senderId: s.ownerId, body: 'see you at five', clientMessageId: `scheduled:${row.id}` });
    await g.prisma.scheduledMessage.update({ where: { id: row.id }, data: { status: 'sending', claimedAt: inMinutes(-30) } });

    await scheduled.sendDue(inMinutes(5));

    expect(await messagesIn(groupId)).toHaveLength(1);
    expect(await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'sent' });
  });

  it('a cancelled message is never sent', async () => {
    const row = await schedule(s.ownerId, { sendAt: inMinutes(1).toISOString() });
    await scheduled.cancel(s.ownerId, row.id);
    expect(await scheduled.sendDue(inMinutes(5))).toBe(0);
    expect(await messagesIn(groupId)).toHaveLength(0);
    await expect(scheduled.sendNow(s.ownerId, row.id)).rejects.toEqual(code(CommErrorCode.SCHEDULED_MESSAGE_NOT_PENDING));
  });

  it('edit changes the text and the time; send now sends at once', async () => {
    const row = await schedule(s.ownerId);
    const later = inMinutes(120);
    const edited = await scheduled.edit(s.ownerId, row.id, { body: 'changed', sendAt: later.toISOString() });
    expect(edited).toMatchObject({ body: 'changed', sendAt: later.toISOString(), dueAt: later.toISOString() });
    expect(await scheduled.sendDue(inMinutes(60))).toBe(0);

    const done = await scheduled.sendNow(s.ownerId, row.id);
    expect(done.status).toBe('sent');
    expect((await messagesIn(groupId)).map((m) => m.body)).toEqual(['changed']);
    await expect(scheduled.edit(s.ownerId, row.id, { body: 'too late' })).rejects.toEqual(code(CommErrorCode.SCHEDULED_MESSAGE_NOT_PENDING));
  });

  it('a message the worker finds hours late is not sent; its author is told', async () => {
    const row = await schedule(s.ownerId, { sendAt: inMinutes(1).toISOString() });
    await scheduled.sendDue(new Date(Date.now() + 60_000 + MISSED_AFTER_MS + 60_000));
    expect(await messagesIn(groupId)).toHaveLength(0);
    expect(await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'failed',
      failureCode: CommErrorCode.SCHEDULED_MESSAGE_MISSED,
    });
  });
});

// =========================================================================
describe('a send the rules no longer allow is not made, and the author is told', () => {
  const noticesTo = (actorId: string) =>
    g.prisma.notification.findMany({ where: { recipientId: actorId, ruleKey: 'scheduled_message_failed' } });

  it('the chat was archived before its time', async () => {
    const row = await schedule(s.teacherId, { sendAt: inMinutes(1).toISOString() });
    await g.prisma.conversation.update({ where: { id: groupId }, data: { archivedAt: new Date() } });

    expect(await scheduled.sendDue(inMinutes(5))).toBe(0);

    expect(await messagesIn(groupId)).toHaveLength(0);
    expect(await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({
      status: 'failed',
      failureCode: CommErrorCode.CONVERSATION_ARCHIVED,
    });
    const notices = await noticesTo(s.teacherId);
    expect(notices).toHaveLength(1);
    expect(notices[0].conversationId).toBe(groupId);
    // The notice carries no message text.
    expect(JSON.stringify(notices[0])).not.toContain('see you at five');
    // It stays in the author's list, to read and dismiss; it is never retried.
    expect((await scheduled.list(s.teacherId, groupId)).items.map((i) => i.status)).toEqual(['failed']);
    expect(await scheduled.sendDue(inMinutes(10))).toBe(0);
    expect(await noticesTo(s.teacherId)).toHaveLength(1);
    expect((await scheduled.cancel(s.teacherId, row.id)).status).toBe('cancelled');
    expect((await scheduled.list(s.teacherId, groupId)).items).toEqual([]);
  });

  it('the author lost their seat before its time', async () => {
    const row = await schedule(s.teacherId, { sendAt: inMinutes(1).toISOString() });
    await g.prisma.conversationMember.updateMany({ where: { conversationId: groupId, actorId: s.teacherId }, data: { leftAt: new Date() } });

    await scheduled.sendDue(inMinutes(5));

    expect(await messagesIn(groupId)).toHaveLength(0);
    expect((await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('failed');
    expect(await noticesTo(s.teacherId)).toHaveLength(1);
  });

  it('a rule added to the send later (the content filter) applies at send time, because it is the same path', async () => {
    // Allowed when scheduled: the draft is not a send. Refused when sent (the filter holds for a teacher's text).
    const row = await schedule(s.teacherId, { body: 'a pineapple', sendAt: inMinutes(1).toISOString() });
    await scheduled.sendDue(inMinutes(5));
    expect(await messagesIn(groupId)).toHaveLength(0);
    expect((await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).status).toBe('failed');
    expect(await noticesTo(s.teacherId)).toHaveLength(1);
  });

  it('send now returns the refusal to the author and keeps the message waiting', async () => {
    const row = await schedule(s.teacherId, { body: 'a pineapple' });
    await expect(scheduled.sendNow(s.teacherId, row.id)).rejects.toBeDefined();
    expect(await g.prisma.scheduledMessage.findUniqueOrThrow({ where: { id: row.id } })).toMatchObject({ status: 'pending', attempts: 0 });
    expect(await noticesTo(s.teacherId)).toHaveLength(0);
    // The author fixes the text and sends.
    await scheduled.edit(s.teacherId, row.id, { body: 'an apple' });
    expect((await scheduled.sendNow(s.teacherId, row.id)).status).toBe('sent');
  });
});

// =========================================================================
describe('attachments', () => {
  it('an image with a caption is sent with its attachment, as for a normal message', async () => {
    const auth = await g.attachments.authorizeUpload({ conversationId: groupId, actorId: s.teacherId, kind: 'image', mimeType: 'image/png', byteSize: 1024 });
    await new LocalFsBlobStore().put(auth.objectKey, 'image/png', Buffer.alloc(1024, 7));
    const row = await schedule(s.teacherId, {
      type: 'image',
      body: 'the homework sheet',
      attachments: [{ kind: 'image', objectKey: auth.objectKey, mimeType: 'image/png', byteSize: 1024, originalName: 'sheet.png' }],
      sendAt: inMinutes(1).toISOString(),
    });
    // The list names the attachment but never hands out its object key.
    expect(row.attachments).toEqual([{ kind: 'image', originalName: 'sheet.png', mimeType: 'image/png', byteSize: 1024 }]);
    expect(JSON.stringify(row)).not.toContain(auth.objectKey);

    await scheduled.sendDue(inMinutes(5));

    const msg = await g.prisma.message.findFirstOrThrow({ where: { conversationId: groupId, type: 'image' }, include: { attachments: true } });
    expect(msg.body).toBe('the homework sheet');
    expect(msg.attachments).toHaveLength(1);
  });

  it('an object that was never uploaded, or that belongs to another chat, is refused when scheduling', async () => {
    const att = { kind: 'image', objectKey: `conversations/${groupId}/${randomUUID()}`, mimeType: 'image/png', byteSize: 1024 };
    await expect(schedule(s.ownerId, { type: 'image', attachments: [att] })).rejects.toBeDefined();
    const other = await g.conversations.getOrCreateDirect(s.parentId, s.ownerId);
    const foreign = { ...att, objectKey: `conversations/${other.id}/${randomUUID()}` };
    await expect(schedule(s.ownerId, { type: 'image', attachments: [foreign] })).rejects.toBeDefined();
    expect(await g.prisma.scheduledMessage.count()).toBe(0);
  });
});

// =========================================================================
describe('quiet hours only when the author picks that option', () => {
  // Tomorrow 03:30 and 08:00 in Cairo, whatever today is (the chat's quiet window is 00:00-08:00).
  const [y, m, d] = localDate(new Date(), ACADEMY_ZONE).split('-').map(Number) as [number, number, number];
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1));
  const at = (minuteOfDay: number) =>
    wallClockToInstant(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate(), minuteOfDay, ACADEMY_ZONE);
  const NIGHT = at(210);
  const MORNING = at(480);

  it('without the option it is due exactly at the chosen time, even at night', async () => {
    const row = await schedule(s.ownerId, { sendAt: NIGHT.toISOString() });
    expect(row).toMatchObject({ respectQuietHours: false, dueAt: NIGHT.toISOString() });
    expect(await scheduled.sendDue(new Date(NIGHT.getTime() + 1000))).toBe(1);
  });

  it('with the option, a night time waits for the end of quiet hours; editing the option moves it back', async () => {
    const row = await schedule(s.ownerId, { sendAt: NIGHT.toISOString(), respectQuietHours: true });
    expect(row).toMatchObject({ sendAt: NIGHT.toISOString(), dueAt: MORNING.toISOString(), respectQuietHours: true });

    expect(await scheduled.sendDue(new Date(NIGHT.getTime() + 60_000))).toBe(0);
    expect(await scheduled.sendDue(new Date(MORNING.getTime() + 1000))).toBe(1);
  });

  it('with the option, a daytime time is unchanged', async () => {
    const noon = at(720);
    const row = await schedule(s.ownerId, { sendAt: noon.toISOString(), respectQuietHours: true });
    expect(row.dueAt).toBe(noon.toISOString());
    const back = await scheduled.edit(s.ownerId, row.id, { sendAt: NIGHT.toISOString(), respectQuietHours: false });
    expect(back.dueAt).toBe(NIGHT.toISOString());
  });
});
