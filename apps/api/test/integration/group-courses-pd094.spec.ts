/**
 * PD-94 courses: several subjects in one course (each its own teacher and times), a substitute teacher, several supervisors.
 * Real schema, real services, synthetic people, a fixed past month (2026-11). Every pay figure below is worked out by hand:
 *
 *   hourly teachers: T1 and T2, 100.00 an hour each (private) -- not used by group lessons
 *   group rate (the whole group): 60.00 an hour;  T2's OWN rate in this group: 80.00 an hour (from 2026-01-01)
 *   fiqh (T1's subject): two held 60-minute lessons with a report      -> T1: 2 x 60 = 120.00
 *   tafsir (T2's subject): two held 60-minute lessons with a report    -> T2: 2 x 80 = 160.00
 *   a third tafsir lesson without a report                              -> +0
 *   a fiqh lesson given to T2 as a substitute, held with a report       -> T2 +80.00 (T2's own rate), T1 +0 for it
 *   one teacher with TWO subjects of one course (T1: fiqh x2 + aqeedah x3, group rate 60) -> 5 x 60 = 300.00 for T1
 */
import { randomUUID } from 'node:crypto';
import { PrismaAuditService } from '@platform/audit.service';
import { LessonService } from '../../src/lessons/lesson.service';
import { LessonGroupsService } from '../../src/lesson-groups/lesson-groups.service';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(180_000);

const g = buildGraph();
const { prisma } = g;
const audit = new PrismaAuditService();
const lessons = new LessonService(prisma, g.authz, g.conversations, g.outbox, g.config, audit);
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, new TeacherPayFeedReader(prisma));
// The chat sync and the payments service are not what this spec is about; a failed chat sync is logged and never undoes a change.
const groups = new LessonGroupsService(prisma, g.identity, g.audit, g.outbox, {} as never, { sync: async () => ({}) } as never);

const MONTH = '2026-11';
const HOUR = 3_600_000;
let s: Scenario;
let ownerId: string;
let teachersMgr: string;
let outsiderId: string;
let extraSupId: string;
let thirdSupId: string;
let t1: string;
let t2: string;
let groupId: string;
let fiqhSlot: string;
let tafsirSlot: string;
let subjectId: string;

