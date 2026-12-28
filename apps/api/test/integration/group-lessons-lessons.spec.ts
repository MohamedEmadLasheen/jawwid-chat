/**
 * PD-94 group lessons, the lesson side: ONE block on the schedule, ONE report with attendance, privacy between families,
 * postponing on a teacher's absence, a substitute teacher. Synthetic fixtures only.
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { CommError, CommErrorCode } from '@platform/errors';
import { CalendarService } from '../../src/calendar/calendar.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { buildGraph, seed, seedSuperAdmin, truncate, withAssignmentGate, Scenario } from './harness';

const g = buildGraph();
const audit = new PrismaAuditService();
const lessons = new LessonService(g.prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const calendar = new CalendarService(g.prisma, g.conversations, lessons, g.config);
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

let s: Scenario;
let groupId: string;
let parentY: string;
let learnerY: string;
const NAMES = ['learner_l', 'learner_m', 'learner_y'];

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    if (e instanceof CommError) return e.code;
    throw e;
  }
  throw new Error('expected a refusal, got success');
}

async function groupLesson(startsAt: Date, minutes = 30) {
  const org = (await g.prisma.teacher.findUniqueOrThrow({ where: { id: s.teacherId } })).organizationId;
  return g.prisma.lesson.create({
    data: {
      organizationId: org, learnerId: null, teacherId: s.teacherId, kind: 'regular', groupId,
      startsAt, endsAt: new Date(startsAt.getTime() + minutes * 60_000), createdByKind: 'staff', createdBy: s.managerId,
    },
  });
}

async function day(offset: number): Promise<string> {
  const [{ d }] = await g.prisma.$queryRawUnsafe<Array<{ d: string }>>(
    `select to_char((now() at time zone 'Africa/Cairo')::date + ${offset}, 'YYYY-MM-DD') as d`,
  );
  return d;
}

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
  const familyY = randomUUID();
  parentY = randomUUID();
  learnerY = randomUUID();
  await g.prisma.$executeRawUnsafe(`insert into chat.family (id, display_name, owner_id, language) values ($1::uuid, 'family_y', $2::uuid, 'ar')`, familyY, s.ownerId);
  await g.prisma.$executeRawUnsafe(
    `insert into chat.contact (id, family_id, name, role_preset, can_message, is_active) values ($1::uuid, $2::uuid, 'parent_y', 'primary_guardian', true, true)`, parentY, familyY);
  await withAssignmentGate(g.prisma, `insert into chat.learner (id, family_id, name, teacher_id) values ('${learnerY}'::uuid, '${familyY}'::uuid, 'learner_y', '${s.newTeacherId}'::uuid)`);
  // The group: teacher_c, supervised as a whole by admin_b (who supervises none of its students).
  groupId = randomUUID();
  await g.prisma.$executeRawUnsafe(
    `insert into chat.lesson_group (id, kind, name, subject, teacher_id, supervisor_id, price_minor, created_by)
     values ($1::uuid, 'monthly', 'فقه', 'fiqh', $2::uuid, $3::uuid, 50000, $4::uuid)`, groupId, s.teacherId, s.otherAdminId, s.managerId);
  for (const l of [s.learnerId, s.secondLearnerId, learnerY]) {
    await g.prisma.$executeRawUnsafe(
      `insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, 50000, current_date - 30, $3::uuid)`, groupId, l, s.managerId);
  }
});

describe('1. the schedule: ONE block for the whole group', () => {
  it('shows one block with a count, no supervisor colour, in the academy view and in the teacher\'s own', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 3 * DAY));
    const w = await calendar.calendar(s.ownerId, { from: await day(-1), to: await day(10) });
    const blocks = w.lessons.filter((l) => l.id === lesson.id) as Array<Record<string, unknown>>;
    expect(blocks).toHaveLength(1);
    expect(blocks[0]).toEqual(expect.objectContaining({
      kind: 'group', group: true, groupName: 'فقه', studentCount: 3, colorKey: null, title: 'فقه، 3 طلاب', studentClash: false,
    }));
    const mine = await calendar.mine(s.teacherId, { from: await day(-1), to: await day(10) });
    const m = mine.lessons.filter((l) => l.id === lesson.id) as Array<Record<string, unknown>>;
    expect(m).toHaveLength(1);
    expect(m[0]).toEqual(expect.objectContaining({ learner: { id: groupId, name: 'فقه، 3 طلاب' }, group: expect.objectContaining({ studentCount: 3 }) }));
  });

  it('flags a student who has another live lesson at the same time (the server\'s own flag)', async () => {
    const at = new Date(Date.now() + 3 * DAY);
    const lesson = await groupLesson(at);
    const org = (await g.prisma.teacher.findUniqueOrThrow({ where: { id: s.teacherId } })).organizationId;
    await g.prisma.lesson.create({ data: { organizationId: org, learnerId: s.secondLearnerId, teacherId: s.newTeacherId, kind: 'regular', startsAt: at, endsAt: new Date(at.getTime() + HOUR / 2), createdByKind: 'staff', createdBy: s.managerId } });
    const w = await calendar.calendar(s.ownerId, { from: await day(-1), to: await day(10) });
    const b = w.lessons.find((l) => l.id === lesson.id) as Record<string, unknown>;
    expect(b.studentClash).toBe(true);
  });

  it('stays while ANY student is active, goes when every student\'s account is closed', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 3 * DAY));
    const seen = async () => (await calendar.calendar(s.ownerId, { from: await day(-1), to: await day(10) })).lessons.some((l) => l.id === lesson.id);
    await g.prisma.$executeRawUnsafe(`update chat.learner set purged_at = now() where id = $1::uuid`, s.learnerId);
    expect(await seen()).toBe(true);
    await g.prisma.$executeRawUnsafe(`update chat.learner set purged_at = now() where id = any($1::uuid[])`, [s.secondLearnerId, learnerY]);
    expect(await seen()).toBe(false);
  });
});

describe('2. what each person reads (privacy)', () => {
  it('a parent gets the group lesson with the student COUNT and nothing about the other students', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 2 * DAY));
    const list = await lessons.list(parentY, {});
    const dto = list.lessons.find((l) => l.id === lesson.id) as Record<string, unknown>;
    expect(dto).toBeDefined();
    expect(dto.lessonKind).toBe('group');
    expect(dto.group).toEqual(expect.objectContaining({ name: 'فقه', studentCount: 3 }));
    const text = JSON.stringify(list);
    for (const n of ['learner_l', 'learner_m']) expect(text).not.toContain(n);
    expect(text).not.toContain('50000');
    expect(await code(lessons.get(s.unrelatedTeacherId, lesson.id))).toBe(CommErrorCode.LESSON_NOT_FOUND);
  });

  it('teacher, the group\'s supervisor and the owner read it; GET /group lists students for them, one line for a parent', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 2 * DAY));
    for (const id of [s.teacherId, s.otherAdminId, s.ownerId]) {
      const v = await lessons.groups.groupView(await g.conversations.requireActor(id), lesson.id);
      expect(v.students.map((x) => x.name).sort()).toEqual(NAMES.slice().sort());
    }
    const mine = await lessons.groups.groupView(await g.conversations.requireActor(parentY), lesson.id);
    expect(mine.students.map((x) => x.name)).toEqual(['learner_y']);
    expect(await code(lessons.groups.groupView(await g.conversations.requireActor(s.unrelatedTeacherId), lesson.id))).toBe(CommErrorCode.LESSON_NOT_FOUND);
  });
});

describe('3. ONE report with attendance', () => {
  it('writes one report, one line per student (absent counted), notes only for their own parent; a second report is refused', async () => {
    const lesson = await groupLesson(new Date(Date.now() - 2 * HOUR));
    const body = {
      covered: 'باب الطهارة', homework: 'مراجعة',
      absentLearnerIds: [s.secondLearnerId],
      notes: [{ learnerId: learnerY, note: 'ملاحظة خاصة بـ y' }, { learnerId: s.learnerId, note: 'ملاحظة خاصة بـ l' }],
    };
    expect(await code(lessons.groups.report(s.ownerId, lesson.id, body))).toBe(CommErrorCode.LESSON_DENIED);
    expect(await code(lessons.groups.report(s.unrelatedTeacherId, lesson.id, body))).toBe(CommErrorCode.LESSON_NOT_FOUND);
    await lessons.groups.report(s.teacherId, lesson.id, body);

    expect(await g.prisma.lessonReport.count({ where: { lessonId: lesson.id } })).toBe(1);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).outcome).toBe('held');
    const lines = await g.prisma.lessonAttendance.findMany({ where: { lessonId: lesson.id } });
    expect(lines).toHaveLength(3);
    const m = lines.find((l) => l.learnerId === s.secondLearnerId)!;
    expect(m).toEqual(expect.objectContaining({ present: false, counted: true }));
    expect(lines.filter((l) => l.present)).toHaveLength(2);

    const y = await lessons.get(parentY, lesson.id) as unknown as { attendance: Array<Record<string, unknown>> };
    expect(y.attendance).toEqual([expect.objectContaining({ name: 'learner_y', present: true, privateNote: 'ملاحظة خاصة بـ y' })]);
    expect(JSON.stringify(y)).not.toContain('ملاحظة خاصة بـ l');
    const x = await lessons.get(s.parentId, lesson.id) as unknown as { attendance: Array<Record<string, unknown>> };
    expect(x.attendance.map((a) => a.name).sort()).toEqual(['learner_l', 'learner_m']);
    expect(JSON.stringify(x)).not.toContain('ملاحظة خاصة بـ y');
    // The teacher reads every note; a supervisor only of the students they supervise.
    const t = await lessons.groups.groupView(await g.conversations.requireActor(s.teacherId), lesson.id);
    expect(t.students.filter((a) => a.privateNote).length).toBe(2);
    const sup = await lessons.groups.groupView(await g.conversations.requireActor(s.otherAdminId), lesson.id);
    expect(sup.students.filter((a) => a.privateNote).length).toBe(0);

    expect(await code(lessons.groups.report(s.teacherId, lesson.id, body))).toBe(CommErrorCode.LESSON_STATE);
    // Never a make-up owed for anyone.
    const [{ owes }] = await g.prisma.$queryRawUnsafe<Array<{ owes: boolean }>>(`select chat.lesson_owes_makeup($1::uuid, array['teacher_apology','student_apology']) as owes`, lesson.id);
    expect(owes).toBe(false);
  });

  it('refuses a student who is not in the group, and a lesson that has not started', async () => {
    const lesson = await groupLesson(new Date(Date.now() - 2 * HOUR));
    expect(await code(lessons.groups.report(s.teacherId, lesson.id, { covered: 'x', absentLearnerIds: [randomUUID()] }))).toBe(CommErrorCode.VALIDATION);
    const later = await groupLesson(new Date(Date.now() + 5 * DAY));
    expect(await code(lessons.groups.report(s.teacherId, later.id, { covered: 'x' }))).toBe(CommErrorCode.LESSON_STATE);
  });
});

describe('4. teacher absence postpones the whole group; a substitute can take one lesson', () => {
  it('a teacher apology closes the lesson and ONE new lesson takes its place, owing nobody a make-up', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 3 * DAY));
    await lessons.teacherApology(s.ownerId, lesson.id, { reason: 'مرض' });
    const old = await g.prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } });
    expect(old.outcome).toBe('teacher_apology');
    const next = await g.prisma.lesson.findMany({ where: { groupId, movedFrom: lesson.id } });
    expect(next).toHaveLength(1);
    expect(next[0].outcome).toBeNull();
    expect(next[0].startsAt.getTime()).toBeGreaterThan(old.startsAt.getTime());
    expect(await g.prisma.lesson.count({ where: { kind: 'makeup' } })).toBe(0);
  });

  it('a teacher-caused cancellation (leave) postpones; a plain cancellation does not', async () => {
    const a = await groupLesson(new Date(Date.now() + 3 * DAY));
    const superAdmin = await seedSuperAdmin(g.prisma);
    await lessons.cancel(superAdmin, a.id, { reason: 'leave' }, 'teacher_leave');
    expect(await g.prisma.lesson.count({ where: { groupId, movedFrom: a.id } })).toBe(1);
    const b = await groupLesson(new Date(Date.now() + 4 * DAY));
    await lessons.cancel(superAdmin, b.id, { reason: 'plain' });
    expect(await g.prisma.lesson.count({ where: { groupId, movedFrom: b.id } })).toBe(0);
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: b.id } })).outcome).toBe('admin_cancelled');
  });

  it('postpone: the group\'s supervisor and the managers; not another supervisor', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 3 * DAY));
    expect(await code(lessons.groups.postpone(s.ownerId, lesson.id, {}))).toBe(CommErrorCode.LESSON_DENIED);
    await lessons.groups.postpone(s.otherAdminId, lesson.id, { reason: 'x' });
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).outcome).toBe('rescheduled');
    expect(await g.prisma.lesson.count({ where: { groupId, movedFrom: lesson.id, outcome: null } })).toBe(1);
  });

  it('substitute: written with the lesson\'s teacher change; only the group\'s supervisor or a manager', async () => {
    const lesson = await groupLesson(new Date(Date.now() + 3 * DAY));
    expect(await code(lessons.groups.substitute(s.ownerId, lesson.id, { teacherId: s.newTeacherId }))).toBe(CommErrorCode.LESSON_DENIED);
    await lessons.groups.substitute(s.otherAdminId, lesson.id, { teacherId: s.newTeacherId, reason: 'y' });
    expect((await g.prisma.lesson.findUniqueOrThrow({ where: { id: lesson.id } })).teacherId).toBe(s.newTeacherId);
    expect(await g.prisma.lessonSubstitute.count({ where: { lessonId: lesson.id, substituteTeacherId: s.newTeacherId } })).toBe(1);
  });
});

describe('5. correction of a group lesson still works, with one report', () => {
  it('a report edit by its teacher rewrites the one report', async () => {
    const lesson = await groupLesson(new Date(Date.now() - 2 * HOUR));
    await lessons.groups.report(s.teacherId, lesson.id, { covered: 'a' });
    const { LessonRecordService } = await import('../../src/lessons/lesson-record.service');
    const record = new LessonRecordService(g.prisma, lessons, g.conversations, g.outbox, audit);
    await record.editReport(s.teacherId, lesson.id, { covered: 'b', homework: 'h' });
    expect((await g.prisma.lessonReport.findUniqueOrThrow({ where: { lessonId: lesson.id } })).covered).toBe('b');
    await expect(record.correct(s.ownerId, lesson.id, { outcome: 'student_no_show', reason: 'x' })).rejects.toBeInstanceOf(CommError);
  });
});
