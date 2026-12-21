/**
 * PD-88 payroll summaries (owner only), on the real schema. Synthetic people; fixed past months (2026-10, 2026-11), never "today + N".
 *
 *   A. the owner reads exact totals: items with counts across people, an ad-hoc line grouped by name, a USD item at the FROZEN rate,
 *      a draft / approved / paid mix, an item present in one month only, a removed item still shown for the month that used it
 *   B. the comparison with an earlier month: difference and percent, a missing item reads 0, no division by zero
 *   C. the teachers: hours taught vs hours paid, a USD teacher converted to EGP
 *   D. everyone else gets 403 on every summary route: managers (own and other departments), Teachers Supervision members, a plain member, an outsider
 *   E. organization scoping: another organization's payroll is not in the owner's numbers
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollItemsService } from '../../src/payroll-engine/payroll-items.service';
import { PayrollAdvancesService } from '../../src/payroll-engine/payroll-advances.service';
import { PayrollSummaryService } from '../../src/payroll-engine/payroll-summary.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, withAssignmentGate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const items = new PayrollItemsService(prisma, g.audit, engine);
const advances = new PayrollAdvancesService(prisma, g.audit, engine);
const summary = new PayrollSummaryService(prisma, tabs, engine);

const NOV = '2026-11';
const OCT = '2026-10';
const HOUR = 3_600_000;

let s: Scenario;
let ownerId: string;
let opsMgr: string;
let salesMgr: string;
let teachersMgr: string;
let teachersMember: string;
let teachersCoverage: string;
let opsStaff: string;
let opsStaff2: string;
let salesStaff: string;
let supervisionStaff: string;
let opsDept: string;
let prospectId: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
async function memberOf(departmentId: string, name: string, role: 'admin' | 'coverage' = 'admin'): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, $3, true)`, id, name, role);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, organization_id, id, 'supervisor' from chat.department where id = $2::uuid`, id, departmentId);
  return id;
}
const deptIdOf = async (manager: string) => (await prisma.$queryRawUnsafe<{ id: string }[]>(`select id::text from chat.department where manager_id = $1::uuid`, manager))[0].id;
async function lessonAt(teacherId: string, startsAt: string, minutes: number, withReport: boolean, learnerId = s.learnerId) {
  const start = new Date(startsAt);
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: 'regular', teacherId, learnerId, prospectId: null,
      startsAt: start, endsAt: new Date(start.getTime() + minutes * 60_000), createdByKind: 'staff', createdBy: ownerId,
    },
  });
  const at = new Date(start.getTime() + HOUR).toISOString();
  if (withReport) {
    await prisma.$transaction([
      prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'held', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, teacherId, at, l.id),
      prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, l.id),
    ]);
  } else {
    // the student did not come and gave no notice: the lesson counts (taught), and a lesson with no report is not paid on
    await prisma.$executeRawUnsafe(`update chat.lesson set outcome = 'student_no_show', outcome_by_kind = 'teacher', outcome_by = $1::uuid, outcome_at = $2::timestamptz, absence_basis = 'unapologised' where id = $3::uuid`, teacherId, at, l.id);
  }
}
async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_event, chat.payroll_return, chat.payroll_base_change, chat.payroll_item_count, chat.payroll_item, chat.payroll_submission, chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
const setConfig = (value: unknown) => prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify(value));
const rate = (day: string, units: number) => prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', $1::date, ${units}, 'manual', $2::uuid)`, day, ownerId);
async function addItem(name: string, kind: string, amount: string, currency: string) {
  return (await items.create(opsMgr, { departmentId: opsDept, name, kind, amount, currency })).items.find((i) => i.name === name)!.id;
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setConfig({ staff: [] }); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_summary');
  opsMgr = s.managerId;
  salesMgr = await seedManagerOf(prisma, 'sales', 'sales_manager_summary');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'teachers_manager_summary');
  const teachersDept = await deptIdOf(teachersMgr);
  opsDept = await deptIdOf(opsMgr);
  teachersMember = await memberOf(teachersDept, 'teachers_member_summary', 'admin');
  teachersCoverage = await memberOf(teachersDept, 'teachers_coverage_summary', 'coverage');
  supervisionStaff = await memberOf(teachersDept, 'supervision_staff_summary', 'admin');
  opsStaff = await memberOf(opsDept, 'ops_staff_summary');
  opsStaff2 = await memberOf(opsDept, 'ops_staff2_summary');
  salesStaff = await memberOf(await deptIdOf(salesMgr), 'sales_staff_summary');
  await setConfig({ staff: [ownerId] });
  await rate('2026-10-01', 40);
  await rate('2026-11-01', 50);
  prospectId = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.trial_prospect (organization_id, display_name, created_by) values (chat.default_organization_id(), 'prospect_summary', $1::uuid) returning id::text`, ownerId))[0].id;
  void prospectId;
  await engine.setPayee(ownerId, { kind: 'staff', id: opsMgr, dept: 'operations', base: '9000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff, dept: 'operations', base: '4000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff2, dept: 'operations', base: '3000.00', currency: 'EGP', timeKind: 'part' });
  await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '3000.00', currency: 'EGP', timeKind: 'part' });
  await engine.setPayee(ownerId, { kind: 'staff', id: teachersMgr, dept: 'supervision', base: '12000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(teachersMgr, { kind: 'staff', id: supervisionStaff, dept: 'supervision', base: '5000.00', currency: 'EGP', timeKind: 'full' });
});

/** October: one approved slip with a camp item that is removed afterwards; November: the full mix. */
async function seedMonths() {
  await prisma.$queryRawUnsafe(`select chat.payroll_item_seed_operations()`);
  const list = (await items.list(opsMgr, opsDept)).items;
  const three = list.find((i) => i.name === 'اشتراك 3 شهور')!.id;
  const six = list.find((i) => i.name === 'اشتراك 6 شهور')!.id;
  const fresh = list.find((i) => i.name === 'طالب جديد')!.id;
  const course = await addItem('دورة', 'bonus', '25.00', 'EGP');
  const late = await addItem('تأخير', 'deduction', '20.00', 'EGP');
  const camp = await addItem('معسكر', 'bonus', '30.00', 'EGP');
  // October
  await engine.setCounts(opsMgr, 'staff', opsStaff, { month: OCT, counts: [{ itemId: three, count: 1 }, { itemId: fresh, count: 5 }, { itemId: camp, count: 2 }] });
  await engine.approve(ownerId, 'staff', opsStaff, { month: OCT });
  await items.remove(opsMgr, camp);
  // November
  await engine.setCounts(opsMgr, 'staff', opsStaff, { month: NOV, counts: [{ itemId: three, count: 3 }, { itemId: six, count: 2 }, { itemId: late, count: 4 }] });
  await engine.setCounts(opsMgr, 'staff', opsStaff2, { month: NOV, counts: [{ itemId: three, count: 1 }, { itemId: course, count: 2 }] });
  await engine.addLine(opsMgr, 'staff', opsStaff, { month: NOV, kind: 'deduction', name: 'خصم 200 ج.م', amount: '200.00', currency: 'EGP', reason: 'غياب' });
  await engine.addLine(opsMgr, 'staff', opsStaff2, { month: NOV, kind: 'deduction', name: 'خصم 200 ج.م', amount: '200.00', currency: 'EGP', reason: 'غياب' });
  await engine.approve(ownerId, 'staff', opsStaff, { month: NOV });
  await engine.approve(ownerId, 'staff', opsStaff2, { month: NOV });
  await engine.markPaid(ownerId, 'staff', opsStaff2, { month: NOV });
  // the owner moves the books' rate AFTER the approvals: the frozen slips keep 50
  await rate('2026-11-20', 60);
}

