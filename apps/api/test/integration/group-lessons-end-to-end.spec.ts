/**
 * PD-94 end to end across parts: a group is created, its chat follows it, the teacher's ONE report lands ONCE in that chat
 * and carries no price, no absence and no private note; a leaving student's parent leaves the chat. Synthetic fixtures only.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import type { RealtimeRevocation } from '@platform/realtime-revocation';
import { LessonService } from '../../src/lessons/lesson.service';
import { LessonGroupChatService } from '../../src/lessons/group-chat/lesson-group-chat.service';
import { buildGraph, seed, truncate, withAssignmentGate, Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const revocation: RealtimeRevocation = {
  leaveConversation: () => undefined,
  disconnectSessions: () => undefined,
  disconnectAccount: () => undefined,
  sessionRotated: () => undefined,
  confirmRevoked: async () => undefined,
};
const chat = new LessonGroupChatService(g.prisma, g.conversations, g.outbox, lessons, audit, revocation);
// What the module wires through GROUP_LESSON_CHAT (the adapter resolves the chat service lazily).
(lessons as unknown as { groupChat: unknown }).groupChat = {
  postReport: (tx: never, l: { id: string; groupId: string }, recorder: never, payload: never, lang: never) =>
    chat.postReport(tx, { id: l.id, groupId: l.groupId }, { recorder, payload, lang }),
  postCard: async () => null,
};
const HOUR = 3_600_000;

let s: Scenario;
let groupId: string;
let parentY: string;
let learnerY: string;

beforeAll(async () => g.prisma.$connect());
afterAll(async () => {
  await truncate(g.prisma);
  await g.prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(g.prisma);
  s = await seed(g.prisma);
  g.coverage.onDutyId = s.ownerId;
  const familyY = randomUUID();
  parentY = randomUUID();
  learnerY = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language) values ($1::uuid, 'family_y', $2::uuid, 'ar')`, familyY, s.ownerId);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.contact (id, family_id, name, role_preset, can_message, is_active) values ($1::uuid, $2::uuid, 'parent_y', 'primary_guardian', true, true)`, parentY, familyY);
  await withAssignmentGate(g.prisma, `insert into chat.learner (id, family_id, name, teacher_id) values ('${learnerY}'::uuid, '${familyY}'::uuid, 'learner_y', '${s.newTeacherId}'::uuid)`);
  groupId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.lesson_group (id, kind, name, subject, teacher_id, supervisor_id, price_minor, created_by)
     values ($1::uuid, 'monthly', 'فقه', 'fiqh', $2::uuid, $3::uuid, 50000, $4::uuid)`, groupId, s.teacherId, s.otherAdminId, s.managerId);
  for (const l of [s.learnerId, s.secondLearnerId, learnerY]) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, 50000, current_date - 30, $3::uuid)`, groupId, l, s.managerId);
  }
});

describe('group chat follows the group; the one report lands once, clean', () => {
  it('syncs the chat, posts ONE report card with no price/absence/private note, and a leaver\'s parent leaves', async () => {
    const synced = await chat.sync(groupId);
    expect(synced.conversationId).toBeTruthy();
    const conv = await g.prisma.conversation.findUniqueOrThrow({ where: { id: synced.conversationId! } });
    expect(conv.type).toBe('class_group');
    const live = (await g.prisma.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null } })).map((m) => m.actorId);
    expect(live).toEqual(expect.arrayContaining([s.teacherId, s.otherAdminId, parentY, s.parentId]));

    const start = new Date(Date.now() - 2 * HOUR);
    const org = (await g.prisma.teacher.findUniqueOrThrow({ where: { id: s.teacherId } })).organizationId;
    const lesson = await g.prisma.lesson.create({
      data: { organizationId: org, learnerId: null, teacherId: s.teacherId, kind: 'regular', groupId, startsAt: start, endsAt: new Date(start.getTime() + HOUR / 2), createdByKind: 'staff', createdBy: s.managerId },
    });
    await lessons.groups.report(s.teacherId, lesson.id, {
      covered: 'باب الطهارة', homework: 'مراجعة', absentLearnerIds: [s.secondLearnerId],
      notes: [{ learnerId: learnerY, note: 'سر خاص بـ y' }],
    });

    const cards = await g.prisma.messageCard.findMany({ where: { lessonId: lesson.id, kind: 'lesson_report' }, include: { message: true } });
    expect(cards).toHaveLength(1);
    expect(cards[0]!.message.conversationId).toBe(conv.id);
    const text = JSON.stringify(cards[0], (_k, v) => (typeof v === 'bigint' ? v.toString() : v));
    for (const secret of ['سر خاص', 'learner_m', 'learner_l', 'learner_y', '50000']) expect(text).not.toContain(secret);

    // Student y leaves: their parent leaves the chat, the others stay.
    await g.prisma.$executeRawUnsafe(`update chat.lesson_group_member set left_on = current_date where group_id = $1::uuid and learner_id = $2::uuid`, groupId, learnerY);
    await chat.sync(groupId);
    const after = (await g.prisma.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null } })).map((m) => m.actorId);
    expect(after).not.toContain(parentY);
    expect(after).toContain(s.parentId);
  });
});
