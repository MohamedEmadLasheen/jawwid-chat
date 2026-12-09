/**
 * A PARENT NEVER LEARNS THAT A SUPERVISOR IS COVERED -- INSIDE THE CALL (owner, 2026-12-09).
 *
 * The substitute "Rehab" stands in for the supervisor "Maryam" (a shift handover). On the call itself:
 *   - the name Rehab carries in the media room is MARYAM's (her identity stays her own: it has to be unique in the room);
 *   - the media-presence events ("joined" / "left") reach a PARENT as the supervisor, and the supervisor is announced ONCE:
 *     if Maryam is already in the room, her colleague's arrival or departure is not announced to the family at all;
 *   - everyone else (staff, the teacher) gets the events as they are;
 *   - the call history shows the supervisor once, never twice (also covered in family-cover-mask-calls.spec.ts).
 */
import { CommEvent, room } from '@communication/contracts/events';
import type { RealtimePublisher } from '@communication/realtime/realtime.publisher';
import { OutboxWorker } from '@communication/outbox/outbox.worker';
import { OutboxService } from '@communication/outbox/outbox.service';
import { NotificationService } from '@communication/notifications/notification.service';
import type { PushMessage, PushProvider, PushResult } from '@communication/notifications/push.provider';
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
let s: Scenario;
const SUB = '00000000-0000-4000-8000-0000000000e1';

interface Delivery { room: string; event: string; payload: Record<string, unknown>; except?: string[] }
class Recording implements RealtimePublisher {
  readonly deliveries: Delivery[] = [];
  async toThread(threadId: string, event: string, payload: unknown) {
    this.deliveries.push({ room: room.conversation(threadId), event, payload: payload as Record<string, unknown> });
  }
  async toThreadAudience(threadId: string, event: string, payload: unknown, audience: { exceptActors?: string[] }) {
    this.deliveries.push({ room: room.conversation(threadId), event, payload: payload as Record<string, unknown>, except: audience.exceptActors });
  }
  async toUsers(actorIds: string[], event: string, payload: unknown) {
    for (const id of actorIds) this.deliveries.push({ room: room.actor(id), event, payload: payload as Record<string, unknown> });
  }
}
class NoPush implements PushProvider {
  async send(_m: PushMessage): Promise<PushResult> { return { ok: true }; }
}
const published = new Recording();
let worker: OutboxWorker;
const outbox = new OutboxService();

const drain = async () => {
  published.deliveries.length = 0;
  await g.prisma.outboxEvent.updateMany({ where: { status: 'pending' }, data: { availableAt: new Date(Date.now() - 1000) } });
  await worker.drain(100);
  return published.deliveries.filter((d) => d.event === CommEvent.CALL_PARTICIPANT_JOINED || d.event === CommEvent.CALL_PARTICIPANT_LEFT);
};

async function callBySubstitute() {
  const group = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
  await g.prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role)
    values ('${group.id}'::uuid, 'staff', '${SUB}'::uuid, 'admin')`);
  const { callId } = await g.calls.start(group.id, SUB);
  return { group, callId };
}
const presence = (type: string, callId: string, conversationId: string, actorId: string) =>
  g.prisma.$transaction((tx) => outbox.enqueue(tx, type as typeof CommEvent.CALL_PARTICIPANT_JOINED, { callId, conversationId, actorId }));
const tokenName = async (callId: string, actorId: string) => {
  const t = await g.calls.issueToken(callId, actorId);
  return (JSON.parse(Buffer.from(t.token.split('.')[1]!, 'base64url').toString()) as { name?: string }).name;
};

beforeAll(async () => {
  await g.prisma.$connect();
  worker = new OutboxWorker(g.prisma, new NotificationService(g.prisma, g.templates, g.quietHours, g.config, new NoPush()), published, g.identity);
});
afterAll(async () => { await g.prisma.$disconnect(); });
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  await g.prisma.$executeRawUnsafe(`update chat.staff set name = 'Maryam' where id = '${s.ownerId}'::uuid`);
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role)
    values ('${SUB}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), 'Rehab', 'admin')`);
  await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
});

describe('the name a covering colleague carries in the media room', () => {
  it("is the supervisor's, while her identity stays her own; the supervisor's own name is unchanged", async () => {
    const { callId } = await callBySubstitute();
    expect(await tokenName(callId, SUB)).toBe('Maryam');
    expect(await tokenName(callId, s.ownerId)).toBe('Maryam');
    expect(await tokenName(callId, s.teacherId)).not.toMatch(/Rehab|Maryam/);
  });
});

describe('media presence for a covering colleague', () => {
  it('a parent hears "the supervisor joined" and everyone else "Rehab joined"; her departure likewise', async () => {
    const { group, callId } = await callBySubstitute();
    await presence(CommEvent.CALL_PARTICIPANT_JOINED, callId, group.id, SUB);
    const joined = await drain();
    const inside = joined.find((d) => d.room === room.conversation(group.id))!;
    expect(inside.payload.actorId).toBe(SUB); // the room, minus the family: the truth
    expect(inside.except).toContain(s.parentId);
    const family = joined.find((d) => d.room === room.actor(s.parentId))!;
    expect(family.payload.actorId).toBe(s.ownerId); // the supervisor
    expect(JSON.stringify(family.payload)).not.toContain(SUB);
    await presence(CommEvent.CALL_PARTICIPANT_LEFT, callId, group.id, SUB);
    const left = await drain();
    expect(left.find((d) => d.room === room.actor(s.parentId))!.payload.actorId).toBe(s.ownerId);
  });

  it('the supervisor is announced ONCE: with her already in the room, her colleague\'s arrival and departure reach the family as nothing', async () => {
    const { group, callId } = await callBySubstitute();
    await g.prisma.$executeRawUnsafe(`update chat.call_participant set media_joined_at = now() where call_id = '${callId}'::uuid and actor_id = '${s.ownerId}'::uuid`);
    await presence(CommEvent.CALL_PARTICIPANT_JOINED, callId, group.id, SUB);
    const joined = await drain();
    expect(joined.some((d) => d.room === room.actor(s.parentId))).toBe(false);
    expect(joined.find((d) => d.room === room.conversation(group.id))!.payload.actorId).toBe(SUB); // the inside still hears the truth
    await presence(CommEvent.CALL_PARTICIPANT_LEFT, callId, group.id, SUB);
    expect((await drain()).some((d) => d.room === room.actor(s.parentId))).toBe(false);
  });

  it('a person who stands in for nobody is announced as herself, to the whole room', async () => {
    const { group, callId } = await callBySubstitute();
    await presence(CommEvent.CALL_PARTICIPANT_JOINED, callId, group.id, s.teacherId);
    const ds = await drain();
    expect(ds).toHaveLength(1);
    expect(ds[0]!.payload.actorId).toBe(s.teacherId);
    expect(ds[0]!.except).toBeUndefined();
  });
});
