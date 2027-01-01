/**
 * The month's dollar rate, edited by the owner: every slip of the month that is not approved yet follows the new rate, the ones already
 * submitted to the owner too, in every department. Approved and paid slips keep their own rate; a slip's status does not change; an
 * advance stays in EGP. Synthetic people only; fixed month 2026-11 (its books rate day is 2026-11-30).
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


const FROZEN = 53.819963;
const NEW_RATE = 53.25;
const bonus = (actor: string, staff: string) => engine.addLine(actor, 'staff', staff, { month: MONTH, kind: 'bonus', name: 'USD bonus', amount: '37.50', currency: 'USD' });
const fixRate = (rate: number) => prisma.$executeRawUnsafe(
  `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-30', ${rate}, 'manual', $1::uuid)`, ownerId);

describe('the month rate edit reaches the slips that are not approved', () => {
  beforeEach(async () => {
    await fixRate(FROZEN);
    await bonus(opsMgr, opsStaff);
    await bonus(opsMgr, opsStaff2);
    await bonus(salesMgr, salesStaff);
  });

  it('the example: 4,000 EGP + 37.5 USD frozen at 53.819963 shows 6,018.25; after the edit to 53.25 it shows 5,996.88, and the status stays submitted', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    let slip = await slipOf(opsMgr, opsStaff);
    expect(slip.netMinor).toBe(601825);
    expect(slip.rate).toMatchObject({ egpPerUsd: FROZEN, frozen: true });
    const r = await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    expect(r.rate).toMatchObject({ egpPerUsd: NEW_RATE, source: 'manual' });
    for (const viewer of [opsMgr, ownerId]) {
      slip = await slipOf(viewer, opsStaff);
      expect(slip.netMinor).toBe(599688);
      expect(slip.status).toBe('submitted');
      expect(slip.rate).toMatchObject({ egpPerUsd: NEW_RATE, frozen: true });
    }
  });

  it('a draft, a submitted and a returned slip all read the new rate; the returned one stays returned', async () => {
    await engine.submit(opsMgr, { month: MONTH }); // Operations submitted; Sales stays a draft
    await engine.returnSlip(ownerId, 'staff', opsStaff2, { month: MONTH, note: 'العدد غلط' });
    await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    const submitted = await slipOf(ownerId, opsStaff);
    const returned = await slipOf(ownerId, opsStaff2);
    const draft = await slipOf(ownerId, salesStaff);
    expect(submitted.status).toBe('submitted');
    expect(returned.status).toBe('draft');
    expect(draft.status).toBe('draft');
    expect(submitted.netMinor).toBe(400000 + 199688);
    expect(returned.netMinor).toBe(300000 + 199688);
    expect(draft.netMinor).toBe(300000 + 199688);
    expect(returned.returnNote?.note).toBe('العدد غلط');
  });

  it('more than one department: Operations and Sales both submitted, both follow the edit', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    await engine.submit(salesMgr, { month: MONTH });
    expect((await slipOf(ownerId, salesStaff)).netMinor).toBe(300000 + 201825);
    await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    expect((await slipOf(ownerId, opsStaff)).netMinor).toBe(599688);
    expect((await slipOf(ownerId, salesStaff)).netMinor).toBe(300000 + 199688);
    const subs = await prisma.$queryRawUnsafe<{ rate: string; status: string }[]>(`select rate_egp_per_usd::text as rate, status from chat.payroll_submission order by 1`);
    expect(subs.map((x) => [Number(x.rate), x.status])).toEqual([[NEW_RATE, 'submitted'], [NEW_RATE, 'submitted']]);
  });

  it('an approved and a paid slip keep their rate and amount; the others of the same department follow the edit', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    await engine.approve(ownerId, 'staff', opsStaff, { month: MONTH });
    const [id2] = [opsStaff2];
    await engine.approve(ownerId, 'staff', id2, { month: MONTH });
    await engine.markPaid(ownerId, 'staff', id2, { month: MONTH, amount: '6018.25' });
    await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    const approved = await slipOf(ownerId, opsStaff);
    expect(approved).toMatchObject({ status: 'approved', netMinor: 400000 + 201825 });
    expect(approved.usd?.rateUnitsPerUsd).toBe(FROZEN);
    const paid = await slipOf(ownerId, opsStaff2);
    expect(paid.status).toBe('paid');
    expect(paid.usd?.rateUnitsPerUsd).toBe(FROZEN);
    expect(paid.netMinor).toBe(300000 + 201825);
    // a third person of the department, not approved yet, follows the edit
    const third = await memberOf(opsDept, 'ops_staff3_items');
    await engine.setPayee(ownerId, { kind: 'staff', id: third, dept: 'operations', base: '4000.00', currency: 'EGP', timeKind: 'full' });
    await bonus(ownerId, third);
    expect((await slipOf(ownerId, third)).netMinor).toBe(599688);
  });

  it('a department the owner already approved keeps its record; a withdrawn department just reads the rate of the books', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    await engine.approveDepartment(ownerId, 'operations', { month: MONTH });
    await engine.submit(salesMgr, { month: MONTH });
    await engine.withdraw(salesMgr, salesDept, MONTH);
    await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    const [ops] = await prisma.$queryRawUnsafe<{ rate: string; status: string }[]>(`select rate_egp_per_usd::text as rate, status from chat.payroll_submission`);
    expect(ops.status).toBe('approved');
    expect(Number(ops.rate)).toBe(FROZEN);
    expect((await slipOf(ownerId, opsStaff)).netMinor).toBe(400000 + 201825); // approved
    expect((await slipOf(ownerId, salesStaff)).netMinor).toBe(300000 + 199688); // draft again
  });

  it('an EGP deduction (an advance installment is one) stays in EGP: the new rate does not convert it', async () => {
    await engine.addLine(ownerId, 'staff', opsStaff, { month: MONTH, kind: 'deduction', name: 'advance', amount: '500.00', currency: 'EGP' });
    await engine.submit(opsMgr, { month: MONTH });
    expect((await slipOf(ownerId, opsStaff)).netMinor).toBe(601825 - 50000);
    await engine.setRate(ownerId, { rate: NEW_RATE, month: MONTH });
    expect((await slipOf(ownerId, opsStaff)).netMinor).toBe(599688 - 50000);
  });

  it('only the owner edits the rate, and another month\'s submission is untouched', async () => {
    await engine.submit(opsMgr, { month: MONTH });
    expect(await codeOf(engine.setRate(opsMgr, { rate: 70, month: MONTH }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await engine.setRate(ownerId, { rate: 60, month: NEXT });
    expect((await slipOf(ownerId, opsStaff)).rate?.egpPerUsd).toBe(FROZEN);
  });
});
