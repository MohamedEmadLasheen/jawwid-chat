/**
 * EVERY CHAT HAS A CALL BUTTON, FOR EVERY ROLE (owner, 2026-12-09, PD-69).
 *
 * The rule: anyone who can open a conversation can call in it. The button is drawn from
 * `GET /conversations/:id/call-capability` (callCapability), so "the button exists" is "callCapability says canCall".
 * For each role this spec lists the conversations the role CAN open (read access, asserted, not assumed) and proves the
 * capability is yes in every one of them; the conversations the role cannot open answer with the read refusal, never a
 * capability answer (it is not an oracle).
 *
 * Negatives that must stay: an archived conversation, another organisation, an explicit deny on calls.use (the route
 * guard: test/unit/authorization/call-capability-deny.spec.ts), BR-1 and a conversation with nobody else in it.
 * A student has no account of its own in the API (a learner is a record, the child is not an actor), so there is no
 * student role to test: the family's account is the parent's.
 *
 * Real database, real services. Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import type { RealtimeRevocation } from '@platform/realtime-revocation';
import { ConversationSeatService } from '@communication/seats/conversation-seat.service';
import { SeatPolicyRegistry } from '@communication/seats/seat-policy';
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { activateBackup, buildGraph, legacyTeacherParentDirect, seed, truncate, Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const SEAT_REASON = 'spec_call_seat';
const registry = new SeatPolicyRegistry();
const revocation: RealtimeRevocation = {
  leaveConversation: () => undefined,
  disconnectSessions: () => undefined,
  disconnectAccount: () => undefined,
  sessionRotated: () => undefined,
  confirmRevoked: async () => undefined,
};
const seats = new ConversationSeatService(g.prisma, g.authz, g.conversations, g.outbox, registry, audit, revocation);
registry.register({
  reason: SEAT_REASON,
  canJoin: async (actor, conv) => {
    const [row] = await g.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT chat.callseat_spec_allowed(${actor.actorId}::uuid, ${conv.id}::uuid, now()) AS ok`;
    return row?.ok
      ? { allowed: true, onBehalfMode: null, moderation: 'published' }
      : { allowed: false, code: CommErrorCode.CONVERSATION_NOT_FOUND, reason: 'conversation not found' };
  },
  roleLabel: () => 'supervisor',
});

let s: Scenario;
const SUB = '00000000-0000-4000-8000-0000000000f1';
let superId: string;
let group: string; // the student group: the teacher, the parent and the supervisor are members
let parentDirect: string; // the supervisor's private chat with the parent
let teacherDirect: string; // the supervisor's private chat with the teacher (staff-private, DEC-20; open to a handover's substitute, DEC-25)
let staffDirect: string; // the supervisor's private chat with a colleague (staff-private: two members alone, even for a substitute)

beforeAll(async () => {
  await g.prisma.$connect();
  await g.prisma.$executeRawUnsafe(`create table if not exists chat.callseat_spec_allow (staff_id uuid not null, conversation_id uuid not null)`);
  await g.prisma.$executeRawUnsafe(`
    create or replace function chat.callseat_spec_allowed(p_staff uuid, p_conversation uuid, p_at timestamptz)
    returns boolean language sql stable as $$
      select exists (select 1 from chat.callseat_spec_allow a where a.staff_id = p_staff and a.conversation_id = p_conversation)
    $$`);
  await g.prisma.$executeRawUnsafe(`
    insert into chat.seat_reason (reason, grants_access, allowed_in_direct, eligibility_fn, idle_days)
    values ('${SEAT_REASON}', true, false, 'chat.callseat_spec_allowed(uuid, uuid, timestamptz)'::regprocedure, 14)
    on conflict (reason) do nothing`);
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'cbr-%'`);
  await g.prisma.$executeRawUnsafe(`delete from chat.seat_reason where reason = '${SEAT_REASON}'`);
  await g.prisma.$executeRawUnsafe(`drop function if exists chat.callseat_spec_allowed(uuid, uuid, timestamptz)`);
  await g.prisma.$executeRawUnsafe(`drop table if exists chat.callseat_spec_allow`);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRawUnsafe(`delete from chat.organization where slug like 'cbr-%'`);
  await g.prisma.$executeRawUnsafe(`truncate chat.callseat_spec_allow`);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role)
    values ('${SUB}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), 'Rehab', 'admin')`);
  superId = randomUUID();
  await g.prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(`select set_config('chat.provisioning_super_admin', 'on', true)`);
    await tx.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ('${superId}'::uuid, 'super_s', 'super_admin', true)`);
  });
  group = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
  parentDirect = (await g.conversations.getOrCreateDirect(s.parentId, s.ownerId)).id;
  teacherDirect = (await g.conversations.getOrCreateDirect(s.teacherId, s.ownerId)).id;
  staffDirect = (await g.conversations.getOrCreateDirect(s.managerId, s.ownerId)).id;
});

/** May this actor OPEN this conversation (read access, the same decision the read path makes)? */
async function canOpen(actorId: string, conversationId: string): Promise<boolean> {
  const actor = await g.conversations.requireActor(actorId);
  const conv = await g.conversations.requireConversation(conversationId);
  const membership = await g.conversations.membershipOf(conv.id, actor.actorId);
  return (await g.conversations.canReadResolved(actor, conv, membership)).allowed;
}

