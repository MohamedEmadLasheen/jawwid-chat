/**
 * PD-93 the hourly rate by the number of students, on the real schema. Synthetic people; the tiers' first month is set to 2026-12 here (production: 2027-01) so lessons can really be held in the test month.
 *
 *   A. the days of a student with a teacher: 14 / 15 days, a pause, a transfer (each teacher his own days), counted once
 *   B. the tiers: 25 -> 80, 26 -> 90, 35 -> 90, 36 -> 100 on the slip, the +10 on its own line, mixed subjects, Arab / both scope
 *   C. who may do what (server side), the log, the month before January 2027 never changes, an approved slip is frozen
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { StudentTierService } from '../../src/payroll-engine/student-tier.service';
import { StudentTierReader } from '../../src/payroll-engine/student-tier.reader';
import { StudentArabMarkService } from '../../src/student-arab-mark/student-arab-mark.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(240_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const reader = new StudentTierReader(prisma);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay, reader);
const tiers = new StudentTierService(prisma, g.audit, engine, reader);
const marks = new StudentArabMarkService(prisma, g.identity, g.audit);

// The first tier month is set to 2026-12 in beforeEach: a lesson of January 2027 cannot be held yet. The default (2027-01) is covered by the unit tests.
const MONTH = '2026-12';
const FIRST = '2026-12-01';
const HOUR = 3_600_000;

let s: Scenario;
let ownerId: string;
let teachersMgr: string;
let opsMgr: string;
let opsStaff: string;
let salesStaff: string;
let quranCourse: string;
let mathCourse: string;
let otherTeacher: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const setFlag = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff }));
const line = (slip: { lines: { key: string; amountMinor: number; detail: Record<string, unknown> }[] }, key: string) => slip.lines.filter((l) => l.key === key);

async function terms(teacherId: string, amount: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by)
     values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', $2::numeric, 'terms', $3::uuid)`, teacherId, amount, ownerId);
}
async function scope(teacherId: string, value: string | null) {
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_file (teacher_id, organization_id, student_scope) select id, organization_id, $2 from chat.teacher where id = $1::uuid
     on conflict (teacher_id) do update set student_scope = $2`, teacherId, value);
}
async function course(name: string, category: string | null): Promise<string> {
  return (await prisma.$queryRawUnsafe<{ id: string }[]>(
    `insert into chat.course (organization_id, name, category, created_by) values (chat.default_organization_id(), $1, $2, $3::uuid) returning id::text`, name, category, ownerId))[0].id;
}
/** A student with `teacherId` since `since`, in `courseId`, marked (or not) as Arab. */
async function student(teacherId: string, name: string, opts: { since?: string; course?: string | null; arab?: boolean | null } = {}): Promise<string> {
  const id = randomUUID();
  await withAssignmentGate(prisma,
    `insert into chat.learner (id, family_id, name, teacher_id, created_at) values ('${id}'::uuid, '${s.familyId}'::uuid, '${name}', '${teacherId}'::uuid, '${opts.since ?? '2026-11-01'}T08:00:00+02:00'::timestamptz)`);
  const c = opts.course === undefined ? quranCourse : opts.course;
  if (c) await prisma.$executeRawUnsafe(`insert into chat.learner_enrollment (learner_id, organization_id, course_id, updated_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)`, id, c, ownerId);
  if (opts.arab !== undefined && opts.arab !== null) await prisma.$executeRawUnsafe(`insert into chat.learner_arab_mark (learner_id, is_arab, set_by) values ($1::uuid, $2, $3::uuid)`, id, opts.arab, ownerId);
  return id;
}
async function many(teacherId: string, n: number, prefix: string): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < n; i += 1) ids.push(await student(teacherId, `${prefix}_${i}`));
  return ids;
}
async function lessonAt(teacherId: string, learnerId: string, startsAt: string, opts: { minutes?: number; subjectId?: string } = {}) {
  const start = new Date(startsAt);
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: 'regular', teacherId, learnerId, startsAt: start, endsAt: new Date(start.getTime() + (opts.minutes ?? 60) * 60_000),
      createdByKind: 'staff', createdBy: ownerId, ...(opts.subjectId ? { subjectId: opts.subjectId } : {}),
    },
  });
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, teacherId, new Date(start.getTime() + HOUR).toISOString(), l.id),
    prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, l.id),
  ]);
  return l.id;
}
async function staffIn(kind: string, name: string, position = 'supervisor'): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'admin', true)`, id, name);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, organization_id, id, $3 from chat.department where kind = $2`, id, kind, position);
  return id;
}
const daysOf = async (teacherId: string, learnerId: string): Promise<number | null> => {
  const r = await prisma.$queryRawUnsafe<{ days: number }[]>(`select days from chat.teacher_student_days(array[$1::uuid], $2::date) where learner_id = $3::uuid`, teacherId, FIRST, learnerId);
  return r[0]?.days ?? null;
};
const slipOf = async (who: string, teacherId: string, month = MONTH) => (await engine.slip(who, 'teacher', teacherId, month)).slip;

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.learner_arab_mark, chat.payroll_teacher_course, chat.package_event, chat.payroll_student_adjust, chat.learner_transfer, chat.learner_suspension, chat.learner_enrollment, chat.course cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setFlag([]); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_tier');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_tier');
  opsMgr = s.managerId; // the seed's Operations manager
  await seedManagerOf(prisma, 'sales', 'manager_sales_tier');
  opsStaff = await staffIn('operations', 'ops_member_tier');
  salesStaff = await staffIn('sales', 'sales_member_tier');
  await setFlag([ownerId, teachersMgr]);
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-12-01', 50, 'manual', $1::uuid)`, ownerId);
  otherTeacher = s.newTeacherId;
  await prisma.$executeRawUnsafe(`update chat.config set value = jsonb_build_object('min_days', 15, 'start_month', '2026-12-01', 'tiers', jsonb_build_array(jsonb_build_object('from', 0, 'rate_minor', 8000), jsonb_build_object('from', 26, 'rate_minor', 9000), jsonb_build_object('from', 36, 'rate_minor', 10000))) where key = 'payroll.student_tiers'`);
  quranCourse = await course('Quran', 'quran');
  mathCourse = await course('Math', 'other');
  await terms(s.teacherId, '70.00');
  await scope(s.teacherId, 'arab');
});

