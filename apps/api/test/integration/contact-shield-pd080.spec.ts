/**
 * PD-80 -- contact shield phase 1, end to end on the real SQL.
 *
 *   flag off = no change; monitor = deliver and log; enforce = hold.
 *   A held message reaches no recipient through the list, unread, search or the outbox; its sender and management see it.
 *   Release delivers once, with the ordinary events; reject never delivers; the first decision wins for everyone.
 *   A number split across messages holds the last piece and hides the earlier ones; staff are never held; an edit is checked;
 *   org isolation; the repeat rules.
 *
 * Synthetic people only (G-16). No real number or link: the values below are made up.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { ShieldService } from '../../src/contact-shield/shield.service';
import { SHIELD_TEXT } from '../../src/contact-shield/contact-shield.config';
import { MessageService } from '@communication/messages/message.service';
import { ScheduledMessageService } from '../../src/scheduled-messages/scheduled-message.service';
import { TaskService } from '../../src/tasks/task.service';
import { toConversationDto, toLastMessageDto } from '@communication/contracts/dto';
import { buildGraph, seed, seedSuperAdmin, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const shield = new ShieldService(g.prisma, g.outbox, g.audit, g.identity, { get: () => g.pipeline } as never);
const messages = new MessageService(
  g.prisma, g.authz, g.conversations, g.outbox, g.config, g.attachments, g.audit, g.identity, undefined, g.contentFilter, shield,
);
const scheduled = new ScheduledMessageService(g.prisma, g.conversations, messages, g.attachments, g.notifications, g.config);
const tasks = new TaskService(g.prisma, g.outbox);
const NUMBER = '01012345678'; // made up

let s: Scenario;
let groupId: string;
let superAdminId: string;

const say = (body: string, senderId = s.parentId) =>
  messages.send({ conversationId: groupId, senderId, body, clientMessageId: randomUUID() });
const mode = async (m: 'off' | 'monitor' | 'enforce') => {
  await shield.saveSettings(await g.conversations.requireActor(superAdminId), { mode: m });
};
const visibleTo = async (actorId: string) => (await messages.list({ conversationId: groupId, actorId })).messages;
const created = (messageId: string) =>
  g.prisma.outboxEvent.count({ where: { type: 'message.created', payload: { path: ['messageId'], equals: messageId } } });
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    if (e instanceof CommError) return e;
    throw e;
  }
};

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  s = await seed(g.prisma);
  superAdminId = await seedSuperAdmin(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
});

describe('the flag', () => {
  it('off (the default): a number is delivered, nothing is logged', async () => {
    const m = await say(`call ${NUMBER}`);
    expect(m.moderation).toBe('published');
    expect(m.shield).toBeUndefined();
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toContain(m.id);
    expect(await g.prisma.$queryRaw`select 1 from chat.shield_detection`).toHaveLength(0);
  });

  it('monitor: delivered as ever, and a detection is logged without the number', async () => {
    await mode('monitor');
    const m = await say(`call ${NUMBER}`);
    expect(m.moderation).toBe('published');
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toContain(m.id);
    const rows = await g.prisma.$queryRaw<Array<{ kinds: string[]; mode: string }>>`select kinds, mode from chat.shield_detection`;
    expect(rows).toEqual([{ kinds: ['phone'], mode: 'monitor' }]);
    expect(JSON.stringify(await g.prisma.$queryRaw`select * from chat.shield_detection`)).not.toContain(NUMBER);
    expect(await created(m.id)).toBe(1);
  });
});

describe('enforce: a held message', () => {
  it('reaches no recipient: list, unread, search, outbox; its sender and management see it', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    expect(m.moderation).toBe('pending');
    expect(m.shield).toEqual({ state: 'held', notice: SHIELD_TEXT.heldNotice });
    expect(await created(m.id)).toBe(0);
    // recipients: the teacher and the other parent
    for (const id of [s.teacherId, s.otherParentId]) {
      expect((await visibleTo(id)).map((x) => x.id)).not.toContain(m.id);
      expect(await messages.unreadCount(groupId, id)).toBe(0);
    }
    const hits = await messages.search({ actorId: s.teacherId, conversationId: groupId, q: 'call' });
    expect(hits.hits.map((x) => x.id)).not.toContain(m.id);
    // the sender sees it, with the fixed notice and no detail
    const own = (await visibleTo(s.parentId)).find((x) => x.id === m.id)!;
    expect(own.shield).toEqual({ state: 'held', notice: SHIELD_TEXT.heldNotice });
    // management sees it highlighted
    const staff = (await visibleTo(s.ownerId)).find((x) => x.id === m.id)!;
    expect(staff.shield?.holdId).toBeTruthy();
    expect(staff.shield?.spans?.[0]).toMatchObject({ kind: 'phone' });
    // one task, for the Operations manager, on a parent's hold
    const tasks = await g.prisma.$queryRaw<Array<{ assignee_staff_id: string; state: string }>>`
      select assignee_staff_id::text, state from chat.work_task where source_type = 'contact_shield_hold'`;
    expect(tasks).toEqual([{ assignee_staff_id: s.managerId, state: 'open' }]);
    // nothing in the audit or the detection log holds the number
    const trace = JSON.stringify([
      await g.prisma.$queryRaw`select * from chat.audit_log`,
      await g.prisma.$queryRaw`select * from chat.shield_detection`,
      await g.prisma.$queryRaw`select kinds, findings from chat.shield_hold`,
    ], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    expect(trace).not.toContain(NUMBER);
  });

  it('release delivers once, with notifications; the first decision closes it for everyone', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    const owner = await g.conversations.requireActor(s.ownerId);
    const manager = await g.conversations.requireActor(s.managerId);
    expect(await shield.decide(owner, groupId, m.id, 'release')).toEqual({ status: 'released' });
    const late = await refusal(shield.decide(manager, groupId, m.id, 'reject'));
    expect(late?.code).toBe(CommErrorCode.SHIELD_DECIDED);
    expect(late?.status).toBe(409);
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toContain(m.id);
    expect(await messages.unreadCount(groupId, s.teacherId)).toBe(1);
    expect(await created(m.id)).toBe(1);
    const task = await g.prisma.$queryRaw<Array<{ state: string }>>`select state from chat.work_task where source_type = 'contact_shield_hold'`;
    expect(task[0].state).toBe('completed');
    // the sender no longer sees a held notice
    expect((await visibleTo(s.parentId)).find((x) => x.id === m.id)?.shield).toBeUndefined();
  });

  it('reject never delivers; the sender is told in fixed words, the warned one with the warning', async () => {
    await mode('enforce');
    const a = await say(`call ${NUMBER}`);
    const b = await say(`wa.me/${NUMBER}`);
    const owner = await g.conversations.requireActor(s.ownerId);
    await shield.decide(owner, groupId, a.id, 'reject');
    await shield.decide(owner, groupId, b.id, 'reject_warn');
    for (const id of [s.teacherId, s.otherParentId]) {
      const seen = (await visibleTo(id)).map((x) => x.id);
      expect(seen).not.toContain(a.id);
      expect(seen).not.toContain(b.id);
      expect(await messages.unreadCount(groupId, id)).toBe(0);
    }
    const own = await visibleTo(s.parentId);
    expect(own.find((x) => x.id === a.id)?.shield).toEqual({ state: 'rejected', notice: SHIELD_TEXT.rejectedNotice });
    expect(own.find((x) => x.id === b.id)?.shield).toEqual({ state: 'rejected_warned', notice: SHIELD_TEXT.rejectedWithWarning });
    expect(await created(a.id)).toBe(0);
  });

  it('a number in three messages: the last is held and the earlier two are hidden with it, then come back with it', async () => {
    await mode('enforce');
    const one = await say('010');
    const two = await say('1234');
    expect(one.moderation).toBe('published');
    expect(two.moderation).toBe('published');
    const three = await say('5678');
    expect(three.moderation).toBe('pending');
    const seen = (await visibleTo(s.teacherId)).map((x) => x.id);
    expect(seen).not.toContain(one.id);
    expect(seen).not.toContain(two.id);
    expect(await messages.unreadCount(groupId, s.teacherId)).toBe(0);
    await shield.decide(await g.conversations.requireActor(s.ownerId), groupId, three.id, 'release');
    expect((await visibleTo(s.teacherId)).map((x) => x.id)).toEqual(expect.arrayContaining([one.id, two.id, three.id]));
  });

  it('ordinary chat, dates, times and prices are never held', async () => {
    await mode('enforce');
    for (const body of ['الحصة الساعة 3:30 العصر', 'يوم 16/12/2026', 'الاشتراك 500 درهم', 'صفحة 604', 'البقرة 2:255']) {
      expect((await say(body)).moderation).toBe('published');
    }
  });
});

describe('a held message: the red in staff lists', () => {
  const changed = () => g.prisma.outboxEvent.count({ where: { type: 'shield.changed', payload: { path: ['conversationId'], equals: groupId } } });
  const orgId = async () => (await g.conversations.requireConversation(groupId)).organizationId;

  it('is counted per chat until the first decision, whoever decides, and each change is announced to staff only', async () => {
    await mode('enforce');
    expect((await shield.openHoldCounts(await orgId(), [groupId])).get(groupId)).toBeUndefined();
    const a = await say(`call ${NUMBER}`);
    const b = await say(`call 01099999999`);
    expect((await shield.openHoldCounts(await orgId(), [groupId])).get(groupId)).toBe(2);
    expect(await changed()).toBe(2);
    const owner = await g.conversations.requireActor(s.ownerId);
    await shield.decide(owner, groupId, a.id, 'reject');
    expect((await shield.openHoldCounts(await orgId(), [groupId])).get(groupId)).toBe(1);
    await shield.decide(owner, groupId, b.id, 'release');
    expect((await shield.openHoldCounts(await orgId(), [groupId])).get(groupId)).toBeUndefined();
    expect(await changed()).toBe(4);
  });

  it('the preview of a held message never carries what was found (staff list), and a parent\'s list has no count at all', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    const row = await g.prisma.message.findUniqueOrThrow({ where: { id: m.id } });
    const staffPreview = toLastMessageDto(row, s.ownerId, true);
    expect(staffPreview).toMatchObject({ text: null, held: true });
    expect(JSON.stringify(staffPreview)).not.toContain(NUMBER);
    // the DTO field exists only when the caller (staff-only code) sets it
    expect(toConversationDto(await g.conversations.requireConversation(groupId) as never, undefined, {})).not.toHaveProperty('shieldHeld');
  });
});

describe('a held message: the task and the scheduled send', () => {
  it('raises ONE high-priority task, and it is in the Operations manager\'s open list (the "اليوم" tasks) for a parent\'s hold', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    expect(m.moderation).toBe('pending');
    const mine = await tasks.list(s.managerId, { view: 'mine' });
    const held = mine.items.filter((t) => t.source?.type === 'contact_shield_hold');
    expect(held).toHaveLength(1);
    expect(held[0]).toMatchObject({ state: 'open', effectivePriority: 'high', category: 'operational' });
    // and it comes up under the urgent filter the dashboard uses
    const urgent = await tasks.list(s.managerId, { view: 'mine', level: 'high' });
    expect(urgent.items.map((t) => t.source?.type)).toContain('contact_shield_hold');
  });

  it('a scheduled message the shield holds at send time is never reported to its author as sent', async () => {
    await mode('enforce');
    const row = await scheduled.create(s.teacherId, { conversationId: groupId, body: `call ${NUMBER}`, sendAt: new Date(Date.now() + 30 * 60_000).toISOString() });
    const done = await scheduled.sendNow(s.teacherId, row.id);
    expect(done.status).toBe('held');
    expect(done.failureCode).toBeNull();
    expect(done.sentMessageId).toBeTruthy();
    const stored = await g.prisma.message.findUniqueOrThrow({ where: { id: done.sentMessageId! } });
    expect(stored.moderation).toBe('pending');
    // an ordinary scheduled message is still "sent"
    const ok = await scheduled.create(s.teacherId, { conversationId: groupId, body: 'see you at five', sendAt: new Date(Date.now() + 30 * 60_000).toISOString() });
    expect((await scheduled.sendNow(s.teacherId, ok.id)).status).toBe('sent');
  });
});

describe('who is checked', () => {
  it('a teacher is checked; staff are never held but are logged', async () => {
    await mode('enforce');
    expect((await say(`call ${NUMBER}`, s.teacherId)).moderation).toBe('pending');
    const staff = await say(`call ${NUMBER}`, s.ownerId);
    expect(staff.moderation).toBe('published');
    const rows = await g.prisma.$queryRaw<Array<{ sender_kind: string; verdict: string }>>`select sender_kind, verdict from chat.shield_detection where sender_kind = 'staff'`;
    expect(rows).toEqual([{ sender_kind: 'staff', verdict: 'log' }]);
  });

  it('intent without a number is logged and delivered', async () => {
    await mode('enforce');
    expect((await say('ابعتلي رقمك')).moderation).toBe('published');
  });
});

describe('edit, forward, org, repeats', () => {
  it('an edit that would carry a number is refused in enforce; the original stays', async () => {
    await mode('enforce');
    const m = await say('hello');
    const e = await refusal(messages.edit(m.id, s.parentId, `call ${NUMBER}`, groupId));
    expect(e?.code).toBe(CommErrorCode.SHIELD_EDIT_REFUSED);
    expect((await g.prisma.message.findUniqueOrThrow({ where: { id: m.id } })).body).toBe('hello');
  });

  it('a deciding manager who is NOT in the chat sees the held message marked, with the 10 messages before it, and nothing else', async () => {
    await mode('enforce');
    await g.prisma.conversationMember.deleteMany({ where: { conversationId: groupId, actorId: s.managerId } });
    for (let i = 0; i < 12; i += 1) await say(`hello ${i}`, s.teacherId);
    const m = await say(`call ${NUMBER}`);
    const view = await messages.shieldView(s.managerId, groupId, m.id);
    const bodies = view.messages.map((x) => x.body);
    expect(bodies).toHaveLength(11);
    expect(bodies[10]).toBe(`call ${NUMBER}`);
    expect(bodies[0]).toBe('hello 2');
    const held = view.messages.find((x) => x.id === m.id)!;
    expect(held.shield?.holdId).toBe(view.holdId);
    expect(held.shield?.spans?.[0]).toMatchObject({ kind: 'phone' });
    // a parent, a teacher, and another organization's manager see nothing
    expect((await refusal(messages.shieldView(s.otherParentId, groupId, m.id)))?.code).toBe(CommErrorCode.SHIELD_FORBIDDEN);
    expect((await refusal(messages.shieldView(s.teacherId, groupId, m.id)))?.code).toBe(CommErrorCode.SHIELD_FORBIDDEN);
    const owner = await g.conversations.requireActor(s.ownerId);
    const foreign = { ...owner, organizationId: randomUUID() };
    expect((await refusal(shield.holdPartsFor(foreign, groupId, m.id)))).not.toBeNull();
    // after a decision the view reports the outcome rather than offering the buttons
    await shield.decide(await g.conversations.requireActor(s.managerId), groupId, m.id, 'reject');
    const after = await messages.shieldView(s.managerId, groupId, m.id);
    expect(after.messages.find((x) => x.id === m.id)?.shield?.state).toBe('rejected');
  });

  it('management of another organization cannot decide', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    const owner = await g.conversations.requireActor(s.ownerId);
    const e = await refusal(shield.decide({ ...owner, organizationId: randomUUID() }, groupId, m.id, 'release'));
    expect(e).not.toBeNull();
    expect((await g.prisma.message.findUniqueOrThrow({ where: { id: m.id } })).moderation).toBe('pending');
  });

  it('a parent cannot decide, nor read or change the settings', async () => {
    await mode('enforce');
    const m = await say(`call ${NUMBER}`);
    const parent = await g.conversations.requireActor(s.parentId);
    expect((await refusal(shield.decide(parent, groupId, m.id, 'release')))?.code).toBe(CommErrorCode.SHIELD_FORBIDDEN);
    expect((await refusal(shield.saveSettings(parent, { mode: 'off' })))?.code).toBe(CommErrorCode.SHIELD_FORBIDDEN);
  });

  it('the 3rd detection raises the super admin task but never holds a plain message (owner, 2026-12-20)', async () => {
    await mode('enforce');
    await say(`call ${NUMBER}`);
    await say(`call ${NUMBER}`);
    await say(`call ${NUMBER}`);
    // Plain Arabic and English, a time and a date are never held, however many detections the sender has.
    for (const text of ['شكرا يا استاذ', 'السلام عليكم', 'hello, thank you', 'الحصة الساعة 3:30 العصر', 'see you at 10:00 on 20/12/2026']) {
      expect([text, (await say(text)).moderation]).toEqual([text, 'published']);
    }
    // ... while a message that itself carries a number is still held.
    expect((await say(`call ${NUMBER}`)).moderation).toBe('pending');
    const third = await g.prisma.$queryRaw<Array<{ assignee_staff_id: string }>>`
      select assignee_staff_id::text from chat.work_task where source_type = 'contact_shield_hold' order by created_at desc limit 1`;
    expect(third[0].assignee_staff_id).toBe(superAdminId);
    // the teacher is unaffected
    expect((await say('hello', s.teacherId)).moderation).toBe('published');
  });
});

describe('the lesson link', () => {
  it('is pinned for every member of a lesson chat, including one that existed before, and allowlisted whoever sends it', async () => {
    const link = 'https://example.test/lesson/abc';
    await shield.saveSettings(await g.conversations.requireActor(superAdminId), { mode: 'enforce', lessonLink: link });
    const conv = await g.conversations.requireConversation(groupId);
    expect(await shield.lessonLinkFor(conv, true)).toEqual({ url: link, label: SHIELD_TEXT.lessonLinkLabel, overridden: false });
    expect((await say(link)).moderation).toBe('published');
    expect((await say(link, s.teacherId)).moderation).toBe('published');
    expect((await say('https://example.test/other')).moderation).toBe('pending');
    // staff override per chat; a parent cannot
    const owner = await g.conversations.requireActor(s.ownerId);
    await shield.setLessonLinkOverride(owner, groupId, 'https://example.test/special');
    expect((await shield.lessonLinkFor(conv, true))?.overridden).toBe(true);
    const parent = await g.conversations.requireActor(s.parentId);
    expect((await refusal(shield.setLessonLinkOverride(parent, groupId, 'https://example.test/x')))?.code).toBe(CommErrorCode.SHIELD_FORBIDDEN);
  });
});

describe('profile text', () => {
  it('a number in a name is refused with the Arabic message in enforce, and accepted in monitor', async () => {
    const parent = await g.conversations.requireActor(s.parentId);
    await mode('monitor');
    await expect(shield.assertProfileTextClean(parent, [`أحمد ${NUMBER}`])).resolves.toBeUndefined();
    await mode('enforce');
    const e = await refusal(shield.assertProfileTextClean(parent, [`أحمد ${NUMBER}`]));
    expect(e?.message).toBe(SHIELD_TEXT.profileRejected);
  });
});