/** What the button would do: true when the capability says yes; the read refusal's code when the actor cannot open it. */
async function button(actorId: string, conversationId: string): Promise<boolean | string> {
  try {
    return (await g.calls.callCapability(conversationId, actorId)).canCall;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
}

async function refusal(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

describe('the call button exists in every conversation a role can open', () => {
  /** [role, who, the conversations that role opens, the ones it does not] -- built lazily, after the scenario is seeded. */
  const roles: Array<[string, () => Promise<string>, () => string[], () => string[]]> = [
    ['super admin', async () => superId, () => [group, parentDirect, teacherDirect], () => []],
    ['supervisor (the conversations\' own)', async () => s.ownerId, () => [group, parentDirect, teacherDirect], () => []],
    [
      'substitute supervisor (shift handover)',
      async () => {
        await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
        return SUB;
      },
      // A live handover covers the primary's private chats with a teacher (DEC-25, merged after this spec was written), so the
      // substitute opens that one and gets the button; a staff-to-staff chat is still open to its two members alone (DEC-20).
      () => [group, parentDirect, teacherDirect],
      () => [staffDirect],
    ],
    [
      'substitute supervisor (PD-33 cover backup)',
      async () => {
        await activateBackup(g.prisma, s.ownerId, s.otherAdminId);
        return s.otherAdminId;
      },
      // An ACTIVE backup and the department manager may READ the supervisor's teacher channel (a scope basis), so they
      // open it, and with it get the button: a 1:1 between two other people (a group call, below).
      () => [group, parentDirect, teacherDirect],
      () => [],
    ],
    ['department manager', async () => s.managerId, () => [group, parentDirect, teacherDirect], () => []],
    [
      'supervisor on a seat',
      async () => {
        await g.prisma.$executeRawUnsafe(`insert into chat.callseat_spec_allow (staff_id, conversation_id) values ('${s.otherAdminId}'::uuid, '${group}'::uuid)`);
        await seats.join(await g.conversations.requireActor(s.otherAdminId), group, { reason: SEAT_REASON });
        return s.otherAdminId;
      },
      () => [group],
      () => [parentDirect, teacherDirect],
    ],
    ['teacher', async () => s.teacherId, () => [group, teacherDirect], () => [parentDirect]],
    ['parent', async () => s.parentId, () => [group, parentDirect], () => [teacherDirect]],
  ];

  it.each(roles.map((r) => [r[0], r] as const))('%s', async (_name, [, who, opens, closed]) => {
    const actorId = await who();
    for (const conversationId of opens()) {
      expect({ opens: await canOpen(actorId, conversationId) }).toEqual({ opens: true });
      expect({ conversationId, button: await button(actorId, conversationId) }).toEqual({ conversationId, button: true });
    }
    // Not an oracle: a conversation the role cannot open answers with the read refusal, never a capability answer.
    for (const conversationId of closed()) {
      expect(await canOpen(actorId, conversationId)).toBe(false);
      expect(typeof (await button(actorId, conversationId))).toBe('string');
    }
  });

  it('a student has no account of its own: the child is a learner record, so there is no role to give a button to', async () => {
    expect(await g.prisma.$queryRaw<Array<{ n: bigint }>>`select count(*)::bigint as n from chat.learner where id = ${s.learnerId}::uuid`).toEqual([{ n: 1n }]);
    expect(await g.conversations.requireActor(s.learnerId).catch(() => null)).toBeNull();
  });
});

describe('a substitute who can open a group can start a call there', () => {
  it('is seated on the call (not in the chat), rings the members, and can answer and join it', async () => {
    await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
    expect(await g.conversations.membershipOf(group, SUB)).toBeNull(); // not a member: only a handover
    expect(await g.calls.callCapability(group, SUB)).toMatchObject({ canCall: true, code: null });

    const { callId } = await g.calls.start(group, SUB);
    const call = await g.prisma.call.findUniqueOrThrow({ where: { id: callId }, include: { participants: true } });
    expect(call.type).toBe('group');
    expect(call.initiatorId).toBe(SUB);
    const members = (await g.prisma.conversationMember.findMany({ where: { conversationId: group, leftAt: null, isSilent: false } })).map((m) => m.actorId);
    expect(members).toEqual(expect.arrayContaining([s.ownerId, s.parentId, s.teacherId]));
    expect(call.participants.map((p) => p.actorId).sort()).toEqual([...members, SUB].sort()); // the members, and her
    expect(await g.conversations.membershipOf(group, SUB)).toBeNull(); // a seat on the call, never membership
    expect(await g.prisma.outboxEvent.count({ where: { type: 'call.incoming' } })).toBe(1);
    await expect(g.calls.issueToken(callId, SUB)).resolves.toEqual(expect.objectContaining({ token: expect.any(String) }));
    await g.calls.accept(callId, s.parentId);
    expect((await g.prisma.call.findUniqueOrThrow({ where: { id: callId } })).status).toBe('active');
  });

  it('a non-member in a two-person private chat makes it a GROUP call: the two members are rung and the caller is the third seat', async () => {
    await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
    const { callId } = await g.calls.start(parentDirect, SUB);
    const call = await g.prisma.call.findUniqueOrThrow({ where: { id: callId }, include: { participants: true } });
    expect(call.type).toBe('group');
    expect(call.participants.map((p) => p.actorId).sort()).toEqual([SUB, s.ownerId, s.parentId].sort());
  });
});

describe('the capability says what the button starts: callType', () => {
  it('a direct chat that stays direct, a direct chat that becomes a group call, and a group conversation', async () => {
    await new ShiftHandoverService(g.prisma, g.conversations, g.authz, g.audit).start(s.ownerId, { primaryStaffId: s.ownerId, substituteStaffId: SUB });
    // a member of the two-person chat: a direct call
    expect(await g.calls.callCapability(parentDirect, s.parentId)).toEqual({ canCall: true, code: null, callType: 'direct' });
    expect(await g.calls.callCapability(parentDirect, s.ownerId)).toEqual({ canCall: true, code: null, callType: 'direct' });
    // the same chat, for someone who is not one of its two: a third seat, so a group call
    expect(await g.calls.callCapability(parentDirect, SUB)).toEqual({ canCall: true, code: null, callType: 'group' });
    expect(await g.calls.callCapability(parentDirect, superId)).toEqual({ canCall: true, code: null, callType: 'group' });
    // a group conversation: a group call, for a member and for a non-member
    expect(await g.calls.callCapability(group, s.parentId)).toEqual({ canCall: true, code: null, callType: 'group' });
    expect(await g.calls.callCapability(group, SUB)).toEqual({ canCall: true, code: null, callType: 'group' });
    // and start() makes exactly the call the capability promised
    const { callId } = await g.calls.start(parentDirect, SUB);
    expect((await g.prisma.call.findUniqueOrThrow({ where: { id: callId } })).type).toBe('group');
    // a refusal carries no callType
    expect(await g.calls.callCapability(parentDirect, s.teacherId).catch((e: CommError) => e.code)).toEqual(expect.any(String));
  });
});

describe('what stays refused', () => {
  it('an archived conversation, for everyone who could otherwise call', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.conversation set archived_at = now() where id = '${group}'::uuid`);
    for (const who of [s.ownerId, superId, s.teacherId, s.parentId]) {
      expect(await g.calls.callCapability(group, who)).toEqual({ canCall: false, code: CommErrorCode.CONVERSATION_ARCHIVED });
      expect(await refusal(g.calls.start(group, who))).toBe(CommErrorCode.CONVERSATION_ARCHIVED);
    }
    expect(await g.prisma.call.count()).toBe(0);
  });

  it('another organisation: a staff member and a parent of org B read the conversation as if it did not exist', async () => {
    const org = randomUUID();
    const adminB = randomUUID();
    const familyB = randomUUID();
    const contactB = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ('${org}'::uuid, 'cbr-${org.slice(0, 8)}', 'org_b')`);
    await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active, organization_id) values ('${adminB}'::uuid, 'admin_b1', 'admin', true, '${org}'::uuid)`);
    await g.prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language, organization_id) values ('${familyB}'::uuid, 'family_b', '${adminB}'::uuid, 'ar', '${org}'::uuid)`);
    await g.prisma.$executeRawUnsafe(`insert into chat.contact (id, family_id, name, role_preset, can_message, is_active, organization_id)
      values ('${contactB}'::uuid, '${familyB}'::uuid, 'parent_b1', 'primary_guardian', true, true, '${org}'::uuid)`);
    const before = await g.prisma.call.count();
    for (const outsider of [adminB, contactB]) {
      expect(await refusal(g.calls.start(group, outsider))).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
      expect(await button(outsider, group)).toBe(CommErrorCode.CONVERSATION_NOT_FOUND);
    }
    expect(await g.prisma.call.count()).toBe(before);
  });

  it('BR-1: a direct chat that pairs a teacher with a parent is still refused, to every role, in a call as in a message', async () => {
    const legacy = await legacyTeacherParentDirect(g.prisma, s.teacherId, s.parentId, s.familyId);
    for (const who of [s.teacherId, s.parentId, superId, s.ownerId]) {
      expect(await button(who, legacy)).toEqual(expect.not.stringMatching(/^$/));
      expect(await button(who, legacy)).not.toBe(true);
    }
  });

  it('a conversation with nobody else in it has no call', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.conversation_member set left_at = now() where conversation_id = '${parentDirect}'::uuid and actor_id = '${s.parentId}'::uuid`);
    expect(await g.calls.callCapability(parentDirect, s.ownerId)).toEqual({ canCall: false, code: CommErrorCode.INVALID_PARTICIPANTS });
    expect(await refusal(g.calls.start(parentDirect, s.ownerId))).toBe(CommErrorCode.INVALID_PARTICIPANTS);
  });
});
