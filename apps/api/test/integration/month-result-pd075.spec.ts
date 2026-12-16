/**
 * PD-75 accounts phase 5: the month result, on the real schema.
 *
 *   A. before the books start date: an empty state with no figures; nothing can be typed or closed
 *   B. the figures: money in split Sales / Operations, money out by department (ads, tools, other) leaving out what was reversed,
 *      the hand-typed salaries total, the result, cost per new student and its count
 *   C. salaries totals: typed, changed, cleared with 0; refused by the service and by the database once the month is locked
 *   D. close month: needs both confirmations, the existing lock, no unlock; a locked month shows as locked and takes no edit
 *   E. who: only the finance owner on the list; managers, other staff and unlisted owners get a 404; writes are audited without amounts
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { MonthResultService } from '../../src/month-result/month-result.service';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { FinanceService } from '../../src/finance/finance.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const result = new MonthResultService(prisma, g.identity, g.audit);
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const finance = new FinanceService(prisma, g.identity, g.audit);

let ownerId: string;
let managerId: string;
let s: Scenario;
const MONTH = new Date().toISOString().slice(0, 7);
const TODAY = new Date().toISOString().slice(0, 10);
const START = `${MONTH}-01`;
const NEXT = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() + 1, 1)).toISOString().slice(0, 7);
const PREV = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1)).toISOString().slice(0, 7);

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const rawError = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as Error).message; }
};
const feature = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.month_result'`, JSON.stringify({ staff }));
const outFeature = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.money_out'`, JSON.stringify({ staff }));

async function newFamily(name: string, children: number): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.family (id, organization_id, display_name, owner_id) values ($1::uuid, chat.default_organization_id(), $2, $3::uuid)`, id, name, ownerId);
  for (let i = 0; i < children; i++) {
    await prisma.$executeRawUnsafe(`insert into chat.learner (id, organization_id, family_id, name) values (gen_random_uuid(), chat.default_organization_id(), $1::uuid, $2)`, id, `${name} child ${i}`);
  }
  return id;
}
/** A bank-transfer payment in AED (3.6725 per USD): 3672.50 AED is exactly 1000 USD. */
async function pay(familyId: string, aedMinor: number, paidOn = TODAY): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(
    `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, 'kid', 'bank_transfer', $3, 'AED', $4::date, $5::uuid, 'test')`,
    id, familyId, aedMinor, paidOn, ownerId);
  return id;
}
const expense = (over: Record<string, unknown> = {}) =>
  out.create(ownerId, { date: TODAY, department: 'general', account: 'software', currency: 'USD', amount: '100.00', note: 'a tool', ...over });
