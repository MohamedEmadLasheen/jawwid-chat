import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE, OBJECT_STORAGE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import type { ObjectStorage } from '../communication/attachments/object-storage';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import {
  CURRENCIES,
  canSeeAnyMoney,
  closed,
  financeScope,
  firstOpenDay,
  forbidden,
  invalid,
  optionalText,
  parseCurrency,
  parseDay,
  parseKey,
  parseMinor,
  parseMonth,
  parseText,
  parseUuid,
  toUsdMinor,
  type Currency,
  type FinanceViewer,
} from '../finance/finance-rules';
import { mapLedgerError } from '../finance/finance.service';
import { OTHER_EXPENSE_LINES } from '../payroll-tabs/payroll-tabs-rules';
import { ADS_ACCOUNT_KEYS, ADS_PLATFORMS, RECEIPT_MAX_BYTES, RECEIPT_TYPES, isExpenseLine, monthBounds, parsePlatform, sniffReceipt } from './money-out-rules';

const ROW_LIMIT = 500;

interface Who {
  orgId: string;
  staffId: string;
  owner: boolean;
  viewer: FinanceViewer;
  /** The finance departments this person may read; null: all. */
  departments: readonly string[] | null;
}

interface Row {
  id: string; kind: 'expense' | 'ads' | 'reversal'; expense_date: string; dept_key: string; dept_ar: string; dept_en: string;
  acct_key: string; acct_ar: string; acct_en: string; currency: string; amount_minor: bigint; rate_units_per_usd: string; amount_usd_minor: bigint;
  note: string | null; has_receipt: boolean; ads_platform: string | null; campaign: string | null; period_from: string | null; period_to: string | null;
  recurring: boolean; reversed: boolean; reverses_expense_id: string | null; reverse_reason: string | null; ledger: 'posted' | 'waiting' | 'not_in_books';
}

const ROW_SELECT = Prisma.sql`
  select v.id, v.kind, to_char(v.expense_date, 'YYYY-MM-DD') as expense_date, v.dept_key, v.dept_ar, v.dept_en, v.acct_key, v.acct_ar, v.acct_en,
         v.currency, v.amount_minor, v.rate_units_per_usd::text as rate_units_per_usd, v.amount_usd_minor, v.note, v.has_receipt,
         coalesce(v.ads_platform, o.ads_platform) as ads_platform, coalesce(v.campaign, o.campaign) as campaign,
         to_char(coalesce(v.period_from, o.period_from), 'YYYY-MM-DD') as period_from, to_char(coalesce(v.period_to, o.period_to), 'YYYY-MM-DD') as period_to,
         v.recurring, v.reversed, v.reverses_expense_id, v.reverse_reason, v.ledger
    from chat.money_out_v v
    left join chat.expense o on o.id = v.reverses_expense_id`;

const dept = (r: Row) => ({ key: r.dept_key, nameAr: r.dept_ar, nameEn: r.dept_en });
const acct = (r: Row) => ({ key: r.acct_key, nameAr: r.acct_ar, nameEn: r.acct_en });

function toRow(r: Row) {
  return {
    id: r.id,
    kind: r.kind,
    date: r.expense_date,
    department: dept(r),
    account: acct(r),
    currency: r.currency,
    amountMinor: Number(r.amount_minor),
    rateUnitsPerUsd: Number(r.rate_units_per_usd),
    usdMinor: Number(r.amount_usd_minor),
    note: r.note,
    hasReceipt: r.has_receipt,
    adsPlatform: r.ads_platform,
    campaign: r.campaign,
    periodFrom: r.period_from,
    periodTo: r.period_to,
    recurring: r.recurring,
    reversed: r.reversed,
    reversesId: r.reverses_expense_id,
    reverseReason: r.reverse_reason,
    ledger: r.ledger,
  };
}

/**
 * PD-75 phase 4: money out. The expenses list, the ads tab, receipts, reversals and the recurring drafts. Behind chat.config
 * feature.money_out (`staff` names who sees it at all). Then the finance rules: the super admin reads every department and is the
 * only writer; a department manager reads only their own department's expenses; a supervisor, or anyone else, gets a 404.
 * Pay lines are not expenses here (payroll is a later phase). Every write and every manager read is audited (names, never amounts).
 */