describe('A. the days of a student with a teacher', () => {
  it('14 days do not count, 15 days do (the 15-day number)', async () => {
    const d14 = await student(s.teacherId, 'd14', { since: '2026-12-18' });
    const d15 = await student(s.teacherId, 'd15', { since: '2026-12-17' });
    expect(await daysOf(s.teacherId, d14)).toBe(14);
    expect(await daysOf(s.teacherId, d15)).toBe(15);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.counted.map((x) => x.learnerId)).toEqual([d15]);
    expect(c.notCounted.find((x) => x.learnerId === d14)).toMatchObject({ why: 'few_days', days: 14 });
  });

  it('paused days do not count: a pause leaving 14 active days drops the student, 15 keeps him', async () => {
    const keep = await student(s.teacherId, 'pause_keep');
    const drop = await student(s.teacherId, 'pause_drop');
    const ins = (l: string, from: string, ret: string) => prisma.$executeRawUnsafe(
      `insert into chat.learner_suspension (organization_id, learner_id, kind, reason_code, starts_on, return_on, created_by) values (chat.default_organization_id(), $1::uuid, 'temporary', 'travel', $2::date, $3::date, $4::uuid)`, l, from, ret, ownerId);
    await ins(keep, '2026-12-10', '2026-12-26'); // 16 paused days -> 15 active
    await ins(drop, '2026-12-10', '2026-12-27'); // 17 paused days -> 14 active
    expect(await daysOf(s.teacherId, keep)).toBe(15);
    expect(await daysOf(s.teacherId, drop)).toBe(14);
  });

  it('after a transfer each teacher gets only his own days; a student counts once per teacher', async () => {
    const l = await student(s.teacherId, 'moved');
    // moved to the new teacher on Jan 16: old teacher has Jan 1..15 (15 days), new teacher Jan 16..31 (16 days)
    await withAssignmentGate(prisma, `update chat.learner set teacher_id = '${otherTeacher}'::uuid where id = '${l}'::uuid`);
    await prisma.$executeRawUnsafe(
      `insert into chat.learner_transfer (organization_id, learner_id, from_teacher_id, to_teacher_id, reason_code, decided_by, created_at) values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, 'other', $4::uuid, '2026-12-16T10:00:00+02:00')`, l, s.teacherId, otherTeacher, ownerId);
    expect(await daysOf(s.teacherId, l)).toBe(15);
    expect(await daysOf(otherTeacher, l)).toBe(16);
    const rows = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.teacher_student_days(array[$1::uuid, $2::uuid], $3::date) where learner_id = $4::uuid`, s.teacherId, otherTeacher, FIRST, l);
    expect(rows[0].n).toBe(2);
  });
});

describe('B. the tiers on the slip', () => {
  it('25 students = 80, the 26th makes it 90; 35 = 90, the 36th makes it 100; every eligible hour at the tier rate', async () => {
    const ids = await many(s.teacherId, 25, 'q');
    await lessonAt(s.teacherId, ids[0], '2026-12-12T10:00:00+02:00');
    let slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    await student(s.teacherId, 'q_25');
    slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(9000);
    await many(s.teacherId, 9, 'r'); // 35
    slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(9000);
    await student(s.teacherId, 'r_last'); // 36
    slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(10000);
  });

  it('mixed subjects: a Math lesson stays at the teacher\'s own rate and its student is not counted', async () => {
    const q = await student(s.teacherId, 'quran_kid');
    const m = await student(s.teacherId, 'math_kid', { course: mathCourse });
    await lessonAt(s.teacherId, q, '2026-12-12T10:00:00+02:00');
    await lessonAt(s.teacherId, m, '2026-12-13T10:00:00+02:00');
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    expect(line(slip, 'hours')[0].amountMinor).toBe(7000);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(1);
    expect(c.notCounted.find((x) => x.learnerId === m)?.why).toBe('other_course');
  });

  it('a teacher with Arab and non-Arab students ("both"): only students marked Arab count, and only their lessons are tier hours', async () => {
    await scope(s.teacherId, 'both');
    const a = await student(s.teacherId, 'arab_kid', { arab: true });
    const n = await student(s.teacherId, 'non_arab_kid', { arab: false });
    const u = await student(s.teacherId, 'unmarked_kid');
    for (const [i, l] of [a, n, u].entries()) await lessonAt(s.teacherId, l, `2026-12-1${i + 2}T10:00:00+02:00`);
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].detail.minutes).toBe(60);
    expect(line(slip, 'hours')[0].detail.minutes).toBe(120);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(1);
    expect(c.notCounted.find((x) => x.learnerId === n)?.why).toBe('not_arab');
    expect(c.notCounted.find((x) => x.learnerId === u)?.why).toBe('not_marked');
  });

  it('non-Arabs or no scope: no tier, the teacher\'s own rate as before', async () => {
    const q = await student(s.teacherId, 'k');
    await lessonAt(s.teacherId, q, '2026-12-12T10:00:00+02:00');
    for (const v of ['non_arab', null]) {
      await scope(s.teacherId, v);
      const slip = await slipOf(ownerId, s.teacherId);
      expect(line(slip, 'tier_hours')).toHaveLength(0);
      expect(line(slip, 'hours')[0].amountMinor).toBe(7000);
    }
  });

  it('the +10 (KPI) goes on top of the tier rate on its own line', async () => {
    const q = await student(s.teacherId, 'k');
    await lessonAt(s.teacherId, q, '2026-12-12T10:00:00+02:00');
    await engine.setKpi(ownerId, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    expect(line(slip, 'kpi')[0].amountMinor).toBe(1000);
  });

  it('a month before the first tier month never uses the tiers', async () => {
    const q = await student(s.teacherId, 'k');
    await lessonAt(s.teacherId, q, '2026-11-12T10:00:00+02:00');
    const slip = await slipOf(ownerId, s.teacherId, '2026-11');
    expect(line(slip, 'tier_hours')).toHaveLength(0);
    expect(line(slip, 'hours')[0].amountMinor).toBe(7000);
  });
});

describe('C. permissions, the log, approved months', () => {
  it('only the super admin and the Teachers manager edit the tiers and a count; the operations manager is refused', async () => {
    const q = await student(s.teacherId, 'k');
    expect(await codeOf(tiers.setSettings(opsMgr, { minDays: 10 }))).not.toBe('ok');
    expect(await codeOf(tiers.adjust(opsMgr, { teacherId: s.teacherId, learnerId: q, month: MONTH, action: 'remove', reason: 'x' }))).not.toBe('ok');
    expect((await tiers.setSettings(teachersMgr, { minDays: 10 })).minDays).toBe(10);
    expect((await tiers.setSettings(ownerId, { minDays: 15 })).minDays).toBe(15);
  });

  it('adding or removing one student needs a reason, changes the count and is logged with who and when', async () => {
    const q = await student(s.teacherId, 'k');
    const few = await student(s.teacherId, 'few', { since: '2026-12-28' });
    expect(await codeOf(tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: few, month: MONTH, action: 'add' }))).not.toBe('ok');
    await tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: few, month: MONTH, action: 'add', reason: 'was here before, late entry' });
    await tiers.adjust(teachersMgr, { teacherId: s.teacherId, learnerId: q, month: MONTH, action: 'remove', reason: 'left the course' });
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.counted.map((x) => x.learnerId)).toEqual([few]);
    const log = await prisma.$queryRawUnsafe<{ action: string; by_staff_id: string }[]>(`select action, by_staff_id::text from chat.payroll_event where action in ('student_count_adjusted','student_tiers_set') order by id`);
    expect(log.map((r) => r.action)).toEqual(['student_count_adjusted', 'student_count_adjusted']);
    expect(log[0].by_staff_id).toBe(ownerId);
    expect(log[1].by_staff_id).toBe(teachersMgr);
  });

  it('the Arab mark: operations manager and member and the Teachers manager may; sales may not; every change is logged; the answer carries no pay', async () => {
    const q = await student(s.teacherId, 'k');
    expect(await codeOf(marks.set(salesStaff, { learnerId: q, isArab: true }))).not.toBe('ok');
    expect((await marks.access(salesStaff)).canSet).toBe(false);
    for (const who of [opsMgr, opsStaff, teachersMgr, ownerId]) {
      expect((await marks.access(who)).canSet).toBe(true);
      await marks.set(who, { learnerId: q, isArab: true });
      await marks.set(who, { learnerId: q, isArab: null });
    }
    const list = await marks.forTeacher(opsStaff, s.teacherId);
    expect(JSON.stringify(list)).not.toMatch(/rate|amount|price|salary/i);
    const n = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.payroll_event where action = 'arab_mark_set'`);
    expect(n[0].n).toBe(8);
  });

  it('once the slip is approved the count and the rate no longer change, even if students change afterwards', async () => {
    const ids = await many(s.teacherId, 25, 'q');
    await lessonAt(s.teacherId, ids[0], '2026-12-12T10:00:00+02:00');
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    const before = await slipOf(ownerId, s.teacherId);
    await many(s.teacherId, 12, 'late'); // would be 37 students -> 100
    const after = await slipOf(ownerId, s.teacherId);
    expect(line(after, 'tier_hours')[0].amountMinor).toBe(line(before, 'tier_hours')[0].amountMinor);
    expect(line(after, 'tier_hours')[0].amountMinor).toBe(8000);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.frozen).toBe(true);
    expect(await codeOf(tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: ids[1], month: MONTH, action: 'remove', reason: 'x' }))).not.toBe('ok');
  });
});

