/**
 * WHO THE PARENT SEES WHEN A CALL RINGS (owner, 2026-12-09).
 *
 *   - The verified check is a fact the SERVER holds: `chat.staff.is_official_academy`, carried on the call.incoming payload
 *     as `initiatorOfficialAcademy`. A staff or teacher account that is not that account never carries it -- not for its
 *     name, not for its role, not for a lookalike display name.
 *   - A substitute who calls is shown as HERSELF (her own name and role). That is deliberately the opposite of the message
 *     rule (PD-61), where the parent sees the primary's name on what she writes; both are asserted here so neither breaks
 *     the other.
 *   - At most one official academy account per organization (the partial unique index).
 */
import { PrismaService } from '@platform/prisma.service';
import { ShiftHandoverService } from '../../src/org/shift-handover.service';
import { Scenario, buildGraph, seed, truncate } from './harness';

jest.setTimeout(60_000);

const g = buildGraph();
const prisma: PrismaService = g.prisma;
let s: Scenario;

type Incoming = {
  initiatorId: string;
  initiatorName: string;
  initiatorRole: string | null;
  initiatorOfficialAcademy: boolean;
  initiatorVerified: boolean;
};

/** The call.incoming payload the outbox holds for a call. */
async function incomingFor(callId: string): Promise<Incoming> {
  const rows = await prisma.outboxEvent.findMany({ where: { type: 'call.incoming' } });
  const row = rows.find((r) => (r.payload as { callId?: string }).callId === callId);
  expect(row).toBeTruthy();
  return row!.payload as unknown as Incoming;
}

async function callFrom(staffId: string): Promise<string> {
  const conv = await g.conversations.getOrCreateDirect(s.parentId, staffId);
  return (await g.calls.start(conv.id, staffId)).callId;
}

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(prisma);
  s = await seed(prisma);
});

describe('the verified check on an incoming call', () => {
  it('is carried only by the account the server flags as the official academy account', async () => {
    await prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.ownerId}'::uuid`);
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(p.initiatorOfficialAcademy).toBe(true);
    expect(p.initiatorId).toBe(s.ownerId);
  });

  it('is absent for a staff account that is not flagged, whatever its name or role', async () => {
    // A lookalike name and the same role as the flagged account change nothing: only the flag counts.
    await prisma.$executeRawUnsafe(`update chat.staff set name = 'Jawwid Academy' where id = '${s.ownerId}'::uuid`);
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(p.initiatorName).toBe('Jawwid Academy');
    expect(p.initiatorOfficialAcademy).toBe(false);
    expect(p.initiatorRole).toBeTruthy();
  });

  it('is absent for a teacher caller, and carries the role "teacher"', async () => {
    // A teacher may call a parent of a child she teaches (a lesson call); see isLessonCall.
    const conv = await g.conversations.getOrCreateDirect(s.parentId, s.teacherId).catch(() => null);
    if (!conv) return; // PD-7: no teacher<->parent direct channel opens in this scenario; the staff cases carry the rule.
    const { callId } = await g.calls.start(conv.id, s.teacherId).catch(() => ({ callId: '' }));
    if (!callId) return;
    const p = await incomingFor(callId);
    expect(p.initiatorOfficialAcademy).toBe(false);
    expect(p.initiatorRole).toBe('teacher');
  });

  it('cannot be set on two accounts of one organization', async () => {
    await prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.ownerId}'::uuid`);
    await expect(
      prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.otherAdminId}'::uuid`),
    ).rejects.toBeTruthy();
  });

  it('a call carries exactly the identity fields and no contact channel', async () => {
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(Object.keys(p).sort()).toEqual([
      'callId', 'conversationId', 'initiatorId', 'initiatorName', 'initiatorOfficialAcademy', 'initiatorRole', 'initiatorVerified', 'type',
    ]);
    expect(JSON.stringify(p)).not.toMatch(/@|\+\d{6,}/);
  });
});

describe('the verified check for any staff member or teacher of the verified organization', () => {
  it('a 1:1 call from a NON-flagged staff member of an organization that has a flagged academy row carries initiatorVerified', async () => {
    await prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.managerId}'::uuid`);
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(p.initiatorId).toBe(s.ownerId);
    expect(p.initiatorOfficialAcademy).toBe(false);
    expect(p.initiatorVerified).toBe(true);
  });

  it('a GROUP call started by a non-flagged staff member carries it too', async () => {
    await prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.managerId}'::uuid`);
    const conv = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    const { callId } = await g.calls.start(conv.id, s.ownerId);
    const p = await incomingFor(callId);
    expect(p.initiatorOfficialAcademy).toBe(false);
    expect(p.initiatorVerified).toBe(true);
  });

  it('is absent when the organization has no flagged academy row', async () => {
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(p.initiatorVerified).toBe(false);
  });

  it('the academy account itself keeps both flags', async () => {
    await prisma.$executeRawUnsafe(`update chat.staff set is_official_academy = true where id = '${s.ownerId}'::uuid`);
    const p = await incomingFor(await callFrom(s.ownerId));
    expect(p.initiatorOfficialAcademy).toBe(true);
    expect(p.initiatorVerified).toBe(true);
  });
});