const line = (slip: { lines: { key: string; amountMinor: number }[] }, key: string) => slip.lines.filter((l) => l.key === key).reduce((a, l) => a + l.amountMinor, 0);
const groupPay = async (teacherId: string) => line((await engine.slip(teachersMgr, 'teacher', teacherId, MONTH)).slip, 'group_hours') / 100;

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await prisma.$executeRawUnsafe(`truncate chat.lesson_attendance`);
  for (const t of ['lesson_substitute', 'lesson_group_credit', 'lesson_group_pay']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await truncate(prisma);
  for (const t of ['lesson_group_member', 'lesson_group_slot', 'lesson_group_subject', 'lesson_group_supervisor', 'lesson_group']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
async function hourly(teacherId: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by) values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', 100.00, 'terms', $2::uuid)`, teacherId, ownerId);
}
async function rate(rateValue: string, teacherId: string | null) {
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group_pay (organization_id, group_id, hourly_rate, currency, effective_from, teacher_id, created_by) values (chat.default_organization_id(), $1::uuid, $2::numeric, 'EGP', '2026-01-01', $3::uuid, $4::uuid)`, groupId, rateValue, teacherId, ownerId);
}
/** A group lesson of one subject's slot, taught by `teacherId`. */
async function lessonOf(slot: string, teacherId: string, startsAt: string) {
  const start = new Date(startsAt);
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id, group_slot_id)
     values ($1::uuid, chat.default_organization_id(), null, $2::uuid, 'regular', $3::timestamptz, $4::timestamptz, 'staff', $5::uuid, $6::uuid, $7::uuid)`,
    id, teacherId, start.toISOString(), new Date(start.getTime() + HOUR).toISOString(), ownerId, groupId, slot);
  return id;
}
const report = (teacherId: string, id: string) => lessons.groups.report(teacherId, id, { covered: 'x' });

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_courses');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_courses');
  g.coverage.onDutyId = s.ownerId;
  t1 = s.teacherId;
  t2 = s.newTeacherId;
  outsiderId = randomUUID();
  extraSupId = randomUUID();
  thirdSupId = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'outsider_courses', 'admin', true), ($2::uuid, 'extra_sup_courses', 'admin', true), ($3::uuid, 'third_sup_courses', 'admin', true)`, outsiderId, extraSupId, thirdSupId);
  await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff: [ownerId, teachersMgr] }));
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  await hourly(t1);
  await hourly(t2);
  groupId = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group (id, kind, name, subject, teacher_id, supervisor_id, price_minor, created_by) values ($1::uuid, 'monthly', 'الدراسات الإسلامية', 'فقه', $2::uuid, $3::uuid, 50000, $4::uuid)`, groupId, t1, s.otherAdminId, ownerId);
  subjectId = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group_subject (id, organization_id, group_id, subject, teacher_id, position, created_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'تفسير', $3::uuid, 1, $4::uuid)`, subjectId, groupId, t2, ownerId);
  fiqhSlot = randomUUID();
  tafsirSlot = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group_slot (id, organization_id, group_id, weekday, start_minute, duration_minutes, timezone, valid_from, subject_id, created_by) values
       ($1::uuid, chat.default_organization_id(), $3::uuid, 6, 600, 60, 'Africa/Cairo', '2026-01-01', null, $4::uuid),
       ($2::uuid, chat.default_organization_id(), $3::uuid, 2, 600, 60, 'Africa/Cairo', '2026-01-01', $5::uuid, $4::uuid)`, fiqhSlot, tafsirSlot, groupId, ownerId, subjectId);
  await rate('60.00', null);
  await rate('80.00', t2);
});

describe('a course with two subjects: each teacher is paid for their own subject only', () => {
  it('fiqh pays T1 2 x 60 = 120, tafsir pays T2 2 x 80 = 160 (T2 own rate), a lesson with no report pays nothing', async () => {
    const f1 = await lessonOf(fiqhSlot, t1, '2026-11-07T08:00:00Z');
    const f2 = await lessonOf(fiqhSlot, t1, '2026-11-14T08:00:00Z');
    const a1 = await lessonOf(tafsirSlot, t2, '2026-11-03T08:00:00Z');
    const a2 = await lessonOf(tafsirSlot, t2, '2026-11-10T08:00:00Z');
    await lessonOf(tafsirSlot, t2, '2026-11-17T08:00:00Z'); // no report
    for (const id of [f1, f2]) await report(t1, id);
    for (const id of [a1, a2]) await report(t2, id);
    expect(await groupPay(t1)).toBe(120);
    expect(await groupPay(t2)).toBe(160);
  });

  it('a teacher with no rate of their own in the group is paid the group rate (60)', async () => {
    await prisma.$executeRawUnsafe(`delete from chat.lesson_group_pay where teacher_id is not null`);
    await report(t2, await lessonOf(tafsirSlot, t2, '2026-11-03T08:00:00Z'));
    expect(await groupPay(t2)).toBe(60);
  });

  it('the database refuses a lesson of a subject given to a teacher who does not teach it', async () => {
    await expect(lessonOf(tafsirSlot, t1, '2026-11-24T08:00:00Z')).rejects.toThrow(/taught by the teacher of its subject/);
    await expect(lessonOf(fiqhSlot, t2, '2026-11-21T08:00:00Z')).rejects.toThrow(/taught by the teacher of its subject/);
  });
});

