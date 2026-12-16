/**
 * PD-75 accounts phase 3: money in, on the real schema.
 *
 *   A. the tag: a family's first paid subscription is Sales; renewals and a second payment are Operations; the super admin changes it
 *      with a reason (audited), and a posted payment is reversed and posted again under the new department
 *   B. posting: nothing before the books start date or while the feature is off; then the payment (original currency + rate + USD),
 *      the Stripe fee, a refund and a void, each as its own entry (never an edit); AED 3.6725 and SAR 3.75
 *   C. Stripe charges Chat did not open: recorded, matched to a family or put on the "needs matching" list; a renewal is Operations;
 *      a refund of one reverses in the books; Chat's own charges are not recorded twice
 *   D. who sees what: the super admin all, a department manager their department, a supervisor and an unlisted person nothing
 *   E. the list (filters, USD totals) and the customer breakdown on existing payments
 *   F. staff can no longer record cash
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import type Stripe from 'stripe';
import { CommError } from '@platform/errors';
import { MoneyInService } from '../../src/money-in/money-in.service';
import { StripeChargeIntake } from '../../src/billing/stripe-charge-intake.service';
import { FinanceService } from '../../src/finance/finance.service';
import { FakeStripe } from './fake-stripe';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const fake = new FakeStripe();
const intake = new StripeChargeIntake(prisma, fake);
const money = new MoneyInService(prisma, g.identity, g.audit, intake);
const finance = new FinanceService(prisma, g.identity, g.audit);

let s: Scenario;
let ownerId: string;
let salesManagerId: string;
let opsManagerId: string;
const MONTH = new Date().toISOString().slice(0, 7);
const TODAY = new Date().toISOString().slice(0, 10);
const START = `${MONTH}-01`;

async function setFeature(ingest: boolean, staff: string[]) {
  await prisma.$executeRawUnsafe(
    `update chat.config set value = $1::jsonb where key = 'feature.money_in'`,
    JSON.stringify({ ingest, staff }),
  );
}

async function pay(familyId: string, over: Partial<{ method: string; amount: number; currency: string; paidOn: string; childName: string }> = {}) {
  const id = randomUUID();
  const method = over.method ?? 'bank_transfer';
  await prisma.$executeRawUnsafe(
    `insert into chat.payment (id, organization_id, family_id, child_name, method, amount_minor, currency, paid_on, recorded_by, reference,
                               stripe_checkout_session_id, stripe_payment_intent_id, stripe_charge_id, stripe_customer_id, payment_method_type, card_brand, card_last4)
     values ($1::uuid, chat.default_organization_id(), $2::uuid, $3, $4, $5, $6, $7::date, $8::uuid, 'test',
             $9, $10, $11, $12, $13, $14, $15)`,
    id, familyId, over.childName ?? 'kid', method, over.amount ?? 36725, over.currency ?? 'AED', over.paidOn ?? TODAY, ownerId,
    ...(method === 'card'
      ? [`cs_${id.slice(0, 8)}`, `pi_${id.slice(0, 8)}`, `ch_${id.slice(0, 8)}`, `cus_${familyId.slice(0, 8)}`, 'card', 'visa', '4242']
      : [null, null, null, null, null, null, null]),
  );
  return id;
}

async function newFamily(name: string, children = 1): Promise<string> {
  const id = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.family (id, organization_id, display_name, owner_id) values ($1::uuid, chat.default_organization_id(), $2, $3::uuid)`, id, name, ownerId);
  for (let i = 0; i < children; i++) {
    await prisma.$executeRawUnsafe(`insert into chat.learner (id, organization_id, family_id, name) values (gen_random_uuid(), chat.default_organization_id(), $1::uuid, $2)`, id, `${name} child ${i}`);
  }
  return id;
}

const dept = async (id: string) => (await prisma.$queryRawUnsafe<{ department: string }[]>(`select department from chat.payment where id = $1::uuid`, id))[0]!.department;
const entries = (source?: string) =>
  prisma.$queryRawUnsafe<{ id: string; description: string; source_kind: string; reverses_entry_id: string | null }[]>(
    `select id::text, description, source_kind, reverses_entry_id::text from chat.fin_entry ${source ? `where source_kind = '${source}'` : ''} order by created_at, id`);
const postPending = async () => (await prisma.$queryRawUnsafe<{ posted: number; waiting: number }[]>(`select * from chat.money_in_post_pending(chat.default_organization_id())`))[0]!;

function charge(over: Partial<Stripe.Charge> & { id: string }): Stripe.Charge {
  return {
    object: 'charge', paid: true, status: 'succeeded', amount: 36725, amount_refunded: 0, currency: 'aed', created: Math.floor(Date.now() / 1000),
    payment_intent: `pi_${over.id}`, customer: null, receipt_email: null, billing_details: { email: null } as Stripe.Charge.BillingDetails,
    metadata: {}, livemode: false, ...over,
  } as unknown as Stripe.Charge;
}

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  await setFeature(false, []);
  await prisma.$executeRawUnsafe(`update chat.config set value = '[200, 300, 500, 1000]'::jsonb where key = 'money_in.bands_aed'`);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_money');
  salesManagerId = await seedManagerOf(prisma, 'sales', 'manager_sales_money');
  opsManagerId = s.managerId; // the seed's Operations manager
  await setFeature(true, [ownerId, salesManagerId, opsManagerId]);
  fake.chargeFactsById.clear();
  await prisma.$executeRawUnsafe(`update chat.config set value = '[200, 300, 500, 1000]'::jsonb where key = 'money_in.bands_aed'`);
});

describe('A. the tag', () => {
  it('the first paid subscription is Sales, the next payments are Operations', async () => {
    const f = await newFamily('A family');
    const first = await pay(f);
    const second = await pay(f, { amount: 20000 });
    const sibling = await pay(f, { amount: 10000, childName: 'sibling' });
    expect(await dept(first)).toBe('sales');
    expect(await dept(second)).toBe('operations');
    expect(await dept(sibling)).toBe('operations');
    const other = await newFamily('Another family');
    expect(await dept(await pay(other))).toBe('sales');
  });

  it('only the super admin changes a tag, with a reason, and it is audited', async () => {
    const f = await newFamily('Tag family');
    const p = await pay(f);
    await expect(money.retag(salesManagerId, 'payment', p, { department: 'operations', reason: 'renewal' })).rejects.toBeInstanceOf(CommError);
    await expect(money.retag(ownerId, 'payment', p, { department: 'operations', reason: '' })).rejects.toBeInstanceOf(CommError);
    await money.retag(ownerId, 'payment', p, { department: 'operations', reason: 'it was a renewal paid late' });
    expect(await dept(p)).toBe('operations');
    const [row] = await prisma.$queryRawUnsafe<{ tag_reason: string; tag_changed_by: string }[]>(`select tag_reason, tag_changed_by::text from chat.payment where id = $1::uuid`, p);
    expect(row).toEqual({ tag_reason: 'it was a renewal paid late', tag_changed_by: ownerId });
    const audit = await prisma.$queryRawUnsafe<{ reason: string }[]>(`select reason from chat.audit_log where action = 'money_in.retagged'`);
    expect(audit).toEqual([{ reason: 'it was a renewal paid late' }]);
  });

  it('a posted payment is reversed and posted again under the new department', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Posted family');
    const p = await pay(f);
    expect((await postPending()).posted).toBe(1);
    await money.retag(ownerId, 'payment', p, { department: 'operations', reason: 'renewal after all' });
    const all = await entries();
    expect(all.filter((e) => e.source_kind === 'payment_reversal')).toHaveLength(1);
    expect(all.filter((e) => e.source_kind === 'payment')).toHaveLength(2); // the original and the new one
    const lines = await prisma.$queryRawUnsafe<{ key: string; dept: string; side: string }[]>(
      `select a.key, d.key as dept, l.side from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id join chat.fin_department d on d.id = l.department_id
        join chat.fin_entry e on e.id = l.entry_id where e.source_kind = 'payment' and a.key = 'subscriptions' order by e.created_at`);
    expect(lines.map((l) => l.dept)).toEqual(['sales', 'operations']);
  });
});

describe('B. posting', () => {
  it('posts nothing until the books have started, and nothing while the feature is off', async () => {
    const f = await newFamily('Early family');
    await pay(f);
    expect(await postPending()).toEqual({ posted: 0, waiting: 0 }); // no start date
    expect(await entries()).toHaveLength(0);
    await finance.setBooksStart(ownerId, { date: START });
    await setFeature(false, [ownerId]);
    expect(await postPending()).toEqual({ posted: 0, waiting: 0 });
    await setFeature(true, [ownerId]);
    expect((await postPending()).posted).toBe(1);
    // The list still shows it, before and after.
    const list = await money.list(ownerId, { month: MONTH });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({ posted: true, currency: 'AED', usdMinor: 10000 });
  });

  it('a payment before the books start date is listed but never posted', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Old family');
    await pay(f, { paidOn: `${new Date(Date.UTC(Number(MONTH.slice(0, 4)), Number(MONTH.slice(5)) - 2, 15)).toISOString().slice(0, 10)}` });
    expect(await postPending()).toEqual({ posted: 0, waiting: 0 });
    const prev = new Date(Date.UTC(Number(MONTH.slice(0, 4)), Number(MONTH.slice(5)) - 2, 1)).toISOString().slice(0, 7);
    expect((await money.list(ownerId, { month: prev })).rows).toHaveLength(1);
  });

  it('keeps the original currency, the fixed rate and USD; SAR too; the fee goes to the Stripe fees line', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Rates family');
    const aed = await pay(f, { amount: 36725, currency: 'AED' });
    const sar = await pay(f, { amount: 37500, currency: 'SAR' });
    const card = await pay(f, { amount: 5000, currency: 'USD', method: 'card' });
    await prisma.$executeRawUnsafe(`update chat.payment set stripe_fee_minor = 175, stripe_fee_currency = 'USD' where id = $1::uuid`, card);
    expect((await postPending()).posted).toBe(4); // three incomes and one fee
    const lines = await prisma.$queryRawUnsafe<{ key: string; currency: string; amount_minor: string; rate: string; usd: string; side: string }[]>(
      `select a.key, l.currency, l.amount_minor::text, l.rate_units_per_usd::text as rate, l.amount_usd_minor::text as usd, l.side
         from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id where a.key in ('subscriptions', 'stripe_fees') order by l.amount_minor`);
    expect(lines).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'subscriptions', currency: 'AED', amount_minor: '36725', usd: '10000', side: 'credit' }),
      expect.objectContaining({ key: 'subscriptions', currency: 'SAR', amount_minor: '37500', usd: '10000' }),
      expect.objectContaining({ key: 'stripe_fees', currency: 'USD', amount_minor: '175', usd: '175', side: 'debit' }),
    ]));
    expect(Number(lines.find((l) => l.currency === 'AED')!.rate)).toBeCloseTo(3.6725, 4);
    expect(Number(lines.find((l) => l.currency === 'SAR')!.rate)).toBeCloseTo(3.75, 4);
    expect(aed).toBeTruthy(); expect(sar).toBeTruthy();
    // Posting again posts nothing more.
    expect(await postPending()).toEqual({ posted: 0, waiting: 0 });
  });

  it('a refund is a new entry on the Refunds line; a void is a reversing entry; nothing is edited', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Refund family');
    const card = await pay(f, { amount: 10000, currency: 'USD', method: 'card' });
    const transfer = await pay(f, { amount: 7345, currency: 'AED' });
    await postPending();
    await prisma.$executeRawUnsafe(
      `insert into chat.payment_refund (id, organization_id, payment_id, amount_minor, reason, recorded_by) values (gen_random_uuid(), chat.default_organization_id(), $1::uuid, 2500, 'partial', $2::uuid)`, card, ownerId);
    await prisma.$executeRawUnsafe(`update chat.payment set voided_at = now(), voided_by = $2::uuid, void_reason = 'wrong family' where id = $1::uuid`, transfer, ownerId);
    const before = await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.fin_entry`);
    expect((await postPending()).posted).toBe(2);
    const after = await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.fin_entry`);
    expect(Number(after[0]!.n) - Number(before[0]!.n)).toBe(2);
    const refund = await prisma.$queryRawUnsafe<{ key: string; side: string; usd: string }[]>(
      `select a.key, l.side, l.amount_usd_minor::text usd from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id join chat.fin_entry e on e.id = l.entry_id where e.source_kind = 'payment_refund' order by l.line_no`);
    expect(refund).toEqual([{ key: 'cash_bank', side: 'credit', usd: '2500' }, { key: 'refunds', side: 'debit', usd: '2500' }]);
    const reversal = (await entries('payment_reversal'))[0]!;
    expect(reversal.reverses_entry_id).not.toBeNull();
    // The originals were never touched: an UPDATE of a ledger line is refused by the database.
    await expect(prisma.$executeRawUnsafe(`update chat.fin_entry_line set memo = 'x'`)).rejects.toThrow();
    // Still balanced, in USD.
    const unbalanced = await prisma.$queryRawUnsafe<{ entry_id: string }[]>(
      `select entry_id from chat.fin_entry_line group by entry_id having sum(amount_usd_minor) filter (where side = 'debit') is distinct from sum(amount_usd_minor) filter (where side = 'credit')`);
    expect(unbalanced).toEqual([]);
  });

  it('a locked month leaves the payment waiting, never fails', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Locked family');
    await pay(f);
    await prisma.$executeRawUnsafe(`insert into chat.fin_period_lock (organization_id, month, locked_by) values (chat.default_organization_id(), $1::date, $2::uuid)`, START, ownerId);
    expect(await postPending()).toEqual({ posted: 0, waiting: 1 });
  });
});

describe('C. Stripe charges Chat did not open', () => {
  it('a recurring renewal is matched by the family id, tagged Operations, and carries its fee', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Recurring family');
    await pay(f); // the first paid subscription: Sales
    fake.chargeFactsById.set('ch_renew1', { feeMinor: 150, feeCurrency: 'AED', billingReason: 'subscription_cycle', planMonths: 1 });
    expect(await intake.charge(charge({ id: 'ch_renew1', metadata: { familyId: f } }))).toBe('charge_recorded');
    const [row] = await prisma.$queryRawUnsafe<{ status: string; department: string; family_id: string; plan_months: number }[]>(
      `select status, department, family_id::text, plan_months from chat.stripe_charge where charge_id = 'ch_renew1'`);
    expect(row).toEqual({ status: 'matched', department: 'operations', family_id: f, plan_months: 1 });
    // It posted: income and fee.
    const posted = await prisma.$queryRawUnsafe<{ kind: string }[]>(`select kind from chat.money_in_posting order by kind`);
    expect(posted.map((p) => p.kind)).toEqual(['fee', 'income', 'income']);
    // Not a chat.payment: no invoice, no lessons credited.
    expect(Number((await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.payment`))[0]!.n)).toBe(1);
    // A second delivery of the same charge changes nothing.
    expect(await intake.charge(charge({ id: 'ch_renew1', metadata: { familyId: f } }))).toBe('already_recorded');
  });

  it('a first subscription invoice is Sales; an unknown payer waits on the "needs matching" list; the super admin matches it', async () => {
    const f = await newFamily('New subscriber');
    fake.chargeFactsById.set('ch_first', { feeMinor: null, feeCurrency: null, billingReason: 'subscription_create', planMonths: 3 });
    expect(await intake.charge(charge({ id: 'ch_first', metadata: { familyId: f }, amount: 110000 }))).toBe('charge_recorded');
    expect((await prisma.$queryRawUnsafe<{ department: string }[]>(`select department from chat.stripe_charge where charge_id = 'ch_first'`))[0]!.department).toBe('sales');

    expect(await intake.charge(charge({ id: 'ch_nobody', billing_details: { email: 'nobody@example.test' } as Stripe.Charge.BillingDetails }))).toBe('charge_needs_matching');
    const list = await money.unmatched(ownerId);
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0]).toMatchObject({ amountMinor: 36725, currency: 'AED', payerEmail: 'nobody@example.test' });
    await expect(money.unmatched(salesManagerId)).rejects.toBeInstanceOf(CommError);
    await expect(money.match(salesManagerId, list.rows[0]!.id, { familyId: f })).rejects.toBeInstanceOf(CommError);
    await money.match(ownerId, list.rows[0]!.id, { familyId: f });
    expect((await money.unmatched(ownerId)).rows).toHaveLength(0);
    // The family already paid its first subscription: the matched one is Operations.
    expect((await prisma.$queryRawUnsafe<{ department: string }[]>(`select department from chat.stripe_charge where charge_id = 'ch_nobody'`))[0]!.department).toBe('operations');
  });

  it('matches by the customer of an earlier payment and by the parent\'s e-mail', async () => {
    const f = await newFamily('Known customer');
    await pay(f, { method: 'card', currency: 'USD', amount: 5000 });
    expect(await intake.charge(charge({ id: 'ch_cus', customer: `cus_${f.slice(0, 8)}` }))).toBe('charge_recorded');
    expect((await prisma.$queryRawUnsafe<{ family_id: string }[]>(`select family_id::text from chat.stripe_charge where charge_id = 'ch_cus'`))[0]!.family_id).toBe(f);
    // By the parent's e-mail: the account of a parent of the family.
    const email = `parent.${f.slice(0, 6)}@example.test`;
    const acct = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.account (id, organization_id, subject, kind, status, is_active) values ($1::uuid, chat.default_organization_id(), $2, 'family', 'active', true)`, acct, email);
    await prisma.contact.create({ data: { familyId: f, name: 'P', relationship: 'parent', rolePreset: 'primary_guardian', canMessage: true, canViewProgress: true, canManageSchedule: true, canManageBilling: true, canManageContacts: true, canCancel: true, accountId: acct, isActive: true } });
    expect(await intake.charge(charge({ id: 'ch_mail', billing_details: { email: email.toUpperCase() } as Stripe.Charge.BillingDetails }))).toBe('charge_recorded');
    expect((await prisma.$queryRawUnsafe<{ family_id: string }[]>(`select family_id::text from chat.stripe_charge where charge_id = 'ch_mail'`))[0]!.family_id).toBe(f);
  });

  it('Chat\'s own charges are not recorded twice, and their fee is filled in', async () => {
    const f = await newFamily('Own checkout');
    const p = await pay(f, { method: 'card', currency: 'USD', amount: 5000 });
    const [own] = await prisma.$queryRawUnsafe<{ stripe_charge_id: string; stripe_payment_intent_id: string }[]>(`select stripe_charge_id, stripe_payment_intent_id from chat.payment where id = $1::uuid`, p);
    fake.chargeFactsById.set(own!.stripe_charge_id, { feeMinor: 175, feeCurrency: 'USD', billingReason: null, planMonths: null });
    const res = await intake.charge(charge({ id: own!.stripe_charge_id, payment_intent: own!.stripe_payment_intent_id, metadata: { paymentRequestId: randomUUID() } }));
    expect(res).toBe('already_recorded');
    expect((await prisma.$queryRawUnsafe<{ stripe_fee_minor: string }[]>(`select stripe_fee_minor::text from chat.payment where id = $1::uuid`, p))[0]!.stripe_fee_minor).toBe('175');
    expect(Number((await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.stripe_charge`))[0]!.n)).toBe(0);
  });

  it('a refund of a foreign charge is a reversing posting on the Refunds line', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const f = await newFamily('Refunded subscriber');
    fake.chargeFactsById.set('ch_ref', { feeMinor: null, feeCurrency: null, billingReason: 'subscription_cycle', planMonths: 1 });
    await intake.charge(charge({ id: 'ch_ref', metadata: { familyId: f }, amount: 36725 }));
    expect(await intake.refund(charge({ id: 'ch_ref', amount: 36725, amount_refunded: 18362 }))).toBe('charge_refund_recorded');
    expect(await intake.refund(charge({ id: 'ch_ref', amount: 36725, amount_refunded: 18362 }))).toBe('already_recorded');
    const refund = await prisma.$queryRawUnsafe<{ key: string; usd: string }[]>(
      `select a.key, l.amount_usd_minor::text usd from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id join chat.fin_entry e on e.id = l.entry_id where e.source_kind = 'payment_refund' order by l.line_no`);
    expect(refund).toEqual([{ key: 'cash_bank', usd: '5000' }, { key: 'refunds', usd: '5000' }]);
    expect(await intake.refund(charge({ id: 'ch_unknown', amount_refunded: 100 }))).toBeNull();
  });

  it('does nothing while the feature is off', async () => {
    await setFeature(false, [ownerId]);
    expect(await intake.charge(charge({ id: 'ch_off' }))).toBe('ignored');
    expect(Number((await prisma.$queryRawUnsafe<{ n: string }[]>(`select count(*)::text n from chat.stripe_charge`))[0]!.n)).toBe(0);
  });
});

describe('D. who sees what', () => {
  it('the super admin sees every department; a department manager only theirs; others nothing', async () => {
    const f = await newFamily('Scope family');
    await pay(f);                      // sales
    await pay(f, { amount: 20000 });   // operations
    const all = await money.list(ownerId, { month: MONTH });
    expect(all.rows.map((r) => r.department).sort()).toEqual(['operations', 'sales']);
    expect((await money.list(salesManagerId, { month: MONTH })).rows.map((r) => r.department)).toEqual(['sales']);
    expect((await money.list(opsManagerId, { month: MONTH })).rows.map((r) => r.department)).toEqual(['operations']);
    expect((await money.access(ownerId))).toEqual({ enabled: true, canManage: true });
    expect((await money.access(salesManagerId))).toEqual({ enabled: true, canManage: false });
    // A supervisor (not a manager) and a manager not on the feature list: nothing.
    await expect(money.list(s.otherAdminId, { month: MONTH })).rejects.toBeInstanceOf(CommError);
    expect(await money.access(s.otherAdminId)).toEqual({ enabled: false, canManage: false });
    await setFeature(true, [ownerId]);
    await expect(money.list(salesManagerId, { month: MONTH })).rejects.toBeInstanceOf(CommError);
    // A manager sees only their department in the breakdown too.
    await setFeature(true, [ownerId, salesManagerId]);
    expect((await money.customerBreakdown(salesManagerId, MONTH)).totalUsdMinor).toBe(10000);
    expect((await money.customerBreakdown(ownerId, MONTH)).totalUsdMinor).toBe(10000 + 5446);
  });
});

describe('E. the list and the breakdown', () => {
  it('filters by month, department, method and currency, with totals in USD', async () => {
    const f = await newFamily('List family');
    await pay(f, { amount: 36725, currency: 'AED' });                          // 100 USD, sales
    await pay(f, { amount: 5000, currency: 'USD', method: 'card' });           // 50 USD, operations
    await pay(f, { amount: 37500, currency: 'SAR', paidOn: `${MONTH}-01` });   // 100 USD, operations
    const v = await money.list(ownerId, { month: MONTH });
    expect(v.totals.usdMinor).toBe(10000 + 5000 + 10000);
    expect(v.totals.sales).toEqual({ usdMinor: 10000, count: 1 });
    expect(v.totals.operations).toEqual({ usdMinor: 15000, count: 2 });
    expect((await money.list(ownerId, { month: MONTH, method: 'card' })).rows).toHaveLength(1);
    expect((await money.list(ownerId, { month: MONTH, currency: 'SAR' })).rows).toHaveLength(1);
    expect((await money.list(ownerId, { month: MONTH, department: 'sales' })).rows).toHaveLength(1);
    expect((await money.list(ownerId, { month: '2020-01' })).rows).toHaveLength(0);
    await expect(money.list(ownerId, { month: '2026-13' })).rejects.toBeInstanceOf(CommError);
    expect(v.booksStarted).toBe(false);
  });

  it('the customer breakdown works on existing payments: bands, package length, children', async () => {
    // F1: AED 400 a month (1 month), 1 child. F2: AED 1200 for 3 months = 400 a month, 2 children. F3: AED 3000, no plan, 4 children.
    const f1 = await newFamily('F1', 1);
    const f2 = await newFamily('F2', 2);
    const f3 = await newFamily('F3', 4);
    await pay(f1, { amount: 40000 });
    const p2 = await pay(f2, { amount: 120000 });
    await prisma.$executeRawUnsafe(`update chat.family set subscription_plan_months = 3 where id = $1::uuid`, f2);
    await pay(f3, { amount: 300000 });
    expect(p2).toBeTruthy();
    const r = await money.customerBreakdown(ownerId, MONTH);
    expect(r.totalFamilies).toBe(3);
    const amount = Object.fromEntries(r.amount.map((x) => [x.key, x.families]));
    // F1 and F2 are AED 400/month (300-499); F3 is billed as 1 month, AED 3000 (1000+).
    expect(amount).toEqual({ lt200: 0, '200-299': 0, '300-499': 2, '500-999': 0, gte1000: 1 });
    const pack = Object.fromEntries(r.packageLength.map((x) => [x.key, x.families]));
    expect(pack).toEqual({ '1': 0, '3': 1, '6': 0, other: 2 });
    const kids = Object.fromEntries(r.children.map((x) => [x.key, x.families]));
    expect(kids).toEqual({ '1': 1, '2': 1, '3': 0, '4+': 1, unknown: 0 });
    for (const rows of [r.amount, r.packageLength, r.children]) {
      expect(Math.round(rows.reduce((a, x) => a + x.percent, 0))).toBe(100);
    }
    // Editable bands, by the super admin only.
    await expect(money.setBands(salesManagerId, { bandsAed: [100, 200] })).rejects.toBeInstanceOf(CommError);
    await expect(money.setBands(ownerId, { bandsAed: [300, 200] })).rejects.toBeInstanceOf(CommError);
    await money.setBands(ownerId, { bandsAed: [500] });
    const wide = await money.customerBreakdown(ownerId, MONTH);
    expect(wide.amount.map((x) => [x.key, x.families])).toEqual([['lt500', 2], ['gte500', 1]]);
  });
});

describe('F. cash', () => {
  it('is not a method staff can record any more', async () => {
    const src = (await import('node:fs')).readFileSync(`${__dirname}/../../src/billing/payments.service.ts`, 'utf8');
    expect(src).toContain("if (method !== 'bank_transfer') throw invalid(");
    const billing = (await import('node:fs')).readFileSync(`${__dirname}/../../src/billing/billing.service.ts`, 'utf8');
    expect(billing).toContain("INSTALMENT_PAYMENT_METHODS = ['invoice', 'bank_transfer'] as const");
  });
});