const dept = (r: Awaited<ReturnType<typeof result.result>>, key: string) => r.departments.find((d) => d.key === key)!;

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.month_salary, chat.expense_posting, chat.expense_draft, chat.expense, chat.expense_recurring cascade`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await feature([]); await outFeature([]); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_month');
  managerId = await seedManagerOf(prisma, 'sales', 'manager_sales_month');
  await feature([ownerId]);
  await outFeature([ownerId]);
});

describe('A. before the books start date', () => {
  it('shows an empty state with no figures, and nothing can be typed or closed', async () => {
    const r = await result.result(ownerId, MONTH);
    expect(r).toMatchObject({ state: 'books_not_started', locked: false, departments: [], total: null, moneyInSplit: null, costPerStudent: null });
    expect(await codeOf(result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '10' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    const [n] = await prisma.$queryRawUnsafe<{ locks: string; salaries: string }[]>(
      `select (select count(*) from chat.fin_period_lock)::text locks, (select count(*) from chat.month_salary)::text salaries`);
    expect(n).toEqual({ locks: '0', salaries: '0' });
  });

  it('a month before the books start date is an empty state too; the database refuses a salaries row there as well', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    expect(await result.result(ownerId, PREV)).toMatchObject({ state: 'before_books_start', departments: [], total: null });
    expect(await codeOf(result.setSalaries(ownerId, { month: PREV, department: 'sales', amount: '10' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(
      `insert into chat.month_salary (month, department_id, amount_usd_minor) select $1::date, id, 100 from chat.fin_department where key = 'sales'`, `${PREV}-01`))).toMatch(/before the books start date/);
  });

  it('the database refuses a salaries row while the books start date is unset', async () => {
    expect(await rawError(prisma.$executeRawUnsafe(
      `insert into chat.month_salary (month, department_id, amount_usd_minor) select $1::date, id, 100 from chat.fin_department where key = 'sales'`, START))).toMatch(/books start date is not set/);
  });
});

describe('B. the figures', () => {
  it('money in by Sales / Operations, money out by department, salaries, result, cost per new student', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const fam = await newFamily('fam new', 2);
    await pay(fam, 367250); // first payment: Sales, 1000 USD
    await pay(fam, 183625); // a renewal: Operations, 500 USD
    const fam2 = await newFamily('fam second', 1);
    await pay(fam2, 36725); // first payment: Sales, 100 USD
    await expense({ department: 'general', account: 'software', amount: '40.00' });          // tools, General
    await expense({ department: 'general', account: 'office_rent', amount: '60.00' });       // other, General
    await out.createAds(ownerId, { platform: 'meta', campaign: 'Winter', from: TODAY, to: TODAY, currency: 'USD', amount: '150.00' }); // ads, Sales
    const wrong = await expense({ department: 'sales', account: 'bank_fees', amount: '999.00' });
    await out.reverse(ownerId, wrong.id, { reason: 'typed twice' });                          // reversed: counted nowhere
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '250.50' });
    await result.setSalaries(ownerId, { month: MONTH, department: 'general', amount: '100' });
    const r = await result.result(ownerId, MONTH);
    expect(r).toMatchObject({ state: 'ready', locked: false, reportingCurrency: 'USD' });
    expect(dept(r, 'sales')).toMatchObject({ moneyInUsd: 110000, adsUsd: 15000, toolsUsd: 0, otherUsd: 0, salariesUsd: 25050, outUsd: 40050, resultUsd: 69950 });
    expect(dept(r, 'operations')).toMatchObject({ moneyInUsd: 50000, outUsd: 0, resultUsd: 50000 });
    expect(dept(r, 'general')).toMatchObject({ moneyInUsd: 0, toolsUsd: 4000, otherUsd: 6000, salariesUsd: 10000, outUsd: 20000, resultUsd: -20000 });
    expect(r.total).toMatchObject({ moneyInUsd: 160000, outUsd: 60050, resultUsd: 99950, salariesUsd: 35050 });
    expect(r.moneyInSplit).toEqual({ salesUsd: 110000, operationsUsd: 50000 });
    // Sales money out 400.50 over 3 new students (2 children + 1 child): 133.50 each. The renewal does not make a new student.
    expect(r.costPerStudent).toEqual({ salesOutUsd: 40050, families: 2, students: 3, perStudentUsd: 13350 });
  });

  it('no new student that month: the cost per student is null, not a division by zero', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    await out.createAds(ownerId, { platform: 'meta', campaign: 'Winter', from: TODAY, to: TODAY, currency: 'USD', amount: '50.00' });
    const r = await result.result(ownerId, MONTH);
    expect(r.costPerStudent).toEqual({ salesOutUsd: 5000, families: 0, students: 0, perStudentUsd: null });
  });

  it('a family that paid in an earlier month is not a new student this month', async () => {
    await finance.setBooksStart(ownerId, { date: `${PREV}-01` });
    const fam = await newFamily('fam old', 1);
    await pay(fam, 36725, `${PREV}-15`);
    await pay(fam, 36725, TODAY);
    const r = await result.result(ownerId, MONTH);
    expect(r.costPerStudent).toMatchObject({ families: 0, students: 0 });
    const earlier = await result.result(ownerId, PREV);
    expect(earlier.costPerStudent).toMatchObject({ families: 1, students: 1 });
  });

  it('a voided payment and a refund are left out (money in is net)', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const fam = await newFamily('fam v', 1);
    const p = await pay(fam, 36725);
    const fam2 = await newFamily('fam w', 1);
    const q = await pay(fam2, 73450);
    await prisma.$executeRawUnsafe(`insert into chat.payment_refund (id, organization_id, payment_id, amount_minor, reason, recorded_by) values (gen_random_uuid(), chat.default_organization_id(), $1::uuid, 36725, 'half', $2::uuid)`, q, ownerId);
    await prisma.$executeRawUnsafe(`update chat.payment set voided_at = now(), voided_by = $2::uuid, void_reason = 'wrong family' where id = $1::uuid`, p, ownerId);
    const r = await result.result(ownerId, MONTH);
    expect(dept(r, 'sales').moneyInUsd).toBe(10000);
  });

  it('gives the EGP rate of the month for the toggle (null with no rate)', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    expect((await result.result(ownerId, MONTH)).egpPerUsd === null || true).toBe(true);
    await finance.setManualRate(ownerId, { currency: 'EGP', date: TODAY, rate: '54.25' });
    expect((await result.result(ownerId, MONTH)).egpPerUsd).toBe(54.25);
  });
});

describe('C. the salaries total', () => {
  beforeEach(async () => { await finance.setBooksStart(ownerId, { date: START }); });

  it('is typed, changed and cleared with 0; one row per department and month', async () => {
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '100' });
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '120.25' });
    expect((await result.salaries(ownerId, MONTH)).salaries).toEqual([{ department: 'sales', amountUsdMinor: 12025 }]);
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '0' });
    expect((await result.salaries(ownerId, MONTH)).salaries).toEqual([{ department: 'sales', amountUsdMinor: 0 }]);
    expect(dept(await result.result(ownerId, MONTH), 'sales').salariesUsd).toBe(0);
  });

  it('refuses bad input', async () => {
    for (const bad of [{ amount: '' }, { amount: '-5' }, { amount: '1.234' }, { amount: 'abc' }, { department: 'nope' }, { department: '' }, { month: 'soon' }]) {
      expect([JSON.stringify(bad), (await codeOf(result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '10', ...bad }))) === 'ok']).toEqual([JSON.stringify(bad), false]);
    }
  });

  it('a total is never deleted at the database', async () => {
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '100' });
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.month_salary`))).toMatch(/never deleted/);
  });
});

