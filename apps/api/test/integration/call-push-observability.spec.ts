/**
 * PD-64: a call that does not ring has to be explainable from our own records, and a late ring must be impossible.
 *   - every call push is recorded PER DEVICE (platform, app version, outcome, provider error code);
 *   - the phone's own word about the ring (posted, or not and why) is stored, from a participant's own token only;
 *   - the device state a phone reports is kept at registration and refreshed;
 *   - a call push is never sent -- and never retried -- once its ring window has passed or the call is no longer ringing.
 * Real database, real outbox worker, real NotificationService; the push provider is a scripted recorder.
 */
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import type { RealtimePublisher } from '@communication/realtime/realtime.publisher';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;

class Silent implements RealtimePublisher {
  async toThread() {}
  async toUsers() {}
}
/** Answers per token: ok unless told otherwise. */
class ScriptedPush implements PushProvider {
  readonly sent: PushMessage[] = [];
  readonly script = new Map<string, PushResult>();
  async send(m: PushMessage): Promise<PushResult> {
    this.sent.push(m);
    return this.script.get(m.token) ?? { ok: true };
  }
}
const push = new ScriptedPush();
let worker: OutboxWorker;
let notifications: NotificationService;

async function startCall() {
  const conv = await g.conversations.getOrCreateDirect(s.parentId, s.ownerId);
  const { callId } = await g.calls.start(conv.id, s.ownerId);
  await worker.drain(100);
  return callId;
}
const attempts = () => g.prisma.pushAttempt.findMany({ orderBy: { attemptedAt: 'asc' } });
const callPush = () => g.prisma.notification.findFirstOrThrow({ where: { recipientId: s.parentId, eventType: 'call_started' } });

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
  push.script.clear();
});

describe('device state at registration', () => {
  it('stores what the phone reports and refreshes it on the next registration', async () => {
    await g.notifications.registerDevice({
      actorId: s.parentId, token: 'tok-1', platform: 'android',
      state: { appVersion: '0.1.0+1', buildSha: 'c3f8eba0f', notificationsEnabled: false, callChannelImportance: 'none', callChannelSound: true, ringerMode: 'silent', dndFilter: 'priority', fullScreenOk: false },
    });
    let row = await g.prisma.deviceToken.findUniqueOrThrow({ where: { token: 'tok-1' } });
    expect(row).toMatchObject({ appVersion: '0.1.0+1', buildSha: 'c3f8eba0f', notificationsEnabled: false, callChannelImportance: 'none', ringerMode: 'silent', dndFilter: 'priority', fullScreenOk: false });
    expect(row.stateReportedAt).toBeInstanceOf(Date);

    await g.notifications.registerDevice({ actorId: s.parentId, token: 'tok-1', platform: 'android', state: { notificationsEnabled: true, callChannelImportance: 'high', ringerMode: 'normal' } });
    row = await g.prisma.deviceToken.findUniqueOrThrow({ where: { token: 'tok-1' } });
    expect(row).toMatchObject({ notificationsEnabled: true, callChannelImportance: 'high', ringerMode: 'normal', appVersion: '0.1.0+1' });
  });

  it('a registration with no state still registers (older apps)', async () => {
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'tok-old', platform: 'android' });
    const row = await g.prisma.deviceToken.findUniqueOrThrow({ where: { token: 'tok-old' } });
    expect(row.isActive).toBe(true);
    expect(row.stateReportedAt).toBeNull();
  });
});

describe('one record per call push per device', () => {
  it('two phones, two rows: one accepted, one rejected with the provider code and the token retired', async () => {
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-a', platform: 'android', state: { appVersion: '0.1.0+1' } });
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-b', platform: 'android', state: { appVersion: '0.0.9' } });
    push.script.set('phone-b', { ok: false, tokenInvalid: true, failureCode: 'FCM_UNREGISTERED' });
    const callId = await startCall();
    await notifications.dispatchDue();

    const rows = await attempts();
    expect(rows).toHaveLength(2);
    const byVersion = new Map(rows.map((r) => [r.appVersion, r]));
    expect(byVersion.get('0.1.0+1')).toMatchObject({ outcome: 'accepted', failureCode: null, platform: 'android', callId, eventType: 'call_started', tokenInvalidated: false });
    expect(byVersion.get('0.0.9')).toMatchObject({ outcome: 'rejected', failureCode: 'FCM_UNREGISTERED', tokenInvalidated: true });
    // the row points at a device, and never carries the token itself
    expect(JSON.stringify(rows)).not.toContain('phone-a');
    expect((await callPush()).status).toBe('sent'); // one phone took it
  });

  it('a transient provider failure is recorded as an error, and the token stays active', async () => {
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-a', platform: 'android' });
    push.script.set('phone-a', { ok: false, failureCode: 'FCM_UNAVAILABLE' });
    await startCall();
    await notifications.dispatchDue();
    expect(await attempts()).toMatchObject([{ outcome: 'error', failureCode: 'FCM_UNAVAILABLE', tokenInvalidated: false }]);
    expect((await g.prisma.deviceToken.findUniqueOrThrow({ where: { token: 'phone-a' } })).isActive).toBe(true);
  });

  it('only calls are recorded this way', async () => {
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-a', platform: 'android' });
    await notifications.scheduleByRule('missed_call', { recipientId: s.parentId, dedupeKey: `missed_call:${'1'.repeat(8)}-1111-4111-8111-${'2'.repeat(12)}:${s.parentId}`, variables: {} });
    await notifications.dispatchDue();
    expect(push.sent.length).toBeGreaterThan(0);
    expect(await attempts()).toHaveLength(0);
  });
});

