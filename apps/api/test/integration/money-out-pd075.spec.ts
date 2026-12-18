/**
 * PD-75 accounts phase 4: money out, on the real schema.
 *
 *   A. recording: original amount + currency + rate + USD (AED 3.6725, SAR 3.75 fixed, EGP the day's rate); pay, system and ads lines
 *      are not expense lines; a note and an optional receipt
 *   B. the books: nothing posts before the books start date (the list says so); from it, a balanced entry; a locked month refuses a
 *      new expense; a correction is a reversal (a row and, if posted, a reversing entry), never an edit or a delete (also at the database)
 *   C. ads: platform, campaign, department (default Sales), a period; each posts to its platform's line
 *   D. recurring: set once; one draft a month however often it is generated; confirm with an edited amount, skip, stop
 *   E. the list: filters, USD totals that leave out what was reversed, the EGP rate for the toggle
 *   F. who: the super admin reads and writes everything; a department manager reads only their department and writes nothing; a
 *      supervisor and an unlisted person get nothing; every write and every manager read is audited, never with an amount
 *
 * Synthetic people only.
 */
import { randomUUID } from 'node:crypto';
import { CommError, CommErrorCode } from '@platform/errors';
import { MoneyOutService } from '../../src/money-out/money-out.service';
import { FinanceService } from '../../src/finance/finance.service';
import { buildGraph, seed, seedManagerOf, seedSuperAdmin, truncate, type Scenario } from './harness';

jest.setTimeout(120_000);

const g = buildGraph();
const { prisma } = g;

const PDF = Buffer.from('%PDF-1.4 synthetic receipt');
const stored = new Map<string, { head: Buffer; byteSize: number }>();
const storage = {
  authorizeUpload: async (p: { prefix: string; mimeType: string; byteSize: number }) => {
    const objectKey = `${p.prefix}/${randomUUID()}`;
    return { objectKey, uploadUrl: `http://storage.test/${objectKey}`, method: 'PUT' as const, headers: { 'content-type': p.mimeType }, expiresAt: new Date(Date.now() + 60_000).toISOString() };
  },
  readHead: async (k: string) => { const o = stored.get(k); return o ? { head: o.head, byteSize: o.byteSize, contentType: null } : null; },
  signedReadUrl: async (k: string) => `http://storage.test/signed/${k}`,
  delete: async () => undefined,
  read: async () => null,
};
const money = new MoneyOutService(prisma, g.identity, g.audit, storage as never);
const finance = new FinanceService(prisma, g.identity, g.audit);

let s: Scenario;
let ownerId: string;
let salesManagerId: string;
let opsManagerId: string;
const NOW = new Date();
const TODAY = NOW.toISOString().slice(0, 10);
const MONTH = TODAY.slice(0, 7);
const prev = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - 1, 1));
const PREV_MONTH = prev.toISOString().slice(0, 7);
const START = `${PREV_MONTH}-01`;
const BEFORE_START = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() - 2, 10)).toISOString().slice(0, 10);

const codeOf = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};
const rawError = async (p: Promise<unknown>): Promise<string> => {
  try { await p; return 'ok'; } catch (e) { return (e as Error).message; }
};

const add = (who: string, over: Record<string, unknown> = {}) =>
  money.create(who, { date: TODAY, department: 'general', account: 'software', currency: 'USD', amount: '100.00', note: 'a tool', ...over });
const ads = (who: string, over: Record<string, unknown> = {}) =>
  money.createAds(who, { platform: 'meta', campaign: 'Winter', from: TODAY, to: TODAY, currency: 'USD', amount: '50.00', ...over });
const feature = (staff: string[]) =>
  prisma.$executeRawUnsafe(`update chat.config set value = $1::jsonb where key = 'feature.money_out'`, JSON.stringify({ staff }));
const entries = () =>
  prisma.$queryRawUnsafe<{ id: string; source_kind: string; reverses_entry_id: string | null; description: string }[]>(
    `select id::text, source_kind, reverses_entry_id::text, description from chat.fin_entry where source_kind in ('expense','expense_reversal') order by created_at, id`);
