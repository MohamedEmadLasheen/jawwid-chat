/**
 * PD-84 payroll phase 7 on the real schema: the Sales commission, the Operations renewal / cross-sale bonuses, computed from PAID
 * subscriptions (chat.learner_subscription), flowing into the payroll slip. Synthetic people; a fixed past month (2026-11).
 *
 *   A. a new paid subscriber = the child's first paid subscription (Sales owner of the family); nothing else counts
 *   B. rates the owner has not set: the line is 0 and flagged, never a guessed number
 *   C. rates set: count x rate at the month's rate; approval freezes it and records each subscription; once only; un-approve releases
 *   D. Operations: 3- and 6-month renewals by the child's supervisor; the cross-sale marker
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { PayrollTabsService } from '../../src/payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from '../../src/payroll-engine/payroll-engine.service';
import { PayrollAwardsService } from '../../src/payroll-engine/payroll-awards.service';
import { TeacherPayFeedReader } from '../../src/teacher-file/teacher-pay-feed.reader';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

process.env.PAYROLL_AUTOMATIC_AWARDS = 'on'; // these specs cover the automatic awards, which are off by default (owner, 2026-12-29)
jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const out = new MoneyOutService(prisma, g.identity, g.audit, {} as never);
const pay = new TeacherPayFeedReader(prisma);
const tabs = new PayrollTabsService(prisma, g.identity, g.audit, out);
const engine = new PayrollEngineService(prisma, g.audit, tabs, pay);
const awards = new PayrollAwardsService(prisma, g.audit, engine);

const MONTH = '2026-11';
let s: Scenario;
let ownerId: string;
let salesMgr: string;
let salesRep: string;
let otherSalesRep: string;
let opsSup: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const setFlag = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.payroll_tabs'`, JSON.stringify({ staff }));
async function staffMember(kind: string, name: string): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, $2, 'admin', true)`, id, name);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, organization_id, id, 'supervisor' from chat.department where kind = $2`, id, kind);
  return id;
}
/**
 * A subscription created at a fixed instant. The ledger stamps created_at itself (trigger), so the guard is switched off for the one
 * insert: the fixture stands in for the payment that created it. `paid`: an instalment plan (a paid source); `backfill`: carried over.
 */
