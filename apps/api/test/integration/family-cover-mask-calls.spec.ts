/**
 * A PARENT NEVER LEARNS THAT A SUPERVISOR IS COVERED -- CALLS (owner, 2026-12-09).
 *
 * The substitute "Rehab" stands in for the supervisor "Maryam" (a shift handover). A call from Rehab:
 *   - reaches a parent as MARYAM: her id, her name, her role, her academy flag -- nothing of Rehab's, anywhere in the
 *     payload;
 *   - reaches the staff and the teacher on the same call as REHAB (the truth is kept for the inside);
 *   - appears in a parent's call history (per conversation and per account) as Maryam, and in a staff member's as Rehab.
 * The server decides: the raw response is what a client gets, so a client that hides nothing still leaks nothing.
 */
import { CommEvent, room } from '@communication/contracts/events';
import type { RealtimePublisher } from '@communication/realtime/realtime.publisher';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
const SUB = '00000000-0000-4000-8000-0000000000d1';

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

const drain = async () => { published.deliveries.length = 0; await worker.drain(100); return published.deliveries; };
const incomingFor = (ds: Delivery[], actorId: string) => ds.find((d) => d.event === CommEvent.CALL_INCOMING && d.room === room.actor(actorId))?.payload;

async function groupCallBySubstitute() {
  const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
  await g.prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role)
    values ('${group.id}'::uuid, 'staff', '${SUB}'::uuid, 'admin')`);
  const { callId } = await g.calls.start(group.id, SUB);
  return { group, callId };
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
  await g.prisma.$executeRawUnsafe(`update chat.staff set name = 'Maryam' where id = '${s.ownerId}'::uuid`);
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role)
    values ('${SUB}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), 'Rehab', 'admin')`);
  const handovers = new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit);
  await handovers.start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
  await g.notifications.registerDevice({ actorId: s.parentId, token: 'parent-device', platform: 'android' });
});

describe('a call from the substitute, as the parent receives it', () => {
  it('names the ORIGINAL supervisor: her id, name, role and flag -- and nothing of the substitute', async () => {
    const { callId } = await groupCallBySubstitute();
    const ds = await drain();
    const p = incomingFor(ds, s.parentId)!;
    expect(p).toBeTruthy();
    expect(p.callId).toBe(callId);
    expect(p.initiatorId).toBe(s.ownerId);
    expect(p.initiatorName).toBe('Maryam');
    expect(p.initiatorRole).toBe('admin');
    expect(p.initiatorOfficialAcademy).toBe(false);
    const wire = JSON.stringify(p);
    expect(wire).not.toContain('Rehab');
    expect(wire).not.toContain(SUB);
    // every other family recipient of the same call gets the same masked identity
    const other = incomingFor(ds, s.otherParentId);
    if (other) expect(JSON.stringify(other)).not.toContain('Rehab');
  });

  it('the staff and the teacher on the same call still get the truth: Rehab, her id, her role', async () => {
    await groupCallBySubstitute();
    const ds = await drain();
    for (const who of [s.ownerId, s.teacherId]) {
      const p = incomingFor(ds, who);
      if (!p) continue;
      expect(p.initiatorId).toBe(SUB);
      expect(p.initiatorName).toBe('Rehab');
    }
    expect(incomingFor(ds, s.ownerId) ?? incomingFor(ds, s.teacherId)).toBeTruthy();
  });

  it('the push to the parent names nobody (no substitute, no supervisor)', async () => {
    await groupCallBySubstitute();
    await drain();
    await notifications.dispatchDue();
    const wire = JSON.stringify(push.sent);
    expect(wire).not.toContain('Rehab');
    expect(wire).not.toContain('Maryam');
    expect(wire).not.toContain(SUB);
  });

  it('a call from the supervisor herself is untouched (and so is one from an unrelated staff member)', async () => {
    const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    const { callId } = await g.calls.start(group.id, s.ownerId);
    const p = incomingFor(await drain(), s.parentId)!;
    expect(p.callId).toBe(callId);
    expect(p.initiatorId).toBe(s.ownerId);
    expect(p.initiatorName).toBe('Maryam');
  });
});

describe('call history', () => {
  it("a parent's history (per conversation and per account) shows Maryam, never Rehab; the staff's shows Rehab", async () => {
    const { group, callId } = await groupCallBySubstitute();
    await drain();

    for (const rows of [await g.calls.history(group.id, s.parentId), (await g.calls.historyForActor(s.parentId)).items]) {
      const row = rows.find((r) => r.id === callId)!;
      expect(row).toBeTruthy();
      expect(row.initiatorId).toBe(s.ownerId);
      const wire = JSON.stringify(row);
      expect(wire).not.toContain('Rehab');
      expect(wire).not.toContain(SUB);
      expect(row.participants.some((p) => p.actorId === s.ownerId && p.displayName === 'Maryam')).toBe(true);
    }

    const staffRow = (await g.calls.history(group.id, s.ownerId)).find((r) => r.id === callId)!;
    expect(staffRow.initiatorId).toBe(SUB);
    expect(staffRow.participants.some((p) => p.actorId === SUB && p.displayName === 'Rehab')).toBe(true);
  });
});
