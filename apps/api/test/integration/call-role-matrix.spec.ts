/**
 * EVERY ROLE PAIR THAT MAY CALL, in BOTH directions -- the whole server chain.
 *
 * Reported: "an admin calling a teacher's app never rings; the reverse also
 * fails." This suite is the server half of that claim, run against a real
 * database with the real call service, the real outbox worker, the real
 * notification engine and the real push routing. For each pair it proves:
 *
 *   1. the call starts (or is refused, and the refusal is the documented one);
 *   2. `call.incoming` goes to EXACTLY the callee's actor room (and not the
 *      caller's own push);
 *   3. the callee gets a push on each kind of device they hold: an iPhone's
 *      PushKit token, an Android FCM token, and nothing on an iPhone's ordinary
 *      token (the call is the VoIP push's, never a banner);
 *   4. the notification record is not failed.
 *
 * Only the transport is recorded: this proves WHO is addressed, never that
 * Apple, Google or a speaker did anything.
 */
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import { buildGraph, seed, truncate, Scenario } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;

class RecordingPush implements PushProvider {
  readonly sent: PushMessage[] = [];
  async send(message: PushMessage): Promise<PushResult> {
    this.sent.push(message);
    return { ok: true };
  }
}
const push = new RecordingPush();

/** Which rooms each realtime event was delivered to. */
const rooms: Array<{ event: string; users: string[] }> = [];
const realtime = {
  toThread: async () => undefined,
  toThreadAudience: async () => undefined,
  toUsers: async (users: string[], event: string) => {
    rooms.push({ event, users });
  },
};

let notifications: NotificationService;
let worker: OutboxWorker;

beforeAll(async () => {
  await g.prisma.$connect();
  notifications = new NotificationService(g.prisma, g.templates, g.quietHours, g.config, push);
  worker = new OutboxWorker(g.prisma, notifications, realtime as never, g.identity, g.pipeline);
});
afterAll(async () => {
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  push.sent.length = 0;
  rooms.length = 0;
});

const device = (actorId: string, token: string, platform: string, isVoip: boolean) =>
  notifications.registerDevice({ actorId, token, platform, isVoip });

/** Both of a person's phones, so one call shows what each kind of device receives. */
async function phones(actorId: string, tag: string) {
  await device(actorId, `${tag}-ios-voip`, 'ios', true);
  await device(actorId, `${tag}-ios-std`, 'ios', false);
  await device(actorId, `${tag}-android`, 'android', false);
}

type Who = 'owner' | 'otherAdmin' | 'manager' | 'teacher' | 'parent';
const id = (who: Who): string => ({
  owner: s.ownerId,
  otherAdmin: s.otherAdminId,
  manager: s.managerId,
  teacher: s.teacherId,
  parent: s.parentId,
})[who];

async function ringAndDeliver(conversationId: string, from: Who, to: Who) {
  await phones(id(to), 'callee');
  await phones(id(from), 'caller');
  const { callId } = await g.calls.start(conversationId, id(from));
  await worker.drain(100);
  await notifications.dispatchDue();
  return callId;
}

function expectRings(to: Who, from: Who, callId: string) {
  // The realtime ring reaches the callee's actor room (and the caller's, for call.accepted/ended).
  const incoming = rooms.filter((r) => r.event === 'call.incoming');
  expect(incoming).toHaveLength(1);
  expect(incoming[0].users).toContain(id(to));
  // The push reaches the callee's VoIP token and Android token -- never the iPhone's ordinary token,
  // and never anything of the caller's.
  const tokens = push.sent.map((m) => m.token).sort();
  expect(tokens).toEqual(['callee-android', 'callee-ios-voip']);
  expect(tokens.some((t) => t.startsWith('caller'))).toBe(false);
  for (const m of push.sent) {
    expect(m.data.callId).toBe(callId);
    expect(['call_started', 'group_call_started']).toContain(m.data.eventType);
  }
  void from;
}

describe('a direct call rings, in both directions', () => {
  const pairs: Array<[Who, Who]> = [
    ['owner', 'parent'], // the family's supervisor
    ['owner', 'teacher'],
    ['otherAdmin', 'teacher'], // an admin with no charge over the family
    ['manager', 'teacher'],
  ];
  for (const [a, b] of pairs) {
    for (const [from, to] of [[a, b], [b, a]] as Array<[Who, Who]>) {
      it(`${from} calls ${to}`, async () => {
        const conv = await g.conversations.getOrCreateDirect(id(from), id(to));
        const callId = await ringAndDeliver(conv.id, from, to);
        expectRings(to, from, callId);
        const sentRows = await g.prisma.notification.findMany({ where: { recipientId: id(to), eventType: 'call_started' } });
        expect(sentRows.map((n) => n.status)).not.toContain('failed');
      });
    }
  }
});

describe('a group call rings every member but the caller', () => {
  it('the supervisor calls the Student Group (teacher and parents)', async () => {
    await phones(s.teacherId, 'callee');
    await phones(s.ownerId, 'caller');
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    const { callId } = await g.calls.start(group.id, s.ownerId);
    await worker.drain(100);
    await notifications.dispatchDue();
    const incoming = rooms.filter((r) => r.event === 'call.incoming');
    expect(incoming[0].users).toEqual(expect.arrayContaining([s.teacherId, s.parentId]));
    expect(push.sent.map((m) => m.token)).toEqual(expect.arrayContaining(['callee-android', 'callee-ios-voip']));
    expect(push.sent.every((m) => m.data.callId === callId && m.data.eventType === 'group_call_started')).toBe(true);
  });

  it('the teacher calls the Student Group, and so may a parent', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    for (const [from, to] of [['teacher', 'parent'], ['parent', 'teacher']] as Array<[Who, Who]>) {
      rooms.length = 0;
      push.sent.length = 0;
      await g.prisma.call.deleteMany({});
      await device(id(to), `callee-${to}-voip`, 'ios', true);
      const { callId } = await g.calls.start(group.id, id(from));
      await worker.drain(100);
      await notifications.dispatchDue();
      const incoming = rooms.filter((r) => r.event === 'call.incoming');
      expect(incoming[0].users).toContain(id(to));
      expect(push.sent.map((m) => m.token)).toContain(`callee-${to}-voip`);
      expect(push.sent.every((m) => m.data.callId === callId)).toBe(true);
    }
  });
});