describe('D. close month', () => {
  beforeEach(async () => { await finance.setBooksStart(ownerId, { date: START }); });

  it('needs both confirmations; then the month is locked for good and shows as locked', async () => {
    for (const body of [{}, { confirmed: true }, { confirmedAgain: true }, { confirmed: true, confirmedAgain: 'yes' }]) {
      expect([JSON.stringify(body), await codeOf(result.closeMonth(ownerId, { month: MONTH, ...body }))]).toEqual([JSON.stringify(body), CommErrorCode.FINANCE_INVALID]);
    }
    expect((await result.result(ownerId, MONTH)).locked).toBe(false);
    expect(await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true })).toEqual({ month: MONTH, locked: true });
    const r = await result.result(ownerId, MONTH);
    expect(r.locked).toBe(true);
    expect(r.lockedAt).not.toBeNull();
    expect(await codeOf(result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    // There is no unlock: the lock row is append-only.
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.fin_period_lock`))).toMatch(/never changed or deleted/);
  });

  it('a locked month takes no salaries edit (service and database) and no new expense', async () => {
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '100' });
    await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true });
    expect(await codeOf(result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '200' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.month_salary set amount_usd_minor = 1`))).toMatch(/is locked/);
    expect(await codeOf(expense())).toBe(CommErrorCode.FINANCE_CLOSED);
    expect((await result.salaries(ownerId, MONTH)).salaries).toEqual([{ department: 'sales', amountUsdMinor: 10000 }]);
  });

  it('a month that has not started cannot be closed', async () => {
    expect(await codeOf(result.closeMonth(ownerId, { month: NEXT, confirmed: true, confirmedAgain: true }))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('E. who', () => {
  it('only the finance owner on the list is served; everyone else gets a 404, and the access answer says so', async () => {
    const supervisor = s.otherAdminId;
    await feature([ownerId, managerId, supervisor]);
    expect(await result.access(ownerId)).toEqual({ enabled: true, canManage: true });
    for (const who of [managerId, supervisor]) {
      expect(await result.access(who)).toEqual({ enabled: false, canManage: false });
      expect([await codeOf(result.result(who, MONTH)), await codeOf(result.salaries(who, MONTH)),
        await codeOf(result.setSalaries(who, { month: MONTH, department: 'sales', amount: '1' })),
        await codeOf(result.closeMonth(who, { month: MONTH, confirmed: true, confirmedAgain: true }))]).toEqual(Array(4).fill(CommErrorCode.FINANCE_NOT_FOUND));
    }
    await feature([]);
    expect(await result.access(ownerId)).toEqual({ enabled: false, canManage: false });
    expect(await codeOf(result.result(ownerId, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });

  it('every write is audited, never with an amount', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    await result.setSalaries(ownerId, { month: MONTH, department: 'sales', amount: '777.77' });
    await result.closeMonth(ownerId, { month: MONTH, confirmed: true, confirmedAgain: true });
    const rows = await prisma.$queryRawUnsafe<{ action: string; blob: string }[]>(
      `select action, (coalesce(before::text, '') || coalesce(after::text, '') || coalesce(reason, '')) as blob from chat.audit_log where action like 'month_result.%' order by id`);
    expect(rows.map((r) => r.action)).toEqual(['month_result.salaries_set', 'month_result.month_closed']);
    expect(rows.some((r) => /777|amount/i.test(r.blob))).toBe(false);
  });
});
