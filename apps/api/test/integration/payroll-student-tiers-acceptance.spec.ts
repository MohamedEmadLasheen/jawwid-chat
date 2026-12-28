/**
 * PD-93 ACCEPTANCE (owner's list), on the real schema, synthetic people. Every amount is worked out by hand in the comment above it.
 * Month 2026-12 with the tiers' first month set to 2026-12-01 (a lesson of January 2027 cannot be held yet); one test runs the PRODUCTION
 * default (first month 2027-01-01) to prove December 2026 is not paid by tiers. Teacher own rate 70.00 EGP/h, tiers 80 / 90 (26+) / 100 (36+),
 * every lesson 60 minutes with a written report unless said otherwise. Amounts are in piastres (80.00 = 8000).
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
async function lessonAt(teacherId: string, learnerId: string, startsAt: string, opts: { minutes?: number } = {}) {
  const start = new Date(startsAt);
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: 'regular', teacherId, learnerId, startsAt: start, endsAt: new Date(start.getTime() + (opts.minutes ?? 60) * 60_000),
      createdByKind: 'staff', createdBy: ownerId,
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
  await prisma.$executeRawUnsafe(`truncate chat.learner_arab_mark, chat.payroll_student_adjust, chat.learner_transfer, chat.learner_suspension, chat.learner_enrollment, chat.course cascade`);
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


const lessonOutcome = async (teacherId: string, learnerId: string, startsAt: string, outcome: 'admin_cancelled' | 'teacher_no_show' | 'held-noreport') => {
  const start = new Date(startsAt);
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: 'regular', teacherId, learnerId, startsAt: start, endsAt: new Date(start.getTime() + HOUR), createdByKind: 'staff', createdBy: ownerId,
    },
  });
  if (outcome === 'held-noreport') {
    await prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, teacherId, new Date(start.getTime() + HOUR).toISOString(), l.id);
  } else {
    await prisma.$executeRawUnsafe(`update chat.lesson set outcome = $4, outcome_note = 'qa', outcome_by_kind = 'staff', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, ownerId, new Date(start.getTime() + HOUR).toISOString(), l.id, outcome);
  }
  return l.id;
};
const REFUSED = new Set<string>([CommErrorCode.FINANCE_FORBIDDEN, CommErrorCode.FINANCE_NOT_FOUND]);

describe('1. the four tiers and under 10, exact slip totals (3 private tier hours each)', () => {
  // hours: 3 lessons x 60 min = 3 h. net = 3 x rate. 8 students -> 80 -> 240.00 ; 25 -> 80 -> 240.00 ; 26 -> 90 -> 270.00 ; 35 -> 90 -> 270.00 ; 36 -> 100 -> 300.00
  it.each([[8, 24000], [25, 24000], [26, 27000], [35, 27000], [36, 30000]])('%i students: net %i', async (n, net) => {
    const ids = await many(s.teacherId, n, 'k');
    for (let i = 0; i < 3; i += 1) await lessonAt(s.teacherId, ids[i], `2026-12-1${i + 1}T10:00:00+02:00`);
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')).toHaveLength(1);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(net);
    expect(line(slip, 'tier_hours')[0].detail.students).toBe(n);
    expect(line(slip, 'hours')).toHaveLength(0);
    expect(slip.netMinor).toBe(net);
  });
});

describe('2. lessons that are not paid hours', () => {
  it('a cancelled lesson and a teacher no-show add no hours; a held lesson without a report cannot exist', async () => {
    const ids = await many(s.teacherId, 4, 'k');
    await lessonAt(s.teacherId, ids[0], '2026-12-11T10:00:00+02:00'); // 1 h paid
    await lessonOutcome(s.teacherId, ids[1], '2026-12-12T10:00:00+02:00', 'admin_cancelled');
    await lessonOutcome(s.teacherId, ids[2], '2026-12-13T10:00:00+02:00', 'teacher_no_show');
    // the schema itself refuses a held lesson without a report, so a no-report lesson can never be paid as a held one
    await expect(lessonOutcome(s.teacherId, ids[3], '2026-12-14T10:00:00+02:00', 'held-noreport')).rejects.toThrow(/a held lesson has a report/);
    const slip = await slipOf(ownerId, s.teacherId);
    // 4 counted students -> 80; only the reported held lesson is an hour: 1 x 80.00
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    expect(line(slip, 'tier_hours')[0].detail.minutes).toBe(60);
    expect(slip.netMinor).toBe(8000);
  });
});

describe('3. courses and scopes that never reach the tier', () => {
  it('other Arabic, other and untyped courses are not counted and are paid at the teacher\'s own 70.00', async () => {
    const otherArabic = await course('Arabic reading', 'arabic_other');
    const q = await student(s.teacherId, 'q');
    const a = await student(s.teacherId, 'a', { course: otherArabic });
    const o = await student(s.teacherId, 'o', { course: mathCourse });
    const u = await student(s.teacherId, 'u', { course: null });
    await lessonAt(s.teacherId, q, '2026-12-11T10:00:00+02:00'); // tier hour: 80.00
    await lessonAt(s.teacherId, a, '2026-12-12T10:00:00+02:00'); // own: 70.00
    await lessonAt(s.teacherId, o, '2026-12-13T10:00:00+02:00'); // own: 70.00
    await lessonAt(s.teacherId, u, '2026-12-14T10:00:00+02:00'); // own: 70.00
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(8000);
    expect(line(slip, 'hours')[0].detail.minutes).toBe(180);
    expect(line(slip, 'hours')[0].amountMinor).toBe(21000);
    expect(slip.netMinor).toBe(29000); // 80 + 3 x 70 = 290.00
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.count).toBe(1);
    expect(Object.fromEntries(c.notCounted.map((x) => [x.learnerId, x.why]))).toMatchObject({ [a]: 'other_course', [o]: 'other_course', [u]: 'other_course' });
  });

  it('a "both" teacher: an unmarked student is not counted and his lessons are paid at the own rate', async () => {
    await scope(s.teacherId, 'both');
    const marked = await student(s.teacherId, 'm', { arab: true });
    const unmarked = await student(s.teacherId, 'u');
    await lessonAt(s.teacherId, marked, '2026-12-11T10:00:00+02:00');
    await lessonAt(s.teacherId, unmarked, '2026-12-12T10:00:00+02:00');
    const slip = await slipOf(ownerId, s.teacherId);
    expect(slip.netMinor).toBe(15000); // 80.00 + 70.00
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(1);
  });
});

describe('4. the +10 never goes past 10 in total, on top of the tier', () => {
  it('KPI +10 and a name request +10: one lesson of the requested student gets only the name request; the others get the KPI', async () => {
    const named = await student(s.teacherId, 'named');
    const plain = await student(s.teacherId, 'plain');
    await prisma.$executeRawUnsafe(`insert into chat.payroll_name_request (learner_id, teacher_id, set_by) values ($1::uuid, $2::uuid, $3::uuid)`, named, s.teacherId, ownerId);
    await lessonAt(s.teacherId, named, '2026-12-11T10:00:00+02:00');
    await lessonAt(s.teacherId, plain, '2026-12-12T10:00:00+02:00');
    await engine.setKpi(ownerId, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(ownerId, s.teacherId);
    // 2 tier hours x 80 = 160 ; name request 1 lesson = +10 ; KPI on the other 1 lesson = +10 (never +20 on one lesson) ; total 180.00
    expect(line(slip, 'tier_hours')[0].amountMinor).toBe(16000);
    expect(line(slip, 'name_request')[0].amountMinor).toBe(1000);
    expect(line(slip, 'kpi')[0].amountMinor).toBe(1000);
    expect(slip.netMinor).toBe(18000);
  });
  it('a single lesson of a requested student with the KPI on: +10 only (total 90.00, not 100.00)', async () => {
    const named = await student(s.teacherId, 'named');
    await prisma.$executeRawUnsafe(`insert into chat.payroll_name_request (learner_id, teacher_id, set_by) values ($1::uuid, $2::uuid, $3::uuid)`, named, s.teacherId, ownerId);
    await lessonAt(s.teacherId, named, '2026-12-11T10:00:00+02:00');
    await engine.setKpi(ownerId, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(ownerId, s.teacherId);
    expect(slip.netMinor).toBe(9000); // 80 + 10
  });
});

describe('5. who may edit the tiers, the 15-day number and a count', () => {
  it('allowed: super admin and Teachers manager; refused (and nothing changes) for everyone else', async () => {
    const teachersMember = await staffIn('teachers', 'teachers_member_tier');
    await setFlag([ownerId, teachersMgr, teachersMember, opsMgr, opsStaff, salesStaff]);
    const q = await student(s.teacherId, 'k');
    const before = await tiers.settings(ownerId);
    for (const [name, who] of [['ops manager', opsMgr], ['ops member', opsStaff], ['teachers member', teachersMember], ['sales member', salesStaff], ['a teacher', s.teacherId]] as const) {
      const a = await codeOf(tiers.setSettings(who, { minDays: 10 }));
      const b = await codeOf(tiers.setSettings(who, { tiers: [{ from: 0, rateMinor: 8500 }] }));
      const c = await codeOf(tiers.adjust(who, { teacherId: s.teacherId, learnerId: q, month: MONTH, action: 'remove', reason: 'x' }));
      for (const code of [a, b, c]) { expect([name, REFUSED.has(code)]).toEqual([name, true]); }
    }
    expect(await tiers.settings(ownerId)).toEqual(before);
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(1);
    // allowed
    expect((await tiers.setSettings(ownerId, { minDays: 10 })).minDays).toBe(10);
    expect((await tiers.setSettings(teachersMgr, { minDays: 15 })).minDays).toBe(15);
  });

  it('a count change needs a written reason; clear removes the manual change; changing the 15 days moves the count', async () => {
    const few = await student(s.teacherId, 'few', { since: '2026-12-20' }); // 12 days
    expect(await codeOf(tiers.adjust(teachersMgr, { teacherId: s.teacherId, learnerId: few, month: MONTH, action: 'add', reason: '' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(0);
    await tiers.setSettings(ownerId, { minDays: 12 });
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(1); // 12 days now enough
    await tiers.setSettings(ownerId, { minDays: 15 });
    await tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: few, month: MONTH, action: 'add', reason: 'joined earlier, entered late' });
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(1);
    await tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: few, month: MONTH, action: 'clear' });
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).count).toBe(0);
    const log = await prisma.$queryRawUnsafe<{ action: string }[]>(`select action from chat.payroll_event where action in ('student_tiers_set','student_count_adjusted') order by id`);
    expect(log.filter((r) => r.action === 'student_tiers_set')).toHaveLength(2);
    expect(log.filter((r) => r.action === 'student_count_adjusted')).toHaveLength(2);
  });

  it('a tier setting with an invalid shape is refused (first tier not at 0; limits not increasing; a price of 0)', async () => {
    for (const body of [
      { tiers: [{ from: 5, rateMinor: 8000 }] },
      { tiers: [{ from: 0, rateMinor: 8000 }, { from: 30, rateMinor: 9000 }, { from: 20, rateMinor: 10000 }] },
      { tiers: [{ from: 0, rateMinor: 0 }] },
      { minDays: 0 }, { minDays: 32 },
    ]) expect(await codeOf(tiers.setSettings(ownerId, body))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('6. approved and paid slips never change; December 2026 on the production default is not tiered', () => {
  it('after approval AND payment: tiers, the 15 days, a mark, the scope and a count change leave the slip exactly as it was', async () => {
    const ids = await many(s.teacherId, 26, 'k'); // 26 -> 90
    await lessonAt(s.teacherId, ids[0], '2026-12-11T10:00:00+02:00');
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    const approved = await slipOf(ownerId, s.teacherId);
    expect(approved.netMinor).toBe(9000);
    const edits = async () => {
      await tiers.setSettings(ownerId, { minDays: 5, tiers: [{ from: 0, rateMinor: 5000 }] });
      await marks.set(ownerId, { learnerId: ids[1], isArab: false });
      await scope(s.teacherId, 'non_arab');
      expect(await codeOf(tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: ids[2], month: MONTH, action: 'remove', reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    };
    await edits();
    expect((await slipOf(ownerId, s.teacherId)).lines).toEqual(approved.lines);
    expect((await slipOf(ownerId, s.teacherId)).netMinor).toBe(9000);
    await engine.markPaid(ownerId, 'teacher', s.teacherId, { month: MONTH });
    await edits();
    const paid = await slipOf(ownerId, s.teacherId);
    expect(paid.status).toBe('paid');
    expect(paid.lines).toEqual(approved.lines);
    expect(paid.netMinor).toBe(9000);
    const c = await tiers.count(ownerId, s.teacherId, MONTH);
    expect(c.frozen).toBe(true);
  });

  it('December 2026 with the production default config is paid at the own rate, no tier line, adjustments refused', async () => {
    await prisma.$executeRawUnsafe(`update chat.config set value = jsonb_set(value, '{start_month}', '"2027-01-01"') where key = 'payroll.student_tiers'`);
    const ids = await many(s.teacherId, 30, 'k');
    await lessonAt(s.teacherId, ids[0], '2026-12-11T10:00:00+02:00');
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')).toHaveLength(0);
    expect(slip.netMinor).toBe(7000);
    expect(await codeOf(tiers.adjust(ownerId, { teacherId: s.teacherId, learnerId: ids[1], month: MONTH, action: 'remove', reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).applies).toBe(false);
    expect((await tiers.settings(ownerId)).startMonth.slice(0, 10)).toBe('2027-01-01');
  });
});

describe('7. teachers who are not hourly stay as they were', () => {
  it('a monthly-salary (shift) teacher with 40 Arab Quran students: the salary, no tier line', async () => {
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, monthly_amount, reason, created_by) values (chat.default_organization_id(), $1::uuid, '2026-06-01', 'shift', 'EGP', 5000.00, 'terms', $2::uuid)`, s.teacherId, ownerId);
    const ids = await many(s.teacherId, 40, 'k');
    await lessonAt(s.teacherId, ids[0], '2026-12-11T10:00:00+02:00');
    const slip = await slipOf(ownerId, s.teacherId);
    expect(line(slip, 'tier_hours')).toHaveLength(0);
    expect(line(slip, 'hours')).toHaveLength(0);
    expect(line(slip, 'base')[0].amountMinor).toBe(500000);
    expect(slip.netMinor).toBe(500000);
    expect((await tiers.count(ownerId, s.teacherId, MONTH)).rateMinor).not.toBeNull(); // the count screen speaks; pay ignores it
  });
});