async function sub(learnerId: string, at: string, opts: { months?: number | null; source?: 'instalment_plan' | 'backfill' | 'staff'; voided?: boolean } = {}): Promise<string> {
  const id = randomUUID();
  const source = opts.source ?? 'instalment_plan';
  const [l] = await prisma.$queryRawUnsafe<{ family_id: string; organization_id: string }[]>(`select family_id::text, organization_id::text from chat.learner where id = $1::uuid`, learnerId);
  await prisma.$transaction([
    prisma.$executeRawUnsafe(`alter table chat.learner_subscription disable trigger learner_subscription_guard`),
    prisma.$executeRawUnsafe(
      `insert into chat.learner_subscription (id, organization_id, learner_id, family_id, plan_months, lessons_included, starts_on, source, plan_ref, created_by, created_at, voided_at, void_reason)
       values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, 12, '2026-11-01', $6, $7::uuid, $8::uuid, $9::timestamptz, $10::timestamptz, $11)`,
      id, l.organization_id, learnerId, l.family_id, opts.months === undefined ? 1 : opts.months, source, source === 'instalment_plan' ? randomUUID() : null,
      source === 'instalment_plan' || source === 'staff' ? ownerId : null, at, opts.voided ? at : null, opts.voided ? 'refund' : null),
    prisma.$executeRawUnsafe(`alter table chat.learner_subscription enable trigger learner_subscription_guard`),
  ]);
  return id;
}
async function salesOwner(familyId: string, staffId: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.family_sales_owner (family_id, organization_id, staff_id, assigned_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)
     on conflict (family_id) do update set staff_id = excluded.staff_id`, familyId, staffId, ownerId);
}
async function supervisor(learnerId: string, staffId: string) {
  await prisma.$executeRawUnsafe(
    `insert into chat.learner_supervision (learner_id, organization_id, supervisor_id, assigned_by) values ($1::uuid, chat.default_organization_id(), $2::uuid, $3::uuid)
     on conflict (learner_id) do update set supervisor_id = excluded.supervisor_id`, learnerId, staffId, ownerId);
}
const setRates = (body: Record<string, unknown>) => engine.setSettings(ownerId, body);
const slipOf = async (who: string, id: string) => (await engine.slip(who, 'staff', id, MONTH)).slip;
const line = (slip: { lines: { key: string; amountMinor: number; detail: Record<string, unknown> }[] }, key: string) => slip.lines.filter((l) => l.key === key);

async function clean() {
  await prisma.$executeRawUnsafe(`truncate chat.payroll_award, chat.payroll_cross_sell, chat.payroll_slip_history, chat.payroll_advance_deduction, chat.payroll_slip, chat.payroll_advance, chat.payroll_line, chat.payroll_month_input, chat.payroll_name_request, chat.payroll_payee, chat.salary_entry_history, chat.salary_entry, chat.month_salary, chat.fin_view_log, chat.teacher_pay_adjustment, chat.teacher_pay_terms, chat.teacher_pay_default, chat.teacher_violation, chat.trial_outcome, chat.learner_subscription, chat.family_sales_owner cascade`);
  await prisma.$executeRawUnsafe(`truncate chat.fin_period_lock`);
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  await prisma.$executeRawUnsafe(`delete from chat.config where key = 'payroll.rates'`);
}
beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => { await clean(); await setFlag([]); await prisma.$disconnect(); });
beforeEach(async () => {
  await clean();
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_p7');
  salesMgr = await seedManagerOf(prisma, 'sales', 'manager_sales_p7');
  salesRep = await staffMember('sales', 'sales_rep_p7');
  otherSalesRep = await staffMember('sales', 'sales_rep_other_p7');
  opsSup = await staffMember('operations', 'ops_supervisor_p7');
  await setFlag([ownerId, salesMgr]);
  await prisma.$executeRawUnsafe(
    `insert into chat.fin_fx_rate (currency, rate_date, units_per_usd, source, created_by) values ('EGP', '2026-11-01', 50, 'manual', $1::uuid)`, ownerId);
  await engine.setPayee(ownerId, { kind: 'staff', id: salesRep, dept: 'sales', base: '8000.00' });
  await engine.setPayee(ownerId, { kind: 'staff', id: otherSalesRep, dept: 'sales', base: '8000.00' });
  await engine.setPayee(ownerId, { kind: 'staff', id: opsSup, dept: 'operations', base: '9000.00' });
  await salesOwner(s.familyId, salesRep);
  await supervisor(s.learnerId, opsSup);
  await supervisor(s.secondLearnerId, opsSup);
});

describe('A. a new paid subscriber', () => {
  it('is the child\'s first paid subscription, on the family\'s Sales owner; later ones, voided, free and out-of-month ones are not', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    await sub(s.learnerId, '2026-11-03T10:00:00Z'); // first paid: new
    await sub(s.learnerId, '2026-11-20T10:00:00Z', { months: 3 }); // renewal: not a new subscriber
    await sub(s.secondLearnerId, '2026-11-04T10:00:00Z', { voided: true }); // refunded: nothing
    await sub(s.secondLearnerId, '2026-11-05T10:00:00Z', { source: 'staff' }); // free exception: not paid
    await sub(s.secondLearnerId, '2026-10-30T10:00:00Z'); // October: another month
    const slip = await slipOf(salesMgr, salesRep);
    const c = line(slip, 'sales_commission');
    expect(c).toHaveLength(1);
    expect(c[0]).toMatchObject({ amountMinor: 25000, detail: { count: 1, usdMinor: 500, perMinor: 25000, rateSet: true } }); // USD 5 x 50
    expect(slip.netMinor).toBe(800000 + 25000);
    // The same month for the family's second child: the October subscription is its first, so November has nothing new for it.
    expect(line(await slipOf(salesMgr, otherSalesRep), 'sales_commission')).toHaveLength(0);
  });
  it('a carried-over (backfill) subscription before it makes the first payment here a renewal, not a new subscriber', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    await sub(s.learnerId, '2026-06-01T10:00:00Z', { source: 'backfill' });
    await sub(s.learnerId, '2026-11-03T10:00:00Z');
    expect(line(await slipOf(salesMgr, salesRep), 'sales_commission')).toHaveLength(0);
  });
  it('another Sales person sees none of it; a Sales manager sees only the sales department', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    await sub(s.learnerId, '2026-11-03T10:00:00Z');
    expect(line(await slipOf(salesMgr, otherSalesRep), 'sales_commission')).toHaveLength(0);
    expect(await codeOf(engine.slip(salesMgr, 'staff', opsSup, MONTH))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('B. a rate nobody set', () => {
  it('shows the count with a 0 amount and the warning rate_not_set; it can be approved and records nothing, so the rate can still be set', async () => {
    await sub(s.learnerId, '2026-11-03T10:00:00Z');
    const slip = await slipOf(salesMgr, salesRep);
    expect(line(slip, 'sales_commission')[0]).toMatchObject({ amountMinor: 0, detail: { count: 1, rateSet: false, usdMinor: null } });
    expect(slip.warnings).toContainEqual({ code: 'rate_not_set', count: 1 });
    expect(slip.netMinor).toBe(800000);
    await engine.approve(ownerId, 'staff', salesRep, { month: MONTH });
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.payroll_award`);
    expect(n).toBe(0);
  });
  it('the owner sets the rates; nobody else; null unsets one', async () => {
    expect(await codeOf(engine.setSettings(salesMgr, { salesCommissionUsdMinor: 500 }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect((await setRates({ salesCommissionUsdMinor: 500, renewal3mUsdMinor: 200 })).rates).toMatchObject({ salesCommissionUsdMinor: 500, renewal3mUsdMinor: 200, renewal6mUsdMinor: null });
    expect((await engine.settings(salesMgr)).rates.salesCommissionUsdMinor).toBe(500);
    expect((await setRates({ salesCommissionUsdMinor: null })).rates.salesCommissionUsdMinor).toBeNull();
  });
});

describe('C. approval freezes the bonus and a subscription pays once', () => {
  it('approve records the subscription; the frozen line does not move when the rate or the owner changes; another person gets nothing for it', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    const a = await sub(s.learnerId, '2026-11-03T10:00:00Z');
    const approved = (await engine.approve(ownerId, 'staff', salesRep, { month: MONTH })).slip;
    expect(approved).toMatchObject({ status: 'approved', netMinor: 825000 });
    const rec = await prisma.$queryRawUnsafe<{ subscription_id: string; kind: string; staff_id: string; amount_minor: bigint }[]>(`select subscription_id::text, kind, staff_id::text, amount_minor from chat.payroll_award`);
    expect(rec).toEqual([{ subscription_id: a, kind: 'sales_commission', staff_id: salesRep, amount_minor: 25000n }]);
    await setRates({ salesCommissionUsdMinor: 9900 });
    expect((await slipOf(ownerId, salesRep)).netMinor).toBe(825000);
    // The family changes hands: the new owner's draft does not pay the same subscription again.
    await salesOwner(s.familyId, otherSalesRep);
    expect(line(await slipOf(salesMgr, otherSalesRep), 'sales_commission')).toHaveLength(0);
    // Un-approved: the award is released, and the (now current) owner's draft earns it, at the current rate.
    await engine.unapprove(ownerId, 'staff', salesRep, { month: MONTH, reason: 'recheck' });
    expect(await prisma.$queryRawUnsafe(`select 1 from chat.payroll_award`)).toHaveLength(0);
    expect(line(await slipOf(salesMgr, otherSalesRep), 'sales_commission')[0].amountMinor).toBe(495000);
  });
  it('the database refuses a second award of the same subscription', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    await sub(s.learnerId, '2026-11-03T10:00:00Z');
    await engine.approve(ownerId, 'staff', salesRep, { month: MONTH });
    await expect(prisma.$executeRawUnsafe(
      `insert into chat.payroll_award (subscription_id, kind, slip_id, staff_id, amount_minor) select subscription_id, kind, slip_id, staff_id, amount_minor from chat.payroll_award`)).rejects.toThrow();
  });
  it('a locked month cannot be approved (nothing is recorded)', async () => {
    await setRates({ salesCommissionUsdMinor: 500 });
    await sub(s.learnerId, '2026-11-03T10:00:00Z');
    await prisma.$executeRawUnsafe(`insert into chat.fin_period_lock (organization_id, month, locked_by) values (chat.default_organization_id(), '2026-11-01', $1::uuid)`, ownerId);
    expect(await codeOf(engine.approve(ownerId, 'staff', salesRep, { month: MONTH }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await prisma.$queryRawUnsafe(`select 1 from chat.payroll_award`)).toHaveLength(0);
  });
});

describe('D. Operations: renewals and the cross-sale marker', () => {
  beforeEach(async () => {
    await setRates({ renewal3mUsdMinor: 200, renewal6mUsdMinor: 400, crossSellUsdMinor: 300 });
  });
  it('3- and 6-month renewals pay the child\'s supervisor; 1 and 12 months and a first subscription pay Operations nothing', async () => {
    await sub(s.learnerId, '2026-09-01T10:00:00Z'); // first, in September
    await sub(s.learnerId, '2026-11-02T10:00:00Z', { months: 3 });
    await sub(s.learnerId, '2026-11-09T10:00:00Z', { months: 6 });
    await sub(s.learnerId, '2026-11-10T10:00:00Z', { months: 1 });
    await sub(s.learnerId, '2026-11-11T10:00:00Z', { months: 12 });
    await sub(s.secondLearnerId, '2026-11-12T10:00:00Z', { months: 6 }); // first of this child: a new subscriber, Sales' not Operations'
    const slip = await slipOf(ownerId, opsSup);
    expect(line(slip, 'renewal_3m')[0]).toMatchObject({ amountMinor: 10000, detail: { count: 1, usdMinor: 200, perMinor: 10000 } });
    expect(line(slip, 'renewal_6m')[0]).toMatchObject({ amountMinor: 20000, detail: { count: 1 } });
    expect(line(slip, 'sales_commission')).toHaveLength(0);
    expect(slip.netMinor).toBe(900000 + 30000);
  });
  it('a marked cross-sale pays the cross-sale bonus instead of the renewal; unmarking restores the renewal; a first subscription cannot be marked', async () => {
    const first = await sub(s.learnerId, '2026-09-01T10:00:00Z');
    const later = await sub(s.learnerId, '2026-11-02T10:00:00Z', { months: 3 });
    expect(await codeOf(awards.set(ownerId, { subscriptionId: first, marked: true }))).toBe(CommErrorCode.FINANCE_INVALID);
    await awards.set(ownerId, { subscriptionId: later, marked: true });
    const listed = await awards.list(ownerId, opsSup, MONTH);
    expect(listed.subscriptions).toEqual([{ subscriptionId: later, learnerName: expect.any(String), planMonths: 3, marked: true, awarded: false }]);
    const slip = await slipOf(ownerId, opsSup);
    expect(line(slip, 'cross_sell')[0]).toMatchObject({ amountMinor: 15000, detail: { count: 1 } });
    expect(line(slip, 'renewal_3m')).toHaveLength(0);
    await awards.set(ownerId, { subscriptionId: later, marked: false });
    expect(line(await slipOf(ownerId, opsSup), 'renewal_3m')).toHaveLength(1);
  });
  it('once the bonus is on an approved slip the marker is frozen (take the slip back first); only the owner or the Operations manager may mark', async () => {
    await sub(s.learnerId, '2026-09-01T10:00:00Z');
    const later = await sub(s.learnerId, '2026-11-02T10:00:00Z', { months: 3 });
    expect(await codeOf(awards.set(salesMgr, { subscriptionId: later, marked: true }))).not.toBe('ok');
    await engine.approve(ownerId, 'staff', opsSup, { month: MONTH });
    expect(await codeOf(awards.set(ownerId, { subscriptionId: later, marked: true }))).toBe(CommErrorCode.FINANCE_CLOSED);
    await engine.unapprove(ownerId, 'staff', opsSup, { month: MONTH, reason: 'recheck' });
    await awards.set(ownerId, { subscriptionId: later, marked: true });
  });
  it('no supervisor for the child: nobody is paid', async () => {
    await prisma.$executeRawUnsafe(`delete from chat.learner_supervision where learner_id = $1::uuid`, s.learnerId);
    await sub(s.learnerId, '2026-09-01T10:00:00Z');
    await sub(s.learnerId, '2026-11-02T10:00:00Z', { months: 3 });
    expect(line(await slipOf(ownerId, opsSup), 'renewal_3m')).toHaveLength(0);
  });
});