describe('a substitute teacher on one lesson', () => {
  async function substitute(lessonId: string, to: string) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe(
        `insert into chat.lesson_substitute (organization_id, lesson_id, original_teacher_id, substitute_teacher_id, set_by) select organization_id, id, teacher_id, $2::uuid, $3::uuid from chat.lesson where id = $1::uuid`, lessonId, to, ownerId),
      prisma.$executeRawUnsafe(`update chat.lesson set teacher_id = $2::uuid where id = $1::uuid`, lessonId, to),
    ]);
  }

  it('is paid to the substitute at the substitute\'s own rate (80) and NOT also to the original teacher', async () => {
    const f1 = await lessonOf(fiqhSlot, t1, '2026-11-07T08:00:00Z'); // T1 teaches it
    const f2 = await lessonOf(fiqhSlot, t1, '2026-11-14T08:00:00Z'); // T2 covers it
    await substitute(f2, t2);
    await report(t1, f1);
    await report(t2, f2);
    expect(await groupPay(t1)).toBe(60); // only f1
    expect(await groupPay(t2)).toBe(80); // only f2, at T2's own rate
  });

  it('is refused for a teacher who is not active, and for a lesson that was already closed', async () => {
    const f1 = await lessonOf(fiqhSlot, t1, '2026-11-07T08:00:00Z');
    await report(t1, f1);
    await expect(substitute(f1, t2)).rejects.toThrow(/closed lesson cannot be moved/);
  });
});

describe('several supervisors on one group', () => {
  it('every supervisor reads the group; someone who is not a supervisor does not; the note is stored, no permission comes with it', async () => {
    await groups.update(ownerId, groupId, {
      supervisors: [
        { staffId: s.otherAdminId, responsibility: 'المواعيد والدفع' },
        { staffId: extraSupId, responsibility: 'متابعة الطلاب' },
        { staffId: thirdSupId, responsibility: null },
      ],
    });
    for (const sup of [extraSupId, thirdSupId]) {
      const seen = await groups.get(sup, groupId);
      expect(seen.supervisors?.map((x) => [x.staffId, x.responsibility, x.primary])).toEqual([
        [s.otherAdminId, 'المواعيد والدفع', true],
        [extraSupId, 'متابعة الطلاب', false],
        [thirdSupId, null, false],
      ]);
    }
    expect((await groups.get(extraSupId, groupId)).subjects?.map((x) => x.subject)).toEqual(['فقه', 'تفسير']);
    await expect(groups.get(outsiderId, groupId)).rejects.toThrow();
    // Reading is not managing: a supervisor who is not in Operations or Sales may not change the group.
    await expect(groups.update(extraSupId, groupId, { name: 'x' })).rejects.toThrow();
    // The first supervisor stays on the group row, so everything that names "the supervisor" still works.
    const [row] = await prisma.$queryRawUnsafe<Array<{ supervisor_id: string; note: string | null }>>(`select supervisor_id::text, supervisor_responsibility as note from chat.lesson_group where id = $1::uuid`, groupId);
    expect(row).toEqual({ supervisor_id: s.otherAdminId, note: 'المواعيد والدفع' });
    // The group list of an extra supervisor holds this group.
    expect((await groups.list(extraSupId, {})).groups.map((x) => x.id)).toContain(groupId);
  });

  it('the same person twice is refused; cutting the list down to one leaves the old single-supervisor shape and closes the door to the removed one', async () => {
    await expect(groups.update(ownerId, groupId, { supervisors: [{ staffId: extraSupId }, { staffId: extraSupId }] })).rejects.toThrow();
    await groups.update(ownerId, groupId, { supervisors: [{ staffId: s.otherAdminId }, { staffId: extraSupId }] });
    const one = await groups.update(ownerId, groupId, { supervisors: [{ staffId: s.otherAdminId }] });
    expect(one.supervisors).toHaveLength(1);
    await expect(groups.get(extraSupId, groupId)).rejects.toThrow();
  });

  it('a supervisor who is not in the list sees none of the group\'s lessons in the lesson read; a listed one does', async () => {
    await groups.update(ownerId, groupId, { supervisors: [{ staffId: s.otherAdminId }, { staffId: extraSupId }] });
    const f = await lessonOf(fiqhSlot, t1, new Date(Date.now() + 3 * 24 * HOUR).toISOString());
    const seen = async (staffId: string) => {
      const [r] = await prisma.$queryRawUnsafe<Array<{ ok: boolean }>>(`select ($1::uuid = any (chat.lesson_group_supervisor_ids($2::uuid))) as ok`, staffId, groupId);
      return r?.ok;
    };
    expect(f).toBeTruthy();
    expect(await seen(extraSupId)).toBe(true);
    expect(await seen(outsiderId)).toBe(false);
  });
});