const lines = (entryId: string) =>
  prisma.$queryRawUnsafe<{ key: string; side: string; usd: string; dept: string }[]>(
    `select a.key, l.side, l.amount_usd_minor::text as usd, d.key as dept from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id
       join chat.fin_department d on d.id = l.department_id where l.entry_id = $1::uuid order by l.line_no`, entryId);

beforeAll(async () => { await prisma.$connect(); });
afterAll(async () => {
  await resetMoneyOut();
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  await feature([]);
  await prisma.$disconnect();
});
async function resetMoneyOut() {
  await prisma.$executeRawUnsafe(`truncate chat.expense_posting, chat.expense_draft, chat.expense, chat.expense_recurring cascade`);
}
beforeEach(async () => {
  await resetMoneyOut();
  await truncate(prisma);
  await prisma.$executeRawUnsafe(`update chat.fin_setting set books_start_date = null`);
  s = await seed(prisma);
  ownerId = await seedSuperAdmin(prisma, 'owner_out');
  salesManagerId = await seedManagerOf(prisma, 'sales', 'manager_sales_out');
  opsManagerId = s.managerId;
  await feature([ownerId, salesManagerId, opsManagerId]);
  stored.clear();
});

describe('A. recording', () => {
  it('keeps the original amount, currency, rate and USD; AED and SAR are fixed, EGP is the day\'s rate', async () => {
    await finance.setManualRate(ownerId, { currency: 'EGP', date: TODAY, rate: '54.25' });
    const usd = await add(ownerId);
    const aed = await add(ownerId, { currency: 'AED', amount: '367.25' });
    const sar = await add(ownerId, { currency: 'SAR', amount: '37.50' });
    const egp = await add(ownerId, { currency: 'EGP', amount: '5425.00' });
    expect([usd, aed, sar, egp].map((r) => [r.currency, r.amountMinor, r.rateUnitsPerUsd, r.usdMinor])).toEqual([
      ['USD', 10000, 1, 10000], ['AED', 36725, 3.6725, 10000], ['SAR', 3750, 3.75, 1000], ['EGP', 542500, 54.25, 10000],
    ]);
    expect(usd).toMatchObject({ kind: 'expense', department: { key: 'general' }, account: { key: 'software' }, note: 'a tool', hasReceipt: false, reversed: false });
  });

  it('an EGP expense with no known rate is refused, not guessed', async () => {
    expect(await codeOf(add(ownerId, { currency: 'EGP' }))).toBe(CommErrorCode.FINANCE_NO_RATE);
  });

  it('pay, advances, system and ads lines are not expense lines; the options list only the right ones', async () => {
    for (const account of ['teacher_salaries', 'sales_commission', 'advances', 'refunds', 'stripe_fees', 'cash_bank', 'meta_ads', 'subscriptions']) {
      expect([account, await codeOf(add(ownerId, { account }))]).toEqual([account, CommErrorCode.FINANCE_INVALID]);
    }
    const o = await money.options(ownerId);
    const keys = o.accounts.map((a) => a.key);
    expect(keys).toEqual(expect.arrayContaining(['software', 'hosting_servers', 'office_rent', 'bank_fees', 'other_expenses']));
    expect(keys.some((k) => /salar|commission|bonus|advances|_ads|refunds|stripe|cash/.test(k))).toBe(false);
    expect(o.adsPlatforms.map((p) => p.key)).toEqual(['meta', 'google', 'tiktok', 'snapchat', 'other']);
    expect(o.currencies).toEqual(['AED', 'USD', 'SAR', 'EGP']);
  });

  it('refuses bad input: no amount, zero, a bad currency, an unknown department, a note that is too long', async () => {
    for (const bad of [{ amount: '' }, { amount: '0' }, { amount: '1.234' }, { currency: 'EUR' }, { department: 'nope' }, { note: 'x'.repeat(201) }, { date: 'tomorrow' }]) {
      expect([JSON.stringify(bad), (await codeOf(add(ownerId, bad))) === 'ok']).toEqual([JSON.stringify(bad), false]);
    }
  });

  it('a receipt: uploaded under the academy, checked by its real bytes, readable by the people who may read the expense', async () => {
    const auth = await money.authorizeReceipt(ownerId, { mimeType: 'application/pdf', byteSize: PDF.length });
    expect(auth.objectKey).toMatch(/^finance-receipts\/[0-9a-f-]{36}\/[0-9a-f-]{36}$/);
    expect(await codeOf(money.authorizeReceipt(ownerId, { mimeType: 'text/html', byteSize: 10 }))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(await codeOf(money.authorizeReceipt(ownerId, { mimeType: 'application/pdf', byteSize: 11 * 1024 * 1024 }))).toBe(CommErrorCode.FINANCE_INVALID);
    // Not uploaded yet, wrong academy, not a real PDF: all refused.
    expect(await codeOf(add(ownerId, { receiptKey: auth.objectKey }))).toBe(CommErrorCode.FINANCE_INVALID);
    stored.set(auth.objectKey, { head: PDF, byteSize: PDF.length });
    expect(await codeOf(add(ownerId, { receiptKey: `finance-receipts/${randomUUID()}/${randomUUID()}` }))).toBe(CommErrorCode.FINANCE_INVALID);
    const fake = await money.authorizeReceipt(ownerId, { mimeType: 'application/pdf', byteSize: 10 });
    stored.set(fake.objectKey, { head: Buffer.from('<html>not a pdf'), byteSize: 15 });
    expect(await codeOf(add(ownerId, { receiptKey: fake.objectKey }))).toBe(CommErrorCode.FINANCE_INVALID);
    const row = await add(ownerId, { department: 'sales', receiptKey: auth.objectKey });
    expect(row.hasReceipt).toBe(true);
    expect((await money.receiptUrl(ownerId, row.id)).url).toContain(auth.objectKey);
    expect((await money.receiptUrl(salesManagerId, row.id)).url).toContain(auth.objectKey); // their department
    expect(await codeOf(money.receiptUrl(opsManagerId, row.id))).toBe(CommErrorCode.FINANCE_NOT_FOUND); // not theirs
    expect(await codeOf(money.receiptUrl(ownerId, (await add(ownerId)).id))).toBe(CommErrorCode.FINANCE_NOT_FOUND); // none attached
  });
});

describe('B. the books', () => {
  it('before the books start date nothing posts and the list says so; setting the date posts what is on or after it', async () => {
    const e = await add(ownerId);
    expect(e.ledger).toBe('not_in_books');
    expect(await entries()).toEqual([]);
    expect((await money.list(ownerId, { month: MONTH })).booksStarted).toBe(false);
    await finance.setBooksStart(ownerId, { date: START });
    const old = await add(ownerId, { date: BEFORE_START, amount: '7.00' }); // before the start: list only
    expect(old.ledger).toBe('not_in_books');
    const now = await add(ownerId, { amount: '12.00' });
    expect(now.ledger).toBe('posted');
    // The first one (dated today, on or after the start) was waiting and is posted by the next pass.
    await prisma.$queryRawUnsafe(`select * from chat.money_out_post_pending(chat.default_organization_id())`);
    const list = await money.list(ownerId, { month: MONTH });
    expect(list.booksStarted).toBe(true);
    expect(list.rows.every((r) => r.ledger === 'posted')).toBe(true);
    const es = await entries();
    expect(es.length).toBe(2);
    const ls = await lines(es[0]!.id);
    expect(ls.map((l) => [l.key, l.side, l.usd, l.dept])).toEqual([['cash_bank', 'credit', '10000', 'general'], ['software', 'debit', '10000', 'general']]);
    expect((await money.list(ownerId, { month: BEFORE_START.slice(0, 7) })).rows[0]!.ledger).toBe('not_in_books');
  });

  it('a locked month refuses a new expense once the books have started', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    await add(ownerId, { date: `${PREV_MONTH}-05` });
    await finance.lockMonth(ownerId, { month: PREV_MONTH });
    expect(await codeOf(add(ownerId, { date: `${PREV_MONTH}-20` }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(ads(ownerId, { from: `${PREV_MONTH}-02`, to: `${PREV_MONTH}-09` }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(add(ownerId))).toBe('ok'); // this month is open
  });

  it('a correction is a reversal: a row, and a reversing entry when the expense was posted; the original is never touched', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const e = await add(ownerId, { amount: '30.00' });
    const r = await money.reverse(ownerId, e.id, { reason: 'wrong amount' });
    expect(r).toMatchObject({ kind: 'reversal', reversesId: e.id, reverseReason: 'wrong amount', amountMinor: 3000, usdMinor: 3000, ledger: 'posted' });
    const after = await money.list(ownerId, { month: MONTH });
    expect(after.rows.find((x) => x.id === e.id)).toMatchObject({ reversed: true, amountMinor: 3000 });
    expect(after.totals).toEqual({ usdMinor: 0, count: 0 }); // neither the reversed expense nor its reversal count
    const es = await entries();
    expect(es.map((x) => x.source_kind)).toEqual(['expense', 'expense_reversal']);
    expect(es[1]!.reverses_entry_id).toBe(es[0]!.id);
    const net = await prisma.$queryRawUnsafe<{ net: string }[]>(
      `select coalesce(sum(case side when 'debit' then amount_usd_minor else -amount_usd_minor end), 0)::text as net from chat.fin_entry_line l join chat.fin_account a on a.id = l.account_id where a.key = 'software'`);
    expect(net[0]!.net).toBe('0');
    expect(await codeOf(money.reverse(ownerId, e.id, { reason: 'again' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(money.reverse(ownerId, r.id, { reason: 'reverse the reversal' }))).toBe(CommErrorCode.FINANCE_CLOSED);
    expect(await codeOf(money.reverse(ownerId, randomUUID(), { reason: 'x' }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(money.reverse(ownerId, (await add(ownerId)).id, { reason: '' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });

  it('an expense reversed before the books start never reaches the books', async () => {
    const e = await add(ownerId);
    const r = await money.reverse(ownerId, e.id, { reason: 'duplicate' });
    expect(r.ledger).toBe('not_in_books');
    await finance.setBooksStart(ownerId, { date: START });
    await prisma.$queryRawUnsafe(`select * from chat.money_out_post_pending(chat.default_organization_id())`);
    expect(await entries()).toEqual([]);
  });

  it('an expense is never edited or deleted, through the API or straight at the database', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const e = await add(ownerId);
    for (const sql of [
      `update chat.expense set amount_minor = 1`, `delete from chat.expense`, `update chat.expense_posting set entry_id = entry_id`, `delete from chat.expense_posting`,
    ]) expect([sql, await rawError(prisma.$executeRawUnsafe(sql))]).toEqual([sql, expect.stringMatching(/never changed or deleted/)]);
    expect((await money.list(ownerId, { month: MONTH })).rows.map((r) => r.id)).toContain(e.id);
  });
});

describe('C. ads', () => {
  it('each platform posts to its own ads line; the department defaults to Sales; a period is kept', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    const platforms: Array<[string, string]> = [['meta', 'meta_ads'], ['google', 'google_ads'], ['tiktok', 'tiktok_ads'], ['snapchat', 'snapchat_ads'], ['other', 'other_ads']];
    for (const [platform, line] of platforms) {
      const r = await ads(ads === undefined ? ownerId : ownerId, { platform, campaign: `Camp ${platform}`, from: `${MONTH}-01`, to: `${MONTH}-10` });
      expect(r).toMatchObject({ kind: 'ads', adsPlatform: platform, campaign: `Camp ${platform}`, periodFrom: `${MONTH}-01`, periodTo: `${MONTH}-10`, department: { key: 'sales' }, account: { key: line }, ledger: 'posted' });
    }
    const es = await entries();
    expect(es.length).toBe(5);
    expect((await lines(es[0]!.id)).map((l) => l.key)).toEqual(['cash_bank', 'meta_ads']);
    expect((await ads(ownerId, { department: 'operations' })).department.key).toBe('operations');
  });

  it('refuses a bad platform, no campaign, a backwards period; ads are listed on their own, reversals included', async () => {
    for (const bad of [{ platform: 'myspace' }, { campaign: '' }, { from: `${MONTH}-10`, to: `${MONTH}-02` }, { amount: '0' }]) {
      expect([JSON.stringify(bad), await codeOf(ads(ownerId, bad))]).toEqual([JSON.stringify(bad), CommErrorCode.FINANCE_INVALID]);
    }
    const a = await ads(ownerId, { campaign: 'Keep' });
    const x = await add(ownerId);
    const r = await money.reverse(ownerId, a.id, { reason: 'wrong campaign' });
    expect(r).toMatchObject({ kind: 'reversal', campaign: 'Keep', adsPlatform: 'meta' });
    const onlyAds = await money.list(ownerId, { month: MONTH, kind: 'ads' });
    expect(onlyAds.rows.map((y) => y.id).sort()).toEqual([a.id, r.id].sort());
    const onlyExpenses = await money.list(ownerId, { month: MONTH, kind: 'expense' });
    expect(onlyExpenses.rows.map((y) => y.id)).toEqual([x.id]);
    expect(await codeOf(money.list(ownerId, { month: MONTH, kind: 'weird' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('D. recurring expenses', () => {
  const recurring = (over: Record<string, unknown> = {}) =>
    money.createRecurring(ownerId, { name: 'Zoom', department: 'general', account: 'software', currency: 'USD', amount: '15.00', dayOfMonth: 5, ...over });

  it('one draft a month however often it is generated; the due day is clamped to the month\'s end', async () => {
    const r = await recurring({ name: 'Domain', dayOfMonth: 31 });
    await money.recurring(ownerId); await money.recurring(ownerId);
    await prisma.$queryRawUnsafe(`select chat.money_out_generate_drafts(chat.default_organization_id(), $1::date)`, TODAY);
    const view = await money.recurring(ownerId);
    expect(view.items.map((i) => i.id)).toEqual([r.id]);
    expect(view.drafts).toHaveLength(1);
    const lastDay = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + 1, 0)).toISOString().slice(0, 10);
    expect(view.drafts[0]).toMatchObject({ recurringId: r.id, month: MONTH, dueDate: lastDay, amountMinor: 1500, status: 'draft' });
    // A draft is not an expense: nothing in the list or the totals until it is confirmed.
    expect((await money.list(ownerId, { month: MONTH })).rows).toEqual([]);
    // Next month gets its own draft.
    const next = new Date(Date.UTC(NOW.getUTCFullYear(), NOW.getUTCMonth() + 1, 15)).toISOString().slice(0, 10);
    await prisma.$queryRawUnsafe(`select chat.money_out_generate_drafts(chat.default_organization_id(), $1::date)`, next);
    expect((await prisma.$queryRawUnsafe<{ n: number }[]>(`select count(*)::int as n from chat.expense_draft`))[0]!.n).toBe(2);
  });

  it('confirm with one click, the amount editable first; the expense is dated the due day and is an ordinary expense', async () => {
    await finance.setBooksStart(ownerId, { date: START });
    await recurring();
    const [d] = (await money.recurring(ownerId)).drafts;
    const e = await money.confirmDraft(ownerId, d!.id, { amount: '17.50' });
    expect(e).toMatchObject({ kind: 'expense', amountMinor: 1750, recurring: true, note: 'Zoom', date: d!.dueDate, ledger: expect.stringMatching(/posted|waiting/) });
    expect((await money.recurring(ownerId)).drafts).toEqual([]);
    expect(await codeOf(money.confirmDraft(ownerId, d!.id, {}))).toBe(CommErrorCode.FINANCE_CLOSED); // once
    // No second draft for the same month, and the confirmed amount is the edited one.
    await money.recurring(ownerId);
    expect((await money.recurring(ownerId)).drafts).toEqual([]);
    expect((await prisma.$queryRawUnsafe<{ amount_minor: string; status: string }[]>(`select amount_minor::text, status from chat.expense_draft`))[0]).toEqual({ amount_minor: '1750', status: 'confirmed' });
  });

  it('confirm without an amount uses the set one; skip and stop leave no expense; a locked month refuses the confirm', async () => {
    await recurring({ name: 'A' }); await recurring({ name: 'B', amount: '9.00' });
    const drafts = (await money.recurring(ownerId)).drafts;
    expect(drafts).toHaveLength(2);
    const a = drafts.find((x) => x.name === 'A')!; const b = drafts.find((x) => x.name === 'B')!;
    expect((await money.confirmDraft(ownerId, a.id, {})).amountMinor).toBe(1500);
    await money.skipDraft(ownerId, b.id);
    expect(await codeOf(money.skipDraft(ownerId, b.id))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    const c = await recurring({ name: 'C' });
    await money.stopRecurring(ownerId, c.id);
    expect((await money.recurring(ownerId)).items.map((i) => i.name).sort()).toEqual(['A', 'B']);
    expect((await money.list(ownerId, { month: MONTH })).rows).toHaveLength(1);
    // A draft whose due day is in a locked month cannot be confirmed.
    await finance.setBooksStart(ownerId, { date: START });
    await prisma.$executeRawUnsafe(`insert into chat.expense_draft (organization_id, recurring_id, month, due_date, amount_minor)
      select chat.default_organization_id(), id, $1::date, $2::date, 100 from chat.expense_recurring where name = 'A'`, `${PREV_MONTH}-01`, `${PREV_MONTH}-05`);
    await finance.lockMonth(ownerId, { month: PREV_MONTH });
    const old = await prisma.$queryRawUnsafe<{ id: string }[]>(`select id::text from chat.expense_draft where month = $1::date`, `${PREV_MONTH}-01`);
    expect(await codeOf(money.confirmDraft(ownerId, old[0]!.id, {}))).toBe(CommErrorCode.FINANCE_CLOSED);
  });

  it('refuses a recurring expense on a pay line, with a bad day or no name', async () => {
    for (const bad of [{ account: 'teacher_salaries' }, { dayOfMonth: 0 }, { dayOfMonth: 32 }, { name: '' }, { amount: '0' }]) {
      expect([JSON.stringify(bad), await codeOf(recurring(bad))]).toEqual([JSON.stringify(bad), CommErrorCode.FINANCE_INVALID]);
    }
  });

  it('the worker sweep creates the drafts and posts what waits, only while the feature is on for somebody', async () => {
    await recurring();
    await feature([]);
    expect(await money.sweep()).toEqual({ drafts: 0, posted: 0 });
    await feature([ownerId]);
    expect((await money.sweep()).drafts).toBe(0); // recurring() already generated this month's draft
    await prisma.$executeRawUnsafe(`truncate chat.expense_draft`);
    expect((await money.sweep()).drafts).toBe(1);
  });
});

describe('E. the list', () => {
  it('filters by month, department, money line and currency; USD totals leave out what was reversed; the EGP rate is for the toggle', async () => {
    await finance.setManualRate(ownerId, { currency: 'EGP', date: TODAY, rate: '50' });
    await add(ownerId, { department: 'general', account: 'software', amount: '100.00' });
    await add(ownerId, { department: 'general', account: 'office_rent', currency: 'AED', amount: '367.25' });
    await add(ownerId, { department: 'operations', account: 'software', currency: 'SAR', amount: '37.50' });
    const gone = await add(ownerId, { department: 'sales', account: 'hosting_servers', amount: '999.00' });
    await money.reverse(ownerId, gone.id, { reason: 'mistake' });
    await add(ownerId, { date: `${PREV_MONTH}-15`, amount: '1.00' });
    const all = await money.list(ownerId, { month: MONTH });
    expect(all.totals).toEqual({ usdMinor: 10000 + 10000 + 1000, count: 3 });
    expect(all.egpPerUsd).toBe(50);
    expect((await money.list(ownerId, { month: MONTH, department: 'general' })).totals.usdMinor).toBe(20000);
    expect((await money.list(ownerId, { month: MONTH, account: 'software' })).totals.usdMinor).toBe(11000);
    expect((await money.list(ownerId, { month: MONTH, currency: 'AED' })).rows).toHaveLength(1);
    expect((await money.list(ownerId, { month: PREV_MONTH })).totals).toEqual({ usdMinor: 100, count: 1 });
    expect((await money.list(ownerId, {})).month).toBe(MONTH);
    expect(await codeOf(money.list(ownerId, { month: '2026-13' }))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('F. who', () => {
  it('the super admin reads everything; a department manager reads only their department and writes nothing; others get nothing', async () => {
    const sales = await add(ownerId, { department: 'sales', account: 'software' });
    const ops = await add(ownerId, { department: 'operations', account: 'software' });
    const gen = await add(ownerId, { department: 'general', account: 'software' });
    expect((await money.list(ownerId, { month: MONTH })).rows.map((r) => r.id).sort()).toEqual([sales.id, ops.id, gen.id].sort());
    expect((await money.list(salesManagerId, { month: MONTH })).rows.map((r) => r.id)).toEqual([sales.id]);
    expect((await money.list(opsManagerId, { month: MONTH })).rows.map((r) => r.id)).toEqual([ops.id]);
    expect((await money.list(salesManagerId, { month: MONTH, department: 'operations' })).rows).toEqual([]); // asking for another's department changes nothing
    expect((await money.options(salesManagerId)).departments.map((d) => d.key)).toEqual(['sales']);
    expect(await money.access(ownerId)).toEqual({ enabled: true, canManage: true });
    expect(await money.access(salesManagerId)).toEqual({ enabled: true, canManage: false });
    // Read-only: every write is refused to a manager, and to anyone not listed.
    for (const call of [
      () => add(salesManagerId, { department: 'sales' }), () => ads(salesManagerId), () => money.reverse(salesManagerId, sales.id, { reason: 'x' }),
      () => money.authorizeReceipt(salesManagerId, { mimeType: 'application/pdf', byteSize: 10 }), () => money.recurring(salesManagerId),
      () => money.createRecurring(salesManagerId, { name: 'x', department: 'sales', account: 'software', currency: 'USD', amount: '1', dayOfMonth: 1 }),
    ]) expect(await codeOf(call())).toBe(CommErrorCode.FINANCE_FORBIDDEN);
    // A supervisor (not a manager) and a person who is not on the feature list: nothing, as if it did not exist.
    expect(await money.access(s.otherAdminId)).toEqual({ enabled: false, canManage: false });
    expect(await codeOf(money.list(s.otherAdminId, { month: MONTH }))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(money.options(s.otherAdminId))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    expect(await codeOf(add(s.otherAdminId))).toBe(CommErrorCode.FINANCE_NOT_FOUND);
    await feature([ownerId]);
    expect(await codeOf(money.list(salesManagerId, { month: MONTH }))).toBe(CommErrorCode.FINANCE_NOT_FOUND); // a manager not listed
    // A teacher or a parent account is not staff at all.
    expect(await money.access(s.teacherId)).toEqual({ enabled: false, canManage: false });
    expect(await money.access(s.parentId)).toEqual({ enabled: false, canManage: false });
  });

  it('every write and every manager read is audited, and the trail never holds an amount', async () => {
    const e = await add(ownerId, { department: 'sales', amount: '4321.00', note: 'secret amount 4321' });
    await ads(ownerId, { amount: '8765.00' });
    await money.reverse(ownerId, e.id, { reason: 'oops' });
    await money.list(salesManagerId, { month: MONTH });
    await money.recurring(ownerId);
    const rec = await money.createRecurring(ownerId, { name: 'Tool', department: 'general', account: 'software', currency: 'USD', amount: '6543.00', dayOfMonth: 3 });
    const [d] = (await money.recurring(ownerId)).drafts;
    await money.confirmDraft(ownerId, d!.id, { amount: '6544.00' });
    await money.stopRecurring(ownerId, rec.id);
    const rows = await prisma.$queryRawUnsafe<{ action: string; actor_id: string; after: unknown; reason: string | null }[]>(
      `select action, actor_id::text, after, reason from chat.audit_log where action like 'money_out.%' order by id`);
    expect(rows.map((r) => r.action)).toEqual(expect.arrayContaining([
      'money_out.expense_added', 'money_out.ads_added', 'money_out.expense_reversed', 'money_out.viewed', 'money_out.recurring_added', 'money_out.draft_confirmed', 'money_out.recurring_stopped',
    ]));
    expect(rows.find((r) => r.action === 'money_out.viewed')!.actor_id).toBe(salesManagerId);
    // Ids are random hex, so a short digit run can appear in one by chance; the amounts are looked for outside them.
    const text = JSON.stringify(rows).replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '');
    for (const amount of ['4321', '8765', '6543', '6544']) expect(text).not.toContain(amount);
  });

  it('a manager\'s own department list never carries another department\'s expense, its receipt, or its reversal', async () => {
    const ops = await add(ownerId, { department: 'operations' });
    const r = await money.reverse(ownerId, ops.id, { reason: 'x' });
    const salesView = await money.list(salesManagerId, { month: MONTH });
    expect(JSON.stringify(salesView)).not.toContain(ops.id);
    expect(JSON.stringify(salesView)).not.toContain(r.id);
    expect(salesView.totals).toEqual({ usdMinor: 0, count: 0 });
  });
});
