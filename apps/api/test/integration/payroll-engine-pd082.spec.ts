/**
 * PD-82 payroll engine (phase 6), on the real schema. Synthetic people only; a fixed past month (2026-11) so no assertion
 * depends on the day the suite runs.
 *
 *   A. the flag and who sees which department
 *   B. an hourly teacher: paid only for lessons with a written report; a subscribed trial counts; KPI +10 EGP/hour; name request +10 EGP/lesson, never stacked
 *   C. a fixed salary (staff and a shift teacher): KPI USD 20 / 10 by full/part-time, converted at the month's rate
 *   D. deductions arrive by themselves: a decided deduction priced by the default amount is a payslip line
 *   E. advances: installment = min(installment, remaining), recorded at approval, remaining kept; un-approve gives it back
 *   F. draft -> approved -> paid; only the owner approves / un-approves (reason, history); never one's own pay; approved is frozen
 *   G. the month lock freezes everything; approved slips reach نتيجة الشهر per department
 *   H. the stats: the academy's trial total
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollAdvancesService } from '../../src/payroll-engine/payroll-advances.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MonthResultService } from '../../src/month-result/month-result.service';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const advances = new PayrollAdvancesService(prisma, g.audit, engine);
const result = new MonthResultService(prisma, g.identity, g.audit);

const MONTH = '2026-11';
const NEXT = '2026-12';
const HOUR = 3_600_000;

let s: Scenario;
let ownerId: string;
let teachersMgr: string;
let salesMgr: string;
let salesStaff: string;
let prospectId: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const rawError = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as Error).message; }
};
const setFlag = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff }));
const line = (slip: { lines: { key: string; amountMinor: number; detail: Record<string, unknown> }[] }, key: string) => slip.lines.filter((l) => l.key === key);

async function terms(teacherId: string, type: 'hourly' | 'shift', amount: string, month = '2026-01-01') {
  const col = type === 'hourly' ? 'hourly_rate' : 'monthly_amount';
  await prisma.$executeRawUnsafe(
    `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, ${col}, reason, created_by)
     values (chat.default_organization_id(), $1::uuid, $2::date, $3, 'EGP', $4::numeric, 'terms', $5::uuid)`, teacherId, month, type, amount, ownerId);
}
/** A lesson at a fixed instant, `minutes` long, closed as `held` (with its written report unless `report: false`; a trial with `trial: subscribed | not_subscribed`) or as a student no-show. */
async function lessonAt(teacherId: string, learnerId: string | null, startsAt: string, opts: { minutes?: number; report?: boolean; noShow?: boolean; trial?: 'subscribed' | 'not_subscribed' } = {}) {
  const start = new Date(startsAt);
  const trial = opts.trial !== undefined;
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: trial ? 'trial' : 'regular', teacherId, learnerId: trial ? null : learnerId, prospectId: trial ? prospectId : null,
      startsAt: start, endsAt: new Date(start.getTime() + (opts.minutes ?? 60) * 60_000),
      createdByKind: 'staff', createdBy: ownerId,
    },
  });
  const outcome = opts.noShow ? 'student_no_show' : 'held';
  const at = new Date(start.getTime() + HOUR).toISOString();
  const steps = [
    prisma.$executeRawUnsafe(`update chat.lesson set outcome = '${outcome}', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, teacherId, at, l.id),
  ];
  if (opts.trial === 'subscribed') {
    steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, recorded_by) select id, organization_id, 'subscribed', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, l.id));
  } else if (opts.trial === 'not_subscribed') {
    steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, reason_code, recorded_by) select id, organization_id, 'not_subscribed', 'price', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, l.id));
  } else if (!opts.noShow && opts.report !== false) {
    steps.push(prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, l.id));
  }
  await prisma.$transaction(steps);
  return l.id;
}
async function staffMember(kind: string, name: string): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'admin', true)`, id, name);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, organization_id, id, 'supervisor' from chat.department where kind = $2`, id, kind);
  return id;
}
const slipOf = async (who: string, kind: 'teacher' | 'staff', id: string, month = MONTH) => (await engine.slip(who, kind, id, month)).slip;

async function clean() {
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
  ownerId = await seedSuperAdmin(prisma, 'owner_engine');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_engine');
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_engine');
  salesStaff = await staffMember('sales', 'sales_staff_engine');
  await setFlag([ownerId, teachersMgr, salesMgr]);
  await prisma.$executeRawUnsafe(
    `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  prospectId = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.trial_prospect (organization_id, display_name, created_by) values (chat.default_organization_id(), 'prospect_engine', $1::uuid) returning id::text`, ownerId))[0].id;
});

describe('PD-85: the teachers list carries each teacher\'s type and subject', () => {
  it('hourly, part, full, and setup (no terms / fixed without working time); subject from the teacher file, null when unset', async () => {
    await terms(s.teacherId, 'hourly', '100.00');
    const only = async () => (await engine.list(ownerId, 'teaching', MONTH)).slips.find((x) => x.payee.id === s.teacherId)!.payee;
    expect(await only()).toMatchObject({ teacherType: 'hourly', subject: null });
    await prisma.$executeRawUnsafe(`truncate chat.teacher_pay_terms`);
    expect((await only()).teacherType).toBe('setup');
    await terms(s.teacherId, 'shift', '5000.00');
    expect((await only()).teacherType).toBe('setup');
    await engine.setPayee(ownerId, { kind: 'teacher', id: s.teacherId, timeKind: 'part' });
    expect((await only()).teacherType).toBe('part');
    await engine.setPayee(ownerId, { kind: 'teacher', id: s.teacherId, timeKind: 'full' });
    expect((await only()).teacherType).toBe('full');
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_file (teacher_id, organization_id, subject) select id, organization_id, 'math' from chat.teacher where id = $1::uuid
       on conflict (teacher_id) do update set subject = 'math'`, s.teacherId);
    expect((await only()).subject).toBe('math');
    await expect(prisma.$executeRawUnsafe(`update chat.teacher_file set subject = 'history' where teacher_id = $1::uuid`, s.teacherId)).rejects.toThrow();
  });
});

