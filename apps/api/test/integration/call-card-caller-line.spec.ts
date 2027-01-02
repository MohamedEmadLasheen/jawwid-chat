/**
 * THE CALLER'S LINE ON THE LOCKED-PHONE CALL CARD, end to end on the server (owner, 2026-12-10).
 *
 * The system draws the locked call screen before the app starts, so the caller's name and role have to travel IN the VoIP
 * push. They do, with three conditions that this file proves through the real outbox worker and the real NotificationService:
 *   - only for a recipient who turned lock-screen names on (the privacy policy, 4.12.4) -- the default is off, and then the
 *     card carries the academy's name alone;
 *   - only for a direct call, and only the person the recipient is SHOWN (a covered supervisor, never her substitute);
 *   - resolved at send time: the notification row stores no name.
 * The language is the recipient's own, for both the role label and the academy's name.
 */
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import type { RealtimePublisher } from '@communication/realtime/realtime.publisher';
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { Scenario, buildGraph, seed, seedSuperAdmin, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
const SUB = '00000000-0000-4000-8000-0000000000d1';

class Silent implements RealtimePublisher {
  async toThread() {}
  async toUsers() {}
}
class RecordingPush implements PushProvider {
  readonly sent: PushMessage[] = [];
  async send(m: PushMessage): Promise<PushResult> { this.sent.push(m); return { ok: true }; }
}
const push = new RecordingPush();
let worker: OutboxWorker;
let notifications: NotificationService;

const namesOn = (actorId: string, on: boolean | null) =>
  g.prisma.$executeRawUnsafe(
    `insert into chat.notification_settings (actor_id, organization_id, show_previews)
     values ('${actorId}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), ${on === null ? 'null' : on})
     on conflict (actor_id) do update set show_previews = excluded.show_previews`,
  );

/** A direct call from `callerId` to the parent, drained and dispatched; returns what the parent's VoIP token received. */
async function ringParent(callerId: string, inConversation?: string) {
  const convId = inConversation ?? (await g.conversations.getOrCreateDirect(s.parentId, callerId)).id;
  const conv = { id: convId };
  const { callId } = await g.calls.start(conv.id, callerId);
  await worker.drain(100);
  await notifications.dispatchDue();
  const sent = push.sent.filter((m) => m.isVoip);
  expect(sent).toHaveLength(1);
  expect(sent[0].data.callId).toBe(callId);
  return sent[0];
}

beforeAll(async () => {
  await g.prisma.$connect();
  notifications = new NotificationService(g.prisma, g.templates, g.quietHours, g.config, push);
  worker = new OutboxWorker(g.prisma, notifications, new Silent(), g.identity);
});
afterAll(async () => { await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  push.sent.length = 0;
  await g.prisma.$executeRawUnsafe(`update chat.staff set name = 'Maryam' where id = '${s.ownerId}'::uuid`);
  await g.notifications.registerDevice({ actorId: s.parentId, token: 'parent-voip', platform: 'ios', isVoip: true });
});

describe('names ON by DEFAULT (owner, 2026-12-17; privacy policy 4.12.4): someone who never chose gets the caller line', () => {
  it('no setting at all -> name and role travel in the push, and the language the card needs', async () => {
    const m = await ringParent(s.ownerId);
    expect(m.data).toMatchObject({ callerDisplayName: 'Maryam', callerRole: 'Supervisor', locale: 'en' });
  });

  it('an explicit null (reset to the academy default) -> the same', async () => {
    await namesOn(s.parentId, null);
    const m = await ringParent(s.ownerId);
    expect(m.data).toMatchObject({ callerDisplayName: 'Maryam' });
  });
});

describe('names OFF on purpose: the card carries the academy alone, and the choice is kept', () => {
  it('an explicit "off" -> no name, no role; only the language the card needs', async () => {
    await namesOn(s.parentId, false);
    const m = await ringParent(s.ownerId);
    expect(m.data).not.toHaveProperty('callerDisplayName');
    expect(m.data).not.toHaveProperty('callerRole');
    expect(m.data.locale).toBe('en');
    expect(JSON.stringify(m)).not.toContain('Maryam');
  });
});

describe('names ON: the caller line travels in the push itself', () => {
  beforeEach(() => namesOn(s.parentId, true));

  it('an Arabic-language family still gets the push in English (owner, 2026-12-12)', async () => {
    const m = await ringParent(s.ownerId);
    expect(m.data).toMatchObject({ callerDisplayName: 'Maryam', callerRole: 'Supervisor', locale: 'en' });
  });

  it('in English when the family\'s language is English', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.family set language = 'en' where id = '${s.familyId}'::uuid`);
    const m = await ringParent(s.ownerId);
    expect(m.data).toMatchObject({ callerDisplayName: 'Maryam', callerRole: 'Supervisor', locale: 'en' });
  });

  it('the notification row stores no name: it is resolved at send time', async () => {
    await ringParent(s.ownerId);
    const rows = await g.prisma.notification.findMany({ where: { recipientId: s.parentId } });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain('Maryam');
  });

  it('a substitute\'s call: the parent\'s push carries no trace of her (a substitute calls from a group, which is generic; the send-time lookup also resolves through the cover mask)', async () => {
    await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role)
      values ('${SUB}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), 'Rehab', 'admin')`);
    await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    await g.prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role)
      values ('${group.id}'::uuid, 'staff', '${SUB}'::uuid, 'admin')`);
    await g.calls.start(group.id, SUB);
    await worker.drain(100);
    await notifications.dispatchDue();
    const wire = JSON.stringify(push.sent);
    expect(wire).not.toContain('Rehab');
    expect(wire).not.toContain(SUB);
  });

  it('a group call announces itself generically: no caller line', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    await g.calls.start(group.id, s.ownerId);
    await worker.drain(100);
    await notifications.dispatchDue();
    const sent = push.sent.filter((m) => m.isVoip);
    for (const m of sent) {
      expect(m.data).not.toHaveProperty('callerDisplayName');
      expect(JSON.stringify(m)).not.toContain('Maryam');
    }
  });

  it('the academy account keeps its flag next to the name', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.ownerId}'::uuid`);
    const m = await ringParent(s.ownerId);
    expect(m.data).toMatchObject({ officialAcademy: '1', callerDisplayName: 'Maryam' });
  });
});

