/**
 * PD-87 payroll by department items, on the real schema. Synthetic people only; fixed months (2026-11, 2026-12), never "today + N".
 *
 *   A. the Operations examples: seeded only for the owner's Operations department, idempotent, editable and removable
 *   B. each department's own list: no department reads or changes another's; a Teachers member and a plain member get nothing
 *   C. counts and the math: count x amount, converted to EGP, plus base, minus deductions = net; ad-hoc lines in their own currency
 *   D. the rate: frozen with the submission, only the owner overrides it
 *   E. "إرسال للمالك" locks counts, ad-hoc lines, base edits and the items; the owner can still edit
 *   F. the owner returns a department / one person with a note; the manager answers by submitting again
 *   G. a manager never sees or edits their own pay; the base edit keeps history and earlier months
 *   H. who changed what; the teachers' payroll is untouched
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollItemsService } from '../../src/payroll-engine/payroll-items.service';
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
const items = new PayrollItemsService(prisma, g.audit, engine);

const MONTH = '2026-11';
const NEXT = '2026-12';
const RATE = 50; // EGP per USD in the books of November

let s: Scenario;
let ownerId: string;
let opsMgr: string;
let salesMgr: string;
let teachersMgr: string;
let teachersMember: string;
let opsStaff: string;
let opsStaff2: string;
let salesStaff: string;
let opsDept: string;
let salesDept: string;
let teachersDept: string;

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
async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_event, chat.payroll_return, chat.payroll_base_change, chat.payroll_item_count, chat.payroll_item, chat.payroll_submission, chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_payee cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
}
const setConfig = (value: unknown) => prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify(value));
const seedExamples = async () => (await prisma.$queryRawUnsafe<{ n: number }[]>(`select chat.payroll_item_seed_operations() as n`))[0].n;
const itemsOf = async (actor: string, dept: string) => (await items.list(actor, dept)).items;
async function addItem(actor: string, dept: string, name: string, kind: string, amount: string, currency: string) {
  const r = await items.create(actor, { departmentId: dept, name, kind, amount, currency });
  return r.items.find((i) => i.name === name)!.id;
}
const nameOf = async (id: string) => (await prisma.$queryRawUnsafe<{ name: string }[]>(`select name from chat.staff where id = $1::uuid`, id))[0].name;
const slipOf = async (actor: string, staff: string, month = MONTH) => (await engine.slip(actor, 'staff', staff, month)).slip;
const line = <L extends { key: string }>(slip: { lines: L[] }, key: string) => slip.lines.filter((l) => l.key === key);

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setConfig({ staff: [] }); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_items');
  opsMgr = s.managerId;
  salesMgr = await seedManagerOf(prisma, 'sales', 'sales_manager_items');
  teachersMgr = await seedManagerOf(prisma, 'teachers', 'teachers_manager_items');
  opsDept = await deptIdOf(opsMgr);
  salesDept = await deptIdOf(salesMgr);
  teachersDept = await deptIdOf(teachersMgr);
  teachersMember = await memberOf(teachersDept, 'teachers_member_items');
  opsStaff = await memberOf(opsDept, 'ops_staff_items');
  opsStaff2 = await memberOf(opsDept, 'ops_staff2_items');
  salesStaff = await memberOf(salesDept, 'sales_staff_items');
  await setConfig({ staff: [ownerId] });
  await prisma.$executeRawUnsafe(
    `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', ${RATE}, 'manual', $1::uuid)`, ownerId);
  await engine.setPayee(ownerId, { kind: 'staff', id: opsMgr, dept: 'operations', base: '9000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff, dept: 'operations', base: '4000.00', currency: 'EGP', timeKind: 'full' });
  await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff2, dept: 'operations', base: '3000.00', currency: 'EGP', timeKind: 'part' });
  await engine.setPayee(salesMgr, { kind: 'staff', id: salesStaff, dept: 'sales', base: '3000.00', currency: 'EGP', timeKind: 'part' });
});

describe('A. the Operations examples', () => {
  it('seeds exactly the three examples, for Operations only, and a second run adds nothing', async () => {
    expect(await itemsOf(opsMgr, opsDept)).toEqual([]); // the migration ran on an empty database: nothing until the seed runs on existing data
    expect(await seedExamples()).toBe(3);
    expect(await seedExamples()).toBe(0);
    const ops = await itemsOf(opsMgr, opsDept);
    expect(ops.map((i) => [i.name, i.kind, i.amountMinor, i.currency])).toEqual([
      ['اشتراك 3 شهور', 'bonus', 100, 'USD'], ['اشتراك 6 شهور', 'bonus', 200, 'USD'], ['طالب جديد', 'bonus', 100, 'USD'],
    ]);
    expect(await itemsOf(salesMgr, salesDept)).toEqual([]);
    expect(await itemsOf(teachersMgr, teachersDept)).toEqual([]);
    expect(await itemsOf(ownerId, salesDept)).toEqual([]);
  });
  it('an organization with no owner gets none; the examples stay editable and a removed one is not brought back', async () => {
    const org2 = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.organization (id, slug, display_name) values ($1::uuid, $2, 'org_two_items')`, org2, `pd087-${org2.slice(0, 8)}`);
    await prisma.$executeRawUnsafe(`insert into chat.department (kind, display_name, organization_id) values ('operations', 'ops two', $1::uuid)`, org2);
    expect(await seedExamples()).toBe(3);
    expect(Number((await prisma.$queryRawUnsafe<{ n: bigint }[]>(`select count(*) as n from chat.payroll_item i join chat.department d on d.id = i.department_id where d.organization_id = $1::uuid`, org2))[0].n)).toBe(0);
    await prisma.$executeRawUnsafe(`delete from chat.department where organization_id = $1::uuid`, org2);
    await prisma.$executeRawUnsafe(`delete from chat.organization where id = $1::uuid`, org2);
    const ops = await itemsOf(opsMgr, opsDept);
    const renamed = await items.update(opsMgr, ops[0].id, { name: 'اشتراك 3 شهور جديد', amount: '1.50', currency: 'EGP' });
    expect(renamed.items[0]).toMatchObject({ name: 'اشتراك 3 شهور جديد', amountMinor: 150, currency: 'EGP' });
    await items.remove(opsMgr, ops[1].id);
    expect((await itemsOf(opsMgr, opsDept)).map((i) => i.name)).toEqual(['اشتراك 3 شهور جديد', 'طالب جديد']);
    expect(await seedExamples()).toBe(0); // the removed example stays removed
  });
});

describe('B. each department has its own list', () => {
  it('a manager reads and changes only their own department; the owner any; a Teachers member, a plain member and an outsider none', async () => {
    await seedExamples();
    const salesItem = await addItem(salesMgr, salesDept, 'عميل جديد', 'bonus', '10.00', 'EGP');
    expect((await itemsOf(salesMgr, salesDept)).map((i) => i.name)).toEqual(['عميل جديد']);
    expect((await itemsOf(opsMgr, opsDept)).map((i) => i.name)).not.toContain('عميل جديد');
    expect(await codeOf(items.list(salesMgr, opsDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.list(opsMgr, salesDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.create(salesMgr, { departmentId: opsDept, name: 'x', kind: 'bonus', amount: '1', currency: 'EGP' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    const opsItem = (await itemsOf(opsMgr, opsDept))[0].id;
    expect(await codeOf(items.update(salesMgr, opsItem, { amount: '9.00' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.remove(opsMgr, salesItem))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await itemsOf(ownerId, opsDept)).length).toBe(3);
    // not in the department's payroll at all
    expect(await codeOf(items.list(teachersMember, teachersDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.list(teachersMember, opsDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.list(opsStaff, opsDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(items.list(s.parentId, opsDept))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('a department\'s items reach only its own people: an Operations item is not on a Sales slip and cannot be counted there', async () => {
    await seedExamples();
    const opsItem = (await itemsOf(opsMgr, opsDept))[0].id;
    expect((await slipOf(salesMgr, salesStaff)).items).toEqual([]);
    expect(await codeOf(engine.setCounts(salesMgr, 'staff', salesStaff, { month: MONTH, counts: [{ itemId: opsItem, count: 2 }] }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await slipOf(opsMgr, opsStaff)).items.map((i) => i.name)).toEqual(['اشتراك 3 شهور', 'اشتراك 6 شهور', 'طالب جديد']);
  });
  it('validates a name, a type, an amount, a currency and a duplicate name', async () => {
    const base = { departmentId: opsDept, name: 'بند', kind: 'bonus', amount: '5.00', currency: 'EGP' };
    for (const bad of [{ name: '' }, { kind: 'gift' }, { amount: '0' }, { amount: '1.234' }, { currency: 'SAR' }, { currency: 'eur' }]) {
      expect(await codeOf(items.create(opsMgr, { ...base, ...bad }))).toBe(CommErrorCode.FINANCE_INVALID);
    }
    await items.create(opsMgr, base);
    expect(await codeOf(items.create(opsMgr, base))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('C. counts and the math', () => {
  it('count x amount converted to EGP, plus the base, minus deductions; each line by its name with its original currency', async () => {
    await seedExamples();
    const [three, six] = await itemsOf(opsMgr, opsDept);
    const late = await addItem(opsMgr, opsDept, 'تأخير', 'deduction', '20.00', 'EGP');
    const kpi = await addItem(opsMgr, opsDept, 'تقييم الجودة', 'kpi', '2.50', 'AED');
    const r = await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 3 }, { itemId: six.id, count: 2 }, { itemId: late, count: 4 }, { itemId: kpi, count: 2 }] });
    const lines = r.slip.lines;
    const byName = (n: string) => lines.find((l) => l.detail.name === n)!;
    expect(byName('اشتراك 3 شهور')).toMatchObject({ key: 'item', sign: 1, amountMinor: 3 * 100 * RATE, detail: { count: 3, currency: 'USD', unitMinor: 100, originalMinor: 300 } });
    expect(byName('اشتراك 6 شهور').amountMinor).toBe(2 * 200 * RATE);
    expect(byName('تأخير')).toMatchObject({ sign: -1, amountMinor: 4 * 2000, detail: { currency: 'EGP' } });
    expect(byName('تقييم الجودة').amountMinor).toBe(Math.round((2 * 250) / 3.6725 * RATE)); // AED is fixed per USD; converted once
    expect(r.slip.currency).toBe('EGP');
    expect(r.slip.netMinor).toBe(400000 + 15000 + 20000 - 8000 + Math.round((2 * 250) / 3.6725 * RATE));
    // an item with no count adds nothing; counts are per person
    expect(lines.some((l) => l.detail.name === 'طالب جديد')).toBe(false);
    expect((await slipOf(opsMgr, opsStaff2)).netMinor).toBe(300000);
    // setting a count to 0 takes the line away
    const again = await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: six.id, count: 0 }] });
    expect(again.slip.lines.some((l) => l.detail.name === 'اشتراك 6 شهور')).toBe(false);
  });
  it('an ad-hoc line is for that one person only, in its own currency, with a reason, and can be removed', async () => {
    await seedExamples();
    const r1 = await engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'deduction', name: 'خصم 200 ج.م', amount: '200.00', currency: 'EGP', reason: 'غياب بدون إذن' });
    const l = line(r1.slip, 'deduction')[0];
    expect(l).toMatchObject({ amountMinor: 20000, detail: { name: 'خصم 200 ج.م', reason: 'غياب بدون إذن', currency: 'EGP', source: 'manual' } });
    expect(r1.slip.netMinor).toBe(380000);
    const r2 = await engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'kpi', name: 'مكافأة ممتاز', amount: '10.00', currency: 'USD', reason: 'ممتاز' });
    expect(r2.slip.netMinor).toBe(380000 + 10 * 100 * RATE);
    expect((await slipOf(opsMgr, opsStaff2)).netMinor).toBe(300000);
    expect((await engine.removeLine(opsMgr, String(l.detail.id))).slip.netMinor).toBe(400000 + 50000);
    expect(await codeOf(engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'bonus', name: 'x', amount: '1.00', currency: 'SAR' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });
  it('a base in USD is paid in EGP at the rate; an old-style line without a currency reads in the file\'s currency', async () => {
    await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff2, dept: 'operations', base: '100.00', currency: 'USD', timeKind: 'part', month: MONTH });
    const slip = await slipOf(opsMgr, opsStaff2);
    expect(slip.currency).toBe('EGP');
    expect(line(slip, 'base')[0]).toMatchObject({ amountMinor: 100 * 100 * RATE, detail: { originalMinor: 10000, originalCurrency: 'USD' } });
    const row = (await prisma.$queryRawUnsafe<{ id: string }[]>(`select id::text from chat.payroll_payee where staff_id = $1::uuid`, opsStaff2))[0].id;
    await prisma.$executeRawUnsafe(`insert into chat.payroll_line (payee_id, month, kind, amount_minor, reason, created_by) values ($1::uuid, '2026-11-01', 'bonus', 200, 'old shape', $2::uuid)`, row, opsMgr);
    expect((await slipOf(opsMgr, opsStaff2)).netMinor).toBe(100 * 100 * RATE + 2 * 100 * RATE); // a line written before PD-87 is in the file's currency (USD here)
  });
  it('a manager enters counts for their people only; a Sales manager cannot reach an Operations person', async () => {
    const [three] = await (async () => { await seedExamples(); return itemsOf(opsMgr, opsDept); })();
    expect(await codeOf(engine.setCounts(salesMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 1 }] }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: -1 }] }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 1.5 }] }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [] }))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('D. the exchange rate', () => {
  it('freezes with the submission; only the owner overrides it', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 2 }] });
    expect((await slipOf(opsMgr, opsStaff)).rate).toMatchObject({ egpPerUsd: RATE, frozen: false, source: 'manual' });
    await engine.submit(opsMgr, { month: MONTH });
    expect((await slipOf(opsMgr, opsStaff)).rate).toMatchObject({ egpPerUsd: RATE, frozen: true });
    // the owner overrides the books' rate: the submitted department keeps the rate it was submitted with; another department reads the new one
    expect(await codeOf(engine.setRate(opsMgr, { rate: 70 }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.setRate(ownerId, { rate: 0 }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect((await engine.rate(opsMgr, MONTH)).canOverride).toBe(false);
    await prisma.$executeRawUnsafe(`insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-20', 60, 'manual', $1::uuid)`, ownerId);
    expect((await slipOf(opsMgr, opsStaff)).netMinor).toBe(400000 + 2 * 100 * RATE);
    expect((await slipOf(ownerId, opsStaff)).netMinor).toBe(400000 + 2 * 100 * RATE);
    // approved at the frozen rate, which the slip keeps
    await engine.approve(ownerId, 'staff', opsStaff, { month: MONTH });
    const approved = await slipOf(ownerId, opsStaff);
    expect(approved.status).toBe('approved');
    expect(approved.usd?.rateUnitsPerUsd).toBe(RATE);
    expect(approved.netMinor).toBe(400000 + 2 * 100 * RATE);
    expect(await engine.rate(ownerId, MONTH)).toMatchObject({ canOverride: true, rate: { egpPerUsd: 60 } });
  });
  it('the owner\'s override is a manual rate for the books of the month and is audited', async () => {
    const r = await engine.setRate(ownerId, { rate: '63.5', month: MONTH, note: 'bank rate' });
    expect(r.rate).toMatchObject({ egpPerUsd: 63.5, source: 'manual', date: '2026-11-30' });
    expect((await slipOf(ownerId, opsStaff2)).rate?.egpPerUsd).toBe(63.5);
    const [a] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`select count(*) as n from chat.audit_log where action = 'finance.rate_overridden'`);
    expect(Number(a.n)).toBeGreaterThanOrEqual(1);
  });
});

describe('E. إرسال للمالك locks the lines', () => {
  it('locks counts, ad-hoc lines, base edits and the items for the manager; the owner still edits; withdrawing opens it again', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 1 }] });
    await engine.submit(opsMgr, { month: MONTH });
    const closed = CommErrorCode.FINANCE_CLOSED;
    expect(await codeOf(engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 5 }] }))).toBe(closed);
    expect(await codeOf(engine.addLine(opsMgr, 'staff', opsStaff, { month: MONTH, kind: 'deduction', name: 'x', amount: '1.00' }))).toBe(closed);
    expect(await codeOf(engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff, dept: 'operations', base: '9999.00', currency: 'EGP', timeKind: 'full', month: MONTH }))).toBe(closed);
    expect(await codeOf(items.update(opsMgr, three.id, { amount: '9.00' }))).toBe(closed);
    expect(await codeOf(items.remove(opsMgr, three.id))).toBe(closed);
    expect(await codeOf(items.create(opsMgr, { departmentId: opsDept, name: 'جديد', kind: 'bonus', amount: '1', currency: 'EGP' }))).toBe(closed);
    expect((await slipOf(opsMgr, opsStaff)).canInput).toBe(false);
    // the owner can still edit
    const r = await engine.setCounts(ownerId, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 4 }] });
    expect(r.slip.netMinor).toBe(400000 + 4 * 100 * RATE);
    await engine.withdraw(opsMgr, opsDept, MONTH);
    expect((await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 5 }] })).slip.netMinor).toBe(400000 + 5 * 100 * RATE);
  });
  it('an approved slip is read-only: counts cannot change (the database says so too)', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 1 }] });
    await engine.approve(ownerId, 'staff', opsStaff, { month: MONTH });
    expect(await codeOf(engine.setCounts(ownerId, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 2 }] }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await expect(prisma.$executeRawUnsafe(`update chat.payroll_item_count set count = 9`)).rejects.toThrow(/approved/);
  });
});

describe('F. the owner returns a department or one person, with a note', () => {
  it('returns the whole department: the manager reads the note, edits, and submitting clears it', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.returnDepartment(opsMgr, 'operations', { month: MONTH, note: 'x' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.returnDepartment(ownerId, 'operations', { month: MONTH, note: '' }))).toBe(CommErrorCode.FINANCE_INVALID);
    await engine.returnDepartment(ownerId, 'operations', { month: MONTH, note: 'راجع الخصومات' });
    const list = await engine.list(opsMgr, 'operations', MONTH);
    expect(list.departments[0]).toMatchObject({ status: 'open', canSubmit: true, returnNote: { note: 'راجع الخصومات', scope: 'department' } });
    expect((await slipOf(opsMgr, opsStaff)).returnNote?.note).toBe('راجع الخصومات');
    expect((await slipOf(opsMgr, opsStaff)).canInput).toBe(true);
    await engine.submit(opsMgr, { month: MONTH });
    expect((await engine.list(opsMgr, 'operations', MONTH)).departments[0].returnNote).toBeNull();
  });
  it('returns one person: only they are open again; the rest stay locked; submitting again answers it; the department approval skips them until then', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    await engine.returnSlip(ownerId, 'staff', opsStaff, { month: MONTH, note: 'العدد غلط' });
    const a = await slipOf(opsMgr, opsStaff);
    expect(a).toMatchObject({ canInput: true, returnNote: { note: 'العدد غلط', scope: 'person' } });
    expect((await slipOf(opsMgr, opsStaff2)).canInput).toBe(false);
    const done = await engine.approveDepartment(ownerId, 'operations', { month: MONTH });
    expect(done.approved).toBe(1);
    expect(done.skipped.map((x) => x.name)).toEqual(['ops_staff_items']);
    await engine.submit(opsMgr, { month: MONTH });
    expect((await slipOf(opsMgr, opsStaff)).returnNote).toBeNull();
    expect((await slipOf(opsMgr, opsStaff)).canInput).toBe(false);
    expect((await engine.approve(ownerId, 'staff', opsStaff, { month: MONTH })).slip.status).toBe('approved');
    expect(await codeOf(engine.returnSlip(ownerId, 'staff', opsStaff, { month: MONTH, note: 'late' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
  it('cannot return what was not submitted, a manager\'s own pay, or an approved department; a manager cannot return', async () => {
    expect(await codeOf(engine.returnSlip(ownerId, 'staff', opsStaff, { month: MONTH, note: 'n' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(engine.returnDepartment(ownerId, 'operations', { month: MONTH, note: 'n' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.returnSlip(opsMgr, 'staff', opsStaff, { month: MONTH, note: 'n' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(engine.returnSlip(ownerId, 'staff', opsMgr, { month: MONTH, note: 'n' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await engine.approveDepartment(ownerId, 'operations', { month: MONTH });
    expect(await codeOf(engine.returnDepartment(ownerId, 'operations', { month: MONTH, note: 'n' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('G. a manager never sees or edits their own pay; the base edit keeps its history', () => {
  it('the manager\'s own slip, its counts and its lines are not reachable (404); the owner sets it', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    const mgrName = await nameOf(opsMgr);
    expect(mgrName).toBeTruthy();
    expect(await codeOf(engine.slip(opsMgr, 'staff', opsMgr, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setCounts(opsMgr, 'staff', opsMgr, { month: MONTH, counts: [{ itemId: three.id, count: 1 }] }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.addLine(opsMgr, 'staff', opsMgr, { month: MONTH, kind: 'bonus', name: 'x', amount: '1.00' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setPayee(opsMgr, { kind: 'staff', id: opsMgr, dept: 'operations', base: '99999.00', currency: 'EGP', timeKind: 'full' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    const list = await engine.list(opsMgr, 'operations', MONTH);
    expect(JSON.stringify(list)).not.toContain('9000');
    expect(list.slips.map((x) => x.payee.id).sort()).toEqual([opsStaff, opsStaff2].sort());
    // the owner alone sets and enters the manager's pay (a manager is not counted against the department's items)
    const own = await engine.addLine(ownerId, 'staff', opsMgr, { month: MONTH, kind: 'bonus', name: 'مكافأة المدير', amount: '100.00', currency: 'EGP' });
    expect(own.slip.netMinor).toBe(900000 + 10000);
    expect(await codeOf(engine.setCounts(ownerId, 'staff', opsMgr, { month: MONTH, counts: [{ itemId: three.id, count: 2 }] }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    // an item of the department's own list on the manager's slip does not show it to them either
    expect(await codeOf(engine.slip(opsMgr, 'staff', opsMgr, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('a base edit applies from its month on, earlier months keep theirs, and it is recorded with who made it; the next month starts from the file', async () => {
    await engine.setPayee(opsMgr, { kind: 'staff', id: opsStaff, dept: 'operations', base: '5000.00', currency: 'EGP', timeKind: 'full', month: NEXT });
    expect(line(await slipOf(opsMgr, opsStaff, MONTH), 'base')[0].amountMinor).toBe(400000);
    expect(line(await slipOf(opsMgr, opsStaff, NEXT), 'base')[0].amountMinor).toBe(500000);
    expect(line(await slipOf(opsMgr, opsStaff, '2027-03'), 'base')[0].amountMinor).toBe(500000); // repeats every month, no re-entry
    const [row] = await prisma.$queryRawUnsafe<{ base_minor: bigint }[]>(`select base_minor from chat.payroll_payee where staff_id = $1::uuid`, opsStaff);
    expect(Number(row.base_minor)).toBe(500000);
    const changes = await prisma.$queryRawUnsafe<{ by_staff_id: string; prior_base_minor: bigint; base_minor: bigint }[]>(`select by_staff_id::text, prior_base_minor, base_minor from chat.payroll_base_change`);
    expect(changes).toHaveLength(1);
    expect(changes[0].by_staff_id).toBe(opsMgr);
    const act = (await slipOf(ownerId, opsStaff, NEXT)).activity.find((a) => a.action === 'base_changed')!;
    expect(act).toMatchObject({ byName: await nameOf(opsMgr), detail: { fromMinor: 400000, toMinor: 500000 } });
    // an approved month refuses a base edit for it
    await engine.approve(ownerId, 'staff', opsStaff, { month: NEXT });
    expect(await codeOf(engine.setPayee(ownerId, { kind: 'staff', id: opsStaff, dept: 'operations', base: '6000.00', currency: 'EGP', timeKind: 'full', month: NEXT }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('H. who changed what; the teachers\' payroll is untouched', () => {
  it('the slip lists who changed what to whoever may open it, and nobody else', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 2 }] });
    await engine.setCounts(ownerId, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 3 }] });
    const act = (await slipOf(opsMgr, opsStaff)).activity.filter((a) => a.action === 'count_set');
    expect(act.map((a) => [a.byName, a.detail.item, a.detail.from, a.detail.to])).toEqual([
      [await nameOf(opsMgr), 'اشتراك 3 شهور', 0, 2], ['owner_items', 'اشتراك 3 شهور', 2, 3],
    ]);
    expect(await codeOf(engine.slip(salesMgr, 'staff', opsStaff, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.slip(teachersMember, 'staff', opsStaff, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
  it('events cannot be edited or deleted', async () => {
    await seedExamples();
    const [three] = await itemsOf(opsMgr, opsDept);
    await engine.setCounts(opsMgr, 'staff', opsStaff, { month: MONTH, counts: [{ itemId: three.id, count: 2 }] });
    await expect(prisma.$executeRawUnsafe(`update chat.payroll_event set action = 'x_x'`)).rejects.toThrow(/never changed/);
    await expect(prisma.$executeRawUnsafe(`delete from chat.payroll_event`)).rejects.toThrow(/never changed/);
  });
  it('a Teachers member still sees the teachers\' payroll and no department items; counts do not apply to a teacher', async () => {
    expect((await engine.access(teachersMember)).departments.map((d) => d.dept)).toEqual(['teaching']);
    const list = await engine.list(teachersMember, 'teaching', MONTH);
    expect(list.departments.every((d) => d.canManageItems === false)).toBe(true);
    expect(await codeOf(engine.list(teachersMember, 'operations', MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(engine.setCounts(teachersMember, 'teacher', s.teacherId, { month: MONTH, counts: [{ itemId: randomUUID(), count: 1 }] }))).not.toBe('ok');
    const ownerList = await engine.list(ownerId, 'operations', MONTH);
    expect(ownerList.departments.every((d) => d.canManageItems)).toBe(true);
    expect((await engine.list(opsMgr, 'operations', MONTH)).departments[0].canManageItems).toBe(true);
  });
});
