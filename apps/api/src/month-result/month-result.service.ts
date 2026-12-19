import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, invalid, parseKey, parseMonth } from '../finance/finance-rules';
import { mapLedgerError } from '../finance/finance.service';
import { costPerNewStudent, monthState, outBucket, parseSalaryUsd, totalOf, withResult, type DeptInput } from './month-result-rules';

interface Who { orgId: string; staffId: string }

/**
 * PD-75 phase 5: the month result ("نتيجة الشهر"). Reads phase 3 (money in) and phase 4 (money out) as they are and adds the hand-typed
 * salaries total per department until payroll exists. Behind chat.config feature.month_result; only the finance owner (super admin)
 * is ever served, everyone else gets a 404. While the books start date is unset nothing is shown, typed or locked.
 */
@Injectable()
export class MonthResultService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  private async who(actorId: string): Promise<Who | null> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || actor.staffRole !== StaffRole.SUPER_ADMIN) return null;
    const [cfg] = await this.prisma.$queryRaw<{ listed: boolean }[]>`
      select coalesce((value -> 'staff') ? ${actor.actorId}, false) as listed from chat.config where key = 'feature.month_result'`;
    return cfg?.listed ? { orgId: actor.organizationId, staffId: actor.actorId } : null;
  }

  private async owner(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  async access(actorId: string): Promise<{ enabled: boolean; canManage: boolean }> {
    const w = await this.who(actorId);
    return { enabled: w !== null, canManage: w !== null };
  }

  private async setting(orgId: string): Promise<{ start: string | null }> {
    const [s] = await this.prisma.$queryRaw<{ start: string | null }[]>`
      select to_char(books_start_date, 'YYYY-MM-DD') as start from chat.fin_setting where organization_id = ${orgId}::uuid`;
    return { start: s?.start ?? null };
  }

  private thisMonth(): string {
    return localDay(new Date(), ACADEMY_ZONE).slice(0, 7);
  }

  async result(actorId: string, monthQuery: string | undefined) {
    const w = await this.owner(actorId);
    const month = monthQuery ?? this.thisMonth();
    const first = parseMonth(month); // YYYY-MM-01
    const { start } = await this.setting(w.orgId);
    const state = monthState(start, month);
    const [lock] = await this.prisma.$queryRaw<{ locked_at: Date }[]>`
      select locked_at from chat.fin_period_lock where organization_id = ${w.orgId}::uuid and month = ${first}::date`;
    const base = { month, state, locked: lock !== undefined, lockedAt: lock?.locked_at ?? null, reportingCurrency: 'USD' };
    // Nothing is read, shown or posted before the books start: a clear empty state, no figures.
    if (state !== 'ready') return { ...base, booksStart: start, egpPerUsd: null, departments: [], total: null, moneyInSplit: null, costPerStudent: null };

    const depts = await this.prisma.$queryRaw<{ id: string; key: string; name_ar: string; name_en: string }[]>`
      select id::text, key, name_ar, name_en from chat.fin_department where organization_id = ${w.orgId}::uuid order by sort_order, key`;
    const moneyIn = await this.prisma.$queryRaw<{ department: string; usd: bigint }[]>`
      select m.department, coalesce(sum(round((m.amount_minor - m.refunded_minor)::numeric / r.units_per_usd)), 0)::bigint as usd
        from chat.money_in_v m
        join lateral chat.fin_rate_on(m.organization_id, m.currency, m.paid_on) r on true
       where m.organization_id = ${w.orgId}::uuid and m.voided_at is null and m.department in ('sales', 'operations')
         and m.paid_on >= ${first}::date and m.paid_on < (${first}::date + interval '1 month')
       group by m.department`;
    const out = await this.prisma.$queryRaw<{ dept_key: string; kind: string; acct_key: string; usd: bigint }[]>`
      select v.dept_key, v.kind, v.acct_key, coalesce(sum(v.amount_usd_minor), 0)::bigint as usd
        from chat.money_out_v v
       where v.organization_id = ${w.orgId}::uuid and v.kind <> 'reversal' and not v.reversed
         and v.expense_date >= ${first}::date and v.expense_date < (${first}::date + interval '1 month')
       group by v.dept_key, v.kind, v.acct_key`;
    const typed = await this.prisma.$queryRaw<{ dept_key: string; usd: bigint }[]>`
      select d.key as dept_key, s.amount_usd_minor as usd
        from chat.month_salary s join chat.fin_department d on d.id = s.department_id
       where s.organization_id = ${w.orgId}::uuid and s.month = ${first}::date`;
    // Payroll tabs and the payroll engine (PD-82): the approved salaries and payslips of the month, per finance department (Marketing is a line of its own). Where a department has
    // any, their sum IS its salaries figure and replaces the hand-typed total (never added to it, so nothing is counted twice).
    const approved = await this.prisma.$queryRaw<{ dept_key: string; usd: bigint }[]>`
      select x.dept_key, sum(x.usd)::bigint as usd from (
        select e.tab as dept_key, e.amount_usd_minor as usd
          from chat.salary_entry e
         where e.organization_id = ${w.orgId}::uuid and e.month = ${first}::date and e.status = 'approved'
        union all
        -- PD-82: the approved (and paid) payslips of the payroll engine, per department (teaching, sales, operations, supervision, marketing).
        select s.dept as dept_key, s.net_usd_minor as usd
          from chat.payroll_slip s
         where s.organization_id = ${w.orgId}::uuid and s.month = ${first}::date
      ) x group by 1`;
    const salaries = depts.flatMap((d) => {
      const a = approved.find((x) => x.dept_key === d.key);
      const t = typed.find((x) => x.dept_key === d.key);
      return a ? [{ dept_key: d.key, usd: a.usd }] : t ? [t] : [];
    });
    const fromApproved = new Set(approved.map((a) => a.dept_key));

    const rows = depts.map((d) => {
      const input: DeptInput = {
        key: d.key, nameAr: d.name_ar, nameEn: d.name_en,
        moneyInUsd: Number(moneyIn.find((m) => m.department === d.key)?.usd ?? 0),
        adsUsd: 0, toolsUsd: 0, otherUsd: 0,
        salariesUsd: Number(salaries.find((s) => s.dept_key === d.key)?.usd ?? 0),
      };
      for (const o of out.filter((x) => x.dept_key === d.key)) {
        const b = outBucket(o.kind, o.acct_key);
        if (b === 'ads') input.adsUsd += Number(o.usd);
        else if (b === 'tools') input.toolsUsd += Number(o.usd);
        else input.otherUsd += Number(o.usd);
      }
      return { ...withResult(input), salariesFromApproved: fromApproved.has(d.key) };
    });
    const total = totalOf(rows);

    // New students: the children (at least one per family) of families whose first standing payment fell in this month.
    const [ns] = await this.prisma.$queryRaw<{ families: number; students: number }[]>`
      with firsts as (
        select distinct m.family_id
          from chat.money_in_v m
         where m.organization_id = ${w.orgId}::uuid and m.family_id is not null and m.voided_at is null and m.department = 'sales'
           and m.paid_on >= ${first}::date and m.paid_on < (${first}::date + interval '1 month')
           and not exists (select 1 from chat.money_in_v e
                            where e.family_id = m.family_id and e.voided_at is null and e.paid_on < ${first}::date)
      )
      select count(*)::int as families,
             coalesce(sum(greatest((select count(*) from chat.learner l where l.family_id = f.family_id and l.purged_at is null), 1)), 0)::int as students
        from firsts f`;
    const sales = rows.find((r) => r.key === 'sales');
    const salesOut = sales?.outUsd ?? 0;
    const [rate] = await this.prisma.$queryRaw<{ units_per_usd: string }[]>`
      select units_per_usd::text from chat.fin_rate_on(${w.orgId}::uuid, 'EGP',
        least((${first}::date + interval '1 month' - interval '1 day')::date, ${localDay(new Date(), ACADEMY_ZONE)}::date))`;
    return {
      ...base,
      booksStart: start,
      egpPerUsd: rate ? Number(rate.units_per_usd) : null,
      departments: rows,
      total,
      moneyInSplit: {
        salesUsd: rows.find((r) => r.key === 'sales')?.moneyInUsd ?? 0,
        operationsUsd: rows.find((r) => r.key === 'operations')?.moneyInUsd ?? 0,
      },
      costPerStudent: {
        salesOutUsd: salesOut,
        families: ns?.families ?? 0,
        students: ns?.students ?? 0,
        perStudentUsd: costPerNewStudent(salesOut, ns?.students ?? 0),
      },
    };
  }

  /** Type (or change, or clear with 0) a department's salaries total for a month. The database refuses a locked month and an unstarted book. */
  async setSalaries(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const month = typeof body.month === 'string' ? body.month : '';
    const first = parseMonth(month);
    const deptKey = parseKey(body.department, 'department');
    const usd = parseSalaryUsd(body.amount);
    const { start } = await this.setting(w.orgId);
    if (monthState(start, month) !== 'ready') throw closed(start ? 'that month is before the books start date' : 'set the books start date first');
    try {
      await this.prisma.$transaction(async (tx) => {
        const [d] = await tx.$queryRaw<{ id: string }[]>`select id::text from chat.fin_department where organization_id = ${w.orgId}::uuid and key = ${deptKey}`;
        if (!d) throw invalid('department: not a department');
        await tx.$executeRaw`
          insert into chat.month_salary (organization_id, month, department_id, amount_usd_minor)
          values (${w.orgId}::uuid, ${first}::date, ${d.id}::uuid, ${usd})
          on conflict (organization_id, month, department_id) do update set amount_usd_minor = excluded.amount_usd_minor`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'month_result.salaries_set', entity: 'month_salary', entityId: w.orgId, after: { month, department: deptKey }, reason: 'month result' });
      });
    } catch (e) {
      throw mapLedgerError(e);
    }
    return { month, department: deptKey, amountUsdMinor: Number(usd) };
  }

  /** Close the month: the existing month lock, no unlock. Two confirmations are required of the caller. */
  async closeMonth(actorId: string, body: Record<string, unknown>) {
    const w = await this.owner(actorId);
    const month = typeof body.month === 'string' ? body.month : '';
    const first = parseMonth(month);
    if (body.confirmed !== true || body.confirmedAgain !== true) throw invalid('closing a month needs two confirmations: it cannot be undone');
    const { start } = await this.setting(w.orgId);
    if (monthState(start, month) !== 'ready') throw closed(start ? 'that month is before the books start date' : 'set the books start date first');
    if (month > this.thisMonth()) throw invalid('a month that has not started cannot be closed');
    try {
      await this.prisma.$transaction(async (tx) => {
        const exists = await tx.$queryRaw<{ one: number }[]>`select 1 as one from chat.fin_period_lock where organization_id = ${w.orgId}::uuid and month = ${first}::date`;
        if (exists.length) throw closed('that month is already closed');
        await tx.$executeRaw`insert into chat.fin_period_lock (organization_id, month, locked_by) values (${w.orgId}::uuid, ${first}::date, ${w.staffId}::uuid)`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'month_result.month_closed', entity: 'fin_setting', entityId: w.orgId, after: { month }, reason: 'month result' });
      });
    } catch (e) {
      throw mapLedgerError(e);
    }
    return { month, locked: true };
  }

  /** The salaries totals typed for a month (the edit form's starting values). */
  async salaries(actorId: string, monthQuery: string | undefined) {
    const w = await this.owner(actorId);
    const month = monthQuery ?? this.thisMonth();
    const first = parseMonth(month);
    const rows = await this.prisma.$queryRaw<{ dept_key: string; usd: bigint }[]>`
      select d.key as dept_key, s.amount_usd_minor as usd
        from chat.month_salary s join chat.fin_department d on d.id = s.department_id
       where s.organization_id = ${w.orgId}::uuid and s.month = ${first}::date`;
    return { month, salaries: rows.map((r) => ({ department: r.dept_key, amountUsdMinor: Number(r.usd) })) };
  }
}
