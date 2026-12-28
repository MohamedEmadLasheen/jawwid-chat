import { Injectable } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { forbidden, parseMonth } from '../finance/finance-rules';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { PayrollTabsService, type Who } from '../payroll-tabs/payroll-tabs.service';
import { PayrollEngineService } from './payroll-engine.service';
import { type ItemKind, DEPT_KIND, PAY_DEPTS, type PayDept, isOwner, parsePayDept } from './payroll-rules';
import {
  type ItemCompare, type ItemDef, type MonthSummary, type Metric, type StatusCompare, type SummarySlip,
  addStatuses, advanceLineEgp, compareItems, compareStatuses, emptyStatuses, metric, outstandingAdvancesEgp, summarizeSlips,
} from './payroll-summary-rules';

type Month = MonthSummary & { taughtMinutes: number; advOutstanding: number; advDeducted: number };

export interface DeptSummary {
  month: string;
  compareMonth: string | null;
  dept: PayDept;
  people: Metric;
  /** Sum of the nets in EGP. */
  total: Metric;
  base: Metric;
  /** Department items and ad-hoc lines together, signed. */
  itemsTotal: Metric;
  other: Metric;
  statuses: StatusCompare;
  items: ItemCompare[];
  /** Teachers only: minutes of lessons that count (taught) and minutes paid on (lessons with a report). */
  hours: { taught: Metric; paid: Metric } | null;
  /** Slips of the month (or of the compared month) with no exchange rate: left out of the totals. */
  noRate: number;
  /** Advances in EGP: what is still owed at the end of the month, and what the month's payslips took. */
  advances: { outstanding: Metric; deducted: Metric };
}

export interface AcademySummary {
  month: string;
  compareMonth: string | null;
  people: Metric;
  total: Metric;
  statuses: StatusCompare;
  departments: Array<{ dept: PayDept; people: Metric; total: Metric; advances: { outstanding: Metric; deducted: Metric } }>;
  noRate: number;
  advances: { outstanding: Metric; deducted: Metric };
}

/**
 * PD-88 payroll summaries: the owner's read-only totals of a month, with an optional second month beside every number. Built from the same
 * slips the payslips show (a draft is computed now, an approved or paid slip is its frozen snapshot with its frozen rate); no pay rule is
 * added. OWNER ONLY, in the service: any other caller, a department manager or a Teachers Supervision member included, gets 403.
 */
@Injectable()
export class PayrollSummaryService {
  constructor(private readonly prisma: PrismaService, private readonly tabs: PayrollTabsService, private readonly engine: PayrollEngineService) {}

  /** The owner's view of their own organization; everyone else (and an organization with no owner) is refused. */
  private async owner(actorId: string): Promise<Who> {
    const w = await this.tabs.who(actorId);
    if (!w || !isOwner(w.viewer)) throw forbidden('payroll summaries are for the owner only');
    return w;
  }

  private months(monthQuery: unknown, compareQuery: unknown): { first: string; other: string | null } {
    const first = parseMonth(typeof monthQuery === 'string' && monthQuery !== '' ? monthQuery : localDay(new Date(), ACADEMY_ZONE).slice(0, 7));
    const other = typeof compareQuery === 'string' && compareQuery !== '' ? parseMonth(compareQuery, 'compare') : null;
    return { first, other: other === first ? null : other };
  }

