import { Inject, Injectable } from '@nestjs/common';
import { anyMatch, idMatch, nameMatch } from '../search/search-query';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { canSeeAnyMoney, financeScope, forbidden, invalid, type FinanceViewer } from '../finance/finance-rules';
import { StripeChargeIntake } from '../billing/stripe-charge-intake.service';
import { isUuid } from '../communication/conversations/conversation.service';
import { DEFAULT_BANDS_AED, DEPARTMENTS, buildBreakdown, monthRange, parseBands, type FamilyMonth, type MoneyDepartment } from './money-in-rules';

const ROW_LIMIT = 500;
const METHODS = ['card', 'bank_transfer', 'cash', 'invoice'] as const;

interface Who {
  orgId: string;
  staffId: string;
  owner: boolean;
  viewer: FinanceViewer;
  /** The departments whose money this person may read; null: all. */
  departments: readonly MoneyDepartment[] | null;
}

interface ListRow {
  source: 'payment' | 'stripe';
  id: string;
  family_id: string | null;
  family_name: string | null;
  method: string;
  amount_minor: bigint;
  currency: string;
  paid_on: string;
  department: MoneyDepartment;
  tag_reason: string | null;
  refunded_minor: bigint;
  voided: boolean;
  fee_minor: bigint | null;
  fee_currency: string | null;
  rate: string | null;
  usd_minor: bigint | null;
  net_usd_minor: bigint | null;
  posted: boolean;
}

/**
 * PD-75 phase 3: money in. The list ("الفلوس الداخلة"), the customer breakdown ("تقسيم العملاء"), the tag, and the short list of
 * Stripe charges that need matching. Behind chat.config feature.money_in: `staff` names who sees it at all; ingestion (foreign
 * Stripe charges, posting to the books) has its own `ingest` switch. Within it the finance rules apply: the super admin reads every
 * department; a department manager only their own department's money; a supervisor (or anyone else) nothing.
 */
