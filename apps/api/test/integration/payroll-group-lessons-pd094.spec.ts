/**
 * PD-94 group lessons: teacher pay and the group teacher-rate endpoint, on the real schema. Synthetic people, a fixed past month.
 *
 *   A. an hourly teacher's group hours: ONE payment per group lesson (6 students), at the group's rate in force that day, only with a report
 *   B. no name-request / KPI +10 on group hours, none counted in the private hours line
 *   C. a group trial is paid at the group rate if it was subscribed, not otherwise; a private trial is still paid at the private rate
 *   D. a fixed salary is unchanged; a group without a rate is warned, not paid
 *   E. the file summary (teacher-file) agrees with the payslip
 *   F. the rate endpoint: Teachers manager and super admin only; Operations and Sales are refused
 */
import { randomUUID } from 'node:crypto';
import { CommError } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { TeacherFileService } from '../../src/teacher-file/teacher-file.service';
import { TeacherPayrollService } from '../../src/teacher-file/teacher-payroll.service';
import { LessonGroupRateService } from '../../src/teacher-file/lesson-group-rate.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const files = new TeacherFileService(prisma, g.authz, g.conversations, g.audit);
const rates = new LessonGroupRateService(prisma, files, g.audit);
const filePayroll = new TeacherPayrollService(prisma, files, g.audit);

const MONTH = '2026-11';
const HOUR = 3_600_000;

let s: Scenario;
let ownerId: string;
let teachersMgr: string;
let salesMgr: string;
let opsMgr: string;
let groupId: string;
let groupTrialProspect: string;
let privateProspect: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? `${e.code}:${e.status}` : `other:${(e as Error).message}`; }
};
const line = (slip: { lines: { key: string; amountMinor: number; detail: Record<string, unknown> }[] }, key: string) => slip.lines.filter((l) => l.key === key);
const slipOf = async (who: string) => (await engine.slip(who, 'teacher', s.teacherId, MONTH)).slip;

