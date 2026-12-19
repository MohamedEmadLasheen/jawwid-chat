/**
 * PD-75 accounts phase 2: the books, on the real schema.
 *
 *   A. the ledger always balances, and is never edited or deleted (the database enforces it, not just the API)
 *   B. books start date: nothing before it, nothing without it, and it cannot move once the books have entries
 *   C. month lock: a locked month refuses changes (API and database); a fix lands in the next open month
 *   D. currencies: AED and SAR are fixed, EGP is a daily rate with history and a manual override that wins
 *   E. who sees what: owner everything; a department manager only their department; no one sees pay above or beside them
 *   F. amounts are hidden at the source: lists, search and CSV exports hold only what the caller may see
 *   G. every view of a person's pay is logged; the audit trail never carries an amount
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { FinanceService } from '../../src/finance/finance.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;
const finance = new FinanceService(prisma, g.identity, g.audit);

let s: Scenario;
let ownerId: string; // the finance owner: the super admin
let salesManagerId: string;
let salesRepId: string;
let salesManager2Id: string;

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const rawError = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as Error).message; }
};

const START = '2026-01-01';
const post = (who: string, over: Record<string, unknown> = {}) =>
  finance.post(who, { date: '2026-03-10', description: 'Subscription', flow: 'in', account: 'subscriptions', currency: 'USD', amount: '100.00', ...over });

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  await prisma.$disconnect();
});
beforeEach(async () => {
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_fin');
  salesManagerId = await seedManagerOf(prisma, 'sales', 'manager_sales');
  salesManager2Id = salesManagerId; // (kept for readability below)
  salesRepId = randomUUID();
  await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'rep_sales', 'admin', true)`, salesRepId);
  await prisma.$executeRawUnsafe(
    `insert into chat.department_member (staff_id, organization_id, department_id, position)
     select $1::uuid, chat.default_organization_id(), id, 'supervisor' from chat.department where kind = 'sales'`,
    salesRepId,
  );
  await finance.setBooksStart(ownerId, { date: START });
});

describe('A. the ledger balances and is never changed', () => {
  it('every posting balances in USD, in every currency, with the rate it used', async () => {
    await finance.setManualRate(ownerId, { currency: 'EGP', date: '2026-03-10', rate: '54.25' });
    await post(ownerId, { currency: 'AED', amount: '367.25' });
    await post(ownerId, { currency: 'SAR', amount: '37.50', flow: 'out', account: 'software' });
    await post(ownerId, { currency: 'EGP', amount: '5425.00', flow: 'out', account: 'meta_ads' });
    await post(ownerId);
    const unbalanced = await prisma.$queryRawUnsafe<{ entry_id: string }[]>(
      `select entry_id from chat.fin_entry_line group by entry_id
        having sum(amount_usd_minor) filter (where side = 'debit') is distinct from sum(amount_usd_minor) filter (where side = 'credit')`,
    );
    expect(unbalanced).toEqual([]);
    const lines = await prisma.$queryRawUnsafe<{ currency: string; amount_minor: bigint; rate_units_per_usd: string; amount_usd_minor: bigint }[]>(
      `select currency, amount_minor, rate_units_per_usd::text, amount_usd_minor from chat.fin_entry_line where line_no = 2 order by currency`,
    );
    expect(lines.map((l) => [l.currency, String(l.amount_usd_minor)])).toEqual([['AED', '10000'], ['EGP', '10000'], ['SAR', '1000'], ['USD', '10000']]);
  });

  it('the database refuses an entry that does not balance, or has one line, even from psql', async () => {
    const acct = await prisma.$queryRawUnsafe<{ id: string; department_id: string; organization_id: string }[]>(`select id, department_id, organization_id from chat.fin_account where key = 'subscriptions'`);
    const cash = await prisma.$queryRawUnsafe<{ id: string }[]>(`select id from chat.fin_account where key = 'cash_bank'`);
    const run = (second: number | null) =>
      prisma.$transaction(async (tx) => {
        const [e] = await tx.$queryRawUnsafe<{ id: string }[]>(`insert into chat.fin_entry (entry_date, description) values ('2026-03-10', 'raw') returning id`);
        const line = (n: number, a: { id: string }, side: string, amt: number) =>
          tx.$executeRawUnsafe(
            `insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor, rate_units_per_usd, rate_date, rate_source, amount_usd_minor)
             values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6, 'USD', $7, 1, '2026-03-10', 'fixed', $7)`,
            acct[0].organization_id, e.id, n, a.id, acct[0].department_id, side, amt,
          );
        await line(1, cash[0], 'debit', 10000);
        if (second !== null) await line(2, acct[0], 'credit', second);
      });
    expect(await rawError(run(9000))).toMatch(/does not balance/);
    expect(await rawError(run(null))).toMatch(/does not balance/);
    expect(await rawError(run(10000))).toBe('ok');
  });

  it('an entry and its lines are never edited or deleted, by anyone', async () => {
    const e = await post(ownerId);
    await finance.setManualRate(ownerId, { currency: 'EGP', date: '2026-03-10', rate: '54' });
    await finance.logBankDetailsView(ownerId, salesRepId, 'payout_account');
    for (const sql of [
      `update chat.fin_entry set description = 'changed'`,
      `delete from chat.fin_entry`,
      `update chat.fin_entry_line set amount_minor = 1`,
      `delete from chat.fin_entry_line`,
      `update chat.fin_fx_rate set units_per_usd = 1`,
      `delete from chat.fin_view_log`,
    ]) {
      expect(await rawError(prisma.$executeRawUnsafe(sql))).toMatch(/never changed or deleted/);
    }
    expect(e.lines).toHaveLength(1);
  });

  it('a correction is a reversing entry; it cancels the original and is itself final', async () => {
    const e = await post(ownerId);
    const r = await finance.reverse(ownerId, e.id, { reason: 'typed twice' });
    expect(r.reversesEntryId).toBe(e.id);
    const net = await prisma.$queryRawUnsafe<{ net: bigint }[]>(
      `select coalesce(sum(case side when 'debit' then amount_usd_minor else -amount_usd_minor end), 0) as net from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id where a.key = 'subscriptions'`,
    );
    expect(Number(net[0].net)).toBe(0);
    expect(await codeOf(finance.reverse(ownerId, e.id, { reason: 'again' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(finance.reverse(ownerId, r.id, { reason: 'undo the undo' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });

  it('staff words: a posting is "in" or "out"; the response never says debit or credit', async () => {
    const e = await post(ownerId);
    expect(JSON.stringify(e)).not.toMatch(/debit|credit/i);
    expect(e.lines[0].flow).toBe('in');
    const out = await post(ownerId, { flow: 'out', account: 'hosting_servers' });
    expect(out.lines[0].flow).toBe('out');
  });

  it('refuses a malformed posting and the system cash line', async () => {
    for (const bad of [{ amount: '0' }, { amount: '1.234' }, { currency: 'GBP' }, { flow: 'sideways' }, { date: '2026-02-30' }, { account: 'cash_bank' }, { description: '' }]) {
      expect(await codeOf(post(ownerId, bad))).toBe(CommErrorCode.FINANCE_INVALID);
    }
    expect(await codeOf(post(ownerId, { account: 'no_such_line' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });
});

describe('B. the books start date', () => {
  it('nothing posts until it is set; nothing before it enters the books', async () => {
    await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
    expect(await codeOf(post(ownerId))).toBe(CommErrorCode.FINANCE_CLOSED);
    await finance.setBooksStart(ownerId, { date: '2026-03-01' });
    expect(await codeOf(post(ownerId, { date: '2026-02-28' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(post(ownerId, { date: '2026-03-01' }))).toBe('ok');
    expect(await prisma.$queryRawUnsafe(`select 1 from chat.fin_entry where entry_date < '2026-03-01'`)).toEqual([]);
  });

  it('cannot move once the first entry exists', async () => {
    await post(ownerId);
    expect(await codeOf(finance.setBooksStart(ownerId, { date: '2026-02-01' }))).toBe(CommErrorCode.FINANCE_CLOSED);
  });
});

describe('C. the month lock', () => {
  it('a locked month refuses every change, through the API and straight at the database', async () => {
    await post(ownerId, { date: '2026-03-10' });
    await finance.lockMonth(ownerId, { month: '2026-03' });
    expect(await codeOf(post(ownerId, { date: '2026-03-20' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await rawError(prisma.$executeRawUnsafe(`insert into chat.fin_entry (entry_date, description) values ('2026-03-31', 'sneaky')`))).toMatch(/is locked/);
    expect(await codeOf(post(ownerId, { date: '2026-04-02' }))).toBe('ok'); // the next month is open
    expect(await codeOf(finance.lockMonth(ownerId, { month: '2026-03' }))).toBe(CommErrorCode.FINANCE_CLOSED); // already
    expect(await codeOf(finance.lockMonth(ownerId, { month: '2099-01' }))).toBe(CommErrorCode.FINANCE_INVALID); // not started
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.fin_period_lock`))).toMatch(/never changed or deleted/);
  });

  it('a fix for a locked month goes to the next open month, and the original stays', async () => {
    const e = await post(ownerId, { date: '2026-03-10' });
    const thisMonth = new Date().toISOString().slice(0, 7);
    await finance.lockMonth(ownerId, { month: '2026-03' });
    // The reversal is dated today (an open month), never inside March.
    const r = await finance.reverse(ownerId, e.id, { reason: 'wrong amount' });
    expect(r.date.slice(0, 7) >= thisMonth.slice(0, 7) || r.date > '2026-03-31').toBe(true);
    expect(r.date.slice(0, 7)).not.toBe('2026-03');
    const original = await prisma.$queryRawUnsafe<{ description: string }[]>(`select description from chat.fin_entry where id = $1::uuid`, e.id);
    expect(original[0].description).toBe('Subscription');
  });
});

describe('D. currencies', () => {
  it('AED 3.6725 and SAR 3.75 are fixed; EGP needs a rate for the day', async () => {
    const aed = await post(ownerId, { currency: 'AED', amount: '36.725' .replace('.725', '.72') });
    expect(aed.lines[0].rate).toBe('3.6725');
    expect(await codeOf(post(ownerId, { currency: 'EGP' }))).toBe(CommErrorCode.FINANCE_NO_RATE);
  });

  it('the history is kept; a manual rate for a day wins over the automatic one; later days carry the last rate', async () => {
    const day = '2026-03-10';
    const auto = await finance.refreshRates({
      now: new Date(`${day}T12:00:00Z`),
      get: async () => ({ result: 'success', base_code: 'USD', rates: { EGP: 54.5 } }),
    });
    expect(auto.stored).toBeGreaterThanOrEqual(1); // one per organization in the database
    // Once a day: a second run the same day stores nothing.
    const again = await finance.refreshRates({ now: new Date(`${day}T18:00:00Z`), get: async () => { throw new Error('should not be asked'); } });
    expect(again.stored).toBe(0);
    expect(again.skipped).toBe(auto.stored);
    expect((await post(ownerId, { currency: 'EGP', date: day })).lines[0].rate).toBe('54.5');
    await finance.setManualRate(ownerId, { currency: 'EGP', date: day, rate: '55', note: 'bank rate' });
    expect((await post(ownerId, { currency: 'EGP', date: day })).lines[0].rate).toBe('55');
    expect((await post(ownerId, { currency: 'EGP', date: '2026-03-12' })).lines[0].rate).toBe('55'); // carried forward
    const overview = await finance.overview(ownerId);
    expect(overview.rates.egpHistory.map((h) => h.source)).toEqual(['manual', 'open_er_api']);
    expect(await codeOf(finance.setManualRate(ownerId, { currency: 'AED', date: day, rate: '4' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });

  it('a failed fetch stores nothing and says why', async () => {
    const r = await finance.refreshRates({ get: async () => { throw new Error('offline'); } });
    expect(r.stored).toBe(0);
    expect(r.failures.length).toBeGreaterThan(0);
  });
});

describe('E. who sees what', () => {
  beforeEach(async () => {
    await post(ownerId, { description: 'Sales sub', account: 'subscriptions' }); // sales department
    await post(ownerId, { description: 'Server bill', flow: 'out', account: 'hosting_servers' }); // general
    await post(ownerId, { description: 'Ops refund', flow: 'out', account: 'refunds' }); // operations
  });

  it('only the owner may use the settings and write; everyone else is refused with a stable code', async () => {
    for (const who of [s.ownerId, s.managerId, salesManagerId, salesRepId, s.teacherId, s.parentId]) {
      expect(await codeOf(finance.overview(who))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(post(who))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.lockMonth(who, { month: '2026-03' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.setBooksStart(who, { date: '2026-01-01' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.updateMoneyLine(who, 'software', { nameEn: 'x' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.setManualRate(who, { currency: 'EGP', date: '2026-03-10', rate: '50' }))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.viewLog(who, {}))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    }
    expect(await prisma.$queryRawUnsafe(`select 1 from chat.fin_period_lock`)).toEqual([]);
  });

  it('a supervisor and a parent see no money at all', async () => {
    for (const who of [s.ownerId, salesRepId, s.parentId]) {
      expect(await codeOf(finance.list(who, {}))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
      expect(await codeOf(finance.exportCsv(who, {}))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    }
  });

  it('a department manager sees only their own department\'s money', async () => {
    const sales = await finance.list(salesManagerId, {});
    expect(sales.entries.map((e) => e.description)).toEqual(['Sales sub']);
    const ops = await finance.list(s.managerId, {});
    expect(ops.entries.map((e) => e.description)).toEqual(['Ops refund']);
    const all = await finance.list(ownerId, {});
    expect(all.entries.map((e) => e.description).sort()).toEqual(['Ops refund', 'Sales sub', 'Server bill']);
    // asking for another department by name gets nothing, not an error that confirms it exists
    expect((await finance.list(salesManagerId, { department: 'general' })).entries).toEqual([]);
    // the Teachers manager manages no finance department here: no money
    const teachersManager = await seedManagerOf(prisma, 'teachers', 'manager_teachers');
    expect((await finance.list(teachersManager, {})).entries).toEqual([]);
  });
});

describe('E2. a person\'s pay', () => {
  let payId: string;
  beforeEach(async () => {
    const e = await finance.post(ownerId, { date: '2026-03-10', description: 'Rep salary', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '800.00', subjectStaffId: salesRepId });
    payId = e.id;
    await finance.post(ownerId, { date: '2026-03-10', description: 'Sales manager salary', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '1500.00', subjectStaffId: salesManagerId });
  });

  it('own pay; the owner sees everyone; a manager sees the people below them', async () => {
    expect((await finance.personPay(salesRepId, salesRepId)).entries).toHaveLength(1);
    expect((await finance.personPay(ownerId, salesRepId)).entries).toHaveLength(1);
    expect((await finance.personPay(salesManagerId, salesRepId)).entries[0].id).toBe(payId);
    expect((await finance.personPay(salesManagerId, salesManagerId)).entries).toHaveLength(1); // their own
  });

  it('a supervisor is refused another\'s pay and their manager\'s pay; a manager is refused the pay of a peer manager or the owner (API)', async () => {
    const peer = randomUUID();
    await prisma.$executeRawUnsafe(`insert into chat.staff (id, name, role, is_active) values ($1::uuid, 'rep_peer', 'admin', true)`, peer);
    await prisma.$executeRawUnsafe(`insert into chat.department_member (staff_id, organization_id, department_id, position) select $1::uuid, chat.default_organization_id(), id, 'supervisor' from chat.department where kind = 'sales'`, peer);
    expect(await codeOf(finance.personPay(salesRepId, peer))).toBe(CommErrorCode.FINANCE_FORBIDDEN); // beside
    expect(await codeOf(finance.personPay(salesRepId, salesManagerId))).toBe(CommErrorCode.FINANCE_FORBIDDEN); // above
    expect(await codeOf(finance.personPay(salesRepId, ownerId))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(finance.personPay(s.managerId, salesManagerId))).toBe(CommErrorCode.FINANCE_FORBIDDEN); // a manager beside them
    expect(await codeOf(finance.personPay(s.managerId, salesRepId))).toBe(CommErrorCode.FINANCE_FORBIDDEN); // another department's person
    expect(await codeOf(finance.personPay(salesManagerId, ownerId))).toBe(CommErrorCode.FINANCE_FORBIDDEN); // above
    // an unknown person looks the same to a non-owner
    expect(await codeOf(finance.personPay(salesRepId, randomUUID()))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    expect(await codeOf(finance.personPay(ownerId, randomUUID()))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
  });

  it('a manager\'s list never carries a peer manager\'s pay line, and never the owner\'s', async () => {
    await finance.post(ownerId, { date: '2026-03-10', description: 'Owner pay', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '9000.00', subjectStaffId: ownerId });
    const seen = (await finance.list(salesManagerId, {})).entries.map((e) => e.description).sort();
    expect(seen).toEqual(['Rep salary', 'Sales manager salary']);
    expect(seen).not.toContain('Owner pay');
  });
});

describe('F. amounts are hidden at the source', () => {
  beforeEach(async () => {
    await post(ownerId, { description: 'Sales sub 111.11', amount: '111.11' });
    await post(ownerId, { description: 'Server bill 222.22', flow: 'out', account: 'hosting_servers', amount: '222.22' });
    await finance.post(ownerId, { date: '2026-03-10', description: 'Rep salary 333.33', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '333.33', subjectStaffId: salesRepId });
    await finance.post(ownerId, { date: '2026-03-10', description: 'Boss salary 444.44', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '444.44', subjectStaffId: salesManagerId });
  });

  it('the CSV export of a manager holds their department only, and not a single other amount', async () => {
    const csv = await finance.exportCsv(salesManagerId, {});
    expect(csv).toContain('111.11');
    expect(csv).toContain('333.33');
    expect(csv).toContain('444.44'); // their own pay line
    expect(csv).not.toContain('222.22'); // another department
    const ownerCsv = await finance.exportCsv(ownerId, {});
    expect(ownerCsv).toContain('222.22');
    expect(ownerCsv.split('\r\n')[0]).toBe('date,description,money_line,department,flow,currency,amount,rate_per_usd,amount_usd,reversal_of,reversed_by');
  });

  it('a manager beside them gets none of it: the Operations manager\'s export lacks Sales\' amounts and the Sales manager\'s pay', async () => {
    const csv = await finance.exportCsv(s.managerId, {});
    for (const amount of ['111.11', '222.22', '333.33', '444.44']) expect(csv).not.toContain(amount);
  });

  it('search finds only what the caller may see, and an amount typed into search finds nothing', async () => {
    expect((await finance.list(salesManagerId, { q: 'server' })).entries).toEqual([]);
    expect((await finance.list(salesManagerId, { q: '222.22' })).entries).toEqual([]);
    expect((await finance.list(ownerId, { q: 'server' })).entries).toHaveLength(1);
  });

  it('an export is refused to anyone without money access, and writes an audit line with a count, not amounts', async () => {
    expect(await codeOf(finance.exportCsv(s.ownerId, {}))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    await finance.exportCsv(ownerId, {});
    const rows = await prisma.$queryRawUnsafe<{ after: unknown }[]>(`select after from chat.audit_log where action = 'finance.exported'`);
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows[0].after)).not.toMatch(/\d+\.\d\d/);
  });
});

describe('G. views are logged; the audit trail names, never amounts', () => {
  it('every look at a person\'s pay is logged (who, when); the owner reads the log; others cannot', async () => {
    await finance.post(ownerId, { date: '2026-03-10', description: 'Rep salary', flow: 'out', account: 'sales_salaries', currency: 'USD', amount: '800.00', subjectStaffId: salesRepId });
    await finance.personPay(salesManagerId, salesRepId);
    await finance.personPay(salesRepId, salesRepId);
    await codeOf(finance.personPay(salesRepId, salesManagerId)); // a refused look is not a view
    await finance.logBankDetailsView(ownerId, salesRepId, 'payout_account');
    const log = (await finance.viewLog(ownerId, {})).views;
    expect(log.map((v) => [v.viewer, v.subject, v.kind]).sort()).toEqual([
      ['manager_sales', 'rep_sales', 'pay'],
      ['owner_fin', 'rep_sales', 'bank_details'],
      ['rep_sales', 'rep_sales', 'pay'],
    ].sort());
    expect(await codeOf(finance.viewLog(salesManagerId, {}))).toBe(CommErrorCode.FINANCE_FORBIDDEN);
  });

  it('no audit row of the books holds an amount', async () => {
    await post(ownerId, { amount: '123.45' });
    await finance.updateMoneyLine(ownerId, 'software', { nameEn: 'Software tools' });
    await finance.lockMonth(ownerId, { month: '2026-03' });
    const rows = await prisma.$queryRawUnsafe<{ before: unknown; after: unknown; reason: string }[]>(`select before, after, reason from chat.audit_log where action like 'finance.%'`);
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(rows)).not.toMatch(/123\.45|12345/);
  });
});

describe('H. money lines', () => {
  // Money lines are permanent (never deleted), so these tests restore what they change and count against a baseline.
  const restoreSoftware = () => finance.updateMoneyLine(ownerId, 'software', { nameEn: 'Software', departmentKey: 'general', isActive: true });
  afterEach(restoreSoftware);

  it('there are 25 lines in Arabic and English, every one in a department; the owner renames and adds, and nothing is deleted', async () => {
    const o = await finance.overview(ownerId);
    expect(o.moneyLines.length).toBeGreaterThanOrEqual(25);
    expect(o.departments.map((d) => d.key)).toEqual(['sales', 'operations', 'teaching', 'supervision', 'quality', 'general', 'marketing']);
    expect(o.moneyLines.every((l) => l.nameAr && l.nameEn && l.departmentKey)).toBe(true);
    await finance.updateMoneyLine(ownerId, 'software', { nameEn: 'Software & tools', departmentKey: 'operations' });
    const key = `legal_${Date.now()}`;
    await finance.createMoneyLine(ownerId, { key, nameAr: 'أتعاب قانونية', nameEn: 'Legal fees', kind: 'expense', departmentKey: 'general' });
    expect((await finance.overview(ownerId)).moneyLines).toHaveLength(o.moneyLines.length + 1);
    expect(await codeOf(finance.createMoneyLine(ownerId, { key, nameAr: 'x', nameEn: 'x', kind: 'expense', departmentKey: 'general' }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await rawError(prisma.$executeRawUnsafe(`delete from chat.fin_account where key = 'software'`))).toMatch(/never deleted/);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.fin_account set kind = 'income' where key = 'software'`))).toMatch(/never change/);
    expect(await rawError(prisma.$executeRawUnsafe(`update chat.fin_account set is_active = false where key = 'cash_bank'`))).toMatch(/cannot be switched off/);
  });

  it('a switched-off line takes no new posting, but a reversal of an old one still works', async () => {
    const e = await post(ownerId, { account: 'software', flow: 'out' });
    await finance.updateMoneyLine(ownerId, 'software', { isActive: false });
    expect(await codeOf(post(ownerId, { account: 'software', flow: 'out' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect((await finance.reverse(ownerId, e.id, { reason: 'undo' })).reversesEntryId).toBe(e.id);
  });

  it('the approval limit is left empty', async () => {
    expect((await finance.overview(ownerId)).approvalLimit).toBeNull();
  });
});
