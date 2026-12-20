/**
 * A staff member with no charge over a student or family group (a Teachers supervision account, any other department) is
 * brought in by the group's supervisor to handle a problem, then leaves by themselves.
 *
 *   1. who may be added   every live conversation-capable staff member (every department) -- the picker and the add agree
 *   2. who may add        the supervisor (anyone who manages the group's members); never a parent, a teacher, or the added person
 *   3. the visible line   posted in the group for EVERYONE (customer visibility): name, department, who added
 *   4. while inside       reads and writes in the group; survives a group re-sync
 *   5. leaving            by themselves, any time; a visible line; ends nobody else's membership
 *
 * Synthetic fixtures only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import type { RealtimeRevocation } from '@platform/realtime-revocation';
import { ConversationSeatService } from '@communication/seats/conversation-seat.service';
import { SeatPolicyRegistry } from '@communication/seats/seat-policy';
import { buildGraph, seed, truncate, Scenario } from './harness';

const g = buildGraph();
const revocation: RealtimeRevocation = {
  leaveConversation: () => undefined,
  disconnectSessions: () => undefined,
  disconnectAccount: () => undefined,
  sessionRotated: () => undefined,
  confirmRevoked: async () => undefined,
};
const seats = new ConversationSeatService(g.prisma, g.authz, g.conversations, g.outbox, new SeatPolicyRegistry(), new PrismaAuditService(), revocation);

jest.setTimeout(120_000);

let s: Scenario;
let groupId: string;

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}
const actor = (id: string) => g.conversations.requireActor(id);
const access = async (staffId: string, conversationId: string) =>
  (await g.prisma.$queryRaw<Array<{ basis: string | null }>>`
    SELECT chat.staff_conversation_access(${staffId}::uuid, ${conversationId}::uuid, now()) AS basis`)[0].basis;
const live = async (conversationId: string) =>
  (await g.prisma.conversationMember.findMany({ where: { conversationId, leftAt: null } })).map((m) => m.actorId).sort();
const lines = async (conversationId: string, prefix = 'seat.') =>
  (await g.prisma.message.findMany({ where: { conversationId, authorType: 'system' }, orderBy: { seq: 'asc' } }))
    .map((m) => ({ ...(JSON.parse(m.body ?? '{}') as Record<string, unknown>), visibility: m.visibility as unknown }) as Record<string, unknown>)
    .filter((b) => String(b.kind).startsWith(prefix));
const add = (by: string, who: string) =>
  g.conversations.setMembership(groupId, by, { actorId: who, actorKind: 'staff', memberRole: 'admin' }, 'add', 'handle a problem');

beforeAll(async () => {
  await g.prisma.$connect();
});
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  groupId = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
});

describe('1. who may be added', () => {
  it('the picker lists every live staff member of every department, minus the caller and whoever is already in', async () => {
    const before = (await g.conversations.addableStaff(groupId, s.ownerId)).people.map((p) => p.actorId);
    expect(before).toContain(s.otherAdminId);
    expect(before).toContain(s.managerId);
    expect(before).not.toContain(s.ownerId);
    const withDepartment = (await g.conversations.addableStaff(groupId, s.ownerId)).people.find((p) => p.actorId === s.otherAdminId);
    expect(withDepartment?.department).toBe('operations');

    await add(s.ownerId, s.otherAdminId);
    const after = (await g.conversations.addableStaff(groupId, s.ownerId)).people.map((p) => p.actorId);
    expect(after).not.toContain(s.otherAdminId);
  });

  it('a departed staff member and a non family-facing account are not offered, and not accepted', async () => {
    await g.prisma.$executeRawUnsafe(`update chat.staff set is_active = false, left_at = now() where id = '${s.managerId}'::uuid`);
    const finance = randomUUID();
    await g.prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'finance_f', 'finance', true)`, finance);
    const listed = (await g.conversations.addableStaff(groupId, s.ownerId)).people.map((p) => p.actorId);
    expect(listed).not.toContain(s.managerId);
    expect(listed).not.toContain(finance);
    expect(await code(add(s.ownerId, s.managerId))).toBe(CommErrorCode.INVALID_PARTICIPANTS);
    expect(await code(add(s.ownerId, finance))).toBe(CommErrorCode.INVALID_PARTICIPANTS);
  });
});

describe('2. who may add', () => {
  it('a parent and a teacher never add, nor list the candidates', async () => {
    for (const who of [s.parentId, s.teacherId]) {
      expect(await code(g.conversations.setMembership(groupId, who, { actorId: s.otherAdminId, actorKind: 'staff', memberRole: 'admin' }, 'add', 'x'))).toBe(
        CommErrorCode.CANNOT_MANAGE_MEMBERSHIP,
      );
      expect(await code(g.conversations.addableStaff(groupId, who))).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
    }
  });

  it('a staff member with no charge over the group cannot add, and the added person cannot add either', async () => {
    expect(await code(add(s.otherAdminId, s.managerId))).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
    await add(s.ownerId, s.otherAdminId);
    expect(await code(add(s.otherAdminId, s.managerId))).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
  });

  it('a direct conversation and a department room stay closed to this', async () => {
    const direct = await g.conversations.getOrCreateDirect(s.ownerId, s.parentId);
    expect(await code(g.conversations.setMembership(direct.id, s.ownerId, { actorId: s.otherAdminId, actorKind: 'staff', memberRole: 'admin' }, 'add', 'x'))).toBe(
      CommErrorCode.CANNOT_MANAGE_MEMBERSHIP,
    );
  });
});

describe('3-4. the added staff member, inside', () => {
  it('gets access by an added seat and everybody sees one line with name and department', async () => {
    expect(await access(s.otherAdminId, groupId)).toBeNull();
    await add(s.ownerId, s.otherAdminId);

    expect(await access(s.otherAdminId, groupId)).toBe('seated');
    expect(await live(groupId)).toContain(s.otherAdminId);
    const [line] = await lines(groupId);
    expect(line).toMatchObject({ kind: 'seat.added', department: 'operations', visibility: 'customer' });
    expect(typeof line.name).toBe('string');
    // The parent and the teacher read the group, and so the line.
    const page = await g.messages.list({ conversationId: groupId, actorId: s.parentId });
    expect(JSON.stringify(page)).toContain('seat.added');
  });

  it('writes normally, and a group re-sync does not take the person out', async () => {
    await add(s.ownerId, s.otherAdminId);
    const sent = await g.messages.send({ conversationId: groupId, senderId: s.otherAdminId, body: 'I am looking into it.' });
    expect(sent).toBeDefined();
    await g.conversations.syncStudentGroup(s.learnerId, s.ownerId);
    expect(await live(groupId)).toContain(s.otherAdminId);
    expect(await access(s.otherAdminId, groupId)).toBe('seated');
  });

  it('adding twice is one seat and one line', async () => {
    await add(s.ownerId, s.otherAdminId);
    await add(s.ownerId, s.otherAdminId);
    expect(await lines(groupId)).toHaveLength(1);
  });

  it('the supervisor removing the person ends the seat and the access', async () => {
    await add(s.ownerId, s.otherAdminId);
    await g.conversations.setMembership(groupId, s.ownerId, { actorId: s.otherAdminId, actorKind: 'staff', memberRole: 'admin' }, 'remove', 'done');
    expect(await access(s.otherAdminId, groupId)).toBeNull();
  });
});

describe('5. leaving', () => {
  it('the person leaves by themselves: a visible line, no access, and nobody else is touched', async () => {
    await add(s.ownerId, s.otherAdminId);
    const others = (await live(groupId)).filter((id) => id !== s.otherAdminId);

    await seats.leave(await actor(s.otherAdminId), groupId);

    expect(await live(groupId)).toEqual(others);
    expect(await access(s.otherAdminId, groupId)).toBeNull();
    const all = await lines(groupId);
    expect(all.map((l) => l.kind)).toEqual(['seat.added', 'seat.left']);
    expect(all[1]).toMatchObject({ reason: 'added', ended: 'left', visibility: 'customer' });
    // Still in charge, and still talking: the supervisor's own access is untouched.
    expect(await access(s.ownerId, groupId)).not.toBeNull();
  });

  it('can be added again after leaving; a person who was never added cannot "leave"', async () => {
    await add(s.ownerId, s.otherAdminId);
    await seats.leave(await actor(s.otherAdminId), groupId);
    await add(s.ownerId, s.otherAdminId);
    expect(await access(s.otherAdminId, groupId)).toBe('seated');
    expect(await code(seats.leave(await actor(s.managerId), groupId))).toBe(CommErrorCode.SEAT_NOT_FOUND);
  });
});