describe('D. group lessons stay outside the tiers (PD-94, group lessons)', () => {
  it('a group lesson is paid on its own line at the group rate; it is never a tier hour and its students are not counted as the teacher\'s students', async () => {
    // 26 own students -> the 26+ tier (90.00); one private tier lesson of 60 minutes.
    const mine = await many(s.teacherId, 26, 'own');
    await lessonAt(s.teacherId, mine[0], '2026-12-10T10:00:00Z');
    // A group of 8 students (other teacher's students) taught by this teacher, one held lesson with a report, group rate 55.00.
    const others = await many(otherTeacher, 8, 'grp');
    const groupId = (await prisma.$queryRawUnsafe<{ id: string }[]>(
      `insert into chat.lesson_group (kind, name, subject, teacher_id, supervisor_id, price_minor, created_by) values ('monthly', 'fiqh', 'fiqh', $1::uuid, $2::uuid, 50000, $2::uuid) returning id::text`, s.teacherId, ownerId))[0].id;
    for (const l of others) {
      await prisma.$executeRawUnsafe(`insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, 50000, '2026-11-01', $3::uuid)`, groupId, l, ownerId);
    }
    await prisma.$executeRawUnsafe(`insert into chat.lesson_group_pay (organization_id, group_id, hourly_rate, currency, effective_from, created_by) values (chat.default_organization_id(), $1::uuid, 55.00, 'EGP', '2026-01-01', $2::uuid)`, groupId, ownerId);
    const gl = randomUUID();
    await prisma.$executeRawUnsafe(
      `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id)
       values ($1::uuid, chat.default_organization_id(), null, $2::uuid, 'regular', '2026-12-12T10:00:00Z', '2026-12-12T11:00:00Z', 'staff', $3::uuid, $4::uuid)`, gl, s.teacherId, ownerId, groupId);
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = '2026-12-12T11:05:00Z' where id = $2::uuid`, s.teacherId, gl),
      prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, gl),
    ]);
    const slip = await slipOf(teachersMgr, s.teacherId);
    const tierLine = line(slip, 'tier_hours');
    expect(tierLine).toHaveLength(1);
    expect(tierLine[0].detail.students).toBe(26); // the 8 group students are not added
    expect(tierLine[0].amountMinor).toBe(9000); // 1 private hour at the 26+ rate, nothing from the group
    const groupLine = line(slip, 'group_hours');
    expect(groupLine).toHaveLength(1);
    expect(groupLine[0].amountMinor).toBe(5500); // once, at the group's own rate
    expect(line(slip, 'hours')).toHaveLength(0);
  });
});

describe('E. the teacher\'s students at a glance, and the bulk choice (one Arab mark per student)', () => {
  // The seed gives each teacher a student of its own: start these from teachers with nobody, so the totals are exactly what each test adds.
  beforeEach(async () => {
    await withAssignmentGate(prisma, `update chat.learner set teacher_id = null where teacher_id in ('${s.teacherId}'::uuid, '${otherTeacher}'::uuid)`);
  });
  const addByName = (learner: string, teacher: string) =>
    prisma.$executeRawUnsafe(`insert into chat.payroll_name_request (learner_id, teacher_id, set_by) values ($1::uuid, $2::uuid, $3::uuid)`, learner, teacher, ownerId);

  it('the summary adds up (Arab + non-Arab + not chosen = total) and counts the by-name students of THIS teacher only; no pay figure', async () => {
    const a1 = await student(s.teacherId, 'sum_a1', { arab: true });
    await student(s.teacherId, 'sum_a2', { arab: true });
    const n1 = await student(s.teacherId, 'sum_n1', { arab: false });
    const u1 = await student(s.teacherId, 'sum_u1');
    await student(s.teacherId, 'sum_u2');
    await addByName(a1, s.teacherId);
    await addByName(u1, s.teacherId);
    await addByName(n1, otherTeacher); // asked for another teacher: not this teacher's by-name student
    const list = await marks.forTeacher(opsStaff, s.teacherId);
    expect(list.summary).toEqual({ total: 5, arab: 2, nonArab: 1, unset: 2, byName: 2 });
    expect(list.summary.arab + list.summary.nonArab + list.summary.unset).toBe(list.summary.total);
    expect(list.students.filter((x) => x.byName).map((x) => x.name).sort()).toEqual(['sum_a1', 'sum_u1']);
    expect(JSON.stringify(list)).not.toMatch(/rate|amount|price|salary|tier/i);
    expect((await marks.forTeacher(opsStaff, otherTeacher)).summary).toEqual({ total: 0, arab: 0, nonArab: 0, unset: 0, byName: 0 });
  });

  it('the choice follows the student when the teacher changes', async () => {
    const k = await student(s.teacherId, 'follows', { arab: false });
    await withAssignmentGate(prisma, `update chat.learner set teacher_id = '${otherTeacher}'::uuid where id = '${k}'::uuid`);
    expect((await marks.forTeacher(opsStaff, s.teacherId)).summary.total).toBe(0);
    const moved = await marks.forTeacher(opsStaff, otherTeacher);
    expect(moved.summary).toMatchObject({ total: 1, nonArab: 1, unset: 0 });
  });

  it('bulk: several students at once, one log row each, repeat changes nothing, and unset works', async () => {
    const ids = await many(s.teacherId, 4, 'bulk');
    const r = await marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: ids.slice(0, 3), isArab: false });
    expect(r).toMatchObject({ requested: 3, changed: 3, isArab: false });
    expect((await marks.forTeacher(opsStaff, s.teacherId)).summary).toMatchObject({ total: 4, nonArab: 3, unset: 1 });
    expect(await marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: ids.slice(0, 3), isArab: false })).toMatchObject({ changed: 0 });
    expect(await marks.setMany(teachersMgr, { teacherId: s.teacherId, learnerIds: ids, isArab: true })).toMatchObject({ requested: 4, changed: 4 });
    expect((await marks.forTeacher(ownerId, s.teacherId)).summary).toMatchObject({ arab: 4, nonArab: 0, unset: 0 });
    await marks.setMany(ownerId, { teacherId: s.teacherId, learnerIds: [ids[0]], isArab: null });
    expect((await marks.forTeacher(ownerId, s.teacherId)).summary).toMatchObject({ arab: 3, unset: 1 });
    const n = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.payroll_event where action = 'arab_mark_set'`);
    expect(n[0].n).toBe(3 + 4 + 1);
  });

  it('bulk is all or nothing: a student of another teacher, or a bad body, changes nothing; sales may not use it', async () => {
    const mine = await many(s.teacherId, 2, 'mine');
    const foreign = await student(otherTeacher, 'foreign');
    expect(await codeOf(marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: [...mine, foreign], isArab: true }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await marks.forTeacher(opsStaff, s.teacherId)).summary.arab).toBe(0);
    expect(await codeOf(marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: [], isArab: true }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: mine, isArab: 'yes' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(marks.setMany(salesStaff, { teacherId: s.teacherId, learnerIds: mine, isArab: true }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(marks.forTeacher(salesStaff, s.teacherId))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
  });

  it('bulk handles a teacher with hundreds of students at once ("select all" of 520), and still refuses an absurd list', async () => {
    const ids = await many(s.teacherId, 520, 'big');
    expect(await marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: ids, isArab: true })).toMatchObject({ requested: 520, changed: 520 });
    expect((await marks.forTeacher(opsStaff, s.teacherId)).summary).toMatchObject({ total: 520, arab: 520, unset: 0 });
    expect(await codeOf(marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: Array.from({ length: 5001 }, () => randomUUID()), isArab: true }))).toBe(CommErrorCode.FINANCE_INVALID);
  });

  it('the tier reads the same one mark: marking in bulk gives the same count and rate as marking one by one; an approved slip stays frozen', async () => {
    await scope(s.teacherId, 'both');
    const ids = await many(s.teacherId, 3, 'both');
    for (const [i, l] of ids.entries()) await lessonAt(s.teacherId, l, `2026-12-1${i + 2}T10:00:00+02:00`);
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(0); // nothing chosen yet: nobody counts
    await marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: [ids[0], ids[1]], isArab: true });
    await marks.set(opsStaff, { learnerId: ids[2], isArab: false });
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(2);
    expect(c.rateMinor).toBe(8000);
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].detail.minutes).toBe(120);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(16000);
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    await marks.setMany(opsStaff, { teacherId: s.teacherId, learnerIds: ids, isArab: false });
    const after = await slipOf(ownerId, s.teacherId);
    expect(line(after, 'tier_hours')[0].amountMinor).toBe(16000);
    expect(after.status).toBe('approved');
  });
});