  async academy(actorId: string, monthQuery: unknown, compareQuery: unknown): Promise<AcademySummary> {
    const w = await this.owner(actorId);
    const { first, other } = this.months(monthQuery, compareQuery);
    const cur = await this.academyMonth(w, first);
    const prev = other === null ? null : await this.academyMonth(w, other);
    return {
      month: first.slice(0, 7), compareMonth: other?.slice(0, 7) ?? null,
      people: metric(cur.people, prev?.people ?? null), total: metric(cur.total, prev?.total ?? null),
      statuses: compareStatuses(cur.statuses, prev?.statuses ?? null),
      departments: PAY_DEPTS.map((dept) => ({
        dept, people: metric(cur.byDept[dept].people, prev?.byDept[dept].people ?? null), total: metric(cur.byDept[dept].totalMinor, prev?.byDept[dept].totalMinor ?? null),
        advances: { outstanding: metric(cur.byDept[dept].advOutstanding, prev?.byDept[dept].advOutstanding ?? null), deducted: metric(cur.byDept[dept].advDeducted, prev?.byDept[dept].advDeducted ?? null) },
      })),
      noRate: cur.noRate + (prev?.noRate ?? 0),
      advances: { outstanding: metric(cur.advOutstanding, prev?.advOutstanding ?? null), deducted: metric(cur.advDeducted, prev?.advDeducted ?? null) },
    };
  }

  async department(actorId: string, rawDept: unknown, monthQuery: unknown, compareQuery: unknown): Promise<DeptSummary> {
    const w = await this.owner(actorId);
    const dept = parsePayDept(rawDept);
    const { first, other } = this.months(monthQuery, compareQuery);
    const cur = await this.month(w, dept, first);
    const prev = other === null ? null : await this.month(w, dept, other);
    return {
      month: first.slice(0, 7), compareMonth: other?.slice(0, 7) ?? null, dept,
      people: metric(cur.people, prev?.people ?? null),
      total: metric(cur.totalMinor, prev?.totalMinor ?? null),
      base: metric(cur.baseMinor, prev?.baseMinor ?? null),
      itemsTotal: metric(cur.itemsMinor, prev?.itemsMinor ?? null),
      other: metric(cur.otherMinor, prev?.otherMinor ?? null),
      statuses: compareStatuses(cur.statuses, prev?.statuses ?? null),
      items: compareItems(cur.items, prev?.items ?? null),
      hours: dept === 'teaching'
        ? { taught: metric(cur.taughtMinutes, prev?.taughtMinutes ?? null), paid: metric(cur.paidMinutes, prev?.paidMinutes ?? null) }
        : null,
      noRate: cur.noRate + (prev?.noRate ?? 0),
      advances: { outstanding: metric(cur.advOutstanding, prev?.advOutstanding ?? null), deducted: metric(cur.advDeducted, prev?.advDeducted ?? null) },
    };
  }

  private async academyMonth(w: Who, first: string) {
    const byDept = {} as Record<PayDept, Month>;
    let people = 0;
    let total = 0;
    let noRate = 0;
    let statuses = emptyStatuses();
    let advOutstanding = 0;
    let advDeducted = 0;
    for (const dept of PAY_DEPTS) {
      const m = await this.month(w, dept, first);
      byDept[dept] = m;
      people += m.people; total += m.totalMinor; noRate += m.noRate; statuses = addStatuses(statuses, m.statuses);
      advOutstanding += m.advOutstanding; advDeducted += m.advDeducted;
    }
    return { people, total, noRate, statuses, byDept, advOutstanding, advDeducted };
  }