describe('a call push is never sent after its ring', () => {
  beforeEach(() => g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-a', platform: 'android' }));

  it('inside the window it is sent', async () => {
    await startCall();
    await notifications.dispatchDue();
    expect(push.sent.map((m) => m.token)).toEqual(['phone-a']);
  });

  it('past the ring window it is NOT sent, and is not retried', async () => {
    await startCall();
    await g.prisma.$executeRawUnsafe(`update chat.notification set created_at = now() - interval '60 seconds', scheduled_at = now() - interval '1 second' where event_type = 'call_started'`);
    await notifications.dispatchDue();
    expect(push.sent).toHaveLength(0);
    expect(await callPush()).toMatchObject({ status: 'failed', failureCode: 'RING_WINDOW_PASSED' });
    await notifications.dispatchDue();
    expect(push.sent).toHaveLength(0);
  });

  it('once the call is no longer ringing it is NOT sent (answered elsewhere, ended, declined)', async () => {
    const callId = await startCall();
    await g.calls.end(callId, s.ownerId); // the caller hangs up before the push goes out
    await notifications.dispatchDue();
    expect(push.sent).toHaveLength(0);
    expect(await callPush()).toMatchObject({ status: 'failed', failureCode: 'CALL_NOT_RINGING' });
  });

  it('a failed call push is final: the smallest retry (60 s) would land after the 45 s ring, so none is scheduled', async () => {
    push.script.set('phone-a', { ok: false, failureCode: 'FCM_UNAVAILABLE' });
    await startCall();
    await notifications.dispatchDue();
    expect(await callPush()).toMatchObject({ status: 'failed', failureCode: 'PUSH_REJECTED' });
    expect(await attempts()).toHaveLength(1); // the one attempt is on record, per device
    const sent = push.sent.length;
    await g.prisma.$executeRawUnsafe(`update chat.notification set scheduled_at = now() - interval '1 second' where event_type = 'call_started'`);
    await notifications.dispatchDue();
    expect(push.sent.length).toBe(sent); // nothing retries it, however long we wait
  });

  it('an ordinary notification keeps its retries (the rule is for calls only)', async () => {
    push.script.set('phone-a', { ok: false, failureCode: 'FCM_UNAVAILABLE' });
    await notifications.scheduleByRule('missed_call', { recipientId: s.parentId, dedupeKey: `missed_call:${'1'.repeat(8)}-1111-4111-8111-${'2'.repeat(12)}:${s.parentId}`, variables: {} });
    await notifications.dispatchDue();
    const row = await g.prisma.notification.findFirstOrThrow({ where: { eventType: 'call_missed' } });
    expect(row).toMatchObject({ status: 'scheduled', failureCode: 'PUSH_REJECTED' });
  });
});

describe('the phone reports its ring', () => {
  const report = (over: Record<string, unknown> = {}) => ({ actorId: s.parentId, token: 'phone-a', outcome: 'posted', ...over });

  beforeEach(async () => {
    await g.notifications.registerDevice({ actorId: s.parentId, token: 'phone-a', platform: 'android' });
  });

  it('stores a posted ring and a not-posted one with its reason, one row per call per device (a later report replaces)', async () => {
    const callId = await startCall();
    await notifications.recordRingReport({ ...report({ outcome: 'not_posted', reason: 'notifications_denied', appVersion: '0.1.0+1' }), callId } as never);
    expect(await g.prisma.callRingReport.findMany()).toMatchObject([{ callId, actorId: s.parentId, platform: 'android', outcome: 'not_posted', reason: 'notifications_denied', appVersion: '0.1.0+1' }]);

    await notifications.recordRingReport({ ...report({ outcome: 'posted', reason: 'do_not_disturb' }), callId } as never);
    const rows = await g.prisma.callRingReport.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ outcome: 'posted', reason: 'do_not_disturb' });
  });

  it('answers a non-participant, a foreign token and an unknown call the same way: not found', async () => {
    const callId = await startCall();
    await g.notifications.registerDevice({ actorId: s.teacherId, token: 'teacher-phone', platform: 'android' });
    // the teacher is not on this call
    await expect(notifications.recordRingReport({ ...report({ token: 'teacher-phone', actorId: s.teacherId }), callId } as never)).rejects.toMatchObject({ status: 404 });
    // the parent presents the teacher's token
    await expect(notifications.recordRingReport({ ...report({ token: 'teacher-phone' }), callId } as never)).rejects.toMatchObject({ status: 404 });
    // a call that does not exist
    await expect(notifications.recordRingReport({ ...report(), callId: '99999999-9999-4999-8999-999999999999' } as never)).rejects.toMatchObject({ status: 404 });
    expect(await g.prisma.callRingReport.count()).toBe(0);
  });

  it('a wildly wrong phone clock is not stored', async () => {
    const callId = await startCall();
    await notifications.recordRingReport({ ...report({ deviceAt: new Date('2020-01-01T00:00:00Z') }), callId } as never);
    expect((await g.prisma.callRingReport.findFirstOrThrow()).deviceAt).toBeNull();
  });

  it('erasing the device takes its records with it', async () => {
    const callId = await startCall();
    await notifications.dispatchDue();
    await notifications.recordRingReport({ ...report(), callId } as never);
    expect(await g.prisma.pushAttempt.count()).toBe(1);
    await g.prisma.deviceToken.deleteMany({ where: { actorId: s.parentId } });
    expect(await g.prisma.pushAttempt.count()).toBe(0);
    expect(await g.prisma.callRingReport.count()).toBe(0);
  });
});