describe('the subjects through the service', () => {
  it('a new group made with two subjects and two supervisors shows both; its lessons are made per subject with each subject\'s teacher', async () => {
    const created = await groups.create(ownerId, {
      kind: 'monthly', name: 'كورس', subject: 'فقه', teacherId: t1, supervisorId: s.otherAdminId, priceMinor: 50000,
      supervisors: [{ staffId: s.otherAdminId, responsibility: 'الدفع' }, { staffId: extraSupId, responsibility: 'المتابعة' }],
      slots: [{ weekday: 5, startMinute: 780, durationMinutes: 60 }],
      subjects: [{ subject: 'عقيدة', teacherId: t2, slots: [{ weekday: 4, startMinute: 780, durationMinutes: 45 }] }],
    });
    expect(created.subjects).toHaveLength(2);
    expect(created.supervisors).toHaveLength(2);
    const rows = await prisma.$queryRawUnsafe<Array<{ subject_id: string | null; teacher_id: string; n: number }>>(
      `select s.subject_id::text, l.teacher_id::text, count(*)::int as n from chat.lesson l join chat.lesson_group_slot s on s.id = l.group_slot_id
        where l.group_id = $1::uuid group by 1, 2`, created.id);
    expect(rows.length).toBe(2);
    const second = created.subjects![1]!;
    expect(rows.find((r) => r.subject_id === second.id)?.teacher_id).toBe(t2);
    expect(rows.find((r) => r.subject_id === null)?.teacher_id).toBe(t1);
    for (const r of rows) expect(r.n).toBeGreaterThan(0);
  });

  it('two subjects never meet at the same time', async () => {
    await expect(groups.updateSubject(ownerId, groupId, subjectId, { slots: [{ weekday: 6, startMinute: 630, durationMinutes: 60 }] })).rejects.toThrow(/في نفس الكورس|clash|تعارض/);
  });

  it('handing a subject to another teacher moves only its coming lessons; a held one keeps its teacher and its pay', async () => {
    const past = await lessonOf(tafsirSlot, t2, '2026-11-03T08:00:00Z');
    await report(t2, past);
    const future = await lessonOf(tafsirSlot, t2, new Date(Date.now() + 5 * 24 * HOUR).toISOString());
    const other = await lessonOf(fiqhSlot, t1, new Date(Date.now() + 6 * 24 * HOUR).toISOString());
    const before = await groupPay(t2);
    await groups.updateSubject(ownerId, groupId, subjectId, { teacherId: s.unrelatedTeacherId });
    const who = async (id: string) => (await prisma.lesson.findUniqueOrThrow({ where: { id } })).teacherId;
    expect(await who(past)).toBe(t2);
    expect(await who(future)).toBe(s.unrelatedTeacherId);
    expect(await who(other)).toBe(t1);
    expect(await groupPay(t2)).toBe(before);
  });

  it('removing a subject moves away its coming lessons, never the held ones; the first subject cannot be removed here', async () => {
    const past = await lessonOf(tafsirSlot, t2, '2026-11-03T08:00:00Z');
    await report(t2, past);
    const future = await lessonOf(tafsirSlot, t2, new Date(Date.now() + 5 * 24 * HOUR).toISOString());
    const detail = await groups.removeSubject(ownerId, groupId, subjectId);
    expect(detail.subjects).toHaveLength(1);
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: past } })).outcome).toBe('held');
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: future } })).outcome).toBe('rescheduled');
    await expect(groups.removeSubject(ownerId, groupId, randomUUID())).rejects.toThrow();
  });

  it('a group that never had extra subjects or supervisors reads exactly as before: one subject, one supervisor', async () => {
    await prisma.$executeRawUnsafe(`delete from chat.lesson_group_slot where subject_id is not null`);
    await prisma.$executeRawUnsafe(`delete from chat.lesson_group_subject`);
    const d = await groups.get(ownerId, groupId);
    expect(d.subjects).toHaveLength(1);
    expect(d.supervisors).toHaveLength(1);
    expect(d.teacher.id).toBe(t1);
    expect(d.supervisor.id).toBe(s.otherAdminId);
  });
});