@Injectable()
export class MoneyInService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly intake: StripeChargeIntake,
  ) {}

  private async who(actorId: string): Promise<Who | null> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) return null;
    const [cfg] = await this.prisma.$queryRaw<{ listed: boolean }[]>`
      select coalesce((value -> 'staff') ? ${actor.actorId}, false) as listed from chat.config where key = 'feature.money_in'`;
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
    const departments = scope.all ? null : DEPARTMENTS.filter((d) => scope.departmentKeys.has(d));
    if (departments && departments.length === 0) return null; // a manager of a department with no money-in tag (Teaching...): nothing
    return { orgId: actor.organizationId, staffId: actor.actorId, owner: actor.staffRole === StaffRole.SUPER_ADMIN, viewer, departments };
  }

  private async reader(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  private async owner(actorId: string): Promise<Who> {
    const w = await this.reader(actorId);
    if (!w.owner) throw forbidden('only the finance owner does this');
    return w;
  }

  async access(actorId: string): Promise<{ enabled: boolean; canManage: boolean }> {
    const w = await this.who(actorId);
    return { enabled: w !== null, canManage: w?.owner === true };
  }

  private scopeSql(w: Who): Prisma.Sql {
    return w.departments ? Prisma.sql`and m.department = any(${[...w.departments]}::text[])` : Prisma.empty;
  }

  private async currentMonth(): Promise<string> {
    const [r] = await this.prisma.$queryRaw<{ m: string }[]>`
      select to_char((now() at time zone coalesce((select value #>> '{}' from chat.config where key = 'schedule.timezone'), 'Africa/Cairo')), 'YYYY-MM') as m`;
    return r!.m;
  }

  private range(month: string) {
    try { return monthRange(month); } catch (e) { throw invalid((e as Error).message); }
  }

  // ---- The list ----------------------------------------------------

  async list(actorId: string, q: { month?: string; department?: string; method?: string; currency?: string }) {
    const w = await this.reader(actorId);
    const month = q.month ?? (await this.currentMonth());
    const { start, end } = this.range(month);
    if (q.department && !(DEPARTMENTS as readonly string[]).includes(q.department)) throw invalid('department: sales | operations');
    if (q.method && !(METHODS as readonly string[]).includes(q.method)) throw invalid('method: card | bank_transfer | cash | invoice');
    if (q.currency && !/^[A-Z]{3}$/.test(q.currency)) throw invalid('currency: a three-letter code');
    const rows = await this.prisma.$queryRaw<ListRow[]>`
      select m.source, m.id::text, m.family_id::text, f.display_name as family_name, m.method, m.amount_minor, m.currency,
             to_char(m.paid_on, 'YYYY-MM-DD') as paid_on, m.department, m.tag_reason, m.refunded_minor,
             (m.voided_at is not null) as voided, m.fee_minor, m.fee_currency,
             r.units_per_usd::text as rate,
             round(m.amount_minor::numeric / r.units_per_usd)::bigint as usd_minor,
             round((m.amount_minor - m.refunded_minor)::numeric / r.units_per_usd)::bigint as net_usd_minor,
             exists (select 1 from chat.money_in_posting x where x.kind = 'income' and x.ref_id = m.id and x.superseded_at is null) as posted
        from chat.money_in_v m
        left join chat.family f on f.id = m.family_id
        left join lateral chat.fin_rate_on(m.organization_id, m.currency, m.paid_on) r on true
       where m.organization_id = ${w.orgId}::uuid and m.paid_on >= ${start}::date and m.paid_on < ${end}::date
         and m.department is not null
         ${this.scopeSql(w)}
         ${q.department ? Prisma.sql`and m.department = ${q.department}` : Prisma.empty}
         ${q.method ? Prisma.sql`and m.method = ${q.method}` : Prisma.empty}
         ${q.currency ? Prisma.sql`and m.currency = ${q.currency}` : Prisma.empty}
       order by m.paid_on desc, m.created_at desc, m.id
       limit ${ROW_LIMIT}`;
    const [setting] = await this.prisma.$queryRaw<{ started: boolean }[]>`
      select (books_start_date is not null) as started from chat.fin_setting where organization_id = ${w.orgId}::uuid`;
    const totals = { usdMinor: 0, count: 0, sales: { usdMinor: 0, count: 0 }, operations: { usdMinor: 0, count: 0 } };
    const out = rows.map((r) => {
      const usd = r.usd_minor === null ? 0 : Number(r.usd_minor);
      const net = r.net_usd_minor === null ? 0 : Number(r.net_usd_minor);
      if (!r.voided) {
        totals.usdMinor += net;
        totals.count += 1;
        totals[r.department].usdMinor += net;
        totals[r.department].count += 1;
      }
      return {
        source: r.source,
        id: r.id,
        familyId: r.family_id,
        familyName: r.family_name,
        method: r.method,
        amountMinor: Number(r.amount_minor),
        currency: r.currency,
        usdMinor: usd,
        rateUnitsPerUsd: r.rate === null ? null : Number(r.rate),
        paidOn: r.paid_on,
        department: r.department,
        tagReason: r.tag_reason,
        refundedMinor: Number(r.refunded_minor),
        voided: r.voided,
        posted: r.posted,
        feeMinor: r.fee_minor === null ? null : Number(r.fee_minor),
        feeCurrency: r.fee_currency,
      };
    });
    return { month, booksStarted: setting?.started === true, rows: out, totals };
  }

  // ---- The tag -----------------------------------------------------

  async retag(actorId: string, source: string, id: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    if (source !== 'payment' && source !== 'stripe') throw invalid('source: payment | stripe');
    if (!isUuid(id)) throw invalid('id');
    const department = body.department;
    if (department !== 'sales' && department !== 'operations') throw invalid('department: sales | operations');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 300) throw invalid('reason: 3 to 300 characters');
    try {
      await this.prisma.$transaction(async (tx) => {
        const [prev] = await tx.$queryRaw<{ department: string | null }[]>`
          select department from chat.money_in_v where source = ${source} and id = ${id}::uuid and organization_id = ${w.orgId}::uuid`;
        if (!prev) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payment', 404);
        await tx.$executeRaw`select chat.money_in_retag(${w.orgId}::uuid, ${source}, ${id}::uuid, ${department}, ${w.staffId}::uuid, ${reason})`;
        await this.audit.audit(tx, {
          actorId: w.staffId,
          action: 'money_in.retagged',
          entity: source === 'payment' ? 'payment' : 'stripe_charge',
          entityId: id,
          before: { department: prev.department },
          after: { department },
          reason,
        });
      });
    } catch (e) {
      if (e instanceof CommError) throw e;
      throw new CommError(CommErrorCode.FINANCE_CLOSED, 'the tag could not change: the month of its posting is locked', 409);
    }
    await this.intake.postPending(w.orgId);
    return { id, source, department };
  }

  // ---- Charges that need matching ---------------------------------

  async unmatched(actorId: string) {
    const w = await this.owner(actorId);
    const rows = await this.prisma.$queryRaw<{ id: string; amount_minor: bigint; currency: string; paid_on: string; payer_email: string | null; customer_id: string | null; created_at: Date }[]>`
      select id::text, amount_minor, currency, to_char(paid_on, 'YYYY-MM-DD') as paid_on, payer_email, customer_id, created_at
        from chat.stripe_charge where organization_id = ${w.orgId}::uuid and status = 'needs_matching'
       order by created_at desc limit 100`;
    return {
      rows: rows.map((r) => ({
        id: r.id, amountMinor: Number(r.amount_minor), currency: r.currency, paidOn: r.paid_on,
        payerEmail: r.payer_email, customerId: r.customer_id, createdAt: r.created_at.toISOString(),
      })),
    };
  }

  async families(actorId: string, q: string | undefined) {
    const w = await this.owner(actorId);
    const text = (q ?? '').trim().slice(0, 80);
    if (text.length < 2) return { rows: [] };
    const rows = await this.prisma.$queryRaw<{ id: string; name: string }[]>`
      select id::text, display_name as name from chat.family
       where organization_id = ${w.orgId}::uuid and purged_at is null
         and ${anyMatch(text, (m) => [nameMatch(Prisma.sql`display_name`, m), idMatch(Prisma.sql`id`, m)])}
       order by display_name limit 20`;
    return { rows };
  }

  async match(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    if (!isUuid(id) || !isUuid(body.familyId)) throw invalid('familyId');
    const familyId = (body.familyId as string).toLowerCase();
    await this.prisma.$transaction(async (tx) => {
      const [charge] = await tx.$queryRaw<{ id: string; billing_reason: string | null }[]>`
        select id::text, billing_reason from chat.stripe_charge
         where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and status = 'needs_matching' for update`;
      if (!charge) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'nothing to match', 404);
      const [f] = await tx.$queryRaw<{ id: string }[]>`select id::text from chat.family where id = ${familyId}::uuid and organization_id = ${w.orgId}::uuid and purged_at is null`;
      if (!f) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such family', 404);
      await tx.$executeRaw`
        update chat.stripe_charge set family_id = ${familyId}::uuid, status = 'matched', matched_by = ${w.staffId}::uuid, matched_at = now(),
               department = case billing_reason when 'subscription_create' then 'sales' when 'subscription_cycle' then 'operations' when 'subscription_update' then 'operations'
                                 else chat.money_in_default_department(${familyId}::uuid, id) end
         where id = ${id}::uuid`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_in.matched', entity: 'stripe_charge', entityId: id, after: { familyId }, reason: 'matched by the finance owner' });
    });
    await this.intake.postPending(w.orgId);
    return { id, familyId };
  }

  async ignore(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    if (!isUuid(id)) throw invalid('id');
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (reason.length < 3 || reason.length > 300) throw invalid('reason: 3 to 300 characters');
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        update chat.stripe_charge set status = 'ignored' where id = ${id}::uuid and organization_id = ${w.orgId}::uuid and status = 'needs_matching'`;
      if (n === 0) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'nothing to ignore', 404);
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_in.ignored', entity: 'stripe_charge', entityId: id, reason });
    });
    return { id };
  }

  // ---- The customer breakdown -------------------------------------

  async bands(): Promise<number[]> {
    const row = await this.prisma.config.findUnique({ where: { key: 'money_in.bands_aed' } });
    try { return parseBands(row?.value); } catch { return [...DEFAULT_BANDS_AED]; }
  }

  async setBands(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    let bands: number[];
    try { bands = parseBands(body.bandsAed); } catch (e) { throw invalid((e as Error).message); }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        insert into chat.config (key, value, scope, description, updated_by)
        values ('money_in.bands_aed', ${JSON.stringify(bands)}::jsonb, 'global', 'PD-75 phase 3 breakdown bands (AED)', ${w.staffId}::uuid)
        on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now()`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'money_in.bands_changed', entity: 'config', entityId: w.orgId, after: { bandsAed: bands }, reason: 'breakdown bands edited' });
    });
    return { bandsAed: bands };
  }

  async customerBreakdown(actorId: string, monthQuery: string | undefined) {
    const w = await this.reader(actorId);
    const month = monthQuery ?? (await this.currentMonth());
    const { start, end } = this.range(month);
    const rows = await this.prisma.$queryRaw<{ family_id: string; usd: bigint; monthly_usd: bigint; plan_months: number | null; children: number }[]>`
      with pay as (
        -- The months a payment covers: its request's plan, else the family's own plan (a payment with neither is read as one month).
        select m.family_id, coalesce(m.plan_months, fam.subscription_plan_months) as plan_months,
               round((m.amount_minor - m.refunded_minor)::numeric / r.units_per_usd) as net_usd
          from chat.money_in_v m
          join chat.family fam on fam.id = m.family_id
          join lateral chat.fin_rate_on(m.organization_id, m.currency, m.paid_on) r on true
         where m.organization_id = ${w.orgId}::uuid and m.family_id is not null and m.voided_at is null
           and m.paid_on >= ${start}::date and m.paid_on < ${end}::date and m.department is not null
           ${this.scopeSql(w)}
      )
      select p.family_id::text,
             sum(p.net_usd)::bigint as usd,
             sum(round(p.net_usd / greatest(coalesce(p.plan_months, 1), 1)))::bigint as monthly_usd,
             (array_agg(p.plan_months order by p.net_usd desc) filter (where p.plan_months is not null))[1]::int as plan_months,
             (select count(*)::int from chat.learner l where l.family_id = p.family_id and l.purged_at is null) as children
        from pay p
       where p.net_usd > 0
       group by p.family_id`;
    const families: FamilyMonth[] = rows.map((r) => ({
      familyId: r.family_id, usdMinor: Number(r.usd), monthlyUsdMinor: Number(r.monthly_usd), planMonths: r.plan_months, children: r.children,
    }));
    return { month, ...buildBreakdown(families, await this.bands()) };
  }
}