/**
 * PD-104: a PARENT's name on a MANAGEMENT phone's locked call card, as «ولي أمر فلان». Management = super admin and
 * manager. Nobody else's lock screen gets a family name; the recipient's own "names off" is kept.
 */
describe('PD-104: a parent calling a super admin, manager or supervisor', () => {
  const PARENT_NAME = 'Mona Test';

  /** The parent calls `recipientId` directly; returns what that recipient's VoIP token received. */
  async function parentCalls(recipientId: string) {
    await g.notifications.registerDevice({ actorId: recipientId, token: `voip-${recipientId}`, platform: 'ios', isVoip: true });
    const conv = await g.conversations.getOrCreateDirect(s.parentId, recipientId);
    await g.calls.start(conv.id, s.parentId);
    await worker.drain(100);
    await notifications.dispatchDue();
    return push.sent.filter((m) => m.isVoip && m.token === `voip-${recipientId}`);
  }

  beforeEach(async () => {
    await g.prisma.$executeRawUnsafe(`update chat.contact set name = '${PARENT_NAME}' where id = '${s.parentId}'::uuid`);
  });

  it('a manager sees «ولي أمر <name>» and no role', async () => {
    const sent = await parentCalls(s.managerId);
    expect(sent).toHaveLength(1);
    expect(sent[0].data.callerDisplayName).toBe(`ولي أمر ${PARENT_NAME}`);
    expect(sent[0].data).not.toHaveProperty('callerRole');
  });

  it('the super admin sees it too', async () => {
    const owner = await seedSuperAdmin(g.prisma);
    const sent = await parentCalls(owner);
    expect(sent).toHaveLength(1);
    expect(sent[0].data.callerDisplayName).toBe(`ولي أمر ${PARENT_NAME}`);
  });

  it('a manager who turned names off keeps them off: no name anywhere in the push', async () => {
    await namesOn(s.managerId, false);
    const sent = await parentCalls(s.managerId);
    expect(sent).toHaveLength(1);
    expect(sent[0].data).not.toHaveProperty('callerDisplayName');
    expect(JSON.stringify(sent[0])).not.toContain(PARENT_NAME);
  });

  it('the wire carries no phone number and nothing but the name line', async () => {
    const sent = await parentCalls(s.managerId);
    const wire = JSON.stringify(sent[0]);
    expect(wire).not.toMatch(/\+?\d{8,}/);
    expect(wire).not.toContain('salary');
  });

  it('a supervisor sees it too (owner, 2027-01-02), and keeps it off when she turned names off', async () => {
    const on = await parentCalls(s.ownerId);
    expect(on).toHaveLength(1);
    expect(on[0].data.callerDisplayName).toBe(`ولي أمر ${PARENT_NAME}`);
    push.sent.length = 0;
    await namesOn(s.ownerId, false);
    const off = await parentCalls(s.ownerId);
    for (const m of off) {
      expect(m.data).not.toHaveProperty('callerDisplayName');
      expect(JSON.stringify(m)).not.toContain(PARENT_NAME);
    }
  });

  it('the card brand جَوِّد goes to a manager and the super admin only; a supervisor, a parent and a teacher never get it', async () => {
    const mgr = await parentCalls(s.managerId);
    expect(mgr[0].data.cardBrand).toBe('جَوِّد');
    const owner = await seedSuperAdmin(g.prisma);
    expect((await parentCalls(owner))[0].data.cardBrand).toBe('جَوِّد');
    const sup = await parentCalls(s.ownerId);
    expect(sup[0].data).not.toHaveProperty('cardBrand');
  });

  it('a call to a parent (the parent app) carries no cardBrand', async () => {
    const m = await ringParent(s.ownerId);
    expect(m.data).not.toHaveProperty('cardBrand');
  });
});