@Injectable()
export class MoneyOutService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(OBJECT_STORAGE) private readonly storage: ObjectStorage,
  ) {}

  // ------------------------------------------------------------------ who

  private async who(actorId: string): Promise<Who | null> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) return null;
    const [cfg] = await this.prisma.$queryRaw<{ listed: boolean }[]>`
      select coalesce((value -> 'staff') ? ${actor.actorId}, false) as listed from chat.config where key = 'feature.money_out'`;
    if (!cfg?.listed) return null;
    const managed = await this.prisma.$queryRaw<{ kind: string; fin_key: string | null }[]>`
      select d.kind, fd.key as fin_key
        from chat.department d
        left join chat.fin_department fd on fd.organization_id = d.organization_id and fd.org_department_kind = d.kind
       where d.manager_id = ${actor.actorId}::uuid and d.organization_id = ${actor.organizationId}::uuid`;
    const isManager = actor.staffRole === StaffRole.MANAGER;
    const viewer: FinanceViewer = {
      staffId: actor.actorId,
      role: actor.staffRole,
      managedKinds: new Set(isManager ? managed.map((m) => m.kind) : []),
      departmentKeys: new Set(isManager ? managed.flatMap((m) => (m.fin_key ? [m.fin_key] : [])) : []),
    };
    if (!canSeeAnyMoney(viewer)) return null;
    const scope = financeScope(viewer);
    const departments = scope.all ? null : [...scope.departmentKeys];
    if (departments && departments.length === 0) return null;
    return { orgId: actor.organizationId, staffId: actor.actorId, owner: actor.staffRole === StaffRole.SUPER_ADMIN, viewer, departments };
  }

  private async reader(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  private async owner(actorId: string): Promise<Who> {
    const w = await this.reader(actorId);
    if (!w.owner) throw forbidden('only the finance owner records expenses');
    return w;
  }

  private scope(w: Who): Prisma.Sql {
    return w.departments ? Prisma.sql`and v.dept_key = any(${w.departments}::text[])` : Prisma.empty;
  }

  async access(actorId: string): Promise<{ enabled: boolean; canManage: boolean }> {
    const w = await this.who(actorId);
    return { enabled: w !== null, canManage: w?.owner === true };
  }

  // ------------------------------------------------------------------ options and list

  async options(actorId: string) {
    const w = await this.reader(actorId);
    const depts = await this.prisma.$queryRaw<{ key: string; name_ar: string; name_en: string }[]>`
      select d.key, d.name_ar, d.name_en from chat.fin_department d
       where d.organization_id = ${w.orgId}::uuid ${w.departments ? Prisma.sql`and d.key = any(${w.departments}::text[])` : Prisma.empty}
       order by d.sort_order`;
    const accts = await this.prisma.$queryRaw<{ key: string; name_ar: string; name_en: string; kind: string; dept_key: string }[]>`
      select a.key, a.name_ar, a.name_en, a.kind, d.key as dept_key from chat.fin_account a join chat.fin_department d on d.id = a.department_id
       where a.organization_id = ${w.orgId}::uuid and a.is_active and a.kind = 'expense' order by a.sort_order, a.key`;
    return {
      canManage: w.owner,
      departments: depts.map((d) => ({ key: d.key, nameAr: d.name_ar, nameEn: d.name_en })),
      accounts: accts.filter((a) => isExpenseLine(a.key, a.kind)).map((a) => ({ key: a.key, nameAr: a.name_ar, nameEn: a.name_en, departmentKey: a.dept_key })),
      adsPlatforms: ADS_PLATFORMS.map((p) => ({ key: p.key, nameAr: p.nameAr, nameEn: p.nameEn })),
      currencies: [...CURRENCIES],
    };
  }

  private async currentMonth(): Promise<string> {
    return localDay(new Date(), ACADEMY_ZONE).slice(0, 7);
  }

  async list(actorId: string, q: { month?: string; department?: string; account?: string; currency?: string; kind?: string }) {
    const w = await this.reader(actorId);
    const month = q.month ? q.month : await this.currentMonth();
    const first = parseMonth(month);
    const conds: Prisma.Sql[] = [
      Prisma.sql`v.organization_id = ${w.orgId}::uuid`,
      Prisma.sql`v.expense_date >= ${first}::date and v.expense_date < (${first}::date + interval '1 month')`,
    ];
    if (q.department) conds.push(Prisma.sql`v.dept_key = ${parseKey(q.department, 'department')}`);
    if (q.account) conds.push(Prisma.sql`v.acct_key = ${parseKey(q.account, 'account')}`);
    if (q.currency) conds.push(Prisma.sql`v.currency = ${parseCurrency(q.currency)}`);
    if (q.kind === 'ads') conds.push(Prisma.sql`v.acct_key = any(${[...ADS_ACCOUNT_KEYS]}::text[])`);
    else if (q.kind === 'expense') conds.push(Prisma.sql`not (v.acct_key = any(${[...ADS_ACCOUNT_KEYS]}::text[]))`);
    else if (q.kind) throw invalid('kind must be expense or ads');
    const where = Prisma.sql`${Prisma.join(conds, ' and ')} ${this.scope(w)}`;
    const rows = await this.prisma.$queryRaw<Row[]>`
      ${ROW_SELECT} where ${where} order by v.expense_date desc, v.created_at desc, v.id desc limit ${ROW_LIMIT}`;
    const [tot] = await this.prisma.$queryRaw<{ usd: bigint | null; n: bigint }[]>`
      select coalesce(sum(v.amount_usd_minor), 0)::bigint as usd, count(*)::bigint as n from chat.money_out_v v
       where ${where} and v.kind <> 'reversal' and not v.reversed`;
    const [set] = await this.prisma.$queryRaw<{ started: boolean }[]>`
      select exists (select 1 from chat.fin_setting where organization_id = ${w.orgId}::uuid and books_start_date is not null) as started`;
    const egp = await this.prisma.$queryRaw<{ units_per_usd: string }[]>`select units_per_usd::text from chat.fin_rate_on(${w.orgId}::uuid, 'EGP', ${localDay(new Date(), ACADEMY_ZONE)}::date)`;
    if (!w.owner) await this.auditRead(w, 'list');
    return {
      month,
      booksStarted: set?.started ?? false,
      rows: rows.map(toRow),
      totals: { usdMinor: Number(tot?.usd ?? 0), count: Number(tot?.n ?? 0) },
      egpPerUsd: egp[0] ? Number(egp[0].units_per_usd) : null,
    };
  }

  private async auditRead(w: Who, what: string) {
    await this.prisma.$transaction((tx) =>
      this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.viewed', entity: 'expense', entityId: w.orgId, after: { what }, reason: 'a department manager read the expenses of their department' }));
  }

  // ------------------------------------------------------------------ writes

  /** A new entry in a month that is already locked (once the books have started) is refused, before anything is written. */
  private async assertOpen(tx: Prisma.TransactionClient, orgId: string, day: string) {
    const [r] = await tx.$queryRaw<{ started: boolean; locked: boolean }[]>`
      select (s.books_start_date is not null and ${day}::date >= s.books_start_date) as started,
             exists (select 1 from chat.fin_period_lock l where l.organization_id = ${orgId}::uuid and l.month = date_trunc('month', ${day}::date)::date) as locked
        from (select ${orgId}::uuid as o) x left join chat.fin_setting s on s.organization_id = x.o`;
    if (r?.started && r.locked) throw closed('that month is locked: record it in the next open month');
  }

  private async rate(tx: Prisma.TransactionClient, orgId: string, currency: Currency, day: string) {
    const [r] = await tx.$queryRaw<{ units_per_usd: string; rate_date: string; source: string }[]>`
      select units_per_usd::text, to_char(rate_date, 'YYYY-MM-DD') as rate_date, source from chat.fin_rate_on(${orgId}::uuid, ${currency}, ${day}::date)`;
    if (!r) throw new CommError(CommErrorCode.FINANCE_NO_RATE, `no ${currency} rate is known for ${day}`, 409);
    return { unitsPerUsd: Number(r.units_per_usd), date: r.rate_date, source: r.source };
  }

  private async insertExpense(
    tx: Prisma.TransactionClient, w: Who,
    e: { kind: 'expense' | 'ads' | 'reversal'; date: string; deptId: string; accountId: string; currency: Currency; amount: bigint; note: string | null; receiptKey?: string | null;
         platform?: string | null; campaign?: string | null; from?: string | null; to?: string | null; recurringId?: string | null; reverses?: string | null; reason?: string | null;
         rate?: { unitsPerUsd: number; date: string; source: string; usd: bigint } },
  ): Promise<string> {
    const rate = e.rate ?? await (async () => {
      const r = await this.rate(tx, w.orgId, e.currency, e.date);
      const usd = toUsdMinor(e.amount, r.unitsPerUsd);
      if (usd <= 0n) throw invalid('that amount is too small to record');
      return { ...r, usd };
    })();
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      insert into chat.expense (organization_id, kind, expense_date, department_id, account_id, currency, amount_minor, rate_units_per_usd, rate_date, rate_source,
                                amount_usd_minor, note, receipt_key, ads_platform, campaign, period_from, period_to, recurring_id, reverses_expense_id, reverse_reason)
      values (${w.orgId}::uuid, ${e.kind}, ${e.date}::date, ${e.deptId}::uuid, ${e.accountId}::uuid, ${e.currency}, ${e.amount}, ${rate.unitsPerUsd}, ${rate.date}::date, ${rate.source},
              ${rate.usd}, ${e.note}, ${e.receiptKey ?? null}, ${e.platform ?? null}, ${e.campaign ?? null}, ${e.from ?? null}::date, ${e.to ?? null}::date,
              ${e.recurringId ?? null}::uuid, ${e.reverses ?? null}::uuid, ${e.reason ?? null})
      returning id`;
    return row.id;
  }

  private async deptId(orgId: string, key: string): Promise<string> {
    const [d] = await this.prisma.$queryRaw<{ id: string }[]>`select id from chat.fin_department where organization_id = ${orgId}::uuid and key = ${key}`;
    if (!d) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such department', 404);
    return d.id;
  }

  private async accountOf(orgId: string, key: string): Promise<{ id: string; kind: string; key: string }> {
    const [a] = await this.prisma.$queryRaw<{ id: string; kind: string; key: string }[]>`
      select id, kind, key from chat.fin_account where organization_id = ${orgId}::uuid and key = ${key} and is_active`;
    if (!a) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such money line', 404);
    return a;
  }

  private async one(w: Who, id: string) {
    const [r] = await this.prisma.$queryRaw<Row[]>`${ROW_SELECT} where v.id = ${id}::uuid and v.organization_id = ${w.orgId}::uuid ${this.scope(w)}`;
    if (!r) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such expense', 404);
    return toRow(r);
  }

  /** Whatever is waiting goes to the books now; a locked month or a missing rate leaves it waiting. Never fails the caller. */
  private async post(orgId: string) {
    try { await this.prisma.$queryRaw`select * from chat.money_out_post_pending(${orgId}::uuid)`; } catch { /* waits for the next sweep */ }
  }

  private async attachReceipt(w: Who, raw: unknown): Promise<string | null> {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string' || !raw.startsWith(`finance-receipts/${w.orgId}/`)) throw invalid('receiptKey is not a receipt of this academy');
    const head = await this.storage.readHead(raw, 16);
    if (!head) throw invalid('the receipt file was not uploaded');
    if (head.byteSize > RECEIPT_MAX_BYTES) throw invalid('the receipt file is too large (10 MB at most)');
    if (!sniffReceipt(head.head)) throw invalid('the receipt must be a PDF, JPEG or PNG file');
    return raw;
  }

  async create(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const date = parseDay(body.date, 'date');
    const accountKey = parseKey(body.account, 'account');
    const currency = parseCurrency(body.currency);
    const amount = parseMinor(body.amount);
    const note = optionalText(body.note, 'note', 200);
    const acct = await this.accountOf(w.orgId, accountKey);
    if (!isExpenseLine(acct.key, acct.kind)) throw invalid('that money line is not for expenses (ads have their own tab; pay is a later phase)');
    const deptId = await this.deptId(w.orgId, parseKey(body.department, 'department'));
    const receiptKey = await this.attachReceipt(w, body.receiptKey);
    const id = await this.write(async (tx) => {
      await this.assertOpen(tx, w.orgId, date);
      const eid = await this.insertExpense(tx, w, { kind: 'expense', date, deptId, accountId: acct.id, currency, amount, note, receiptKey });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.expense_added', entity: 'expense', entityId: eid, after: { account: acct.key, date, currency }, reason: 'expense recorded' });
      return eid;
    });
    await this.post(w.orgId);
    return this.one(w, id);
  }

  /**
   * The payroll "other expenses" tab (PD-75): rent, maintenance, entertainment and the catch-all line, always under Operations, written
   * to this same expenses ledger. The caller (PayrollTabsService) has already decided that this person may record; nothing here widens
   * who may read or reverse expenses elsewhere.
   */
  async createOperationsExpense(by: { orgId: string; staffId: string }, body: Record<string, unknown>) {
    const w: Who = { orgId: by.orgId, staffId: by.staffId, owner: false, viewer: { staffId: by.staffId, role: 'manager', departmentKeys: new Set(['operations']), managedKinds: new Set(['operations']) }, departments: ['operations'] };
    const date = parseDay(body.date, 'date');
    const accountKey = parseKey(body.account, 'account');
    if (!OTHER_EXPENSE_LINES.includes(accountKey)) throw invalid('this tab records rent, maintenance, entertainment or other expenses');
    const currency = parseCurrency(body.currency ?? 'EGP');
    const amount = parseMinor(body.amount);
    const note = optionalText(body.note, 'note', 200);
    const acct = await this.accountOf(w.orgId, accountKey);
    const deptId = await this.deptId(w.orgId, 'operations');
    const id = await this.write(async (tx) => {
      await this.assertOpen(tx, w.orgId, date);
      const eid = await this.insertExpense(tx, w, { kind: 'expense', date, deptId, accountId: acct.id, currency, amount, note });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.expense_added', entity: 'expense', entityId: eid, after: { account: acct.key, date, currency, via: 'payroll_tabs' }, reason: 'expense recorded from the payroll other-expenses tab' });
      return eid;
    });
    await this.post(w.orgId);
    return this.one(w, id);
  }

  /** The Operations expenses of the "other expenses" tab for a month (YYYY-MM): the rows and the USD total of what stands. */
  async listOperationsOther(orgId: string, month: string) {
    const first = parseMonth(month);
    const rows = await this.prisma.$queryRaw<Row[]>`
      ${ROW_SELECT} where v.organization_id = ${orgId}::uuid and v.dept_key = 'operations' and v.acct_key = any(${[...OTHER_EXPENSE_LINES]}::text[])
         and v.expense_date >= ${first}::date and v.expense_date < (${first}::date + interval '1 month')
       order by v.expense_date desc, v.created_at desc, v.id desc limit ${ROW_LIMIT}`;
    const live = rows.filter((r) => r.kind !== 'reversal' && !r.reversed);
    return { rows: rows.map(toRow), totalUsdMinor: live.reduce((a, r) => a + Number(r.amount_usd_minor), 0) };
  }

  async createAds(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const platform = parsePlatform(body.platform);
    const campaign = parseText(body.campaign, 'campaign', 120);
    const from = parseDay(body.from, 'from');
    const to = parseDay(body.to, 'to');
    if (to < from) throw invalid('the period ends before it starts');
    const currency = parseCurrency(body.currency);
    const amount = parseMinor(body.amount);
    const note = optionalText(body.note, 'note', 200);
    const acct = await this.accountOf(w.orgId, platform.accountKey);
    const deptId = await this.deptId(w.orgId, body.department === undefined || body.department === '' ? 'sales' : parseKey(body.department, 'department'));
    const id = await this.write(async (tx) => {
      // The spend is booked on the first day of its period.
      await this.assertOpen(tx, w.orgId, from);
      const eid = await this.insertExpense(tx, w, { kind: 'ads', date: from, deptId, accountId: acct.id, currency, amount, note, platform: platform.key, campaign, from, to });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.ads_added', entity: 'expense', entityId: eid, after: { platform: platform.key, campaign, from, to, currency }, reason: 'ad spend recorded' });
      return eid;
    });
    await this.post(w.orgId);
    return this.one(w, id);
  }

  /** A correction: a reversal row (and, once the expense is in the books, a reversing entry). The original is never touched. */
  async reverse(actorId: string, idRaw: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const target = parseUuid(idRaw, 'expense');
    const reason = parseText(body.reason, 'reason', 200);
    const id = await this.write(async (tx) => {
      const [o] = await tx.$queryRaw<{ id: string; kind: string; department_id: string; account_id: string; currency: Currency; amount_minor: bigint; rate_units_per_usd: string; rate_date: string; rate_source: string; amount_usd_minor: bigint; note: string | null; reversed: boolean }[]>`
        select e.id, e.kind, e.department_id, e.account_id, e.currency, e.amount_minor, e.rate_units_per_usd::text, to_char(e.rate_date, 'YYYY-MM-DD') as rate_date, e.rate_source,
               e.amount_usd_minor, e.note, exists (select 1 from chat.expense r where r.reverses_expense_id = e.id) as reversed
          from chat.expense e where e.id = ${target}::uuid and e.organization_id = ${w.orgId}::uuid for update`;
      if (!o) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such expense', 404);
      if (o.kind === 'reversal') throw closed('a reversal is never reversed itself');
      if (o.reversed) throw closed('that expense is already reversed');
      const locks = await tx.$queryRaw<{ month: string }[]>`select to_char(month, 'YYYY-MM-DD') as month from chat.fin_period_lock where organization_id = ${w.orgId}::uuid`;
      const day = firstOpenDay(localDay(new Date(), ACADEMY_ZONE), new Set(locks.map((l) => l.month)));
      const rid = await this.insertExpense(tx, w, {
        kind: 'reversal', date: day, deptId: o.department_id, accountId: o.account_id, currency: o.currency, amount: o.amount_minor, note: o.note,
        reverses: o.id, reason, rate: { unitsPerUsd: Number(o.rate_units_per_usd), date: o.rate_date, source: o.rate_source, usd: o.amount_usd_minor },
      });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.expense_reversed', entity: 'expense', entityId: rid, after: { reverses: o.id, date: day }, reason });
      return rid;
    });
    await this.post(w.orgId);
    return this.one(w, id);
  }

  // ------------------------------------------------------------------ receipts

  async authorizeReceipt(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const mimeType = typeof body.mimeType === 'string' ? body.mimeType : '';
    const byteSize = Number(body.byteSize);
    if (!(RECEIPT_TYPES as readonly string[]).includes(mimeType)) throw invalid('the receipt must be a PDF, JPEG or PNG file');
    if (!Number.isInteger(byteSize) || byteSize < 1 || byteSize > RECEIPT_MAX_BYTES) throw invalid('the receipt must be 10 MB or less');
    return this.storage.authorizeUpload({ prefix: `finance-receipts/${w.orgId}`, mimeType, byteSize });
  }

  async receiptUrl(actorId: string, idRaw: string) {
    const w = await this.reader(actorId);
    const id = parseUuid(idRaw, 'expense');
    const [r] = await this.prisma.$queryRaw<{ receipt_key: string | null }[]>`
      select e.receipt_key from chat.expense e join chat.money_out_v v on v.id = e.id
       where e.id = ${id}::uuid and e.organization_id = ${w.orgId}::uuid ${this.scope(w)}`;
    if (!r?.receipt_key) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no receipt', 404);
    if (!w.owner) await this.auditRead(w, 'receipt');
    return { url: await this.storage.signedReadUrl(r.receipt_key, 300) };
  }

  // ------------------------------------------------------------------ recurring

  async recurring(actorId: string) {
    const w = await this.owner(actorId);
    await this.generateDrafts(w.orgId);
    const items = await this.prisma.$queryRaw<{ id: string; name: string; currency: string; amount_minor: bigint; day_of_month: number; note: string | null; active: boolean; dept_key: string; dept_ar: string; dept_en: string; acct_key: string; acct_ar: string; acct_en: string }[]>`
      select r.id, r.name, r.currency, r.amount_minor, r.day_of_month, r.note, r.active, d.key as dept_key, d.name_ar as dept_ar, d.name_en as dept_en,
             a.key as acct_key, a.name_ar as acct_ar, a.name_en as acct_en
        from chat.expense_recurring r join chat.fin_department d on d.id = r.department_id join chat.fin_account a on a.id = r.account_id
       where r.organization_id = ${w.orgId}::uuid and r.active order by r.created_at, r.id`;
    const drafts = await this.prisma.$queryRaw<{ id: string; recurring_id: string; name: string; currency: string; amount_minor: bigint; month: string; due_date: string; dept_key: string; dept_ar: string; dept_en: string; acct_key: string; acct_ar: string; acct_en: string }[]>`
      select x.id, x.recurring_id, r.name, r.currency, x.amount_minor, to_char(x.month, 'YYYY-MM') as month, to_char(x.due_date, 'YYYY-MM-DD') as due_date,
             d.key as dept_key, d.name_ar as dept_ar, d.name_en as dept_en, a.key as acct_key, a.name_ar as acct_ar, a.name_en as acct_en
        from chat.expense_draft x join chat.expense_recurring r on r.id = x.recurring_id
        join chat.fin_department d on d.id = r.department_id join chat.fin_account a on a.id = r.account_id
       where x.organization_id = ${w.orgId}::uuid and x.status = 'draft' order by x.due_date, x.id`;
    const mapD = (r: { dept_key: string; dept_ar: string; dept_en: string }) => ({ key: r.dept_key, nameAr: r.dept_ar, nameEn: r.dept_en });
    const mapA = (r: { acct_key: string; acct_ar: string; acct_en: string }) => ({ key: r.acct_key, nameAr: r.acct_ar, nameEn: r.acct_en });
    return {
      items: items.map((r) => ({ id: r.id, name: r.name, department: mapD(r), account: mapA(r), currency: r.currency, amountMinor: Number(r.amount_minor), dayOfMonth: r.day_of_month, active: r.active, note: r.note })),
      drafts: drafts.map((r) => ({ id: r.id, recurringId: r.recurring_id, name: r.name, department: mapD(r), account: mapA(r), currency: r.currency, amountMinor: Number(r.amount_minor), month: r.month, dueDate: r.due_date, status: 'draft' as const })),
    };
  }

  async createRecurring(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const name = parseText(body.name, 'name', 120);
    const currency = parseCurrency(body.currency);
    const amount = parseMinor(body.amount);
    const day = Number(body.dayOfMonth);
    if (!Number.isInteger(day) || day < 1 || day > 31) throw invalid('dayOfMonth must be 1 to 31');
    const note = optionalText(body.note, 'note', 200);
    const acct = await this.accountOf(w.orgId, parseKey(body.account, 'account'));
    if (!isExpenseLine(acct.key, acct.kind)) throw invalid('that money line is not for expenses');
    const deptId = await this.deptId(w.orgId, parseKey(body.department, 'department'));
    const id = await this.write(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.expense_recurring (organization_id, name, department_id, account_id, currency, amount_minor, day_of_month, note)
        values (${w.orgId}::uuid, ${name}, ${deptId}::uuid, ${acct.id}::uuid, ${currency}, ${amount}, ${day}, ${note}) returning id`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.recurring_added', entity: 'expense_recurring', entityId: r.id, after: { name, day, currency }, reason: 'recurring expense set' });
      return r.id;
    });
    await this.generateDrafts(w.orgId);
    const all = await this.recurring(actorId);
    return all.items.find((i) => i.id === id)!;
  }

  async stopRecurring(actorId: string, idRaw: string) {
    const w = await this.owner(actorId);
    const id = parseUuid(idRaw, 'recurring');
    await this.write(async (tx) => {
      const n = await tx.$executeRaw`update chat.expense_recurring set active = false, stopped_at = now() where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and active`;
      if (!n) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such recurring expense', 404);
      // Its pending draft goes with it; confirmed ones are expenses and stay.
      await tx.$executeRaw`update chat.expense_draft set status = 'skipped', decided_at = now() where recurring_id = ${id}::uuid and status = 'draft'`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.recurring_stopped', entity: 'expense_recurring', entityId: id, reason: 'recurring expense stopped' });
    });
    return { ok: true as const };
  }

  async confirmDraft(actorId: string, idRaw: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const id = parseUuid(idRaw, 'draft');
    const amountOverride = body.amount === undefined || body.amount === null || body.amount === '' ? null : parseMinor(body.amount);
    const eid = await this.write(async (tx) => {
      const [d] = await tx.$queryRaw<{ id: string; status: string; due_date: string; amount_minor: bigint; recurring_id: string; name: string; currency: Currency; department_id: string; account_id: string; note: string | null }[]>`
        select x.id, x.status, to_char(x.due_date, 'YYYY-MM-DD') as due_date, x.amount_minor, x.recurring_id, r.name, r.currency, r.department_id, r.account_id, r.note
          from chat.expense_draft x join chat.expense_recurring r on r.id = x.recurring_id
         where x.id = ${id}::uuid and x.organization_id = ${w.orgId}::uuid for update of x`;
      if (!d) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such draft', 404);
      if (d.status !== 'draft') throw closed('that draft has already been decided');
      await this.assertOpen(tx, w.orgId, d.due_date);
      const amount = amountOverride ?? d.amount_minor;
      const expenseId = await this.insertExpense(tx, w, { kind: 'expense', date: d.due_date, deptId: d.department_id, accountId: d.account_id, currency: d.currency, amount, note: d.note ?? d.name, recurringId: d.recurring_id });
      await tx.$executeRaw`update chat.expense_draft set status = 'confirmed', expense_id = ${expenseId}::uuid, amount_minor = ${amount}, decided_at = now() where id = ${id}::uuid`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.draft_confirmed', entity: 'expense_draft', entityId: id, after: { expenseId, edited: amountOverride !== null }, reason: 'recurring expense confirmed' });
      return expenseId;
    });
    await this.post(w.orgId);
    return this.one(w, eid);
  }

  async skipDraft(actorId: string, idRaw: string) {
    const w = await this.owner(actorId);
    const id = parseUuid(idRaw, 'draft');
    await this.write(async (tx) => {
      const n = await tx.$executeRaw`update chat.expense_draft set status = 'skipped', decided_at = now() where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and status = 'draft'`;
      if (!n) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such draft', 404);
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.draft_skipped', entity: 'expense_draft', entityId: id, reason: 'recurring expense skipped this month' });
    });
    return { ok: true as const };
  }

  private async generateDrafts(orgId: string): Promise<void> {
    await this.prisma.$queryRaw`select chat.money_out_generate_drafts(${orgId}::uuid, ${localDay(new Date(), ACADEMY_ZONE)}::date)`;
  }

  /** The worker: this month's drafts and any waiting postings, for every academy that has the feature on for somebody. */
  async sweep(): Promise<{ drafts: number; posted: number }> {
    const [cfg] = await this.prisma.$queryRaw<{ on: boolean }[]>`select coalesce(jsonb_array_length(value -> 'staff') > 0, false) as on from chat.config where key = 'feature.money_out'`;
    if (!cfg?.on) return { drafts: 0, posted: 0 };
    const orgs = await this.prisma.$queryRaw<{ id: string }[]>`select id from chat.organization`;
    let drafts = 0; let posted = 0;
    for (const o of orgs) {
      const [d] = await this.prisma.$queryRaw<{ n: number }[]>`select chat.money_out_generate_drafts(${o.id}::uuid, ${localDay(new Date(), ACADEMY_ZONE)}::date) as n`;
      drafts += Number(d?.n ?? 0);
      const [p] = await this.prisma.$queryRaw<{ posted: number }[]>`select posted from chat.money_out_post_pending(${o.id}::uuid)`;
      posted += Number(p?.posted ?? 0);
    }
    return { drafts, posted };
  }

  /** A transaction whose ledger refusals become the API's stable errors. */
  private async write<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(fn);
    } catch (e) {
      throw mapLedgerError(e);
    }
  }
}