describe('A. the owner reads exact totals of a month', () => {
  it('Operations: total, status mix, every item with its count and EGP amount (USD at the frozen rate), the ad-hoc line grouped by name', async () => {
    await seedMonths();
    const d = await summary.department(ownerId, 'operations', NOV, undefined);
    // opsStaff 400000 + 15000 + 20000 - 8000 - 20000; opsStaff2 300000 + 5000 + 5000 - 20000; the manager (draft) 900000
    expect(d.total.value).toBe(407000 + 290000 + 900000);
    expect(d).toMatchObject({ month: NOV, compareMonth: null, dept: 'operations', hours: null, noRate: 0 });
    expect(d.people.value).toBe(3);
    expect(d.statuses.draft.value).toBe(1);
    expect(d.statuses.approved.value).toBe(1);
    expect(d.statuses.paid.value).toBe(1);
    expect(d.statuses.submitted.value).toBe(0);
    expect(d.base.value).toBe(900000 + 400000 + 300000);
    const row = (key: string) => d.items.find((r) => r.key === key)!;
    const byName = (name: string) => d.items.find((r) => r.name === name)!;
    expect(byName('اشتراك 3 شهور')).toMatchObject({ source: 'item', kind: 'bonus', count: { value: 4, other: null }, amount: { value: 3 * 5000 + 5000, other: null, diff: null, diffPct: null } }); // $1 x 4 at 50, not 60
    expect(byName('اشتراك 6 شهور')).toMatchObject({ count: { value: 2 }, amount: { value: 20000 } });
    expect(byName('طالب جديد')).toMatchObject({ count: { value: 0 }, amount: { value: 0 } }); // defined, nobody entered a count
    expect(byName('دورة')).toMatchObject({ count: { value: 2 }, amount: { value: 5000 } });
    expect(byName('تأخير')).toMatchObject({ kind: 'deduction', count: { value: 4 }, amount: { value: 8000 } });
    expect(byName('معسكر')).toBeUndefined(); // removed, and not used in November
    expect(row(`adhoc:deduction:خصم 200 ج.م`)).toMatchObject({ source: 'adhoc', count: { value: 2 }, amount: { value: 40000 } });
    expect(d.itemsTotal.value).toBe(20000 + 20000 + 5000 - 8000 - 40000);
    expect(d.itemsTotal.value + d.base.value + d.other.value).toBe(d.total.value);
    // a new item shows up by itself
    await addItem('بند جديد', 'kpi', '1.00', 'EGP');
    expect((await summary.department(ownerId, 'operations', NOV, undefined)).items.some((r) => r.name === 'بند جديد' && r.count.value === 0)).toBe(true);
  });

  it('is the same number the payslips show: the sum of the slips of the department list', async () => {
    await seedMonths();
    const list = await engine.list(ownerId, 'operations', NOV);
    const d = await summary.department(ownerId, 'operations', NOV, undefined);
    expect(d.total.value).toBe(list.slips.reduce((n, x) => n + x.netMinor, 0));
  });

  it('Sales and Supervision (no items) have a total and a status mix; an item of Operations is not in Sales', async () => {
    await seedMonths();
    const sales = await summary.department(ownerId, 'sales', NOV, undefined);
    expect(sales).toMatchObject({ total: { value: 300000 }, items: [], people: { value: 1 }, statuses: { draft: { value: 1 } } });
    const sup = await summary.department(ownerId, 'supervision', NOV, undefined);
    expect(sup.total.value).toBe(1200000 + 500000);
    expect(sup.items).toEqual([]);
    expect(await summary.department(ownerId, 'marketing', NOV, undefined)).toMatchObject({ total: { value: 0 }, people: { value: 0 } });
  });

  it('the academy total is the sum of the departments and the status mix of everybody', async () => {
    await seedMonths();
    const a = await summary.academy(ownerId, NOV, undefined);
    expect(a.departments.map((x) => x.dept)).toEqual(['teaching', 'sales', 'operations', 'supervision', 'marketing']);
    expect(a.total.value).toBe(a.departments.reduce((n, x) => n + x.total.value, 0));
    expect(a.departments.find((x) => x.dept === 'operations')!.total.value).toBe(1597000);
    expect(a.statuses.approved.value).toBe(1);
    expect(a.statuses.paid.value).toBe(1);
    const mix = a.statuses.draft.value + a.statuses.submitted.value + a.statuses.approved.value + a.statuses.paid.value;
    expect(mix).toBe(a.people.value);
    expect(a.total.value).toBeGreaterThanOrEqual(1597000 + 300000 + 1700000);
  });
});