// ---------------------------------------------------------------- PD-93 amendment: the flexible count
const subjectRows = (teacherId: string, learnerId: string) => prisma.$queryRawUnsafe<{ subject_id: string | null; course_id: string | null; days: number[]; closed_since: string | null; paused_since: string | null; closed_unsure_since: string | null }[]>(
  `select subject_id::text, course_id::text, days, closed_since::text, paused_since::text, closed_unsure_since::text from chat.teacher_student_subject_days(array[$1::uuid], $2::date) where learner_id = $3::uuid order by subject_id nulls first`, teacherId, FIRST, learnerId);
const event = (learnerId: string, kind: 'closed' | 'reopened', at: string, subjectId: string | null = null) => prisma.$executeRawUnsafe(
  `insert into chat.package_event (organization_id, learner_id, family_id, subscription_id, kind, at, subject_id) values (chat.default_organization_id(), $1::uuid, $2::uuid, $3::uuid, $4, $5::timestamptz, $6::uuid)`,
  learnerId, s.familyId, randomUUID(), kind, at, subjectId);
async function addedSubject(learnerId: string, teacherId: string, courseId: string, since = '2026-12-01'): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.learner_subject (id, organization_id, learner_id, course_id, teacher_id, created_by, created_at) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::timestamptz)`,
    id, learnerId, courseId, teacherId, ownerId, `${since}T08:00:00+02:00`);
  return id;
}

describe('F. the flexible count (PD-93 amendment)', () => {
  let arabicCourse: string;
  let foundationCourse: string; // Noorani rule alone: category other, off until switched on
  let quranFoundationCourse: string; // counts by itself
  beforeEach(async () => {
    arabicCourse = await course('Arabic', 'arabic_other');
    foundationCourse = await course('Noorani rule alone', 'other');
    quranFoundationCourse = await course('Quran and foundation', 'arabic_foundation');
  });

  it('a closed package (ended, not renewed): its days stop on the day of the event; 15 days before it keep the student that month, 14 do not', async () => {
    const keep = await student(s.teacherId, 'closed_keep');
    const drop = await student(s.teacherId, 'closed_drop');
    await event(keep, 'closed', '2026-12-16T12:00:00+02:00'); // days 1..15 active
    await event(drop, 'closed', '2026-12-15T12:00:00+02:00'); // days 1..14 active
    expect((await subjectRows(s.teacherId, keep))[0]).toMatchObject({ subject_id: null, days: Array.from({ length: 15 }, (_, i) => i + 1), closed_since: '2026-12-16' });
    expect((await subjectRows(s.teacherId, drop))[0]!.days).toHaveLength(14);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.counted.map((x) => x.learnerId)).toEqual([keep]);
    expect(c.counted[0]!.notice).toMatchObject({ closedSince: '2026-12-16' });
    expect(c.notCounted.find((x) => x.learnerId === drop)).toMatchObject({ why: 'few_days', days: 14, notice: { closedSince: '2026-12-15' } });
  });

  it('a family that may pay outside Chat (Core): the package looks ended but the days are NOT dropped; notice only. Known-not-renewed families still drop', async () => {
    const charge = (billingReason: string, refunded = 0) => prisma.$executeRawUnsafe(
      `insert into chat.stripe_charge (charge_id, amount_minor, currency, paid_on, family_id, status, department, billing_reason, refunded_minor)
       values ($1, 50000, 'EGP', '2026-12-01', $2::uuid, 'matched', 'operations', $3, $4)`, `ch_${randomUUID()}`, s.familyId, billingReason, refunded);
    const clear = () => prisma.$executeRawUnsafe(`delete from chat.stripe_charge where family_id = $1::uuid`, s.familyId)
      .then(() => prisma.$executeRawUnsafe(`delete from chat.subscription where family_id = $1::uuid`, s.familyId));
    const l = await student(s.teacherId, 'core_payer');
    await event(l, 'closed', '2026-12-10T12:00:00+02:00'); // 9 active days if the close is believed
    try {
      // no sign of outside billing: the close is believed, the days stop
      expect((await subjectRows(s.teacherId, l))[0]).toMatchObject({ closed_since: '2026-12-10', closed_unsure_since: null });
      expect((await subjectRows(s.teacherId, l))[0]!.days).toHaveLength(9);
      // a matched Stripe subscription renewal of the family: the days are kept, the notice says to check
      await charge('subscription_cycle');
      let row = (await subjectRows(s.teacherId, l))[0]!;
      expect(row.days).toHaveLength(31);
      expect(row).toMatchObject({ closed_since: null, closed_unsure_since: '2026-12-10' });
      const c = await tiers.count(ownerId, s.teacherId, MONTH);
      expect(c.counted.map((x) => x.learnerId)).toEqual([l]);
      expect(c.counted[0]!.notice).toMatchObject({ closedSince: null, closedUnsureSince: '2026-12-10' });
      // a fully refunded charge is no sign
      await clear(); await charge('subscription_cycle', 50000);
      expect((await subjectRows(s.teacherId, l))[0]!.days).toHaveLength(9);
      // a live subscription Core told us about is a sign; a cancelled one is not
      await clear();
      await prisma.$executeRawUnsafe(`insert into chat.subscription (family_id, status, core_subscription_id) values ($1::uuid, 'cancelled', $2)`, s.familyId, `core_${randomUUID()}`);
      expect((await subjectRows(s.teacherId, l))[0]!.days).toHaveLength(9);
      await prisma.$executeRawUnsafe(`update chat.subscription set status = 'active' where family_id = $1::uuid`, s.familyId);
      row = (await subjectRows(s.teacherId, l))[0]!;
      expect(row.days).toHaveLength(31);
      expect(row.closed_unsure_since).toBe('2026-12-10');
      // a one-off Chat payment (not a subscription charge) is no sign
      await clear(); await charge('manual');
      expect((await subjectRows(s.teacherId, l))[0]!.days).toHaveLength(9);
    } finally { await clear(); }
  });

  it('a renewal after a gap: the days start again from the renewal; a student who renewed has no notice', async () => {
    const l = await student(s.teacherId, 'renewed');
    await event(l, 'closed', '2026-12-09T12:00:00+02:00');
    await event(l, 'reopened', '2026-12-20T12:00:00+02:00');
    const [row] = await subjectRows(s.teacherId, l);
    expect(row!.days).toEqual([...Array.from({ length: 8 }, (_, i) => i + 1), ...Array.from({ length: 12 }, (_, i) => i + 20)]);
    expect(row!.closed_since).toBeNull();
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).counted.map((x) => x.learnerId)).toEqual([l]);
  });

  it('a stop that began late in the month: the student stays counted that month with the notice, and has no days the next month', async () => {
    const l = await student(s.teacherId, 'stopped');
    await prisma.$executeRawUnsafe(
      `insert into chat.learner_suspension (organization_id, learner_id, kind, reason_code, starts_on, created_by) values (chat.default_organization_id(), $1::uuid, 'permanent', 'other', '2026-12-22'::date, $2::uuid)`, l, ownerId);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.counted[0]).toMatchObject({ learnerId: l, days: 21, notice: { pausedSince: '2026-12-22' } });
    const next = await prisma.$queryRawUnsafe<{ days: number[] }[]>(`select days from chat.teacher_student_subject_days(array[$1::uuid], '2027-01-01'::date) where learner_id = $2::uuid`, s.teacherId, l);
    expect(next[0]!.days).toEqual([]);
  });

  it('two subjects with the same teacher are ONE student; one closed subject does not remove him while the other is active', async () => {
    const l = await student(s.teacherId, 'two_subjects');
    const sub = await addedSubject(l, s.teacherId, arabicCourse);
    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: true });
    await event(l, 'closed', '2026-12-03T12:00:00+02:00', sub); // the Arabic package ended early in the month
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(1);
    expect(c.counted[0]).toMatchObject({ learnerId: l, days: 31, notice: { closedSince: '2026-12-03', closedSubject: 'Arabic' } });
    expect(c.subjects.map((x) => [x.courseId, x.students])).toEqual(expect.arrayContaining([[quranCourse, 1], [arabicCourse, 0]]));
  });

  it('the subject button: off by default (Arabic, Noorani rule alone); foundation with Quran counts by itself; on counts its students and pays its hours at the tier rate; it lasts the next month; off again restores', async () => {
    const q = await student(s.teacherId, 'q_kid');
    const a = await student(s.teacherId, 'arabic_kid', { course: arabicCourse });
    const f = await student(s.teacherId, 'foundation_kid', { course: foundationCourse });
    const qf = await student(s.teacherId, 'quran_foundation_kid', { course: quranFoundationCourse });
    await lessonAt(s.teacherId, qf, '2026-12-11T10:00:00+02:00');
    await lessonAt(s.teacherId, q, '2026-12-12T10:00:00+02:00');
    await lessonAt(s.teacherId, a, '2026-12-13T10:00:00+02:00');
    await lessonAt(s.teacherId, f, '2026-12-14T10:00:00+02:00');
    let slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(16000); // Quran + Quran-and-foundation, by themselves
    expect(line(slip, 'hours')[0].amountMinor).toBe(14000); // Arabic + foundation at the teacher's own 70
    let c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(2);
    // the preview shows the total and tier before anything is saved
    const prev = await tiers.count(ownerId, s.teacherId, MONTH, `${arabicCourse},${foundationCourse}`);
    expect(prev).toMatchObject({ count: 4, previewing: true });
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(2);

    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: true });
    c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(3);
    expect(c.optIns).toEqual([arabicCourse]);
    slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(24000); // Quran + Quran-and-foundation + Arabic at 80
    expect(line(slip, 'hours')[0].amountMinor).toBe(7000); // Noorani rule alone still at 70
    expect((await tiers.count(ownerId, s.teacherId, '2027-01')).optIns).toEqual([arabicCourse]); // lasts
    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: false });
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(2);
    expect(line(await slipOf(ownerId, s.teacherId), 'hours')[0].amountMinor).toBe(14000);
  });

  it('the hours follow the lesson\'s OWN subject: a Quran student\'s Arabic lesson is not a tier hour while Arabic is off, and is when it is on', async () => {
    const l = await student(s.teacherId, 'quran_and_arabic');
    const sub = await addedSubject(l, s.teacherId, arabicCourse);
    await lessonAt(s.teacherId, l, '2026-12-12T10:00:00+02:00');
    await lessonAt(s.teacherId, l, '2026-12-13T10:00:00+02:00', { subjectId: sub });
    let slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    expect(line(slip, 'hours')[0].amountMinor).toBe(7000);
    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: true });
    slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(16000);
    expect(line(slip, 'hours')).toHaveLength(0);
  });

  it('a student added by hand from another subject counts, and his hours are paid at the tier rate; a Quran student can be removed by hand', async () => {
    const q = await student(s.teacherId, 'q_remove');
    const m = await student(s.teacherId, 'math_added', { course: mathCourse });
    await lessonAt(s.teacherId, m, '2026-12-13T10:00:00+02:00');
    await tiers.adjust(teachersMgr, { teacherId: s.teacherId, learnerId: m, month: MONTH, action: 'add', reason: 'taught as Quran' });
    await tiers.adjust(teachersMgr, { teacherId: s.teacherId, learnerId: q, month: MONTH, action: 'remove', reason: 'stopped last week' });
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.counted.map((x) => x.learnerId)).toEqual([m]);
    expect(line(await slipOf(ownerId, s.teacherId), 'tier_hours')[0].amountMinor).toBe(8000);
    // for that month only: the next month has no adjustment
    expect((await tiers.count(ownerId, s.teacherId, '2027-01')).counted.map((x) => x.learnerId)).not.toContain(m);
  });

  it('who may change the count: a Teachers department member too; operations and sales members and managers are refused; the tiers stay with the owner and the manager', async () => {
    const member = await staffIn('teachers', 'teachers_member_tier');
    await setFlag([ownerId, teachersMgr, member]);
    const q = await student(s.teacherId, 'k');
    const body = { teacherId: s.teacherId, learnerId: q, month: MONTH, action: 'remove', reason: 'x' };
    expect(await codeOf(tiers.adjust(member, body))).toBe('ok');
    expect(await codeOf(tiers.setCourse(member, { teacherId: s.teacherId, courseId: arabicCourse, counted: true }))).toBe('ok');
    expect(await codeOf(tiers.setSettings(member, { minDays: 10 }))).not.toBe('ok');
    expect((await tiers.count(member, s.teacherId, MONTH)).canEdit).toBe(true);
    expect((await tiers.count(member, s.teacherId, MONTH)).canEditTiers).toBe(false);
    for (const who of [opsStaff, salesStaff, opsMgr]) {
      expect(await codeOf(tiers.adjust(who, body))).not.toBe('ok');
      expect(await codeOf(tiers.setCourse(who, { teacherId: s.teacherId, courseId: arabicCourse, counted: true }))).not.toBe('ok');
    }
  });

  it('a subject that counts by itself (Quran) has no switch; an unknown subject is refused; a switch is logged', async () => {
    expect(await codeOf(tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: quranCourse, counted: true }))).not.toBe('ok');
    expect(await codeOf(tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: randomUUID(), counted: true }))).not.toBe('ok');
    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: true });
    const n = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.payroll_event where action = 'student_count_subject'`);
    expect(n[0].n).toBe(1);
  });

  it('an approved slip does not change when a subject is switched afterwards', async () => {
    const a = await student(s.teacherId, 'arabic_kid', { course: arabicCourse });
    await lessonAt(s.teacherId, a, '2026-12-13T10:00:00+02:00');
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    const before = await slipOf(ownerId, s.teacherId);
    await tiers.setCourse(ownerId, { teacherId: s.teacherId, courseId: arabicCourse, counted: true });
    const after = await slipOf(ownerId, s.teacherId);
    expect(after.lines.map((l) => [l.key, l.amountMinor])).toEqual(before.lines.map((l) => [l.key, l.amountMinor]));
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).frozen).toBe(true);
  });
});
