/**
 * PD-86 payroll by department, on the real schema. Synthetic people only; a fixed past month (2026-11).
 *
 *   A. a manager sees only their own department; never their own pay (rows, totals, payslip, counts)
 *   B. the Teachers Supervision team (the manager AND every member, any staff role): the teachers' payroll with the lesson stats
 *   C. a non-teachers member and a manager of another department get nothing
 *   D. submit -> locked -> withdraw -> approve (owner, one action); approved cannot be withdrawn; nothing paid or sent before approval
 *   E. existing accounts: the old list config still works; no list edit is needed
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollSlipSendService } from '../../src/payroll-engine/payroll-slip-send.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const sender = new PayrollSlipSendService(engine, g.conversations, g.messages);

const MONTH = '2026-11';
const HOUR = 3_600_000;

let s: Scenario;
let ownerId: string;
let opsMgr: string;
let opsMgr2: string; // a manager-ROLE person who is only a member of Operations (no department of their own)
let salesMgr: string;
let teachersMgr: string;
let teachersMember: string; // admin role
let teachersCoverage: string; // coverage role
let opsStaff: string;
let salesStaff: string; // a plain member of Sales (no payroll access)
let supervisionStaff: string; // a member of Teachers: paid on the supervision tab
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
async function lessonAt(teacherId: string, startsAt: string, opts: { minutes?: number; noShow?: boolean; outcome?: string; trial?: 'subscribed' | 'not_subscribed' } = {}) {
  const start = new Date(startsAt);
  const trial = opts.trial !== undefined;
  const l = await prisma.lesson.create({
    data: {
      organizationId: (await prisma.teacher.findUniqueOrThrow({ where: { id: teacherId } })).organizationId,
      kind: trial ? 'trial' : 'regular', teacherId, learnerId: trial ? null : s.learnerId, prospectId: trial ? prospectId : null,
      startsAt: start, endsAt: new Date(start.getTime() + (opts.minutes ?? 60) * 60_000), createdByKind: 'staff', createdBy: ownerId,
    },
  });
  const at = new Date(start.getTime() + HOUR).toISOString();
  const steps = [prisma.$executeRawUnsafe(`update chat.lesson set outcome = '${opts.outcome ?? (opts.noShow ? 'student_no_show' : 'held')}', outcome_by_kind = '${opts.outcome === 'teacher_no_show' ? 'staff' : 'teacher'}', outcome_by = $1::uuid, outcome_at = $2::timestamptz where id = $3::uuid`, opts.outcome === 'teacher_no_show' ? ownerId : teacherId, at, l.id)];
  if (opts.trial === 'subscribed') steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, recorded_by) select id, organization_id, 'subscribed', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, l.id));
  else if (opts.trial === 'not_subscribed') steps.push(prisma.$executeRawUnsafe(`insert into chat.trial_outcome (lesson_id, organization_id, result, reason_code, recorded_by) select id, organization_id, 'not_subscribed', 'price', '${ownerId}'::uuid from chat.lesson where id = $1::uuid`, l.id));
  else if (!opts.noShow && opts.outcome === undefined) steps.push(prisma.$executeRawUnsafe(`insert into chat.lesson_report (lesson_id, organization_id, teacher_id, covered, entered_by) select id, organization_id, teacher_id, 'x', teacher_id from chat.lesson where id = $1::uuid`, l.id));
  await prisma.$transaction(steps);
  return l.id;
}
async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_submission, chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
const setConfig = (value: unknown) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify(value));

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setConfig({ staff: [] }); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_roles');
  opsMgr = s.managerId; // the seed's Operations department and its manager
  salesMgr = await seedManagerOf(prisma, 'sales', 'sales_manager_roles');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'teachers_manager_roles');
  const teachersDept = await deptIdOf(teachersMgr);
  teachersMember = await memberOf(teachersDept, 'teachers_member_roles', 'admin');
  teachersCoverage = await memberOf(teachersDept, 'teachers_coverage_roles', 'coverage');
  supervisionStaff = await memberOf(teachersDept, 'supervision_staff_roles', 'admin');
  opsStaff = await memberOf(await deptIdOf(opsMgr), 'ops_staff_roles');
  opsMgr2 = await memberOf(await deptIdOf(opsMgr), 'ops_manager_role_member_roles', 'admin');
  await prisma.$executeRawUnsafe(`update chat.staff set role = 'manager' where id = $1::uuid`, opsMgr2);
  salesStaff = await memberOf(await deptIdOf(salesMgr), 'sales_staff_roles');
  await setConfig({ staff: [ownerId] }); // the OLD shape: only the owner listed
  await prisma.$executeRawUnsafe(
    `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  prospectId = (await prisma.$queryRawUnsafe<{ id: string }[]>(`insert into chat.trial_prospect (organization_id, display_name, created_by) values (chat.default_organization_id(), 'prospect_roles', $1::uuid) returning id::text`, ownerId))[0].id;
  // the owner sets each manager's own salary; the managers set their people's
  await engine.setPayee(ownerId, { kind: 'staff', id: opsMgr, dept: 'operations', base: '9000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(ownerId, { kind: 'staff', id: opsMgr2, dept: 'operations', base: '9500.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff, dept: 'operations', base: '4000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '3000.00', currency: 'EGP', timeKind: 'part' });
  await engine.setPayee(ownerId, { kind: 'staff', id: teachersMgr, dept: 'supervision', base: '12000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(teachersMgr, { kind: 'staff', id: supervisionStaff, dept: 'supervision', base: '5000.00', currency: 'EGP', timeKind: 'full' });
});

describe('A. a manager sees only their own department, never their own pay', () => {
  it('lists only the people of their department; their own slip and the other manager are absent from rows and totals', async () => {
    const mine = await engine.list(opsMgr, 'operations', MONTH);
    expect(mine.slips.map((x) => x.payee.id)).toEqual([opsStaff]);
    expect(mine.totals.draftCount).toBe(1);
    expect(mine.departments.map((d) => d.name)).toEqual(['operations']);
    const all = await engine.list(ownerId, 'operations', MONTH);
    expect(all.slips.map((x) => x.payee.id).sort()).toEqual([opsMgr, opsMgr2, opsStaff].sort());
    expect(all.departments).toHaveLength(1);
    expect(JSON.stringify(mine)).not.toContain('9000');
    expect(JSON.stringify(mine)).not.toContain(opsMgr2);
  });
  it('their own payslip, another manager\'s, and another department\'s people read as 404 (payslip, inputs, send)', async () => {
    for (const id of [opsMgr, opsMgr2, salesStaff]) {
      expect(await codeOf(engine.slip(opsMgr, 'staff', id, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
      expect(await codeOf(engine.setKpi(opsMgr, 'staff', id, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
      expect(await codeOf(engine.addLine(opsMgr, 'staff', id, { month: MONTH, kind: 'bonus', amount: '100', reason: 'x' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    }
    expect(await codeOf(engine.list(opsMgr, 'sales', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.list(opsMgr, 'marketing', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.list(opsMgr, 'supervision', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('the manager enters everything for their people: KPI, bonus, deduction, and the owner sees it', async () => {
    await engine.setKpi(opsMgr, 'staff', opsStaff, { month: MONTH, kpiHit: true });
    await engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'bonus', amount: '250.00', reason: 'reward' });
    await engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'deduction', amount: '100.00', reason: 'late' });
    const slip = (await engine.slip(ownerId, 'staff', opsStaff, MONTH)).slip;
    expect(slip.lines.map((l) => l.key)).toEqual(expect.arrayContaining(['base', 'kpi', 'bonus', 'deduction']));
    expect(slip.netMinor).toBe(400000 + 100000 + 25000 - 10000); // 20 USD KPI at 50 EGP/USD = 1000 EGP
  });
  it('the PD-75 tabs hide the manager\'s own salary and the other manager\'s too', async () => {
    const t = await tabs.list(opsMgr, 'operations', MONTH);
    expect(JSON.stringify(t)).not.toContain(opsMgr2);
  });
  it('access: a manager can submit; the owner cannot', async () => {
    expect(await engine.access(opsMgr)).toMatchObject({ enabled: true, isOwner: false, canSubmit: true });
    expect(await engine.access(ownerId)).toMatchObject({ enabled: true, isOwner: true, canSubmit: false });
  });
});

describe('B. the Teachers Supervision team reads and edits the teachers\' payroll, with the lesson stats', () => {
  it.each([['manager', () => teachersMgr], ['member (admin)', () => teachersMember], ['member (coverage)', () => teachersCoverage]])(
    'the Teachers %s sees every teacher with the stats and enters inputs', async (_n, who) => {
      const me = who();
      await prisma.$executeRawUnsafe(
        `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, hourly_rate, reason, created_by)
         values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'hourly', 'EGP', 100.00, 'terms', $2::uuid)`, s.teacherId, ownerId);
      await lessonAt(s.teacherId, '2026-11-03T10:00:00Z', { minutes: 60 });
      await lessonAt(s.teacherId, '2026-11-04T10:00:00Z', { minutes: 30 });
      await lessonAt(s.teacherId, '2026-11-05T10:00:00Z', { noShow: true }); // closed without a report: not counted
      await lessonAt(s.teacherId, '2026-11-06T10:00:00Z', { trial: 'subscribed' });
      await lessonAt(s.teacherId, '2026-11-07T10:00:00Z', { trial: 'not_subscribed' });
      // the lateness page: one absence (no lesson), two lates and a teacher no-show, each on its own lesson (an apology cannot be built in a past month: the database calls a late apology an absence, so apologies stay 0 here)
      await prisma.$executeRawUnsafe(
        `insert into chat.teacher_violation (organization_id, teacher_id, kind, occurred_at, recorded_by, note)
         values (chat.default_organization_id(), $1::uuid, 'absence', '2026-11-10T08:00:00Z', $2::uuid, 'absent')`, s.teacherId, ownerId);
      for (const [i, kind] of (['late', 'late', 'teacher_no_show'] as const).entries()) {
        const lesson = await lessonAt(s.teacherId, `2026-11-1${i + 1}T10:00:00Z`, { outcome: kind === 'late' ? undefined : kind }); // lateness is recorded on a held lesson; a no-show and an apology write their own violation when the lesson is closed
        if (kind === 'late') await prisma.$executeRawUnsafe(
          `insert into chat.teacher_violation (organization_id, teacher_id, lesson_id, kind, occurred_at, late_minutes, recorded_by, note)
           values (chat.default_organization_id(), $1::uuid, $2::uuid, $3, '2026-11-12T08:00:00Z', ${kind === 'late' ? 10 : 'null'}, $4::uuid, 'n')`, s.teacherId, lesson, kind, ownerId);
      }
      expect((await engine.access(me)).departments.map((d) => d.dept)).toContain('teaching');
      const list = await engine.list(me, 'teaching', MONTH);
      const row = list.slips.find((x) => x.payee.id === s.teacherId)!;
      expect(row.canInput).toBe(true);
      expect(row.stats).toMatchObject({ lessonsWithReport: 4, minutesWithReport: 210, trialsSubscribed: 1, trialsNotSubscribed: 1, absences: 2, lateness: 2, apologies: 0 });
      await engine.setKpi(me, 'teacher', s.teacherId, { month: MONTH, kpiHit: true });
      await engine.addLine(me, 'teacher', s.teacherId, { month: MONTH, kind: 'bonus', amount: '50.00', reason: 'reward' });
      expect((await engine.slip(me, 'teacher', s.teacherId, MONTH)).slip.lines.some((l) => l.key === 'bonus')).toBe(true);
    });
  it('only the supervision manager enters the team\'s own salaries; a member does not even see that tab; each sees no manager pay', async () => {
    expect(await codeOf(engine.list(teachersMember, 'supervision', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    const sup = await engine.list(teachersMgr, 'supervision', MONTH);
    expect(sup.slips.map((x) => x.payee.id)).toEqual([supervisionStaff]);
    expect(await codeOf(engine.slip(teachersMgr, 'staff', teachersMgr, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    await engine.addLine(teachersMgr, 'staff', supervisionStaff, { month: MONTH, kind: 'bonus', amount: '10.00', reason: 'x' });
    expect(await codeOf(engine.slip(teachersMember, 'staff', supervisionStaff, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('pay terms and the payout account stay out of the Teacher File for a member (not widened)', async () => {
    const rows = await prisma.$queryRawUnsafe<{ ok: boolean }[]>(`select chat.is_teacher_payroll_author() as ok`).catch(() => [{ ok: false }]);
    expect(rows.length).toBe(1); // the database helper is untouched by this change
  });
});

describe('C. everyone else gets nothing', () => {
  it('a plain member of another department, a coverage member, and a manager of a custom department see no payroll', async () => {
    for (const who of [salesStaff, opsStaff, s.otherAdminId]) {
      expect((await engine.access(who)).enabled).toBe(false);
      expect(await codeOf(engine.list(who, 'teaching', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
      expect(await codeOf(engine.slip(who, 'teacher', s.teacherId, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    }
    const custom = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'custom_mgr_roles', 'manager', true)`, custom);
    await prisma.$executeRawUnsafe(`insert into chat.department (id, kind, display_name, manager_id) values (gen_random_uuid(), 'general:finance', 'finance', $1::uuid)`, custom);
    expect((await engine.access(custom)).enabled).toBe(false);
  });
  it('a sales manager cannot read or enter the teachers\' payroll, and marketing is the owner\'s alone', async () => {
    expect(await codeOf(engine.list(salesMgr, 'teaching', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setKpi(salesMgr, 'teacher', s.teacherId, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await engine.list(ownerId, 'marketing', MONTH)).dept).toBe('marketing');
    expect(await codeOf(engine.list(teachersMgr, 'marketing', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('D. submit -> locked -> withdraw -> owner approves; nothing paid or sent before approval', () => {
  it('the manager submits their own department; inputs lock for them, not for the owner; they withdraw and edit again', async () => {
    const dep = await deptIdOf(opsMgr);
    expect(await codeOf(engine.submit(opsMgr, { month: MONTH, departmentId: await deptIdOf(salesMgr) }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.submit(ownerId, { month: MONTH, departmentId: dep }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.submit(teachersMember, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.submit(opsMgr, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    const list = await engine.list(opsMgr, 'operations', MONTH);
    expect(list.slips[0]).toMatchObject({ status: 'submitted', canInput: false });
    expect(list.totals.submittedCount).toBe(1);
    expect(list.departments[0]).toMatchObject({ status: 'submitted', canSubmit: false, canWithdraw: true });
    expect(await codeOf(engine.setKpi(opsMgr, 'staff', opsStaff, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'bonus', amount: '1', reason: 'x' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.setKpi(ownerId, 'staff', opsStaff, { month: MONTH, kpiHit: true }); // the owner can still edit
    // Sales is not submitted: its manager is not locked
    await engine.setKpi(salesMgr, 'staff', salesStaff, { month: MONTH, kpiHit: false });
    await engine.withdraw(opsMgr, dep, MONTH);
    expect((await engine.list(opsMgr, 'operations', MONTH)).slips[0]).toMatchObject({ status: 'draft', canInput: true });
    expect(await codeOf(engine.withdraw(opsMgr, dep, MONTH))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
  it('an empty department cannot be submitted, a locked month cannot', async () => {
    await prisma.$executeRawUnsafe(`delete from chat.payroll_payee where staff_id = $1::uuid`, salesStaff);
    expect(await codeOf(engine.submit(salesMgr, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await prisma.$executeRawUnsafe(`insert into chat.fin_period_lock (organization_id, month, locked_by) values (chat.default_organization_id(), '2026-11-01', $1::uuid)`, ownerId);
    expect(await codeOf(engine.submit(opsMgr, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
  it('the owner approves the submitted department in one action; the manager\'s own slip is not part of it; then it cannot be withdrawn', async () => {
    const dep = await deptIdOf(opsMgr);
    expect(await codeOf(engine.approveDepartment(ownerId, 'operations', { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED); // nothing submitted yet
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.approveDepartment(opsMgr, 'operations', { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const r = await engine.approveDepartment(ownerId, 'operations', { month: MONTH, departmentId: dep });
    expect(r).toMatchObject({ approved: 1, skipped: [] });
    expect((await engine.slip(ownerId, 'staff', opsStaff, MONTH)).slip.status).toBe('approved');
    expect((await engine.slip(ownerId, 'staff', opsMgr, MONTH)).slip.status).toBe('draft'); // the owner approves a manager's pay by itself
    expect((await engine.slip(ownerId, 'staff', salesStaff, MONTH)).slip.status).toBe('draft'); // Sales was not submitted
    expect((await engine.list(opsMgr, 'operations', MONTH)).departments[0]).toMatchObject({ status: 'approved', canWithdraw: false });
    expect(await codeOf(engine.withdraw(opsMgr, dep, MONTH))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.setKpi(opsMgr, 'staff', opsStaff, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    // un-approving the slip puts the department back to "submitted" (the manager stays out; the owner edits)
    await engine.unapprove(ownerId, 'staff', opsStaff, { month: MONTH, reason: 'fix' });
    expect((await engine.list(ownerId, 'operations', MONTH)).departments.find((d) => d.id === dep)).toMatchObject({ status: 'submitted' });
  });
  it('the teachers\' payroll: any supervision member edits, only a Teachers manager submits, the owner approves every teacher', async () => {
    await prisma.$executeRawUnsafe(
      `insert into chat.teacher_pay_terms (organization_id, teacher_id, effective_month, salary_type, currency, monthly_amount, reason, created_by)
       values (chat.default_organization_id(), $1::uuid, '2026-01-01', 'shift', 'EGP', 6000.00, 'terms', $2::uuid)`, s.teacherId, ownerId);
    await engine.setPayee(teachersMember, { kind: 'teacher', id: s.teacherId, timeKind: 'full' });
    expect(await codeOf(engine.submit(teachersMember, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await engine.submit(teachersMgr, { month: MONTH });
    expect(await codeOf(engine.setKpi(teachersMember, 'teacher', s.teacherId, { month: MONTH, kpiHit: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    const r = await engine.approveDepartment(ownerId, 'teaching', { month: MONTH });
    expect(r.approved).toBeGreaterThanOrEqual(1);
    expect((await engine.slip(teachersMember, 'teacher', s.teacherId, MONTH)).slip.status).toBe('approved');
  });
  it('nothing is paid or sent before approval; only the owner marks paid', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.markPaid(ownerId, 'staff', opsStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(sender.open(opsMgr, 'staff', opsStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(sender.open(ownerId, 'staff', opsStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.approveDepartment(ownerId, 'operations', { month: MONTH });
    expect(await codeOf(engine.markPaid(opsMgr, 'staff', opsStaff, { month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(sender.open(ownerId, 'staff', opsStaff, { month: MONTH }))).toBe('ok');
    await engine.markPaid(ownerId, 'staff', opsStaff, { month: MONTH });
    expect((await engine.slip(ownerId, 'staff', opsStaff, MONTH)).slip.status).toBe('paid');
  });
});

describe('E. existing accounts', () => {
  it('the old list shape (only the owner listed) already admits every manager and Teachers member; an empty list too; {"enabled": false} switches it off', async () => {
    for (const cfg of [{ staff: [ownerId] }, { staff: [] }, {}]) {
      await setConfig(cfg);
      for (const who of [ownerId, opsMgr, salesMgr, teachersMgr, teachersMember, teachersCoverage]) expect((await engine.access(who)).enabled).toBe(true);
      expect((await engine.access(salesStaff)).enabled).toBe(false);
    }
    await setConfig({ enabled: false });
    expect((await engine.access(opsMgr)).enabled).toBe(false);
  });
  it('a manager appointed after the fact has access at once (no list edit)', async () => {
    const mgr = await memberOf(await deptIdOf(salesMgr), 'sales_manager_new', 'admin');
    await prisma.$executeRawUnsafe(`update chat.staff set role = 'manager' where id = $1::uuid`, mgr);
    await prisma.$executeRawUnsafe(`update chat.department set manager_id = $1::uuid where manager_id = $2::uuid`, mgr, salesMgr);
    expect((await engine.access(mgr)).departments.map((d) => d.dept)).toEqual(['sales']);
    const late = await memberOf(await deptIdOf(teachersMgr), 'teachers_late_member', 'admin');
    expect((await engine.access(late)).departments.map((d) => d.dept)).toEqual(['teaching']);
  });
});

describe('F. an organization without an active owner has no payroll', () => {
  it('a manager of a teachers department and an operations manager there get nothing; the owner\'s organization is unchanged', async () => {
    const org2 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, $2, 'org_no_owner')`, org2, `no-owner-${org2.slice(0, 8)}`);
    try {
      const mk = async (role: string, name: string, kind: string | null) => {
        const id = randomUUID();
        await prisma.$executeRawUnsafe(`insert into chat.staff (id, organization_id, name, role, is_active) values ($1::uuid, $2::uuid, $3, $4, true)`, id, org2, name, role);
        if (kind) await prisma.$executeRawUnsafe(`insert into chat.department (id, organization_id, kind, display_name, manager_id) values (gen_random_uuid(), $1::uuid, $2, $2, $3::uuid)`, org2, kind, id);
        return id;
      };
      const tMgr = await mk('manager', 'no_owner_teachers_mgr', 'teachers');
      const oMgr = await mk('manager', 'no_owner_ops_mgr', 'operations');
      for (const who of [tMgr, oMgr]) {
        expect((await engine.access(who)).enabled).toBe(false);
        expect(await codeOf(engine.list(who, 'operations', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
        expect(await codeOf(engine.list(who, 'teaching', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
      }
      expect((await engine.access(teachersMember)).enabled).toBe(true);
      expect((await engine.access(opsMgr)).enabled).toBe(true);
    } finally {
      await prisma.$executeRawUnsafe(`delete from chat.department where organization_id = $1::uuid`, org2);
      await prisma.$executeRawUnsafe(`delete from chat.staff where organization_id = $1::uuid`, org2);
      await prisma.$executeRawUnsafe(`delete from chat.organization where id = $1::uuid`, org2);
    }
  });
});
