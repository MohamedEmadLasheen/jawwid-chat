import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import {
  FIXED_PER_USD,
  SYSTEM_CASH_KEY,
  assertPostableAccount,
  canSeeAnyMoney,
  canViewPay,
  closed,
  csvCell,
  financeScope,
  firstOpenDay,
  flowOfCashSide,
  forbidden,
  formatMinor,
  invalid,
  optionalText,
  parseCurrency,
  parseDay,
  parseFlow,
  parseKey,
  parseMinor,
  parseMonth,
  parseText,
  parseUuid,
  sidesFor,
  toUsdMinor,
  type Currency,
  type FinanceViewer,
  type PaySubject,
  type Side,
} from './finance-rules';
import { fetchEgpPerUsd, type HttpGet } from './fx-rate.fetcher';

const LIST_DEFAULT = 50;
const LIST_MAX = 200;
const EXPORT_MAX = 5000;
const HISTORY_ROWS = 90;
const MANUAL_BAND = { min: 1, max: 1000 } as const;

interface Who {
  orgId: string;
  viewer: FinanceViewer;
  owner: boolean;
}

interface LineRow {
  entry_id: string;
  entry_date: string;
  description: string;
  reverses_entry_id: string | null;
  reversed_by: string | null;
  created_at: Date;
  line_no: number;
  side: Side;
  currency: Currency;
  amount_minor: bigint;
  amount_usd_minor: bigint;
  rate: string;
  rate_date: string;
  rate_source: string;
  subject_staff_id: string | null;
  memo: string | null;
  account_key: string;
  account_ar: string;
  account_en: string;
  account_kind: string;
  dept_key: string;
  dept_ar: string;
  dept_en: string;
}

const LINE_SELECT = Prisma.sql`
  select e.id as entry_id, to_char(e.entry_date, 'YYYY-MM-DD') as entry_date, e.description, e.reverses_entry_id, e.created_at,
         (select r.id from chat.fin_entry r where r.reverses_entry_id = e.id) as reversed_by,
         l.line_no, l.side, l.currency, l.amount_minor, l.amount_usd_minor, l.rate_units_per_usd::text as rate,
         to_char(l.rate_date, 'YYYY-MM-DD') as rate_date, l.rate_source, l.subject_staff_id, l.memo,
         a.key as account_key, a.name_ar as account_ar, a.name_en as account_en, a.kind as account_kind,
         d.key as dept_key, d.name_ar as dept_ar, d.name_en as dept_en
    from chat.fin_entry e
    join chat.fin_entry_line l on l.entry_id = e.id
    join chat.fin_account a on a.id = l.account_id
    join chat.fin_department d on d.id = l.department_id`;

/**
 * PD-75 accounts: the books. The super admin (the finance owner) does and sees everything; a department manager sees only the money
 * of their own department(s), and the pay only of people below them; nobody else sees any money. The decision is made HERE on every
 * route, and in the SQL of every read (never by hiding a column on screen), so a list, a search and an export can only ever hold
 * what the caller may see. The audit trail names what changed, never an amount.
 */