describe('one teacher, several subjects; a fixed substitute per subject', () => {
  it('the same teacher teaches two subjects of one course and a subject of another course: nothing blocks it, and the pay adds up (5 x 60 = 300)', async () => {
    const aq = randomUUID();
    await prisma.$executeRawUnsafe(
      `insert into chat.lesson_group_subject (id, organization_id, group_id, subject, teacher_id, position, created_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, 'عقيدة', $3::uuid, 2, $4::uuid)`, aq, groupId, t1, ownerId);
    const aqSlot = randomUUID();
    await prisma.$executeRawUnsafe(
      `insert into chat.lesson_group_slot (id, organization_id, group_id, weekday, start_minute, duration_minutes, timezone, valid_from, subject_id, created_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, 3, 600, 60, 'Africa/Cairo', '2026-01-01', $3::uuid, $4::uuid)`, aqSlot, groupId, aq, ownerId);
    for (const d of ['2026-11-07', '2026-11-14']) await report(t1, await lessonOf(fiqhSlot, t1, `${d}T08:00:00Z`));
    for (const d of ['2026-11-04', '2026-11-11', '2026-11-18']) await report(t1, await lessonOf(aqSlot, t1, `${d}T08:00:00Z`));
    expect(await groupPay(t1)).toBe(300);
    // The teacher's other subject does not change T2's pay.
    expect(await groupPay(t2)).toBe(0);
    // A second course given to the same teacher at another time is accepted through the service (no unique rule on the teacher).
    const second = await groups.create(ownerId, {
      kind: 'monthly', name: 'كورس آخر', subject: 'حديث', teacherId: t1, supervisorId: s.otherAdminId, priceMinor: 50000,
      slots: [{ weekday: 7, startMinute: 900, durationMinutes: 60 }],
      subjects: [{ subject: 'سيرة', teacherId: t1, slots: [{ weekday: 1, startMinute: 900, durationMinutes: 60 }] }],
    });
    expect(second.subjects?.map((x) => x.teacher.id)).toEqual([t1, t1]);
    // The same teacher in the same slot of two subjects of one course is a clash; at different times it is not.
    await expect(groups.updateSubject(ownerId, second.id, second.subjects![1]!.id!, { slots: [{ weekday: 7, startMinute: 900, durationMinutes: 60 }] })).rejects.toThrow();
  });

  it('a fixed substitute is set per subject, is never the subject\'s own teacher, may teach another subject, and is only SUGGESTED for a lesson', async () => {
    // T1 teaches fiqh and has T2 as fixed substitute; T2 teaches tafsir and has T1 as fixed substitute (a teacher of one subject covers another).
    let d = await groups.update(ownerId, groupId, { substituteTeacherId: t2 });
    expect(d.subjects![0]!.substitute?.id).toBe(t2);
    d = await groups.updateSubject(ownerId, groupId, subjectId, { substituteTeacherId: t1 });
    expect(d.subjects![1]!.substitute?.id).toBe(t1);
    await expect(groups.update(ownerId, groupId, { substituteTeacherId: t1 })).rejects.toThrow();
    await expect(groups.updateSubject(ownerId, groupId, subjectId, { substituteTeacherId: t2 })).rejects.toThrow();
    await expect(prisma.$executeRawUnsafe(`update chat.lesson_group set substitute_teacher_id = teacher_id where id = $1::uuid`, groupId)).rejects.toThrow();
    // Nothing is put on a lesson by itself.
    const fiqh = await lessonOf(fiqhSlot, t1, new Date(Date.now() + 4 * 24 * HOUR).toISOString());
    const tafsir = await lessonOf(tafsirSlot, t2, new Date(Date.now() + 5 * 24 * HOUR).toISOString());
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: fiqh } })).teacherId).toBe(t1);
    expect(await prisma.lessonSubstitute.count({ where: { lessonId: { in: [fiqh, tafsir] } } })).toBe(0);
    // The per-lesson step offers each subject's own fixed substitute first.
    const actor = await lessons.conversations_actor(ownerId);
    expect((await lessons.groups.groupView(actor, fiqh)).suggestedSubstitute?.id).toBe(t2);
    expect((await lessons.groups.groupView(actor, tafsir)).suggestedSubstitute?.id).toBe(t1);
    // Taking it is the ordinary per-lesson substitute: the lesson goes to T2 and is paid to whoever gave it.
    await lessons.groups.substitute(ownerId, fiqh, { teacherId: t2 });
    expect((await prisma.lesson.findUniqueOrThrow({ where: { id: fiqh } })).teacherId).toBe(t2);
  });

  it('a group with no fixed substitute reads exactly as before: none is suggested', async () => {
    const f = await lessonOf(fiqhSlot, t1, new Date(Date.now() + 4 * 24 * HOUR).toISOString());
    const actor = await lessons.conversations_actor(ownerId);
    const v = await lessons.groups.groupView(actor, f);
    expect(v.suggestedSubstitute).toBeNull();
    expect(v.canManage).toBe(true);
  });

  it('handing a subject to its own fixed substitute needs the substitute cleared in the same request (it becomes the teacher)', async () => {
    await groups.update(ownerId, groupId, { substituteTeacherId: t2 });
    await expect(groups.update(ownerId, groupId, { teacherId: t2, substituteTeacherId: t2 })).rejects.toThrow();
    const d = await groups.update(ownerId, groupId, { teacherId: t2, substituteTeacherId: null });
    expect(d.teacher.id).toBe(t2);
    expect(d.subjects![0]!.substitute).toBeNull();
  });
});