describe('A. the flag and who sees which department', () => {
  it('PD-86: the gate is a rule, not a list: a manager not named in the config is in; switched off ({"enabled": false}) it is off for everyone', async () => {
    await setFlag([ownerId]);
    expect((await engine.access(teachersMgr)).enabled).toBe(true);
    await prisma.$executeRawUnsafe(`update chat.config set value = '{"enabled": false, "staff": []}'::jsonb where key = 'feature.payroll_tabs'`);
    expect((await engine.access(teachersMgr)).enabled).toBe(false);
    expect((await engine.access(ownerId)).enabled).toBe(false);
    expect(await codeOf(engine.list(teachersMgr, 'teaching', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('the owner sees every department, a manager the departments of their kind only', async () => {
    expect((await engine.access(ownerId)).departments.map((d) => d.dept)).toEqual(['teaching', 'sales', 'operations', 'supervision', 'marketing']);
    expect((await engine.access(teachersMgr)).departments.map((d) => d.dept)).toEqual(['teaching', 'supervision']);
    expect((await engine.access(salesMgr)).departments.map((d) => d.dept)).toEqual(['sales']);
    expect(await codeOf(engine.list(salesMgr, 'teaching', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.list(teachersMgr, 'marketing', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('B. an hourly teacher', () => {
  it('is paid for the lessons with a written report; KPI and name request never stack on a lesson', async () => {
    await terms(s.teacherId, 'hourly', '100.00');
    await withAssignmentGate(prisma, `update chat.learner set teacher_id = '${s.teacherId}'::uuid where id = '${s.secondLearnerId}'::uuid`);
    await prisma.$executeRawUnsafe(`insert into chat.payroll_name_request (learner_id, teacher_id, set_by) values ($1::uuid, $2::uuid, $3::uuid)`, s.secondLearnerId, s.teacherId, ownerId);
    await lessonAt(s.teacherId, s.learnerId, '2026-11-10T10:00:00Z'); // 60 min, report
    await lessonAt(s.teacherId, s.secondLearnerId, '2026-11-11T10:00:00Z'); // 60 min, report, the student asked for this teacher
    await lessonAt(s.teacherId, s.learnerId, '2026-11-12T10:00:00Z', { minutes: 30, noShow: true }); // counts for the package but no report: not paid
    await lessonAt(s.teacherId, s.learnerId, '2026-10-30T10:00:00Z'); // another month
    expect((await slipOf(teachersMgr, 'teacher', s.teacherId)).netMinor).toBe(21000); // 200 for 2 hours + 10 for the requested lesson

    await engine.setKpi(teachersMgr, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(teachersMgr, 'teacher', s.teacherId);
    expect(line(slip, 'hours')[0]).toMatchObject({ amountMinor: 20000, detail: { hourlyMinor: 10000, minutes: 120, lessons: 2 } });
    expect(line(slip, 'name_request')[0]).toMatchObject({ amountMinor: 1000, detail: { lessons: 1 } });
    expect(line(slip, 'kpi')[0]).toMatchObject({ amountMinor: 1000, detail: { minutes: 60 } }); // only the lesson without a name request
    expect(slip.netMinor).toBe(22000); // 200 + 10 name request + 10 KPI (one hour)
    expect(slip.warnings).toContainEqual({ code: 'lessons_without_report', count: 1 });
  });

  it('a trial counts as a paid lesson only when the student subscribed', async () => {
    await terms(s.teacherId, 'hourly', '100.00');
    await lessonAt(s.teacherId, null, '2026-11-10T10:00:00Z', { trial: 'subscribed', minutes: 30 });
    await lessonAt(s.teacherId, null, '2026-11-11T10:00:00Z', { trial: 'not_subscribed', minutes: 30 });
    const slip = await slipOf(ownerId, 'teacher', s.teacherId);
    expect(line(slip, 'hours')[0]).toMatchObject({ amountMinor: 5000, detail: { minutes: 30, lessons: 1, trialLessons: 1 } });
  });
});

describe('C. a fixed salary', () => {
  it('a shift teacher: the salary whatever the lessons; the KPI is USD 20 (full-time) at the month rate', async () => {
    await terms(s.teacherId, 'shift', '5000.00');
    await lessonAt(s.teacherId, s.learnerId, '2026-11-10T10:00:00Z');
    await engine.setPayee(teachersMgr, { kind: 'teacher', id: s.teacherId, timeKind: 'full' });
    await engine.setKpi(teachersMgr, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    const slip = await slipOf(teachersMgr, 'teacher', s.teacherId);
    expect(line(slip, 'base')[0].amountMinor).toBe(500000);
    expect(line(slip, 'kpi')[0].amountMinor).toBe(100000); // 20 USD x 50
    expect(slip.netMinor).toBe(600000);
    await engine.setPayee(teachersMgr, { kind: 'teacher', id: s.teacherId, timeKind: 'part' });
    expect(line(await slipOf(teachersMgr, 'teacher', s.teacherId), 'kpi')[0].amountMinor).toBe(50000);
  });

  it('a staff member: set up by the manager of the department, KPI blocked until full/part-time is set', async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    await engine.setKpi(salesMgr, 'staff', salesStaff, { month: MONTH, kpiHit: true });
    const blocked = await slipOf(salesMgr, 'staff', salesStaff);
    expect(blocked.blockers).toContain('time_kind_missing');
    expect(blocked.canApprove).toBe(false);
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', timeKind: 'part' });
    const ok = await slipOf(salesMgr, 'staff', salesStaff);
    expect(ok.blockers).toEqual([]);
    expect(ok.netMinor).toBe(800000 + 50000);
  });

  it('a manager cannot set up another department, themselves, or a manager', async () => {
    expect(await codeOf(engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'operations', base: '1000' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setPayee(salesMgr, { kind: 'staff', id: salesMgr, dept: 'sales', base: '1000' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.setPayee(salesMgr, { kind: 'teacher', id: s.teacherId }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('D. deductions arrive by themselves', () => {
  it('a decided first deduction priced by the default amount is a payslip line; an unpriced one is a warning', async () => {
    await terms(s.teacherId, 'shift', '5000.00');
    await prisma.$executeRawUnsafe(`insert into chat.teacher_pay_default (organization_id, kind, currency, amount, created_by) values (chat.default_organization_id(), 'deduction_1', 'EGP', 75.00, $1::uuid)`, ownerId);
    const decide = async (day: string) => {
      const [v] = await prisma.$queryRawUnsafe<{ id: string }[]>(
        `insert into chat.teacher_violation (organization_id, teacher_id, kind, occurred_at, recorded_by, note)
         values (chat.default_organization_id(), $1::uuid, 'absence', $2::timestamptz, $3::uuid, 'absent') returning id::text`, s.teacherId, `2026-11-${day}T09:00:00Z`, ownerId);
      await prisma.$executeRawUnsafe(
        `update chat.teacher_violation set decision = 'deduction_1', suggested_step = 1, decided_by = $2::uuid, decided_at = now() where id = $1::uuid`, v.id, ownerId);
    };
    await decide('09');
    const slip = await slipOf(teachersMgr, 'teacher', s.teacherId);
    expect(line(slip, 'deduction')).toHaveLength(1);
    expect(line(slip, 'deduction')[0]).toMatchObject({ amountMinor: 7500, detail: { source: 'discipline', decision: 'deduction_1', violationKind: 'absence' } });
    expect(slip.netMinor).toBe(500000 - 7500);
    // Without a default amount a decided deduction cannot be priced: the payslip says so.
    await prisma.$executeRawUnsafe(`insert into chat.teacher_pay_default (organization_id, kind, currency, amount, created_by) values (chat.default_organization_id(), 'deduction_1', 'EGP', 0, $1::uuid)`, ownerId);
    await decide('10');
    expect((await slipOf(teachersMgr, 'teacher', s.teacherId)).warnings).toContainEqual({ code: 'unpriced_deductions', count: 1 });
  });

  it('manual bonuses and deductions with a reason are lines; removing one before approval works', async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    await engine.addLine(salesMgr, 'staff', salesStaff, { month: MONTH, kind: 'bonus', amount: '300', reason: 'extra' });
    const r = await engine.addLine(salesMgr, 'staff', salesStaff, { month: MONTH, kind: 'deduction', amount: '50.50', reason: 'loan' });
    expect(r.slip.netMinor).toBe(800000 + 30000 - 5050);
    const id = String(line(r.slip, 'deduction')[0].detail.id);
    expect((await engine.removeLine(salesMgr, id)).slip.netMinor).toBe(830000);
  });
});

describe('E. advances', () => {
  it('installment = min(installment, remaining), recorded at approval; remaining is kept; un-approve gives it back', async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '2500', installment: '1000', startMonth: MONTH });
    const view = async () => (await advances.list(salesMgr, 'staff', salesStaff)).advances[0];
    expect(await view()).toMatchObject({ amountMinor: 250000, takenMinor: 0, remainingMinor: 250000 });

    const nov = await slipOf(salesMgr, 'staff', salesStaff, MONTH);
    expect(line(nov, 'advance')[0]).toMatchObject({ amountMinor: 100000, detail: { advanceMinor: 250000, takenMinor: 100000, remainingMinor: 150000 } });
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect(await view()).toMatchObject({ takenMinor: 100000, remainingMinor: 150000, canDelete: false });
    // December: 1000 again; January's would be the last 500 (shown only when its turn comes)
    await engine.approve(ownerId, 'staff', salesStaff, { month: NEXT });
    expect(await view()).toMatchObject({ takenMinor: 200000, remainingMinor: 50000 });
    const jan = await slipOf(salesMgr, 'staff', salesStaff, '2027-01');
    expect(line(jan, 'advance')[0]).toMatchObject({ amountMinor: 50000, detail: { remainingMinor: 0 } });
    // taking the December approval back returns that installment
    await engine.unapprove(ownerId, 'staff', salesStaff, { month: NEXT, reason: 'wrong KPI' });
    expect(await view()).toMatchObject({ takenMinor: 100000, remainingMinor: 150000 });
  });

  it('an advance before its first month takes nothing; one with installments taken is never deleted; an unused one can be removed', async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '1000', installment: '500', startMonth: NEXT });
    expect(line(await slipOf(salesMgr, 'staff', salesStaff, MONTH), 'advance')).toHaveLength(0);
    const used = (await advances.list(salesMgr, 'staff', salesStaff)).advances[0];
    expect((await advances.remove(salesMgr, used.id)).advances).toHaveLength(0);
    await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '1000', installment: '500', startMonth: MONTH });
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    const a = (await advances.list(salesMgr, 'staff', salesStaff)).advances[0];
    expect(await codeOf(advances.remove(salesMgr, a.id))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.payroll_advance where id = '${a.id}'::uuid`))).toMatch(/never deleted/);
  });

  it('every advance is stored in EGP, a teacher\'s too (no pay terms needed); the owner alone changes the installment', async () => {
    await terms(s.teacherId, 'shift', '5000.00');
    const r = await advances.add(teachersMgr, { kind: 'teacher', id: s.teacherId, amount: '100', installment: '50', startMonth: MONTH });
    expect(r).toMatchObject({ currency: 'EGP', remainingMinor: 10000, canSetInstallment: false });
    const id = r.advances[0].id;
    expect(await codeOf(advances.setInstallment(teachersMgr, id, { installment: '60' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const changed = await advances.setInstallment(ownerId, id, { installment: '60' });
    expect(changed.advances[0]).toMatchObject({ installmentMinor: 6000, amountMinor: 10000 });
    expect(await codeOf(advances.setInstallment(ownerId, id, { installment: '150' }))).toBe(CommErrorCode.FINANCE_INVALID);
    // nothing but the installment can change in the database
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.payroll_advance set amount_minor = 1 where id = '${id}'::uuid`))).toMatch(/never edited/);
  });

  it('an advance typed in USD is stored in EGP at the day\'s rate and keeps what was typed; an unknown currency is refused', async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    const r = await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '100', currency: 'USD', installment: '1000', startMonth: MONTH });
    expect(r.advances[0]).toMatchObject({ currency: 'EGP', amountMinor: 500000, installmentMinor: 100000, original: { currency: 'USD', minor: 10000, egpPerUsd: 50 } });
    const aed = await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '100', currency: 'AED', installment: '50', startMonth: NEXT });
    expect(aed.advances.find((a) => a.original?.currency === 'AED')).toMatchObject({ currency: 'EGP', original: { minor: 10000 } });
    expect(await codeOf(advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '100', currency: 'SAR', installment: '50' }))).toBe(CommErrorCode.FINANCE_INVALID);
    // the payslip takes the EGP installment and approval records it in EGP
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect((await advances.list(salesMgr, 'staff', salesStaff)).advances.find((a) => a.original?.currency === 'USD')).toMatchObject({ takenMinor: 100000, remainingMinor: 400000 });
  });

  it('a person with no salary record yet still has the tab: needsSalary, nothing to add; only the owner and their department manager see it', async () => {
    const view = await advances.list(salesMgr, 'staff', salesStaff);
    expect(view).toMatchObject({ needsSalary: true, canInput: false, advances: [] });
    expect((await advances.list(ownerId, 'staff', salesStaff)).needsSalary).toBe(true);
    expect(await codeOf(advances.list(teachersMgr, 'staff', salesStaff))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '100', installment: '50' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });

  it('a manager never records an advance for themself', async () => {
    expect(await codeOf(advances.add(salesMgr, { kind: 'staff', id: salesMgr, amount: '100', installment: '50' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('F. draft -> approved -> paid', () => {
  beforeEach(async () => {
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
  });
  it('only the owner approves; the slip is then frozen with its USD amount; inputs and the base no longer change it', async () => {
    expect(await codeOf(engine.approve(salesMgr, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const a = (await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH })).slip;
    expect(a).toMatchObject({ status: 'approved', netMinor: 800000, usd: { rateUnitsPerUsd: 50, netUsdMinor: 16000 }, canUnapprove: true, canInput: false });
    expect(await codeOf(engine.approve(ownerId, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.addLine(salesMgr, 'staff', salesStaff, { month: MONTH, kind: 'bonus', amount: '10', reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.setKpi(salesMgr, 'staff', salesStaff, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '9999.00' });
    expect((await slipOf(salesMgr, 'staff', salesStaff)).netMinor).toBe(800000);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.payroll_slip set net_minor = 1`))).toMatch(/read-only/);
  });
  it('paid: owner only, after approval; a paid slip is never un-approved', async () => {
    expect(await codeOf(engine.markPaid(ownerId, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect(await codeOf(engine.markPaid(salesMgr, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect((await engine.markPaid(ownerId, 'staff', salesStaff, { month: MONTH })).slip).toMatchObject({ status: 'paid', canUnapprove: false });
    expect(await codeOf(engine.unapprove(ownerId, 'staff', salesStaff, { month: MONTH, reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
  it('PD-73: a staff member deleted completely: the approved slip stays under their name, the owner still reads and pays it; nobody else sees it', async () => {
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    const [{ id: account }] = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `insert into chat.account (organization_id, subject, kind, status, is_active) values (chat.default_organization_id(), 'former.sales@pd73.test', 'staff', 'active', true) returning id::text`);
    await prisma.$executeRawUnsafe(`update chat.staff set account_id = $1::uuid where id = $2::uuid`, account, salesStaff);
    const [{ r }] = await prisma.$queryRawUnsafe<{ r: { deleted: boolean } }[]>(`select chat.account_purge($1::uuid, $2::uuid, 'test account') as r`, account, ownerId);
    expect(r.deleted).toBe(true);
    const row = (await prisma.$queryRawUnsafe<{ id: string; person_name: string; staff_id: string | null }[]>(`select id::text, person_name, staff_id::text from chat.payroll_payee where purged_at is not null`))[0]!;
    expect(row).toMatchObject({ person_name: 'sales_staff_engine', staff_id: null });
    const listed = (await engine.list(ownerId, 'sales', MONTH)).slips.find((x) => x.payee.kind === 'former')!;
    expect(listed).toMatchObject({ status: 'approved', netMinor: 800000, payee: { id: row.id, name: 'sales_staff_engine', dept: 'sales' } });
    // Not in the month it has no slip; not for a manager; never changed, only paid.
    expect((await engine.list(ownerId, 'sales', NEXT)).slips.some((x) => x.payee.kind === 'former')).toBe(false);
    expect((await engine.list(salesMgr, 'sales', MONTH)).slips.some((x) => x.payee.kind === 'former')).toBe(false);
    expect(await codeOf(engine.slip(salesMgr, 'former', row.id, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.unapprove(ownerId, 'former', row.id, { month: MONTH, reason: 'x' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await engine.markPaid(ownerId, 'former', row.id, { month: MONTH })).slip).toMatchObject({ status: 'paid' });
  });
  it('un-approve: the owner only, a reason is required, the history is kept, and the slip is a draft again', async () => {
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    expect(await codeOf(engine.unapprove(salesMgr, 'staff', salesStaff, { month: MONTH, reason: 'x' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.unapprove(ownerId, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_INVALID);
    const back = (await engine.unapprove(ownerId, 'staff', salesStaff, { month: MONTH, reason: 'a bonus was missed' })).slip;
    expect(back.status).toBe('draft');
    expect(back.unapprovals).toEqual([expect.objectContaining({ reason: 'a bonus was missed', byName: 'owner_engine' })]);
    await engine.addLine(salesMgr, 'staff', salesStaff, { month: MONTH, kind: 'bonus', amount: '100', reason: 'missed' });
    expect((await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH })).slip.netMinor).toBe(810000);
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.payroll_slip_history`))).toMatch(/never changed or deleted/);
  });
  it('nobody approves their own pay', async () => {
    await prisma.$executeRawUnsafe(`insert into chat.payroll_payee (staff_id, dept, currency, base_minor, updated_by) values ($1::uuid, 'marketing', 'EGP', 10000, $1::uuid)`, ownerId);
    expect(await codeOf(engine.approve(ownerId, 'staff', ownerId, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
  });
  it('a missing base blocks approval; a person with a PD-75 salary entry cannot also get a slip', async () => {
    const other = await staffMember('sales', 'sales_staff_two');
    expect(await codeOf(engine.setPayee(salesMgr, { kind: 'staff', id: other, dept: 'sales' }))).toBe(CommErrorCode.FINANCE_INVALID);
    await tabs.create(ownerId, 'sales', { month: MONTH, staffId: other, amount: '5000.00' });
    await engine.setPayee(salesMgr, { kind: 'staff', id: other, dept: 'sales', base: '5000.00' });
    expect(await codeOf(engine.approve(ownerId, 'staff', other, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.create(ownerId, 'sales', { month: MONTH, staffId: salesStaff, amount: '5000.00' }))).toBe('ok');
  });
});

describe('G. the month lock and the month result', () => {
  it('approved and paid slips are in نتيجة الشهر per department; drafts are not; a locked month freezes it all', async () => {
    await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = '2026-11-01'`);
    await prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.month_result'`, JSON.stringify({ staff: [ownerId] }));
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    await terms(s.teacherId, 'shift', '5000.00');
    const dept = async (key: string) => (await result.result(ownerId, MONTH)).departments.find((d) => d.key === key)!;
    expect((await dept('sales')).salariesUsd ?? 0).toBe(0);
    await engine.approve(ownerId, 'staff', salesStaff, { month: MONTH });
    await engine.approve(ownerId, 'teacher', s.teacherId, { month: MONTH });
    expect((await dept('sales')).salariesUsd).toBe(16000);
    expect((await dept('teaching')).salariesUsd).toBe(10000);
    await prisma.$executeRawUnsafe(`insert into chat.fin_period_lock (organization_id, month, locked_by) values (chat.default_organization_id(), '2026-11-01', $1::uuid)`, ownerId);
    expect(await codeOf(engine.unapprove(ownerId, 'staff', salesStaff, { month: MONTH, reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.markPaid(ownerId, 'staff', salesStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.payroll_slip set status = 'paid', paid_by = '${ownerId}'::uuid, paid_at = now()`))).toMatch(/locked/);
    await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '8000.00' });
    expect(await codeOf(engine.setKpi(salesMgr, 'staff', salesStaff, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('settings', () => {
  it('the owner changes the rates; a manager cannot; the new rate applies to the next slip', async () => {
    expect((await engine.settings(teachersMgr)).rates).toEqual({ kpiFullUsdMinor: 2000, kpiPartUsdMinor: 1000, hourlyKpiEgpMinor: 1000, nameRequestEgpMinor: 1000, salesCommissionUsdMinor: null, renewal3mUsdMinor: null, renewal6mUsdMinor: null, crossSellUsdMinor: null });
    expect(await codeOf(engine.setSettings(teachersMgr, { kpiFullUsdMinor: 3000 }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await engine.setSettings(ownerId, { kpiFullUsdMinor: 3000 });
    await terms(s.teacherId, 'shift', '5000.00');
    await engine.setPayee(teachersMgr, { kind: 'teacher', id: s.teacherId, timeKind: 'full' });
    await engine.setKpi(teachersMgr, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
    expect(line(await slipOf(teachersMgr, 'teacher', s.teacherId), 'kpi')[0].amountMinor).toBe(150000);
    await engine.setSettings(ownerId, { kpiFullUsdMinor: 2000 });
  });
});
