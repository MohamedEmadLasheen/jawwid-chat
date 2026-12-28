/**
 * PD-93: the chat of a lesson group (conversation type class_group), on the real SQL.
 *
 *   1. create + sync     teacher, parents of live students, the group's ONE supervisor; idempotent
 *   2. membership        join, leave, two siblings, a closed group
 *   3. BR-1 + supervisor changing the supervisor swaps the admin row in one transaction; a chat with no admin cannot commit
 *   4. staff access      supervisor of the GROUP (not of its students), backup, manager, super admin; outsiders see nothing
 *   5. parent privacy    other families are one neutral label; a parent's typing is hidden; "seen by" never lists families
 *   6. shield            a phone number from a parent is held in the group chat
 *   7. the report card   posted once, as the existing lesson_report card
 *   8. guards            the database refuses a stranger as a member
 *
 * Synthetic people only (G-16).
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import type { RealtimeRevocation } from '@platform/realtime-revocation';
import { LessonGroupChatService } from '../../src/lessons/group-chat/lesson-group-chat.service';
import { OTHER_FAMILY_LABEL } from '@communication/conversations/conversation.service';
import { ShieldService } from '../../src/contact-shield/shield.service';
import { MessageService } from '@communication/messages/message.service';
import { buildGraph, seed, seedSuperAdmin, truncate, withAssignmentGate, Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const left: Array<{ ids: string[]; conv: string }> = [];
const revocation: RealtimeRevocation = {
  leaveConversation: (ids, conv) => void left.push({ ids: [...ids], conv }),
  disconnectSessions: () => undefined,
  disconnectAccount: () => undefined,
  sessionRotated: () => undefined,
  confirmRevoked: async () => undefined,
};
const posted: Array<{ conv: string; kind: string; key: string | undefined }> = [];
const lessonsStub = {
  postCardInto: async (_tx: unknown, conv: { id: string }, _l: string, _r: unknown, kind: string, _p: unknown, _lang: string, opts: { idempotencyKey?: string }) => {
    posted.push({ conv: conv.id, kind, key: opts.idempotencyKey });
    return randomUUID();
  },
};
const chat = new LessonGroupChatService(g.prisma, g.conversations, g.outbox, lessonsStub as never, g.audit, revocation);
const shield = new ShieldService(g.prisma, g.outbox, g.audit, g.identity, { get: () => g.pipeline } as never);
const messages = new MessageService(g.prisma, g.authz, g.conversations, g.outbox, g.config, g.attachments, g.audit, g.identity, undefined, g.contentFilter, shield);

let s: Scenario;
let superAdminId: string;
let familyY: string;
let parentY: string;
let learnerY: string;
let familyZ: string;
let parentZ: string;
let learnerZ: string;
let groupId: string;

const sql = (q: string, ...a: unknown[]) => g.prisma.$executeRawUnsafe(q, ...a);
const refusal = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e;
  }
};
const live = async (conversationId: string) =>
  (await g.prisma.conversationMember.findMany({ where: { conversationId, leftAt: null } })).map((m) => m.actorId).sort();
const access = async (staffId: string, conversationId: string) =>
  (await g.prisma.$queryRaw<Array<{ basis: string | null }>>`
    SELECT chat.staff_conversation_access(${staffId}::uuid, ${conversationId}::uuid, now()) AS basis`)[0].basis;
const join = (learner: string, group = groupId) =>
  sql(`insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, 50000, current_date, $3::uuid)`, group, learner, s.managerId);
const leave = (learner: string, group = groupId) =>
  sql(`update chat.lesson_group_member set left_on = current_date where group_id = $1::uuid and learner_id = $2::uuid and left_on is null`, group, learner);

beforeAll(async () => { await g.prisma.$connect(); });
afterAll(async () => {
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  await g.prisma.$executeRaw`delete from chat.org_setting where key in ('contact_shield', 'lesson_link', 'contact_shield_allowlist')`;
  left.length = 0;
  posted.length = 0;
  s = await seed(g.prisma);
  superAdminId = await seedSuperAdmin(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  // Two more families, whose children are supervised by admin_b (the group's supervisor is another matter).
  familyY = randomUUID(); parentY = randomUUID(); learnerY = randomUUID();
  familyZ = randomUUID(); parentZ = randomUUID(); learnerZ = randomUUID();
  for (const [fam, par, lea, nm] of [[familyY, parentY, learnerY, 'y'], [familyZ, parentZ, learnerZ, 'z']] as const) {
    await sql(`insert into chat.family (id, display_name, owner_id, language) values ($1::uuid, 'family_${nm}', $2::uuid, 'ar')`, fam, s.otherAdminId);
    await sql(`insert into chat.contact (id, family_id, name, role_preset, can_message, is_active) values ($1::uuid, $2::uuid, 'parent_${nm}', 'primary_guardian', true, true)`, par, fam);
    await withAssignmentGate(g.prisma, `insert into chat.learner (id, family_id, name, teacher_id) values ('${lea}'::uuid, '${fam}'::uuid, 'learner_${nm}', '${s.teacherId}'::uuid)`);
    await sql(`insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)`, lea, s.otherAdminId, s.managerId);
  }
  // The group's supervisor is the manager's own pick: admin_b, while family_x's children are admin_a's.
  groupId = randomUUID();
  await sql(
    `insert into chat.lesson_group (id, kind, name, subject, teacher_id, supervisor_id, price_minor, created_by)
     values ($1::uuid, 'monthly', 'فقه', 'fiqh', $2::uuid, $3::uuid, 50000, $4::uuid)`,
    groupId, s.teacherId, s.otherAdminId, s.managerId,
  );
  await join(s.learnerId);
  await join(learnerY);
});

describe('1-2. create and follow the group', () => {
  it('creates ONE class_group chat: the teacher, the parents of live students, the group supervisor; no family on it', async () => {
    const r = await chat.sync(groupId);
    expect(r.created).toBe(true);
    const conv = await g.prisma.conversation.findUniqueOrThrow({ where: { id: r.conversationId! } });
    expect(conv).toMatchObject({ type: 'class_group', lessonGroupId: groupId, familyId: null, title: 'فقه' });
    expect(await live(conv.id)).toEqual([s.teacherId, s.otherAdminId, s.parentId, s.otherParentId, parentY].sort());
    const supervisor = await g.prisma.conversationMember.findFirstOrThrow({ where: { conversationId: conv.id, actorId: s.otherAdminId } });
    expect(supervisor.memberRole).toBe('admin');
  });

  it('is idempotent: a second sync changes nothing and writes no new line', async () => {
    const first = await chat.sync(groupId);
    const lines = await g.prisma.message.count({ where: { conversationId: first.conversationId! } });
    const again = await chat.sync(groupId);
    expect(again).toMatchObject({ conversationId: first.conversationId, created: false, added: [], removed: [] });
    expect(await g.prisma.message.count({ where: { conversationId: first.conversationId! } })).toBe(lines);
    expect(await g.prisma.conversation.count({ where: { type: 'class_group' } })).toBe(1);
  });

  it('a student joining adds the family; leaving ends it (soft, left_at), tells the room, evicts the sockets and audits', async () => {
    const { conversationId } = await chat.sync(groupId);
    await join(learnerZ);
    const joined = await chat.sync(groupId);
    expect(joined.added).toEqual([parentZ]);
    expect(await live(conversationId!)).toContain(parentZ);

    await leave(learnerZ);
    const gone = await chat.sync(groupId);
    expect(gone.removed).toEqual([parentZ]);
    expect(left).toContainEqual({ ids: [parentZ], conv: conversationId });
    const row = await g.prisma.conversationMember.findFirstOrThrow({ where: { conversationId: conversationId!, actorId: parentZ } });
    expect(row.leftAt).not.toBeNull();
    const kinds = (await g.prisma.message.findMany({ where: { conversationId: conversationId!, authorType: 'system' } })).map((m) => JSON.parse(m.body!).kind);
    expect(kinds).toContain('group.membership_changed');
    expect(await g.prisma.outboxEvent.count({ where: { type: 'conversation.membership_changed', payload: { path: ['conversationId'], equals: conversationId! } } })).toBeGreaterThanOrEqual(3);
    expect(await g.prisma.auditLog.count({ where: { action: 'class_group.membership_synced' } })).toBeGreaterThanOrEqual(2);
  });

  it('a family with two children stays while one of them remains, and goes with the last', async () => {
    await join(s.secondLearnerId);
    const { conversationId } = await chat.sync(groupId);
    await leave(s.learnerId);
    expect((await chat.sync(groupId)).removed).toEqual([]);
    expect(await live(conversationId!)).toContain(s.parentId);
    await leave(s.secondLearnerId);
    expect((await chat.sync(groupId)).removed.sort()).toEqual([s.parentId, s.otherParentId].sort());
  });

  it('a contact who cannot message is not a member; a closed group archives its chat', async () => {
    await sql(`update chat.contact set can_message = false where id = $1::uuid`, s.otherParentId);
    const { conversationId } = await chat.sync(groupId);
    expect(await live(conversationId!)).not.toContain(s.otherParentId);
    await sql(`update chat.lesson_group set closed_at = now() where id = $1::uuid`, groupId);
    await chat.sync(groupId);
    expect((await g.prisma.conversation.findUniqueOrThrow({ where: { id: conversationId! } })).archivedAt).not.toBeNull();
    expect(await chat.chatOf(groupId)).toBeNull();
  });
});

describe('3. BR-1 and the supervisor from the group', () => {
  it('a chat with a teacher and a parent and no live admin cannot commit', async () => {
    const { conversationId } = await chat.sync(groupId);
    const err = await refusal(sql(`update chat.conversation_member set left_at = now() where conversation_id = $1::uuid and actor_id = $2::uuid`, conversationId, s.otherAdminId));
    expect(String(err)).toMatch(/BR-1/);
  });

  it('changing the supervisor swaps the admin row inside ONE transaction and the old one loses access at once', async () => {
    const { conversationId } = await chat.sync(groupId);
    expect(await access(s.otherAdminId, conversationId!)).toBe('responsible');
    let res!: Awaited<ReturnType<typeof chat.sync>>;
    await g.prisma.$transaction(async (tx) => {
      await tx.lessonGroup.update({ where: { id: groupId }, data: { supervisorId: s.ownerId } });
      res = await chat.sync(groupId, { tx });
    });
    await res.finish();
    expect(res.removed).toEqual([s.otherAdminId]);
    expect(await live(conversationId!)).toContain(s.ownerId);
    expect(await access(s.ownerId, conversationId!)).toBe('responsible');
    expect(await access(s.otherAdminId, conversationId!)).toBeNull();
  });

  it('the group supervisor runs the chat although her students belong to other supervisors; the students\' supervisor does not', async () => {
    const { conversationId } = await chat.sync(groupId);
    // admin_a supervises family_x's child, admin_b the group.
    expect(await access(s.otherAdminId, conversationId!)).toBe('responsible');
    expect(await access(s.ownerId, conversationId!)).toBeNull();
    const visible = async (id: string) =>
      (await g.prisma.$queryRaw<Array<{ id: string }>>`select id::text from chat.staff_visible_conversation_ids(${id}::uuid, now())`).map((r) => r.id);
    expect(await visible(s.otherAdminId)).toContain(conversationId);
    expect(await visible(s.ownerId)).not.toContain(conversationId);
  });
});

describe('4. staff access', () => {
  it('the department manager and the super admin reach it; a backup of the supervisor reaches it; an outsider does not', async () => {
    const { conversationId } = await chat.sync(groupId);
    expect(await access(s.managerId, conversationId!)).toBe('manager');
    expect(await access(superAdminId, conversationId!)).toBe('super_admin');
    const backup = randomUUID();
    await sql(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'backup_k', 'admin', true)`, backup);
    expect(await access(backup, conversationId!)).toBeNull();
    await sql(`insert into chat.department_member (staff_id, organization_id, department_id, position) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'backup_supervisor')`, backup, s.departmentId);
    await sql(`insert into chat.supervisor_backup (organization_id, primary_id, backup_id, created_by) values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid)`, s.otherAdminId, backup, s.managerId);
    expect(await access(backup, conversationId!)).toBe('backup');
  });

  it('a shift-handover substitute holds the group of the supervisor she covers', async () => {
    const { conversationId } = await chat.sync(groupId);
    expect(await access(s.ownerId, conversationId!)).toBeNull();
    await sql(`insert into chat.shift_handover (organization_id, primary_staff_id, substitute_staff_id, created_by) values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid)`, s.otherAdminId, s.ownerId, s.managerId);
    expect(await access(s.ownerId, conversationId!)).toBe('handover');
  });

  it('an outsider (another family\'s parent, an unrelated teacher) cannot read it', async () => {
    const { conversationId } = await chat.sync(groupId);
    for (const who of [parentZ, s.unrelatedTeacherId]) {
      const err = (await refusal(g.conversations.readWithMembers(conversationId!, who))) as CommError;
      expect(err).toBeInstanceOf(CommError);
      expect(err.code).toBe(CommErrorCode.NOT_CONVERSATION_MEMBER);
    }
    await expect(g.conversations.readWithMembers(conversationId!, s.parentId)).resolves.toBeDefined();
  });

  it('Operations and Sales may change the chat members; a plain supervisor outside the group may not; parents and teachers never', async () => {
    const { conversationId } = await chat.sync(groupId);
    const ops = randomUUID();
    await sql(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'sales_s', 'admin', true)`, ops);
    await sql(`insert into chat.department (id, kind, display_name, manager_id) values (gen_random_uuid(), 'sales', 'sales', $1::uuid)`, ops);
    expect(await g.conversations.managesLessonGroups(await g.conversations.requireActor(ops))).toBe(true);
    expect(await g.conversations.managesLessonGroups(await g.conversations.requireActor(s.ownerId))).toBe(true); // operations supervisor
    // A parent can never add a teacher or a parent by hand: the group decides.
    const add = (by: string, who: string, kind: string, role: string) =>
      g.conversations.setMembership(conversationId!, by, { actorId: who, actorKind: kind as never, memberRole: role as never }, 'add', 'x');
    expect(((await refusal(add(s.parentId, s.newTeacherId, 'teacher', 'teacher'))) as CommError).code).toBe(CommErrorCode.CANNOT_MANAGE_MEMBERSHIP);
    expect(((await refusal(add(s.otherAdminId, s.newTeacherId, 'teacher', 'teacher'))) as CommError).code).toBe(CommErrorCode.INVALID_PARTICIPANTS);
    expect(((await refusal(add(s.otherAdminId, parentZ, 'contact', 'parent'))) as CommError).code).toBe(CommErrorCode.INVALID_PARTICIPANTS);
  });
});

describe('5. a parent never sees another family', () => {
  it('other parents are one neutral label with no photo and nothing to open; the teacher and supervisor keep their names', async () => {
    const { conversationId } = await chat.sync(groupId);
    const viewer = await g.conversations.requireActor(parentY);
    const members = await g.conversations.membersOf(conversationId!, viewer);
    const byId = new Map(members.map((m) => [m.actorId, m]));
    expect(byId.get(parentY)!.displayName).toBe('parent_y');
    for (const other of [s.parentId, s.otherParentId]) {
      expect(byId.get(other)).toMatchObject({ displayName: OTHER_FAMILY_LABEL, avatarUrl: null, canOpenDirect: false });
    }
    expect(byId.get(s.teacherId)!.displayName).toBe('teacher_c');
    expect(byId.get(s.otherAdminId)!.displayName).toBe('admin_b');
    expect(JSON.stringify(members)).not.toContain('parent_p');
    expect(JSON.stringify(members)).not.toContain('parent_q');
    // Staff and the teacher see everyone as before.
    const staffView = await g.conversations.membersOf(conversationId!, await g.conversations.requireActor(s.otherAdminId));
    expect(staffView.find((m) => m.actorId === s.parentId)!.displayName).toBe('parent_p');
  });

  it('"seen by" on a parent\'s message lists the teacher and staff, never another family', async () => {
    const { conversationId } = await chat.sync(groupId);
    const sent = await messages.send({ conversationId: conversationId!, senderId: parentY, body: 'سلام', clientMessageId: randomUUID() });
    for (const reader of [s.parentId, s.teacherId, s.otherAdminId]) {
      await g.prisma.$executeRawUnsafe(
        `update chat.message_receipt set state = 'read', read_at = now(), delivered_at = now() where message_id = $1::uuid and actor_id = $2::uuid`, sent.id, reader);
    }
    const info = await messages.info(conversationId!, sent.id, parentY);
    const names = [...info.readBy, ...info.deliveredTo, ...info.pending].map((e) => e.actorId);
    expect(names).toContain(s.teacherId);
    expect(names).toContain(s.otherAdminId);
    expect(names).not.toContain(s.parentId);
    expect(names).not.toContain(s.otherParentId);
  });

  it('a parent\'s typing is hidden from the room; the teacher\'s is not', async () => {
    const { conversationId } = await chat.sync(groupId);
    expect(await g.conversations.typingHidden(await g.conversations.requireActor(parentY), conversationId!)).toBe(true);
    expect(await g.conversations.typingHidden(await g.conversations.requireActor(s.teacherId), conversationId!)).toBe(false);
    const sg = (await g.conversations.ensureStudentGroup(s.learnerId, s.ownerId)).id;
    expect(await g.conversations.typingHidden(await g.conversations.requireActor(s.parentId), sg)).toBe(false);
  });

  it('a parent may post (the package lock lists only student_group and family_group, so a private package never closes this chat)', async () => {
    const { conversationId } = await chat.sync(groupId);
    const m = await messages.send({ conversationId: conversationId!, senderId: s.parentId, body: 'شكرا', clientMessageId: randomUUID() });
    expect(m.moderation).toBe('published');
  });
});

describe('6. the contact-sharing block applies', () => {
  it('a phone number written by a parent in the group chat is held (enforce mode)', async () => {
    await shield.saveSettings(await g.conversations.requireActor(superAdminId), { mode: 'enforce' });
    const { conversationId } = await chat.sync(groupId);
    const m = await messages.send({ conversationId: conversationId!, senderId: parentY, body: 'call 01012345678', clientMessageId: randomUUID() });
    expect(m.moderation).not.toBe('published');
    const seenByTeacher = (await messages.list({ conversationId: conversationId!, actorId: s.teacherId })).messages.map((x) => x.id);
    expect(seenByTeacher).not.toContain(m.id);
  });
});

describe('7. the report card', () => {
  it('is posted into the group chat with the existing lesson_report kind, keyed once per lesson', async () => {
    const { conversationId } = await chat.sync(groupId);
    const lesson = { id: randomUUID(), groupId };
    await g.prisma.$transaction(async (tx) => {
      await chat.postReport(tx, lesson, { recorder: null, payload: { covered: 'x' }, lang: 'ar' });
    });
    expect(posted).toEqual([{ conv: conversationId, kind: 'lesson_report', key: `group-report:${lesson.id}` }]);
    await g.prisma.$transaction(async (tx) => {
      expect(await chat.postReport(tx, { id: lesson.id, groupId: null }, { recorder: null, payload: {}, lang: 'ar' })).toBeNull();
    });
  });
});

describe('8. the database guards', () => {
  it('refuses a parent of a family with no live student in the group, a stranger teacher, and a second chat for a group', async () => {
    const { conversationId } = await chat.sync(groupId);
    const insert = (actor: string, kind: string, role: string) =>
      sql(`insert into chat.conversation_member (conversation_id, actor_id, actor_kind, member_role) values ($1::uuid, $2::uuid, $3, $4)`, conversationId, actor, kind, role);
    expect(String(await refusal(insert(parentZ, 'contact', 'parent')))).toMatch(/live student/);
    expect(String(await refusal(insert(s.newTeacherId, 'teacher', 'teacher')))).toMatch(/own teacher/);
    expect(await refusal(sql(`insert into chat.conversation (type, lesson_group_id) values ('class_group', $1::uuid)`, groupId))).not.toBeNull();
    expect(await refusal(sql(`insert into chat.conversation (type) values ('class_group')`))).not.toBeNull();
    expect(await refusal(sql(`update chat.conversation set lesson_group_id = null where id = $1::uuid`, conversationId))).not.toBeNull();
  });
});
