/**
 * PD-75 payroll tabs (المرتبات per department), on the real schema.
 *
 *   A. the flag and who sees which tab (owner all five; each manager only their own department's; marketing the owner's alone)
 *   B. recording: a manager for their own staff only; a manager's own row only by the owner; EGP default, original + rate + USD kept
 *   C. approval: entered -> approved by the owner -> read-only (service and database); nobody approves their own pay
 *   D. the month lock freezes every row (service and database)
 *   E. approved totals reach نتيجة الشهر per department (Marketing is its own line, not Sales); entered rows do not; the typed total stays where nothing is approved
 *   G. un-approve: owner only, reason required, back to entered, history kept, refused in a locked month, can be fixed and approved again
 *   F. other expenses: the Operations manager's entries are in the phase-4 expenses ledger, under Operations, on the allowed lines only
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { MonthResultService } from '../../src/month-result/month-result.service';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { FinanceService } from '../../src/finance/finance.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const result = new MonthResultService(prisma, g.identity, g.audit);
const finance = new FinanceService(prisma, g.identity, g.audit);

let ownerId: string;
let salesMgr: string;
let opsMgr: string;
let teachersMgr: string;
let salesStaff: string;
let opsStaff: string;
let supStaff: string;
let s: Scenario;
const MONTH = new Date().toISOString().slice(0, 7);
const TODAY = new Date().toISOString().slice(0, 10);
const START = `${MONTH}-01`;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const rawError = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as Error).message; }
};
const setFlag = (key: string, staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = $2`, JSON.stringify({ staff }), key);

async function member(kind: string, name: string): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'admin', true)`, id, name);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, organization_id, id, 'supervisor' from chat.department where kind = $2`, id, kind);
  return id;
}
const add = (who: string, tab: string, over: Record<string, unknown> = {}) =>
  tabs.create(who, tab, { month: MONTH, staffId: salesStaff, amount: '10000.00', ...over });
const dept = (r: Awaited<ReturnType<typeof result.result>>, key: string) => r.departments.find((d) => d.key === key)!;

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.expense_posting, chat.expense_draft, chat.expense, chat.expense_recurring, chat.fin_view_log cascade`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setFlag('feature.payroll_tabs', []); await setFlag('feature.month_result', []); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_pay');
  opsMgr = s.managerId;
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_pay');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'manager_teachers_pay');
  salesStaff = await member('sales', 'sales_staff');
  opsStaff = s.ownerId; // a seeded Operations supervisor
  supStaff = await member('teachers', 'supervisor_staff');
  await setFlag('feature.payroll_tabs', [ownerId, salesMgr, opsMgr, teachersMgr]);
  await setFlag('feature.month_result', [ownerId]);
  await finance.setManualRate(ownerId, { currency: 'EGP', date: TODAY, rate: '50' });
});

describe('A. the flag and who sees which tab', () => {
  it('PD-86: a rule, not a list -- a manager who is not named in the config is in; {"enabled": false} switches it off for everyone', async () => {
    await setFlag('feature.payroll_tabs', [ownerId]);
    expect((await tabs.access(salesMgr)).enabled).toBe(true);
    await prisma.$executeRawUnsafe(`update chat.config set value = '{"enabled": false, "staff": []}'::jsonb where key = 'feature.payroll_tabs'`);
    expect(await tabs.access(salesMgr)).toEqual({ enabled: false, tabs: [] });
    expect(await codeOf(tabs.list(salesMgr, 'sales', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await tabs.access(ownerId)).toEqual({ enabled: false, tabs: [] });
  });

  it.each([
    ['owner', () => ownerId, ['sales', 'operations', 'supervision', 'marketing', 'other']],
    ['sales manager', () => salesMgr, ['sales']],
    ['operations manager', () => opsMgr, ['operations', 'other']],
    ['teachers manager', () => teachersMgr, ['supervision']],
  ])('%s sees exactly their tabs', async (_n, who, expected) => {
    const a = await tabs.access(who());
    expect(a.enabled).toBe(true);
    expect(a.tabs.map((t) => t.tab)).toEqual(expected);
  });

  it('anyone else (an admin of Sales, a Teachers member) has no tab: a 404 (a Teachers member is in the payroll engine for the teachers only)', async () => {
    await setFlag('feature.payroll_tabs', [ownerId, salesStaff, supStaff]);
    expect((await tabs.access(salesStaff)).enabled).toBe(false);
    expect(await tabs.access(supStaff)).toEqual({ enabled: true, tabs: [] });
    expect(await codeOf(tabs.list(supStaff, 'supervision', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });

  it('a manager asking for another department\'s tab, or marketing, gets a 404', async () => {
    expect(await codeOf(tabs.list(salesMgr, 'operations', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(tabs.list(opsMgr, 'marketing', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(tabs.list(teachersMgr, 'sales', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(add(salesMgr, 'marketing', { staffId: undefined, payeeName: 'x' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('B. recording', () => {
  it('a manager records for their own staff: EGP by default, original + rate + USD kept, status entered', async () => {
    const r = await add(salesMgr, 'sales');
    expect(r).toMatchObject({ tab: 'sales', currency: 'EGP', amountMinor: 1000000, rateUnitsPerUsd: 50, usdMinor: 20000, status: 'entered', canEdit: true, canApprove: false });
    expect(r.payee).toMatchObject({ staffId: salesStaff, name: 'sales_staff' });
  });

  it('each manager records only for their own department\'s people', async () => {
    expect(await codeOf(add(salesMgr, 'sales', { staffId: opsStaff }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(add(opsMgr, 'operations', { staffId: salesStaff }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(add(opsMgr, 'operations', { staffId: opsStaff }))).toBe('ok');
    expect(await codeOf(add(teachersMgr, 'supervision', { staffId: supStaff }))).toBe('ok');
    expect(await codeOf(add(teachersMgr, 'supervision', { staffId: salesStaff }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
  });

  it('a manager\'s own salary row (and another manager\'s) is entered by the owner only', async () => {
    expect(await codeOf(add(salesMgr, 'sales', { staffId: salesMgr }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(add(opsMgr, 'operations', { staffId: salesMgr }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const r = await add(ownerId, 'sales', { staffId: salesMgr });
    expect(r.payee.staffId).toBe(salesMgr);
    const list = await tabs.list(ownerId, 'sales', MONTH);
    expect(list.people.map((p) => p.id)).toEqual(expect.arrayContaining([salesMgr, salesStaff]));
    expect((await tabs.list(salesMgr, 'sales', MONTH)).people.map((p) => p.id)).toEqual([salesStaff]);
  });

  it('marketing is the owner\'s: a staff member or a typed name; nobody else may type a name', async () => {
    expect((await add(ownerId, 'marketing', { staffId: undefined, payeeName: 'Designer One' })).payee.name).toBe('Designer One');
    expect(await codeOf(add(ownerId, 'sales', { staffId: undefined, payeeName: 'Nobody' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(add(ownerId, 'marketing', { staffId: salesStaff, payeeName: 'both' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });

  it('one salary per person per tab per month; a second is refused', async () => {
    await add(salesMgr, 'sales');
    expect(await codeOf(add(salesMgr, 'sales'))).toBe(CommErrorCode.FINANCE_CLOSED);
  });

  it('refuses a bad amount', async () => {
    expect(await codeOf(add(salesMgr, 'sales', { amount: '0' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(add(salesMgr, 'sales', { amount: '1e3' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });

  it('a manager\'s read of people\'s pay is logged (who and when); the audit row carries no amount', async () => {
    await add(salesMgr, 'sales');
    await tabs.list(salesMgr, 'sales', MONTH);
    const [v] = await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.fin_view_log where viewer_id = $1::uuid and subject_staff_id = $2::uuid`, salesMgr, salesStaff);
    expect(Number(v!.n)).toBeGreaterThan(0);
    const audits = await prisma.$queryRawUnsafe<{ after: unknown }[]>(`select after from chat.audit_log where action like 'payroll_tabs.%'`);
    expect(JSON.stringify(audits)).not.toMatch(/10000|20000/);
  });
});

describe('C. approval locks the row', () => {
  it('only the owner approves; once approved the row is read-only, in the service and in the database', async () => {
    const r = await add(salesMgr, 'sales');
    expect(await codeOf(tabs.approve(salesMgr, r.id))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const a = await tabs.approve(ownerId, r.id);
    expect(a).toMatchObject({ status: 'approved', canEdit: false, canApprove: false });
    expect(await codeOf(tabs.update(salesMgr, r.id, { amount: '1.00' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.update(ownerId, r.id, { amount: '1.00' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.remove(ownerId, r.id))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.approve(ownerId, r.id))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.salary_entry set amount_minor = 5 where id = $1::uuid`, r.id))).toMatch(/approved salary is read-only/);
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.salary_entry where id = $1::uuid`, r.id))).toMatch(/approved salary is read-only/);
  });

  it('a row can be changed or removed by its manager until it is approved; another manager cannot', async () => {
    const r = await add(salesMgr, 'sales');
    const u = await tabs.update(salesMgr, r.id, { amount: '12000', note: 'raise' });
    expect(u).toMatchObject({ amountMinor: 1200000, usdMinor: 24000, note: 'raise' });
    expect(await codeOf(tabs.update(opsMgr, r.id, { amount: '1' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await tabs.remove(salesMgr, r.id)).toEqual({ id: r.id, removed: true });
  });

  it('the owner can enter and approve in one step; the database refuses an approval by anyone who is not the owner', async () => {
    const r = await add(ownerId, 'sales', { approve: true });
    expect(r.status).toBe('approved');
    expect(await codeOf(add(salesMgr, 'sales', { staffId: opsStaff, approve: true }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const x = await rawError(prisma.$executeRawUnsafe(
      `insert into chat.salary_entry (month, tab, payee_staff_id, currency, amount_minor, rate_units_per_usd, rate_date, amount_usd_minor, status, entered_by, approved_by, approved_at)
       values ($1::date, 'operations', $2::uuid, 'EGP', 100, 50, current_date, 2, 'approved', $3::uuid, $3::uuid, now())`, START, opsStaff, salesMgr));
    expect(x).toMatch(/approved by the finance owner/);
  });

  it('nobody approves their own pay, not even the owner', async () => {
    const r = await prisma.$queryRawUnsafe<{ id: string }[]>(
      `insert into chat.salary_entry (month, tab, payee_staff_id, currency, amount_minor, rate_units_per_usd, rate_date, amount_usd_minor, entered_by)
       values ($1::date, 'marketing', $2::uuid, 'EGP', 100, 50, current_date, 2, $2::uuid) returning id::text`, START, ownerId);
    expect(await codeOf(tabs.approve(ownerId, r[0]!.id))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.salary_entry set status = 'approved', approved_by = $2::uuid, approved_at = now() where id = $1::uuid`, r[0]!.id, ownerId))).toMatch(/own pay/);
  });
});

describe('D. the month lock', () => {
  it('a locked month takes no new salary, change, removal or approval', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const entered = await add(salesMgr, 'sales');
    const approved = await add(opsMgr, 'operations', { staffId: opsStaff });
    await tabs.approve(ownerId, approved.id);
    await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true });
    expect(await codeOf(add(teachersMgr, 'supervision', { staffId: supStaff }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.update(salesMgr, entered.id, { amount: '1' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.remove(salesMgr, entered.id))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(tabs.approve(ownerId, entered.id))).toBe(CommErrorCode.FINANCE_CLOSED);
    const l = await tabs.list(salesMgr, 'sales', MONTH);
    expect(l.locked).toBe(true);
    expect(l.rows[0]).toMatchObject({ canEdit: false, canApprove: false });
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.salary_entry set note = 'x' where id = $1::uuid`, entered.id))).toMatch(/is locked/);
  });
});

describe('E. approved totals reach نتيجة الشهر', () => {
  beforeEach(async () => { await finance.setBooksStart(ownerId, { date: START }); });

  it('approved salaries become the department salaries figure; entered ones do not', async () => {
    const a = await add(salesMgr, 'sales');                              // 10000 EGP = 200 USD
    const b = await add(ownerId, 'marketing', { staffId: undefined, payeeName: 'Designer', amount: '5000' }); // 100 USD, its own Marketing line
    const c = await add(opsMgr, 'operations', { staffId: opsStaff, amount: '2500' });  // 50 USD
    await add(teachersMgr, 'supervision', { staffId: supStaff });       // never approved
    let r = await result.result(ownerId, MONTH);
    expect([dept(r, 'sales').salariesUsd, dept(r, 'operations').salariesUsd, dept(r, 'supervision').salariesUsd]).toEqual([0, 0, 0]);
    await tabs.approve(ownerId, a.id); await tabs.approve(ownerId, b.id); await tabs.approve(ownerId, c.id);
    r = await result.result(ownerId, MONTH);
    expect(dept(r, 'sales')).toMatchObject({ salariesUsd: 20000, salariesFromApproved: true, outUsd: 20000, resultUsd: -20000 });
    expect(dept(r, 'marketing')).toMatchObject({ nameAr: 'التسويق', salariesUsd: 10000, salariesFromApproved: true, outUsd: 10000, resultUsd: -10000 });
    expect(dept(r, 'operations')).toMatchObject({ salariesUsd: 5000, salariesFromApproved: true });
    expect(dept(r, 'supervision')).toMatchObject({ salariesUsd: 0, salariesFromApproved: false });
    expect(r.total).toMatchObject({ salariesUsd: 35000 });
  });

  it('approved entries replace the hand-typed total of that department (never added), the typed one stays elsewhere', async () => {
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '999' });
    await result.setSalaries(ownerId, { month: MONTH, department: 'general', amount: '77' });
    await tabs.approve(ownerId, (await add(salesMgr, 'sales')).id);
    const r = await result.result(ownerId, MONTH);
    expect(dept(r, 'sales').salariesUsd).toBe(20000);
    expect(dept(r, 'general')).toMatchObject({ salariesUsd: 7700, salariesFromApproved: false });
  });
});

describe('F. other expenses go to the phase-4 expenses ledger', () => {
  it('the Operations manager records rent, maintenance, entertainment; they are Operations expenses and reach the month result', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const e = await tabs.createOther(opsMgr, { date: TODAY, account: 'maintenance', currency: 'EGP', amount: '5000', note: 'AC' });
    expect(e).toMatchObject({ kind: 'expense', department: { key: 'operations' }, account: { key: 'maintenance' }, currency: 'EGP', usdMinor: 10000 });
    await tabs.createOther(opsMgr, { date: TODAY, account: 'office_rent', amount: '2500' });
    const list = await tabs.listOther(opsMgr, MONTH);
    expect(list.rows).toHaveLength(2);
    expect(list.totalUsdMinor).toBe(15000);
    const [n] = await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.expense where note = 'AC'`);
    expect(n!.n).toBe('1');
    expect(dept(await result.result(ownerId, MONTH), 'operations').otherUsd).toBe(15000);
  });

  it('only the allowed lines, only Operations, and only Operations manager or owner', async () => {
    expect(await codeOf(tabs.createOther(opsMgr, { date: TODAY, account: 'software', amount: '10' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(tabs.createOther(opsMgr, { date: TODAY, account: 'sales_salaries', amount: '10' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(tabs.createOther(salesMgr, { date: TODAY, account: 'maintenance', amount: '10' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(tabs.listOther(teachersMgr, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(tabs.createOther(ownerId, { date: TODAY, account: 'entertainment', amount: '10' }))).toBe('ok');
  });

  it('a locked month refuses a new expense once the books have started', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true });
    expect(await codeOf(tabs.createOther(opsMgr, { date: TODAY, account: 'maintenance', amount: '10' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('G. un-approve', () => {
  const unapprove = (who: string, id: string, reason: unknown = 'wrong amount') => tabs.unapprove(who, id, { reason });
  const approvedRow = async () => {
    const r = await add(salesMgr, 'sales');
    await tabs.approve(ownerId, r.id);
    return r.id;
  };

  it('only the owner, only an approved row, and a reason is required', async () => {
    const id = await approvedRow();
    expect(await codeOf(unapprove(salesMgr, id))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(unapprove(opsMgr, id))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(unapprove(ownerId, id, ''))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(unapprove(ownerId, id, null))).toBe(CommErrorCode.FINANCE_INVALID);
    const entered = await add(salesMgr, 'sales', { staffId: (await member('sales', 'sales_two')) });
    expect(await codeOf(unapprove(ownerId, entered.id))).toBe(CommErrorCode.FINANCE_CLOSED);
  });

  it('the row goes back to entered, who/when/why is kept, and it can be fixed and approved again', async () => {
    const id = await approvedRow();
    const r = await unapprove(ownerId, id, 'typo in the amount');
    expect(r).toMatchObject({ status: 'entered', canEdit: true, canApprove: true, canUnapprove: false });
    expect(r.unapprovals).toHaveLength(1);
    expect(r.unapprovals[0]).toMatchObject({ byName: 'owner_pay', reason: 'typo in the amount' });
    // the manager who entered it can fix it again, then the owner approves it
    expect((await tabs.update(salesMgr, id, { amount: '12000' })).amountMinor).toBe(1200000);
    const again = await tabs.approve(ownerId, id);
    expect(again).toMatchObject({ status: 'approved', canUnapprove: true });
    expect(again.unapprovals).toHaveLength(1);
    // while entered it no longer counts in the month result
    const [h] = await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.audit_log where action = 'payroll_tabs.salary_unapproved'`);
    expect(h!.n).toBe('1');
  });

  it('an un-approved row stops counting in نتيجة الشهر', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const id = await approvedRow();
    expect(dept(await result.result(ownerId, MONTH), 'sales').salariesUsd).toBe(20000);
    await unapprove(ownerId, id);
    expect(dept(await result.result(ownerId, MONTH), 'sales')).toMatchObject({ salariesUsd: 0, salariesFromApproved: false });
  });

  it('refused in a locked month, in the service and in the database', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const id = await approvedRow();
    await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true });
    expect(await codeOf(unapprove(ownerId, id))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect((await tabs.list(ownerId, 'sales', MONTH)).rows[0]!.canUnapprove).toBe(false);
    expect(await rawError(prisma.$executeRawUnsafe(
      `insert into chat.salary_entry_history (entry_id, action, by_staff_id, reason) values ($1::uuid, 'unapproved', $2::uuid, 'x')`, id, ownerId))).toMatch(/is locked/);
  });

  it('the database refuses an un-approval without its history row, by a non-owner, and any change of the history', async () => {
    const id = await approvedRow();
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.salary_entry set status = 'entered', approved_by = null, approved_at = null where id = $1::uuid`, id))).toMatch(/approved salary is read-only/);
    expect(await rawError(prisma.$executeRawUnsafe(
      `insert into chat.salary_entry_history (entry_id, action, by_staff_id, reason) values ($1::uuid, 'unapproved', $2::uuid, 'x')`, id, salesMgr))).toMatch(/only the finance owner un-approves/);
    await unapprove(ownerId, id);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.salary_entry_history set reason = 'edited'`))).toMatch(/never changed or deleted/);
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.salary_entry_history`))).toMatch(/never changed or deleted/);
  });

  it('a un-approval cannot be used to change the amount on the way back', async () => {
    const id = await approvedRow();
    expect(await rawError(prisma.$transaction([
      prisma.$executeRawUnsafe(`insert into chat.salary_entry_history (entry_id, action, by_staff_id, reason) values ($1::uuid, 'unapproved', $2::uuid, 'x')`, id, ownerId),
      prisma.$executeRawUnsafe(`update chat.salary_entry set status = 'entered', approved_by = null, approved_at = null, amount_minor = 1 where id = $1::uuid`, id),
    ]))).toMatch(/approved salary is read-only/);
  });
});