@Injectable()
export class FinanceService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  // ------------------------------------------------------------------
  // Who is asking
  // ------------------------------------------------------------------

  private async who(actorId: string): Promise<Who> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor) throw new CommError(CommErrorCode.UNKNOWN_ACTOR, 'unknown actor', 401);
    if (!actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) throw forbidden('the books are for staff');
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
    return { orgId: actor.organizationId, viewer, owner: actor.staffRole === StaffRole.SUPER_ADMIN };
  }

  private async owner(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w.owner) throw forbidden('the books and their settings are the finance owner\'s');
    return w;
  }

  private async scoped(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!canSeeAnyMoney(w.viewer)) throw forbidden('you do not have access to the academy\'s money');
    return w;
  }

  // ------------------------------------------------------------------
  // Settings screen (the owner only)
  // ------------------------------------------------------------------

  async overview(actorId: string) {
    const w = await this.owner(actorId);
    const org = w.orgId;
    const [setting] = await this.prisma.$queryRaw<{ books_start_date: string | null; approval_limit_usd_minor: bigint | null }[]>`
      select to_char(books_start_date, 'YYYY-MM-DD') as books_start_date, approval_limit_usd_minor
        from chat.fin_setting where organization_id = ${org}::uuid`;
    const departments = await this.prisma.$queryRaw<{ key: string; name_ar: string; name_en: string }[]>`
      select key, name_ar, name_en from chat.fin_department where organization_id = ${org}::uuid order by sort_order`;
    const accounts = await this.prisma.$queryRaw<
      { key: string; name_ar: string; name_en: string; kind: string; dept_key: string; is_system: boolean; is_active: boolean }[]
    >`
      select a.key, a.name_ar, a.name_en, a.kind, d.key as dept_key, a.is_system, a.is_active
        from chat.fin_account a join chat.fin_department d on d.id = a.department_id
       where a.organization_id = ${org}::uuid order by a.sort_order, a.key`;
    const history = await this.prisma.$queryRaw<{ rate_date: string; units_per_usd: string; source: string; note: string | null; created_at: Date }[]>`
      select to_char(rate_date, 'YYYY-MM-DD') as rate_date, units_per_usd::text, source, note, created_at
        from chat.fin_fx_rate where organization_id = ${org}::uuid and currency = 'EGP'
       order by rate_date desc, created_at desc limit ${HISTORY_ROWS}`;
    const today = localDay(new Date(), ACADEMY_ZONE);
    const [egp] = await this.prisma.$queryRaw<{ units_per_usd: string; rate_date: string; source: string }[]>`
      select units_per_usd::text, to_char(rate_date, 'YYYY-MM-DD') as rate_date, source from chat.fin_rate_on(${org}::uuid, 'EGP', ${today}::date)`;
    const locks = await this.prisma.$queryRaw<{ month: string; locked_at: Date }[]>`
      select to_char(month, 'YYYY-MM') as month, locked_at from chat.fin_period_lock where organization_id = ${org}::uuid order by month desc`;
    return {
      reportingCurrency: 'USD',
      booksStartDate: setting?.books_start_date ?? null,
      approvalLimit: setting?.approval_limit_usd_minor == null ? null : formatMinor(setting.approval_limit_usd_minor),
      departments: departments.map((d) => ({ key: d.key, nameAr: d.name_ar, nameEn: d.name_en })),
      moneyLines: accounts.map((a) => ({
        key: a.key, nameAr: a.name_ar, nameEn: a.name_en, kind: a.kind, departmentKey: a.dept_key, isSystem: a.is_system, isActive: a.is_active,
      })),
      rates: {
        today,
        fixed: Object.entries(FIXED_PER_USD).map(([currency, perUsd]) => ({ currency, perUsd: String(perUsd) })),
        egp: egp ? { perUsd: trimRate(egp.units_per_usd), date: egp.rate_date, source: egp.source } : null,
        egpHistory: history.map((h) => ({ date: h.rate_date, perUsd: trimRate(h.units_per_usd), source: h.source, note: h.note, at: h.created_at })),
      },
      lockedMonths: locks.map((l) => ({ month: l.month, lockedAt: l.locked_at })),
    };
  }

  async setBooksStart(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const date = parseDay(body.date, 'date');
    await this.write(async (tx) => {
      await tx.$executeRaw`update chat.fin_setting set books_start_date = ${date}::date, updated_by = ${w.viewer.staffId}::uuid where organization_id = ${w.orgId}::uuid`;
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.books_start_set', entity: 'fin_setting', entityId: w.orgId, after: { booksStartDate: date }, reason: 'accounts settings' });
    });
    return { booksStartDate: date };
  }

  async createMoneyLine(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const key = parseKey(body.key, 'key');
    const kind = typeof body.kind === 'string' && ['income', 'expense', 'asset', 'liability', 'equity'].includes(body.kind) ? body.kind : null;
    if (!kind) throw invalid('kind must be income, expense, asset, liability or equity');
    const nameAr = parseText(body.nameAr, 'nameAr', 80);
    const nameEn = parseText(body.nameEn, 'nameEn', 80);
    const dept = await this.departmentId(w.orgId, parseKey(body.departmentKey, 'departmentKey'));
    await this.write(async (tx) => {
      const taken = await tx.$queryRaw<{ id: string }[]>`select id from chat.fin_account where organization_id = ${w.orgId}::uuid and key = ${key}`;
      if (taken.length) throw invalid('that key is already a money line');
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.fin_account (organization_id, key, name_ar, name_en, kind, department_id, sort_order, updated_by)
        values (${w.orgId}::uuid, ${key}, ${nameAr}, ${nameEn}, ${kind}, ${dept}::uuid,
                (select coalesce(max(sort_order), 0) + 1 from chat.fin_account where organization_id = ${w.orgId}::uuid), ${w.viewer.staffId}::uuid)
        returning id`;
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.money_line_created', entity: 'fin_account', entityId: row.id, after: { key, kind }, reason: 'accounts settings' });
    });
    return { key };
  }

  async updateMoneyLine(actorId: string, keyRaw: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const key = parseKey(keyRaw, 'key');
    const nameAr = body.nameAr === undefined ? null : parseText(body.nameAr, 'nameAr', 80);
    const nameEn = body.nameEn === undefined ? null : parseText(body.nameEn, 'nameEn', 80);
    const isActive = body.isActive === undefined ? null : typeof body.isActive === 'boolean' ? body.isActive : (() => { throw invalid('isActive must be true or false'); })();
    const dept = body.departmentKey === undefined ? null : await this.departmentId(w.orgId, parseKey(body.departmentKey, 'departmentKey'));
    if (nameAr === null && nameEn === null && isActive === null && dept === null) throw invalid('nothing to change');
    await this.write(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        update chat.fin_account
           set name_ar = coalesce(${nameAr}::text, name_ar), name_en = coalesce(${nameEn}::text, name_en),
               is_active = coalesce(${isActive}::boolean, is_active), department_id = coalesce(${dept}::uuid, department_id),
               updated_by = ${w.viewer.staffId}::uuid
         where organization_id = ${w.orgId}::uuid and key = ${key}
        returning id`;
      if (!rows.length) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such money line', 404);
      await this.audit.audit(tx, {
        actorId: w.viewer.staffId, action: 'finance.money_line_changed', entity: 'fin_account', entityId: rows[0].id,
        after: { key, renamed: nameAr !== null || nameEn !== null, isActive, departmentKey: body.departmentKey ?? null }, reason: 'accounts settings',
      });
    });
    return { key };
  }

  async lockMonth(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const month = parseMonth(body.month);
    const thisMonth = `${localDay(new Date(), ACADEMY_ZONE).slice(0, 7)}-01`;
    if (month > thisMonth) throw invalid('a month that has not started cannot be locked');
    await this.write(async (tx) => {
      const exists = await tx.$queryRaw<{ month: string }[]>`select 1 as month from chat.fin_period_lock where organization_id = ${w.orgId}::uuid and month = ${month}::date`;
      if (exists.length) throw closed('that month is already locked');
      await tx.$executeRaw`insert into chat.fin_period_lock (organization_id, month, locked_by) values (${w.orgId}::uuid, ${month}::date, ${w.viewer.staffId}::uuid)`;
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.month_locked', entity: 'fin_setting', entityId: w.orgId, after: { month: month.slice(0, 7) }, reason: 'accounts settings' });
    });
    return { month: month.slice(0, 7), locked: true };
  }

  async setManualRate(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    if (parseCurrency(body.currency) !== 'EGP') throw invalid('only the EGP rate is set by hand; AED and SAR are fixed');
    const date = parseDay(body.date, 'date');
    const rate = typeof body.rate === 'number' ? body.rate : typeof body.rate === 'string' && /^\d{1,6}(\.\d{1,6})?$/.test(body.rate) ? Number(body.rate) : NaN;
    if (!(rate >= MANUAL_BAND.min && rate <= MANUAL_BAND.max)) throw invalid('the rate must be EGP per 1 USD, between 1 and 1000');
    const note = optionalText(body.note, 'note', 200);
    await this.write(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.fin_fx_rate (organization_id, currency, rate_date, units_per_usd, source, note, created_by)
        values (${w.orgId}::uuid, 'EGP', ${date}::date, ${rate}, 'manual', ${note}, ${w.viewer.staffId}::uuid) returning id`;
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.rate_overridden', entity: 'fin_fx_rate', entityId: row.id, after: { currency: 'EGP', date }, reason: note ?? 'manual rate' });
    });
    return { currency: 'EGP', date, perUsd: trimRate(String(rate)), source: 'manual' };
  }

  /** The daily job: today's EGP rate, once, with the history kept. Never throws; says what it did. */
  async refreshRates(opts: { now?: Date; get?: HttpGet; appId?: string } = {}): Promise<{ stored: number; skipped: number; failures: string[] }> {
    const today = localDay(opts.now ?? new Date(), ACADEMY_ZONE);
    const orgs = await this.prisma.$queryRaw<{ id: string }[]>`select id from chat.organization`;
    const out = { stored: 0, skipped: 0, failures: [] as string[] };
    for (const org of orgs) {
      const have = await this.prisma.$queryRaw<{ id: string }[]>`
        select id from chat.fin_fx_rate where organization_id = ${org.id}::uuid and currency = 'EGP' and rate_date = ${today}::date and source <> 'manual' limit 1`;
      if (have.length) { out.skipped += 1; continue; }
      const [prev] = await this.prisma.$queryRaw<{ units_per_usd: string }[]>`
        select units_per_usd::text from chat.fin_fx_rate where organization_id = ${org.id}::uuid and currency = 'EGP' order by rate_date desc, created_at desc limit 1`;
      const got = await fetchEgpPerUsd(prev ? Number(prev.units_per_usd) : null, { appId: opts.appId ?? process.env.OXR_APP_ID, get: opts.get });
      out.failures.push(...got.failures);
      if (!got.rate) continue;
      await this.prisma.$executeRaw`
        insert into chat.fin_fx_rate (organization_id, currency, rate_date, units_per_usd, source)
        values (${org.id}::uuid, 'EGP', ${today}::date, ${got.rate.unitsPerUsd}, ${got.rate.source})`;
      out.stored += 1;
    }
    return out;
  }

  // ------------------------------------------------------------------
  // Posting (the owner only): money in / money out, never debit / credit
  // ------------------------------------------------------------------

  async post(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const date = parseDay(body.date, 'date');
    const description = parseText(body.description, 'description', 200);
    const flow = parseFlow(body.flow);
    const accountKey = parseKey(body.account, 'account');
    assertPostableAccount(accountKey);
    const currency = parseCurrency(body.currency);
    const amount = parseMinor(body.amount);
    const memo = optionalText(body.memo, 'memo', 200);
    const subject = body.subjectStaffId === undefined || body.subjectStaffId === null ? null : parseUuid(body.subjectStaffId, 'subjectStaffId');

    const id = await this.write(async (tx) => {
      const [acct] = await tx.$queryRaw<{ id: string; department_id: string }[]>`
        select id, department_id from chat.fin_account where organization_id = ${w.orgId}::uuid and key = ${accountKey} and is_active`;
      if (!acct) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such money line', 404);
      const deptId = body.department === undefined ? acct.department_id : await this.departmentId(w.orgId, parseKey(body.department, 'department'));
      const [cash] = await tx.$queryRaw<{ id: string }[]>`select id from chat.fin_account where organization_id = ${w.orgId}::uuid and key = ${SYSTEM_CASH_KEY}`;
      if (subject) {
        const s = await tx.$queryRaw<{ id: string }[]>`select id from chat.staff where id = ${subject}::uuid and organization_id = ${w.orgId}::uuid`;
        if (!s.length) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such person', 404);
      }
      const rate = await this.rateOn(tx, w.orgId, currency, date);
      const usd = toUsdMinor(amount, rate.unitsPerUsd);
      const sides = sidesFor(flow);
      const entryId = await this.insertEntry(tx, w, { date, description, reverses: null });
      await this.insertLine(tx, w.orgId, entryId, 1, cash.id, deptId, sides.cash, currency, amount, rate, usd, null, null);
      await this.insertLine(tx, w.orgId, entryId, 2, acct.id, deptId, sides.line, currency, amount, rate, usd, subject, memo);
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.entry_posted', entity: 'fin_entry', entityId: entryId, after: { account: accountKey, flow, date, currency }, reason: 'ledger posting' });
      return entryId;
    });
    return this.entryOne(w, id);
  }

  /** A correction: cancels an entry with a new one dated in the next open month. The original is never touched. */
  async reverse(actorId: string, entryId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const target = parseUuid(entryId, 'entry');
    const why = parseText(body.reason, 'reason', 200);
    const id = await this.write(async (tx) => {
      const [orig] = await tx.$queryRaw<{ id: string; description: string; reverses_entry_id: string | null; reversed_by: string | null }[]>`
        select e.id, e.description, e.reverses_entry_id, (select r.id from chat.fin_entry r where r.reverses_entry_id = e.id) as reversed_by
          from chat.fin_entry e where e.id = ${target}::uuid and e.organization_id = ${w.orgId}::uuid`;
      if (!orig) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such entry', 404);
      if (orig.reverses_entry_id) throw closed('a reversing entry is never reversed itself');
      if (orig.reversed_by) throw closed('that entry is already reversed');
      const locks = await tx.$queryRaw<{ month: string }[]>`select to_char(month, 'YYYY-MM-DD') as month from chat.fin_period_lock where organization_id = ${w.orgId}::uuid`;
      const [setting] = await tx.$queryRaw<{ start: string | null }[]>`select to_char(books_start_date, 'YYYY-MM-DD') as start from chat.fin_setting where organization_id = ${w.orgId}::uuid`;
      let day = firstOpenDay(localDay(new Date(), ACADEMY_ZONE), new Set(locks.map((l) => l.month)));
      if (setting?.start && day < setting.start) day = setting.start;
      const lines = await tx.$queryRaw<
        { line_no: number; account_id: string; department_id: string; side: Side; currency: Currency; amount_minor: bigint; rate: string; rate_date: string; rate_source: string; amount_usd_minor: bigint; subject_staff_id: string | null; memo: string | null }[]
      >`
        select line_no, account_id, department_id, side, currency, amount_minor, rate_units_per_usd::text as rate,
               to_char(rate_date, 'YYYY-MM-DD') as rate_date, rate_source, amount_usd_minor, subject_staff_id, memo
          from chat.fin_entry_line where entry_id = ${target}::uuid order by line_no`;
      const entry = await this.insertEntry(tx, w, { date: day, description: `Reversal: ${orig.description}`.slice(0, 200), reverses: orig.id });
      for (const l of lines) {
        await this.insertLine(
          tx, w.orgId, entry, l.line_no, l.account_id, l.department_id, l.side === 'debit' ? 'credit' : 'debit', l.currency, l.amount_minor,
          { unitsPerUsd: Number(l.rate), date: l.rate_date, source: l.rate_source }, l.amount_usd_minor, l.subject_staff_id, l.memo,
        );
      }
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.entry_reversed', entity: 'fin_entry', entityId: entry, after: { reverses: orig.id, date: day }, reason: why });
      return entry;
    });
    return this.entryOne(w, id);
  }

  // ------------------------------------------------------------------
  // Reading: the scope is in the SQL
  // ------------------------------------------------------------------

  /**
   * The SQL a line must satisfy for this viewer. The super admin: everything. A manager: lines of their departments, in entries
   * whose pay lines (if any) are all about people below them or about themself -- so a salary entry whose person they may not see is
   * hidden whole, cash side and description included.
   */
  private visible(w: Who): Prisma.Sql {
    if (w.owner) return Prisma.sql`true`;
    const keys = [...financeScope(w.viewer).departmentKeys];
    if (!keys.length) return Prisma.sql`false`;
    const me = w.viewer.staffId;
    const below = Prisma.sql`select s.id from chat.department_member m
          join chat.department od on od.id = m.department_id and od.manager_id = ${me}::uuid
          join chat.staff s on s.id = m.staff_id
         where s.role not in ('super_admin', 'manager') and not exists (select 1 from chat.department d2 where d2.manager_id = s.id)`;
    return Prisma.sql`d.key in (${Prisma.join(keys)}) and not exists (
      select 1 from chat.fin_entry_line pl
       where pl.entry_id = l.entry_id and pl.subject_staff_id is not null and pl.subject_staff_id <> ${me}::uuid
         and pl.subject_staff_id not in (${below}))`;
  }

  async list(actorId: string, q: Record<string, unknown>) {
    const w = await this.scoped(actorId);
    const limit = clampInt(q.limit, 1, LIST_MAX, LIST_DEFAULT);
    const offset = clampInt(q.offset, 0, 1_000_000, 0);
    const rows = await this.entries(w, q, limit + 1, offset);
    const more = rows.length > limit;
    return { entries: (more ? rows.slice(0, limit) : rows), nextOffset: more ? offset + limit : null };
  }

  async exportCsv(actorId: string, q: Record<string, unknown>): Promise<string> {
    const w = await this.scoped(actorId);
    const entries = await this.entries(w, q, EXPORT_MAX, 0);
    const head = ['date', 'description', 'money_line', 'department', 'flow', 'currency', 'amount', 'rate_per_usd', 'amount_usd', 'reversal_of', 'reversed_by'];
    const out = [head.join(',')];
    for (const e of entries) {
      for (const l of e.lines) {
        out.push([e.date, e.description, l.account.nameEn, l.department.nameEn, l.flow, l.currency, l.amount, l.rate, l.amountUsd, e.reversesEntryId, e.reversedByEntryId].map(csvCell).join(','));
      }
    }
    await this.write(async (tx) => {
      await this.audit.audit(tx, { actorId: w.viewer.staffId, action: 'finance.exported', entity: 'fin_setting', entityId: w.orgId, after: { entries: entries.length }, reason: 'csv export' });
    });
    return `${out.join('\r\n')}\r\n`;
  }

  /** What a person's pay looks like to the caller. Refused for someone above or beside them; every view is logged. */
  async personPay(actorId: string, staffIdRaw: string) {
    const w = await this.who(actorId);
    const staffId = parseUuid(staffIdRaw, 'person');
    const [s] = await this.prisma.$queryRaw<{ id: string; name: string; role: string; member_kind: string | null; manages: boolean }[]>`
      select s.id, s.name, s.role,
             (select od.kind from chat.department_member m join chat.department od on od.id = m.department_id where m.staff_id = s.id limit 1) as member_kind,
             exists (select 1 from chat.department od where od.manager_id = s.id) as manages
        from chat.staff s where s.id = ${staffId}::uuid and s.organization_id = ${w.orgId}::uuid`;
    const subject: PaySubject | null = s ? { staffId: s.id, role: s.role, memberKind: s.member_kind, managesADepartment: s.manages } : null;
    // An unknown person and a forbidden one look the same to anyone but the owner.
    if (!subject || !canViewPay(w.viewer, subject)) {
      if (!subject && w.owner) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such person', 404);
      throw forbidden('you cannot see this person\'s pay');
    }
    const own = w.viewer.staffId === staffId;
    const scope: Prisma.Sql = own || w.owner ? Prisma.sql`true` : this.visible(w);
    const entryIds = await this.prisma.$queryRaw<{ id: string }[]>`
      select distinct e.id from chat.fin_entry e join chat.fin_entry_line l on l.entry_id = e.id join chat.fin_department d on d.id = l.department_id
       where e.organization_id = ${w.orgId}::uuid and l.subject_staff_id = ${staffId}::uuid and ${scope}`;
    await this.logView(w, staffId, 'pay', 'person_pay');
    const entries = await this.entriesByIds(w, entryIds.map((r) => r.id), own ? Prisma.sql`true` : undefined);
    return { person: { id: subject.staffId, name: s.name }, entries };
  }

  /** For later phases: every look at bank details goes through here. */
  async logBankDetailsView(actorId: string, staffId: string, via: string): Promise<void> {
    const w = await this.who(actorId);
    await this.logView(w, parseUuid(staffId, 'person'), 'bank_details', via);
  }

  async viewLog(actorId: string, q: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const limit = clampInt(q.limit, 1, LIST_MAX, LIST_DEFAULT);
    const rows = await this.prisma.$queryRaw<{ id: bigint; viewer: string; subject: string; subject_kind: string; via: string; at: Date }[]>`
      select v.id, vs.name as viewer, ss.name as subject, v.subject_kind, v.via, v.at
        from chat.fin_view_log v join chat.staff vs on vs.id = v.viewer_id join chat.staff ss on ss.id = v.subject_staff_id
       where v.organization_id = ${w.orgId}::uuid order by v.at desc, v.id desc limit ${limit}`;
    return { views: rows.map((r) => ({ id: String(r.id), viewer: r.viewer, subject: r.subject, kind: r.subject_kind, via: r.via, at: r.at })) };
  }

  // ------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------

  private async logView(w: Who, subjectStaffId: string, kind: 'pay' | 'bank_details', via: string) {
    await this.prisma.$executeRaw`
      insert into chat.fin_view_log (organization_id, viewer_id, subject_staff_id, subject_kind, via)
      values (${w.orgId}::uuid, ${w.viewer.staffId}::uuid, ${subjectStaffId}::uuid, ${kind}, ${via})`;
  }

  private async entryOne(w: Who, id: string) {
    const [e] = await this.entriesByIds(w, [id]);
    if (!e) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such entry', 404);
    return e;
  }

  private async entries(w: Who, q: Record<string, unknown>, limit: number, offset: number) {
    const conds: Prisma.Sql[] = [Prisma.sql`e.organization_id = ${w.orgId}::uuid`, this.visible(w)];
    if (q.month !== undefined && q.month !== '') {
      const first = parseMonth(q.month);
      conds.push(Prisma.sql`e.entry_date >= ${first}::date and e.entry_date < (${first}::date + interval '1 month')`);
    }
    if (q.department !== undefined && q.department !== '') conds.push(Prisma.sql`d.key = ${parseKey(q.department, 'department')}`);
    if (q.account !== undefined && q.account !== '') conds.push(Prisma.sql`a.key = ${parseKey(q.account, 'account')}`);
    if (typeof q.q === 'string' && q.q.trim()) {
      const like = `%${q.q.trim().slice(0, 80).replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
      conds.push(Prisma.sql`e.description ilike ${like}`);
    }
    const ids = await this.prisma.$queryRaw<{ id: string }[]>`
      select e.id from chat.fin_entry e
        join chat.fin_entry_line l on l.entry_id = e.id
        join chat.fin_account a on a.id = l.account_id
        join chat.fin_department d on d.id = l.department_id
       where ${Prisma.join(conds, ' and ')}
       group by e.id, e.entry_date, e.created_at
       order by e.entry_date desc, e.created_at desc, e.id desc
       limit ${limit} offset ${offset}`;
    return this.entriesByIds(w, ids.map((r) => r.id));
  }

  private async entriesByIds(w: Who, ids: string[], visibleOverride?: Prisma.Sql) {
    if (!ids.length) return [];
    const rows = await this.prisma.$queryRaw<LineRow[]>`
      ${LINE_SELECT}
      where e.id in (${Prisma.join(ids.map((i) => Prisma.sql`${i}::uuid`))}) and e.organization_id = ${w.orgId}::uuid
        and ${visibleOverride ?? this.visible(w)}
      order by e.entry_date desc, e.created_at desc, e.id desc, l.line_no`;
    const byEntry = new Map<string, ReturnType<typeof toEntry>>();
    for (const r of rows) {
      let e = byEntry.get(r.entry_id);
      if (!e) { e = toEntry(r); byEntry.set(r.entry_id, e); }
      // The cash line is the system's side of a posting: staff see the money line, with its flow.
      if (r.account_key === SYSTEM_CASH_KEY) continue;
      e.lines.push(toLine(r));
    }
    return ids.map((i) => byEntry.get(i)).filter((e): e is ReturnType<typeof toEntry> => !!e && e.lines.length > 0);
  }

  private async departmentId(orgId: string, key: string): Promise<string> {
    const [d] = await this.prisma.$queryRaw<{ id: string }[]>`select id from chat.fin_department where organization_id = ${orgId}::uuid and key = ${key}`;
    if (!d) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such department', 404);
    return d.id;
  }

  private async rateOn(tx: Prisma.TransactionClient, orgId: string, currency: Currency, date: string) {
    const [r] = await tx.$queryRaw<{ units_per_usd: string; rate_date: string; source: string }[]>`
      select units_per_usd::text, to_char(rate_date, 'YYYY-MM-DD') as rate_date, source from chat.fin_rate_on(${orgId}::uuid, ${currency}, ${date}::date)`;
    if (!r) throw new CommError(CommErrorCode.FINANCE_NO_RATE, `no ${currency} rate is known for ${date}`, 409);
    return { unitsPerUsd: Number(r.units_per_usd), date: r.rate_date, source: r.source };
  }

  private async insertEntry(tx: Prisma.TransactionClient, w: Who, e: { date: string; description: string; reverses: string | null }): Promise<string> {
    const [row] = await tx.$queryRaw<{ id: string }[]>`
      insert into chat.fin_entry (organization_id, entry_date, description, source_kind, reverses_entry_id, created_by)
      values (${w.orgId}::uuid, ${e.date}::date, ${e.description}, ${e.reverses ? 'reversal' : 'manual'}, ${e.reverses}::uuid, ${w.viewer.staffId}::uuid)
      returning id`;
    return row.id;
  }

  private async insertLine(
    tx: Prisma.TransactionClient, orgId: string, entryId: string, lineNo: number, accountId: string, deptId: string, side: Side,
    currency: Currency, amount: bigint, rate: { unitsPerUsd: number; date: string; source: string }, usd: bigint, subject: string | null, memo: string | null,
  ) {
    await tx.$executeRaw`
      insert into chat.fin_entry_line (organization_id, entry_id, line_no, account_id, department_id, side, currency, amount_minor,
                                       rate_units_per_usd, rate_date, rate_source, amount_usd_minor, subject_staff_id, memo)
      values (${orgId}::uuid, ${entryId}::uuid, ${lineNo}, ${accountId}::uuid, ${deptId}::uuid, ${side}, ${currency}, ${amount},
              ${rate.unitsPerUsd}, ${rate.date}::date, ${rate.source}, ${usd}, ${subject}::uuid, ${memo})`;
  }

  /** A transaction whose database refusals (the ledger's own rules) become the API's stable errors. */
  private async write<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(fn);
    } catch (e) {
      throw mapLedgerError(e);
    }
  }
}