describe('B. the comparison with an earlier month', () => {
  it('shows the other month beside every number, the difference and the percent; a missing item reads 0; a removed item still shows for the month that used it', async () => {
    await seedMonths();
    const d = await summary.department(ownerId, 'operations', NOV, OCT);
    expect(d.compareMonth).toBe(OCT);
    // October: opsStaff 400000 + 1*100*40 + 5*100*40 + 2*3000 (approved, frozen at 40); opsStaff2 300000; manager 900000
    expect(d.total).toMatchObject({ value: 1597000, other: 430000 + 300000 + 900000, diff: 1597000 - 1630000, diffPct: -2 });
    expect(d.statuses.approved).toMatchObject({ value: 1, other: 1 });
    expect(d.statuses.draft).toMatchObject({ value: 1, other: 2, diff: -1, diffPct: -50 });
    const byName = (name: string) => d.items.find((r) => r.name === name)!;
    expect(byName('اشتراك 3 شهور')).toMatchObject({ count: { value: 4, other: 1, diff: 3, diffPct: 300 }, amount: { value: 20000, other: 4000, diff: 16000, diffPct: 400 } });
    expect(byName('طالب جديد')).toMatchObject({ count: { value: 0, other: 5, diff: -5, diffPct: -100 }, amount: { value: 0, other: 20000, diff: -20000, diffPct: -100 } });
    expect(byName('معسكر')).toMatchObject({ source: 'item', count: { value: 0, other: 2, diff: -2 }, amount: { value: 0, other: 6000 } }); // removed since, October used it
    expect(byName('اشتراك 6 شهور')).toMatchObject({ count: { value: 2, other: 0, diff: 2, diffPct: null }, amount: { diffPct: null } }); // not in October: 0, a dash
    expect(d.items.find((r) => r.source === 'adhoc')).toMatchObject({ count: { value: 2, other: 0, diffPct: null } });
    expect(JSON.stringify(d)).not.toMatch(/NaN|Infinity/);
  });
  it('any earlier month works, not only the last one; the same month compares with nothing; a bad month is refused', async () => {
    await seedMonths();
    const far = await summary.department(ownerId, 'operations', NOV, '2025-01');
    expect(far.total).toMatchObject({ other: 1600000, diff: -3000 }); // the files' base salaries repeat every month
    expect(far.items.every((r) => r.count.other === 0 && r.amount.other === 0)).toBe(true);
    expect(far.items.find((r) => r.name === 'اشتراك 3 شهور')!.count.diffPct).toBeNull();
    expect((await summary.department(ownerId, 'operations', NOV, NOV)).compareMonth).toBeNull();
    expect(await codeOf(summary.department(ownerId, 'operations', NOV, '2026-13'))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(summary.department(ownerId, 'operations', 'last month', undefined))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(summary.department(ownerId, 'accounting', NOV, undefined))).toBe(CommErrorCode.FINANCE_INVALID);
    const a = await summary.academy(ownerId, NOV, OCT);
    expect(a.total.other).toBe(a.departments.reduce((n, x) => n + (x.total.other ?? 0), 0));
  });
});