  /** One payroll department's month, from the engine's own slips (the owner's view: every payee, a manager's own pay included). */
  private async month(w: Who, dept: PayDept, first: string): Promise<Month> {
    const payees = await this.engine.deptPayees(w, dept, first);
    const views = await this.engine.viewsFor(w, first, payees);
    const conv = new Map<string, { slipPerUsd: number | null; egpPerUsd: number | null }>();
    const slips: SummarySlip[] = [];
    let advDeducted = 0;
    const toEgp = (minor: number, currency: string): number | null => {
      const c = conv.get(currency);
      return !c || c.slipPerUsd === null || c.egpPerUsd === null ? null : Math.round((minor / c.slipPerUsd) * c.egpPerUsd);
    };
    for (const v of views) {
      let net: number | null = v.netMinor;
      if (v.currency !== 'EGP') {
        if (!conv.has(v.currency)) conv.set(v.currency, await this.engine.conversionFor(w.orgId, v.currency, first));
        const c = conv.get(v.currency)!;
        const usd = v.usd?.netUsdMinor ?? (c.slipPerUsd ? v.netMinor / c.slipPerUsd : null);
        net = usd === null || c.egpPerUsd === null ? null : Math.round(usd * c.egpPerUsd);
      }
      for (const l of v.lines.filter((x) => x.key === 'advance')) advDeducted += advanceLineEgp(l, v.currency, toEgp) ?? 0;
      // PD-93: a tier teacher's paid hours are in two lines (own rate, tier rate).
      const paidMinutes = v.lines.filter((l) => l.key === 'hours' || l.key === 'tier_hours').reduce((t, l) => t + Number(l.detail.minutes ?? 0), 0);
      slips.push({ status: v.status, netEgpMinor: net, lines: v.lines, paidMinutes });
    }
    const kind = DEPT_KIND[dept];
    const staff = dept !== 'teaching';
    const defs: ItemDef[] = !staff || kind === null ? [] : (await this.prisma.$queryRaw<{ id: string; name: string; kind: ItemKind }[]>`
      select i.id::text, i.name, i.kind from chat.payroll_item i join chat.department d on d.id = i.department_id
       where d.organization_id = ${w.orgId}::uuid and d.kind = ${kind} and i.removed_at is null order by i.created_at, i.id`);
    const summary = summarizeSlips(slips, defs, staff);
    let taught = 0;
    if (dept === 'teaching') {
      const hourly = views.filter((v) => v.lines.some((l) => l.key === 'hours' || l.key === 'tier_hours')).map((v) => v.payee.id);
      if (hourly.length > 0) {
        // The same lessons the pay counts (chat.lesson_counts, or a held trial whose student subscribed), with or without a report.
        const [r] = await this.prisma.$queryRaw<{ minutes: number }[]>`
          select coalesce(sum(round(extract(epoch from (l.ends_at - l.starts_at)) / 60)), 0)::int as minutes
            from chat.lesson l left join chat.trial_prospect tp on tp.id = l.prospect_id
           where l.teacher_id = any(${hourly}::uuid[]) and chat.academy_month(l.starts_at) = ${first}::date
             and tp.lesson_group_id is null
             and l.group_id is null -- PD-94: group hours are their own line (group_hours), never in the private hours
             and (chat.lesson_counts(l)
                  or (l.kind = 'trial' and l.outcome = 'held' and exists (select 1 from chat.trial_outcome t where t.lesson_id = l.id and t.result = 'subscribed')))`;
        taught = r?.minutes ?? 0;
      }
    }
    // Advances still owed at the end of the month, in EGP (an older advance in another currency is converted at the month's rate).
    const owed = await this.prisma.$queryRaw<{ currency: string; amount_minor: bigint; taken: bigint }[]>`
      select a.currency, a.amount_minor,
             coalesce((select sum(d.amount_minor) from chat.payroll_advance_deduction d join chat.payroll_slip s on s.id = d.slip_id
                        where d.advance_id = a.id and s.month <= ${first}::date), 0)::bigint as taken
        from chat.payroll_advance a join chat.payroll_payee p on p.id = a.payee_id
       where p.dept = ${dept} and a.organization_id = ${w.orgId}::uuid and a.start_month <= ${first}::date`;
    for (const c of new Set(owed.map((r) => r.currency))) {
      if (c !== 'EGP' && !conv.has(c)) conv.set(c, await this.engine.conversionFor(w.orgId, c, first));
    }
    const advOutstanding = outstandingAdvancesEgp(owed.map((r) => ({ currency: r.currency, amountMinor: Number(r.amount_minor), takenMinor: Number(r.taken) })), toEgp);
    return { ...summary, taughtMinutes: taught, advOutstanding, advDeducted };
  }
}