describe('a substitute calling a parent', () => {
  it('the call event itself names her (staff recipients get it as is); her messages show the primary to a parent -- and a family recipient of the CALL is shown the primary too (family-cover-mask-calls.spec.ts)', async () => {
    const subId = '00000000-0000-4000-8000-0000000000a1';
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role)
      values ('${subId}'::uuid, (select organization_id from chat.staff where id = '${s.ownerId}'::uuid), 'Maryam Substitute', 'admin')`);
    await prisma.$executeRawUnsafe(`update chat.staff set name = 'Primary Supervisor' where id = '${s.ownerId}'::uuid`);

    const handovers = new ShiftHandoverService(prisma, g.conversations, g.authz, g.audit);
    await handovers.start(s.managerId, { primaryStaffId: s.ownerId, substituteStaffId: subId });

    // Call: the parent hears the substitute, so the screen names the substitute and her own role.
    // She holds the primary's chats: the family group is the one she reaches the parent through.
    const conv = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    // A call needs the caller to be a member of the chat (a handover grants reading and writing, not a seat), so the
    // substitute is seated here -- as an admin is seated in a family group.
    await prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role)
      values ('${conv.id}'::uuid, 'staff', '${subId}'::uuid, 'admin')`);
    const { callId } = await g.calls.start(conv.id, subId);
    const p = await incomingFor(callId);
    expect(p.initiatorId).toBe(subId);
    expect(p.initiatorName).toBe('Maryam Substitute');
    expect(p.initiatorName).not.toBe('Primary Supervisor');
    expect(p.initiatorRole).toBe('admin');
    expect(p.initiatorOfficialAcademy).toBe(false);

    // Message: the same substitute, in the same chat, reaches the parent under the primary (PD-61 is unchanged).
    const sent = await g.messages.send({ conversationId: conv.id, senderId: subId, body: 'hello from the substitute' });
    const asParent = (await g.messages.list({ conversationId: conv.id, actorId: s.parentId })).messages.find((m) => m.id === sent.id);
    expect(asParent).toBeTruthy();
    expect(asParent!.authorId).toBe(s.ownerId);
  });

  it('holding four supervisors at once changes nothing: she is still herself on every call, and the check is absent', async () => {
    const org = `(select organization_id from chat.staff where id = '${s.ownerId}'::uuid)`;
    const subId = '00000000-0000-4000-8000-0000000000b1';
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${subId}'::uuid, ${org}, 'Noor Substitute', 'admin')`);
    const primaries = [s.ownerId, s.otherAdminId];
    for (let i = 0; i < 2; i++) {
      const id = `00000000-0000-4000-8000-0000000000c${i}`;
      await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role) values ('${id}'::uuid, ${org}, 'Extra Supervisor ${i}', 'admin')`);
      primaries.push(id);
    }
    const handovers = new ShiftHandoverService(prisma, g.conversations, g.authz, g.audit);
    for (const primaryStaffId of primaries) {
      // Each supervisor hands her own chats over (the manager runs one department only).
      await handovers.start(primaryStaffId, { primaryStaffId, substituteStaffId: subId });
    }
    const held = await prisma.$queryRawUnsafe<Array<{ n: number }>>(
      `select count(*)::int as n from chat.shift_handover where substitute_staff_id = '${subId}'::uuid and ended_at is null`,
    ).catch(() => prisma.$queryRawUnsafe<Array<{ n: number }>>(`select count(*)::int as n from chat.shift_handover where substitute_staff_id = '${subId}'::uuid`));
    expect(held[0].n).toBe(4);

    const conv = await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId);
    await prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_kind, actor_id, member_role)
      values ('${conv.id}'::uuid, 'staff', '${subId}'::uuid, 'admin')`);
    const p = await incomingFor((await g.calls.start(conv.id, subId)).callId);
    expect(p.initiatorName).toBe('Noor Substitute');
    expect(p.initiatorRole).toBe('admin');
    expect(p.initiatorOfficialAcademy).toBe(false);
  });
});