function clampInt(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  return Number.isInteger(n) && n >= min ? Math.min(n, max) : fallback;
}

/** `54.25700000` -> `54.257`. */
function trimRate(s: string): string {
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

function toEntry(r: LineRow) {
  return {
    id: r.entry_id,
    date: r.entry_date,
    description: r.description,
    reversesEntryId: r.reverses_entry_id,
    reversedByEntryId: r.reversed_by,
    createdAt: r.created_at,
    lines: [] as ReturnType<typeof toLine>[],
  };
}

function toLine(r: LineRow) {
  return {
    account: { key: r.account_key, nameAr: r.account_ar, nameEn: r.account_en, kind: r.account_kind },
    department: { key: r.dept_key, nameAr: r.dept_ar, nameEn: r.dept_en },
    // The money line's own side, in the owner's words: the line is the opposite of the cash.
    flow: flowOfCashSide(r.side === 'debit' ? 'credit' : 'debit'),
    currency: r.currency,
    amount: formatMinor(r.amount_minor),
    rate: trimRate(r.rate),
    rateDate: r.rate_date,
    rateSource: r.rate_source,
    amountUsd: formatMinor(r.amount_usd_minor),
    subjectStaffId: r.subject_staff_id,
    memo: r.memo,
  };
}

/** The ledger's refusals, in the API's words. Anything else is rethrown as it was. */
export function mapLedgerError(e: unknown): unknown {
  if (e instanceof CommError) return e;
  const text = e instanceof Error ? e.message : '';
  if (/is locked/.test(text)) return closed('that month is locked: post the fix in the next open month');
  if (/before the books start date/.test(text)) return closed('that day is before the books start date, so it never enters the books');
  if (/books start date is not set/.test(text)) return closed('set the books start date first');
  if (/cannot change after the first entry/.test(text)) return closed('the books start date cannot change once an entry exists');
  if (/does not balance/.test(text)) return invalid('the entry does not balance');
  if (/switched off/.test(text)) return invalid('that money line is switched off');
  if (/already reversed|reversing entry is never/.test(text)) return closed('that entry cannot be reversed again');
  return e;
}