async function terms(type: 'hourly' | 'shift', amount: string) {
  const col = type === 'hourly' ? 'hourly_rate' : 'monthly_amount';
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, ${col}, reason, created_by)
     values (chat.default_organization_id(), $1::uuid, '2026-01-01', $2, 'EGP', $3::numeric, 'terms', $4::uuid)`, s.teacherId, type, amount, ownerId);
}
async function groupRate(rate: string, from: string, currency = 'EGP') {
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson_group_pay (organization_id, group_id, hourly_rate, currency, effective_from, created_by) values (chat.default_organization_id(), $1::uuid, $2::numeric, $3, $4::date, $5::uuid)`,
    groupId, rate, currency, from, ownerId);
}
/** Closes a lesson as held; its report (or a trial's outcome) goes in the same transaction, as the database requires. */
async function held(id: string, start: Date, report: boolean, trial?: 'subscribed' | 'not_subscribed') {
  const steps = [prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, s.teacherId, new Date(start.getTime() + HOUR).toISOString(), id)];
  if (trial === 'subscribed') steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, recorded_by) select id, organization_id, 'subscribed', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, id));
  else if (trial) steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, reason_code, recorded_by) select id, organization_id, 'not_subscribed', 'price', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, id));
  else if (report) steps.push(prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, id));
  await prisma.$transaction(steps);
}
/** A held group lesson (one row, no learner), with its one report unless `report: false`. */
async function groupLesson(startsAt: string, opts: { minutes?: number; report?: boolean; apology?: boolean } = {}) {
  const start = new Date(startsAt);
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by, group_id)
     values ($1::uuid, chat.default_organization_id(), null, $2::uuid, 'regular', $3::timestamptz, $4::timestamptz, 'staff', $5::uuid, $6::uuid)`,
    id, s.teacherId, start.toISOString(), new Date(start.getTime() + (opts.minutes ?? 60) * 60_000).toISOString(), ownerId, groupId);
  if (opts.apology) {
    // The database refuses a held group lesson with no report, so an unpaid one is a teacher no-show: it never counts.
    await prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'teacher_no_show', outcome_by_kind = 'staff', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, ownerId, new Date(start.getTime() + HOUR).toISOString(), id);
  } else await held(id, start, opts.report !== false);
  return id;
}
async function privateLesson(learnerId: string, startsAt: string, minutes = 60) {
  const start = new Date(startsAt);
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson (id, organization_id, learner_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid, 'regular', $4::timestamptz, $5::timestamptz, 'staff', $6::uuid)`,
    id, learnerId, s.teacherId, start.toISOString(), new Date(start.getTime() + minutes * 60_000).toISOString(), ownerId);
  await held(id, start, true);
}
async function trialLesson(prospect: string, startsAt: string, result: 'subscribed' | 'not_subscribed', minutes = 30) {
  const start = new Date(startsAt);
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.lesson (id, organization_id, learner_id, prospect_id, teacher_id, kind, starts_at, ends_at, created_by_kind, created_by)
     values ($1::uuid, chat.default_organization_id(), null, $2::uuid, $3::uuid, 'trial', $4::timestamptz, $5::timestamptz, 'staff', $6::uuid)`,
    id, prospect, s.teacherId, start.toISOString(), new Date(start.getTime() + minutes * 60_000).toISOString(), ownerId);
  await held(id, start, false, result);
}

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  for (const t of ['lesson_substitute', 'lesson_attendance', 'lesson_group_credit', 'lesson_group_pay']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await prisma.$executeRawUnsafe(`update chat.trial_prospect set lesson_group_id = null`);
  await truncate(prisma);
  for (const t of ['lesson_group_member', 'lesson_group_slot', 'lesson_group']) await prisma.$executeRawUnsafe(`delete from chat.${t}`);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_group_pay');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_group');
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_group');
  opsMgr = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'ops_group', 'admin', true)`, opsMgr);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position) select $1::uuid, organization_id, id, 'supervisor' from chat.department where kind = 'operations'`, opsMgr);
  await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff: [ownerId, teachersMgr] }));
  await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  groupId = (await prisma.$queryRawUnsafe<{ id: string }[]>(
    `insert into chat.lesson_group (kind, name, subject, teacher_id, supervisor_id, price_minor, created_by) values ('monthly', 'فقه', 'fiqh', $1::uuid, $2::uuid, 50000, $2::uuid) returning id::text`, s.teacherId, ownerId))[0].id;
  const prospect = async (grp: string | null) => (await prisma.$queryRawUnsafe<{ id: string }[]>(
    `insert into chat.trial_prospect (organization_id, display_name, created_by, lesson_group_id) values (chat.default_organization_id(), 'prospect_group', $1::uuid, $2::uuid) returning id::text`, ownerId, grp))[0].id;
  groupTrialProspect = await prospect(groupId);
  privateProspect = await prospect(null);
});

describe('A. group hours of an hourly teacher', () => {
  it('pays ONE lesson once at the group rate (not per student), only with a report, at the rate in force that day', async () => {
    await terms('hourly', '100.00');
    await groupRate('40.00', '2026-01-01');
    await groupRate('60.00', '2026-11-15'); // a new rate from the 15th
    // six students (members): the lesson is still one payment
    for (let i = 0; i < 6; i++) {
      const fam = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.family (display_name, owner_id) values ('f' || $1, $2::uuid) returning id::text`, String(i), ownerId))[0].id;
      const l = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.learner (family_id, name) values ($1::uuid, 'st' || $2) returning id::text`, fam, String(i)))[0].id;
      await prisma.$executeRawUnsafe(`insert into chat.lesson_group_member (group_id, learner_id, price_minor, joined_on, added_by) values ($1::uuid, $2::uuid, 50000, '2026-10-01', $3::uuid)`, groupId, l, ownerId);
    }
    await groupLesson('2026-11-10T10:00:00Z'); // 60 min at 40.00
    await groupLesson('2026-11-20T10:00:00Z', { minutes: 90 }); // 90 min at 60.00
    await groupLesson('2026-11-21T10:00:00Z', { apology: true }); // teacher no-show: not counted, not paid
    const slip = await slipOf(teachersMgr);
    expect(line(slip, 'group_hours')).toHaveLength(1);
    expect(line(slip, 'group_hours')[0].amountMinor).toBe(4000 + 9000);
    expect(line(slip, 'group_hours')[0].detail).toMatchObject({ lessons: 2, minutes: 150, hourlyMinor: null, rates: 2 });
    expect(line(slip, 'hours')[0].amountMinor).toBe(0);
    expect(slip.netMinor).toBe(13000);
  });

  it('gets no name-request bonus and no KPI +10; the private hours line is unchanged', async () => {
    await terms('hourly', '100.00');
    await groupRate('60.00', '2026-01-01');
    await privateLesson(s.learnerId, '2026-11-09T10:00:00Z');
    await groupLesson('2026-11-10T10:00:00Z');
    await groupLesson('2026-11-11T10:00:00Z');
    await engine.setKpi(teachersMgr, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(teachersMgr);
    expect(line(slip, 'hours')[0]).toMatchObject({ amountMinor: 10000, detail: { minutes: 60, lessons: 1 } });
    expect(line(slip, 'group_hours')[0]).toMatchObject({ amountMinor: 12000, detail: { hourlyMinor: 6000, minutes: 120, lessons: 2 } });
    expect(line(slip, 'kpi')[0]).toMatchObject({ amountMinor: 1000, detail: { minutes: 60 } }); // the one private hour only
    expect(line(slip, 'name_request')).toHaveLength(0);
    expect(slip.netMinor).toBe(10000 + 12000 + 1000);
  });

  it('a group with no rate yet is warned and not paid; a fixed salary adds nothing for group lessons', async () => {
    await terms('hourly', '100.00');
    await groupLesson('2026-11-10T10:00:00Z');
    const unrated = await slipOf(teachersMgr);
    expect(line(unrated, 'group_hours')).toHaveLength(0);
    expect(unrated.warnings).toContainEqual({ code: 'rate_not_set', count: 1 });
    await prisma.$executeRawUnsafe(`truncate chat.teacher_pay_terms`);
    await terms('shift', '5000.00');
    await groupRate('60.00', '2026-01-01');
    const fixed = await slipOf(teachersMgr);
    expect(line(fixed, 'group_hours')).toHaveLength(0);
    expect(fixed.netMinor).toBe(500000);
  });
});

describe('C. a group trial', () => {
  it('is paid at the group rate when subscribed, not when nobody subscribed; a private trial keeps the private rate', async () => {
    await terms('hourly', '100.00');
    await groupRate('60.00', '2026-01-01');
    await trialLesson(groupTrialProspect, '2026-11-10T10:00:00Z', 'subscribed'); // 30 min at 60.00 = 30.00
    await trialLesson(groupTrialProspect, '2026-11-11T10:00:00Z', 'not_subscribed');
    await trialLesson(privateProspect, '2026-11-12T10:00:00Z', 'subscribed'); // 30 min at 100.00 = 50.00
    const slip = await slipOf(teachersMgr);
    expect(line(slip, 'group_hours')[0]).toMatchObject({ amountMinor: 3000, detail: { lessons: 1, trialLessons: 1, minutes: 30, hourlyMinor: 6000 } });
    expect(line(slip, 'hours')[0]).toMatchObject({ amountMinor: 5000, detail: { lessons: 1, trialLessons: 1 } });
  });
});

describe('E. the file summary agrees with the payslip', () => {
  it('shows the same group minutes and amount, and keeps them out of the private paid minutes', async () => {
    await terms('hourly', '100.00');
    await groupRate('60.00', '2026-01-01');
    await privateLesson(s.learnerId, '2026-11-09T10:00:00Z');
    await groupLesson('2026-11-10T10:00:00Z');
    await groupLesson('2026-11-11T10:00:00Z', { apology: true });
    await trialLesson(groupTrialProspect, '2026-11-12T10:00:00Z', 'subscribed');
    const fin = await filePayroll.finance(ownerId, s.teacherId, MONTH);
    const row = fin.summary.find((m) => m.month === MONTH)!;
    expect(row).toMatchObject({ paidMinutes: 60, groupLessons: 2, groupMinutes: 90, groupAmount: '90.00', base: '100.00', net: '190.00' });
    const slip = await slipOf(ownerId);
    expect(line(slip, 'group_hours')[0].amountMinor).toBe(9000);
    expect(slip.netMinor).toBe(19000);
  });
});

describe('F. the group teacher-rate endpoint', () => {
  it('Teachers manager and super admin read and set it; every other role is refused and never sees the rate', async () => {
    for (const who of [teachersMgr, ownerId]) {
      const set = await rates.set(who, groupId, { hourlyRate: '75.50', currency: 'EGP', effectiveFrom: '2026-11-01' });
      expect(set.history[0]).toMatchObject({ hourlyRate: '75.50', currency: 'EGP', effectiveFrom: '2026-11-01' });
      expect((await rates.read(who, groupId)).groupId).toBe(groupId);
    }
    for (const [name, who] of [['sales', salesMgr], ['operations', opsMgr]] as const) {
      expect([name, await codeOf(rates.read(who, groupId))]).toEqual([name, expect.stringMatching(/DENIED:403$/)]);
      expect([name, await codeOf(rates.set(who, groupId, { hourlyRate: '10', currency: 'EGP', effectiveFrom: '2026-11-01' }))]).toEqual([name, expect.stringMatching(/DENIED:403$/)]);
    }
    const rows = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.lesson_group_pay where group_id = $1::uuid`, groupId);
    expect(rows[0].n).toBe(2); // only the two permitted writes
  });
  it('refuses a bad rate, currency or date, and an unknown group', async () => {
    expect(await codeOf(rates.set(ownerId, groupId, { hourlyRate: '-5', currency: 'EGP', effectiveFrom: '2026-11-01' }))).toMatch(/400$/);
    expect(await codeOf(rates.set(ownerId, groupId, { hourlyRate: '5', currency: 'egypt', effectiveFrom: '2026-11-01' }))).toMatch(/400$/);
    expect(await codeOf(rates.set(ownerId, groupId, { hourlyRate: '5', currency: 'EGP', effectiveFrom: '2026-13-01' }))).toMatch(/400$/);
    expect(await codeOf(rates.read(ownerId, randomUUID()))).toMatch(/404$/);
  });
});
