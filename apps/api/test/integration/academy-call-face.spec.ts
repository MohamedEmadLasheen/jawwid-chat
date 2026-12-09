/**
 * THE ACADEMY'S FACE ON A CALL, end to end on the server (owner, 2026-12-09).
 *
 * The parent's phone can only draw the academy logo, "Jawwid Academy", the blue check and the caller pill if the SERVER
 * sends them, and it sends them only when the calling account carries `chat.staff.is_official_academy`. This proves the whole
 * path through the real outbox worker: flag set -> the parent's call.incoming carries it; flag unset -> it never does.
 */
import { CommEvent, room } from '@communication/contracts/events';
import type { RealtimePublisher } from '@communication/realtime/realtime.publisher';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;

interface Delivery { room: string; event: string; payload: Record<string, unknown> }
class Recording implements RealtimePublisher {
  readonly deliveries: Delivery[] = [];
  async toThread(threadId: string, event: string, payload: unknown) {
    this.deliveries.push({ room: room.conversation(threadId), event, payload: payload as Record<string, unknown> });
  }
  async toUsers(actorIds: string[], event: string, payload: unknown) {
    for (const id of actorIds) this.deliveries.push({ room: room.actor(id), event, payload: payload as Record<string, unknown> });
  }
}
class RecordingPush implements PushProvider {
  readonly sent: PushMessage[] = [];
  async send(m: PushMessage): Promise<PushResult> { this.sent.push(m); return { ok: true }; }
}
const published = new Recording();
const push = new RecordingPush();
let worker: OutboxWorker;
let notifications: NotificationService;

async function parentSees() {
  const conv = await g.conversations.getOrCreateDirect(s.parentId, s.ownerId);
  const { callId } = await g.calls.start(conv.id, s.ownerId);
  published.deliveries.length = 0;
  await worker.drain(100);
  const incoming = published.deliveries.find((d) => d.event === CommEvent.CALL_INCOMING && d.room === room.actor(s.parentId))?.payload;
  expect(incoming).toBeTruthy();
  expect(incoming!.callId).toBe(callId);
  return incoming!;
}

beforeAll(async () => {
  await g.prisma.$connect();
  notifications = new NotificationService(g.prisma, g.templates, g.quietHours, g.config, push);
  worker = new OutboxWorker(g.prisma, notifications, published, g.identity);
});
afterAll(async () => { await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  push.sent.length = 0;
  await g.notifications.registerDevice({ actorId: s.parentId, token: 'parent-device', platform: 'android' });
  await g.prisma.$executeRawUnsafe(`update chat.staff set name = 'Maryam' where id = '${s.ownerId}'::uuid`);
});

describe('the parent receives the academy face only from the flagged account', () => {
  it('flag SET: the parent\'s call.incoming carries initiatorOfficialAcademy=true, the caller\'s name and role; the push says "Jawwid Academy ✓"', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.ownerId}'::uuid`);
    const p = await parentSees();
    expect(p.initiatorOfficialAcademy).toBe(true);
    expect(p.initiatorName).toBe('Maryam');
    expect(p.initiatorRole).toBe('admin');
    await notifications.dispatchDue();
    expect(push.sent[0].title).toBe('Jawwid Academy ✓');
    expect(push.sent[0].data.officialAcademy).toBe('1');
  });

  it('flag UNSET (every account today): initiatorOfficialAcademy=false and the push is the neutral label -- the client has nothing to draw', async () => {
    const p = await parentSees();
    expect(p.initiatorOfficialAcademy).toBe(false);
    await notifications.dispatchDue();
    expect(push.sent[0].title).not.toContain('Academy');
    expect(push.sent[0].data).not.toHaveProperty('officialAcademy');
  });
});