describe('C. the teachers: hours taught, hours paid, the total pay', () => {
  it('counts the lessons the pay counts (with or without a report) and pays only those with a report; a USD teacher is converted to EGP', async () => {
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by)
       values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', 100.00, 'terms', $2::uuid),
              (chat.default_organization_id(), $3::uuid, '2026-01-01', 'hourly', 'USD', 10.00, 'terms', $2::uuid)`, s.teacherId, ownerId, s.newTeacherId);
    await lessonAt(s.teacherId, '2026-11-03T10:00:00Z', 60, true);
    await lessonAt(s.teacherId, '2026-11-04T10:00:00Z', 30, true);
    await lessonAt(s.teacherId, '2026-11-05T10:00:00Z', 45, false); // taught, no report: counted as taught, not paid
    await withAssignmentGate(prisma, `update chat.learner set teacher_id = '${s.newTeacherId}'::uuid where id = '${s.secondLearnerId}'::uuid`);
    await lessonAt(s.newTeacherId, '2026-11-06T10:00:00Z', 60, true, s.secondLearnerId);
    const d = await summary.department(ownerId, 'teaching', NOV, undefined);
    expect(d.hours).toMatchObject({ taught: { value: 195 }, paid: { value: 150 } });
    // 100 EGP x 1.5 h = 15000; USD 10 x 1 h = 1000 minor USD = 1000 / 100 x 50 EGP... in minor units: 1000 x 50 = 50000
    const list = await engine.list(ownerId, 'teaching', NOV);
    const mine = list.slips.find((x) => x.payee.id === s.teacherId)!;
    const usd = list.slips.find((x) => x.payee.id === s.newTeacherId)!;
    expect(mine.netMinor).toBe(15000);
    expect(usd).toMatchObject({ currency: 'USD', netMinor: 1000 });
    expect(d.total.value).toBe(15000 + 50000);
    expect(d.items).toEqual([]);
    const prev = await summary.department(ownerId, 'teaching', NOV, OCT);
    expect(prev.hours).toMatchObject({ taught: { value: 195, other: 0, diffPct: null }, paid: { value: 150, other: 0 } });
    expect((await summary.department(ownerId, 'operations', NOV, undefined)).hours).toBeNull();
  });
});

describe('E. advances in the owner\'s summary (EGP)', () => {
  it('per department: still owed at the end of the month and what the month took; the academy total adds the departments', async () => {
    // 5000 EGP advance, 1000 a month, from November; the November slip is approved, December is not begun
    await advances.add(opsMgr, { kind: 'staff', id: opsStaff, amount: '5000', installment: '1000', startMonth: NOV });
    await advances.add(salesMgr, { kind: 'staff', id: salesStaff, amount: '200', currency: 'USD', installment: '500', startMonth: NOV });
    await engine.approve(ownerId, 'staff', opsStaff, { month: NOV });
    const ops = await summary.department(ownerId, 'operations', NOV, undefined);
    // the approved slip took 1000; still owed 4000
    expect(ops.advances).toMatchObject({ outstanding: { value: 400000 }, deducted: { value: 100000 } });
    // a draft slip shows its installment as deducted, but nothing is taken from the balance until it is approved
    const sales = await summary.department(ownerId, 'sales', NOV, undefined);
    expect(sales.advances).toMatchObject({ outstanding: { value: 1000000 }, deducted: { value: 50000 } });
    const academy = await summary.academy(ownerId, NOV, undefined);
    expect(academy.advances).toMatchObject({ outstanding: { value: 1400000 }, deducted: { value: 150000 } });
    expect(academy.departments.find((d) => d.dept === 'sales')!.advances).toMatchObject({ outstanding: { value: 1000000 } });
    // before the advance began: nothing owed
    expect((await summary.department(ownerId, 'operations', OCT, undefined)).advances).toMatchObject({ outstanding: { value: 0 }, deducted: { value: 0 } });
  });
});

describe('D. nobody but the owner gets a summary: 403', () => {
  it('a department manager (own and other departments), a Teachers Supervision manager and members, a plain member and an outsider', async () => {
    await seedMonths();
    const who: Array<[string, string]> = [
      ['operations manager', opsMgr], ['sales manager', salesMgr], ['teachers manager', teachersMgr], ['teachers member', teachersMember],
      ['teachers coverage member', teachersCoverage], ['supervision staff', supervisionStaff], ['plain operations member', opsStaff], ['plain sales member', salesStaff],
      ['a parent, not staff', s.parentId],
    ];
    for (const [label, id] of who) {
      expect([label, await codeOf(summary.academy(id, NOV, undefined))]).toEqual([label, CommErrorCode.FINANCE_FORBIDDEN]);
      for (const dept of ['teaching', 'sales', 'operations', 'supervision', 'marketing']) {
        expect([label, dept, await codeOf(summary.department(id, dept, NOV, OCT))]).toEqual([label, dept, CommErrorCode.FINANCE_FORBIDDEN]);
      }
    }
    // the refusal comes before any parsing: a bad department is a 403 for them, a 400 only for the owner
    expect(await codeOf(summary.department(opsMgr, 'nonsense', NOV, undefined))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
  });
  it('nothing of a manager\'s own pay is in what a manager can read, because they can read no summary at all', async () => {
    await seedMonths();
    let leaked = '';
    try { leaked = JSON.stringify(await summary.department(opsMgr, 'operations', NOV, undefined)); } catch { /* 403 */ }
    expect(leaked).toBe('');
  });
});

describe('E. organization scoping', () => {
  it('another organization (with no owner) is not in the owner\'s numbers and the owner reads nothing of it', async () => {
    await seedMonths();
    const before = await summary.academy(ownerId, NOV, undefined);
    const org2 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, $2, 'org_two_summary')`, org2, `pd088-${org2.slice(0, 8)}`);
    const mgr2 = randomUUID();
    const staff2 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active, organization_id) values ($1::uuid, 'mgr_two_summary', 'manager', true, $3::uuid), ($2::uuid, 'staff_two_summary', 'admin', true, $3::uuid)`, mgr2, staff2, org2);
    await prisma.$executeRawUnsafe(`insert into chat.department (kind, display_name, manager_id, organization_id) values ('operations', 'ops two', $1::uuid, $2::uuid)`, mgr2, org2);
    await prisma.$executeRawUnsafe(`insert into chat.department_member (staff_id, organization_id, department_id, position) select $1::uuid, $2::uuid, id, 'supervisor' from chat.department where organization_id = $2::uuid`, staff2, org2);
    await prisma.$executeRawUnsafe(`insert into chat.payroll_payee (organization_id, staff_id, dept, currency, base_minor, updated_by) values ($1::uuid, $2::uuid, 'operations', 'EGP', 99999900, $3::uuid)`, org2, staff2, mgr2);
    const after = await summary.academy(ownerId, NOV, undefined);
    expect(after.total.value).toBe(before.total.value);
    expect(after.people.value).toBe(before.people.value);
    expect(JSON.stringify(await summary.department(ownerId, 'operations', NOV, undefined))).not.toContain('99999900');
    // the other organization has no owner: its manager gets nothing either
    expect(await codeOf(summary.department(mgr2, 'operations', NOV, undefined))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await prisma.$executeRawUnsafe(`delete from chat.payroll_payee where organization_id = $1::uuid`, org2);
    await prisma.$executeRawUnsafe(`delete from chat.department_member where organization_id = $1::uuid`, org2);
    await prisma.$executeRawUnsafe(`delete from chat.department where organization_id = $1::uuid`, org2);
    await prisma.$executeRawUnsafe(`delete from chat.staff where organization_id = $1::uuid`, org2);
    await prisma.$executeRawUnsafe(`delete from chat.organization where id = $1::uuid`, org2);
  });
});