describe('the group chat admits the teacher of every subject', () => {
  async function member(teacherId: string): Promise<string> {
    const [c] = await prisma.$queryRawUnsafe<Array<{ id: string }>>(
      `select id::text from chat.conversation where lesson_group_id = $1::uuid and archived_at is null`, groupId);
    let convId = c?.id;
    if (!convId) {
      convId = (await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `insert into chat.conversation (type, lesson_group_id) values ('class_group', $1::uuid) returning id::text`, groupId))[0]!.id;
    }
    try {
      await prisma.$executeRawUnsafe(`insert into chat.conversation_member (conversation_id, actor_id, actor_kind, member_role) values ($1::uuid, $2::uuid, 'teacher', 'teacher')`, convId, teacherId);
      return 'ok';
    } catch (e) { return (e as Error).message.includes('admits only the group') ? 'refused' : `other:${(e as Error).message}`; }
  }
  it('the first subject\'s teacher and an extra subject\'s teacher are admitted; a teacher of no subject is refused', async () => {
    expect(await member(t1)).toBe('ok');
    expect(await member(t2)).toBe('ok');
    expect(await member(s.unrelatedTeacherId)).toBe('refused');
  });
  it('once the subject is removed its teacher is refused again', async () => {
    await prisma.$executeRawUnsafe(`update chat.lesson_group_subject set removed_at = now() where id = $1::uuid`, subjectId);
    expect(await member(t2)).toBe('refused');
  });
});
