import { TeacherPayFeedReader } from '../teacher-file/teacher-pay-feed.reader';
import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, forbidden, invalid, parseCurrency, parseMinor, parseMonth, parseText, parseUuid, toUsdMinor } from '../finance/finance-rules';
import { mapLedgerError } from '../finance/finance.service';
import { PayrollTabsService, type Who } from '../payroll-tabs/payroll-tabs.service';
import {
  type AdvanceState, type AwardCounts, type AwardKind, type Base, type Conversion, type InputLine, type PaidLesson, type PayDept, type PayRates, type PayeeKind, type Slip, type SlipLine, type TeacherType, type TimeKind,
  AWARD_DEPT, DEFAULT_RATES, awardOf, buildSlip, canApprove, canInputFor, canSeeDept, deptsFor, isOwner, parsePayDept, parsePayeeKind, parseRatesPatch, parseTimeKind, rateDayFor, teacherTypeOf,
  ratesFromConfig, ratesToConfig,
} from './payroll-rules';

/** Who a slip is for, as the engine needs it. `rowId` is null for a teacher nobody has configured yet. */
export interface PayeeCtx {
  kind: PayeeKind;
  id: string;
  name: string;
  dept: PayDept;
  staffId: string | null;
  role: string | null;
  rowId: string | null;
  timeKind: TimeKind | null;
  currency: string | null;
  baseMinor: number | null;
}

/** One paid subscription that earns a person a bonus this month (PD-84). */
export interface AwardEvent { subscriptionId: string; kind: AwardKind; staffId: string }

export interface SlipView {
  key: string;
  month: string;
  status: 'draft' | 'approved' | 'paid';
  payee: { kind: PayeeKind; id: string; name: string; dept: PayDept; timeKind: TimeKind | null; teacherType: TeacherType | null; subject: string | null };
  /** PD-85: when the payslip was sent to its person ("إرسال"); null = not sent. Only an approved or paid slip can be sent. */
  sentAt: Date | null;
  currency: string;
  lines: SlipLine[];
  earningsMinor: number;
  deductionsMinor: number;
  netMinor: number;
  blockers: string[];
  warnings: { code: string; count: number }[];
  kpiHit: boolean;
  usd: { rateUnitsPerUsd: number; netUsdMinor: number } | null;
  approvedAt: Date | null;
  paidAt: Date | null;
  canInput: boolean;
  canApprove: boolean;
  canUnapprove: boolean;
  canMarkPaid: boolean;
  unapprovals: { byName: string | null; at: Date; reason: string }[];
}

interface SlipRow {
  id: string; payee_id: string; status: 'approved' | 'paid'; currency: string; lines: SlipLine[]; net_minor: bigint; rate_units_per_usd: string;
  net_usd_minor: bigint; approved_at: Date; paid_at: Date | null;
}

const toNum = (v: unknown) => Number(v ?? 0);

/**
 * PD-82 payroll engine: every payslip's numbers are computed here, from data; the manager only ticks and enters inputs.
 *
 * Behind chat.config feature.payroll_tabs and the same role rules as PD-75 (the owner sees every department; a manager only the
 * departments of the kind they manage; marketing is the owner's alone). A DRAFT slip is computed on every read (it cannot drift);
 * APPROVING by the owner stores a frozen snapshot and records the advance installments; PAID is a second step; only the owner
 * un-approves (before paid), with a reason. A locked month freezes everything. Audit rows carry names, never amounts.
 */
@Injectable()
export class PayrollEngineService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly tabs: PayrollTabsService,
    private readonly pay: TeacherPayFeedReader,
  ) {}

  // ------------------------------------------------------------------ who

  async gate(actorId: string): Promise<Who> {
    const w = await this.tabs.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  private async onDept(actorId: string, raw: unknown): Promise<{ w: Who; dept: PayDept }> {
    const w = await this.gate(actorId);
    const dept = parsePayDept(raw);
    if (!canSeeDept(w.viewer, dept)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return { w, dept };
  }

  async access(actorId: string) {
    const w = await this.tabs.who(actorId);
    if (!w) return { enabled: false, isOwner: false, departments: [] as { dept: PayDept; canInput: boolean; canApprove: boolean }[] };
    return {
      enabled: true,
      isOwner: isOwner(w.viewer),
      departments: deptsFor(w.viewer).map((dept) => ({ dept, canInput: true, canApprove: isOwner(w.viewer) })),
    };
  }

  private thisMonth() {
    return localDay(new Date(), ACADEMY_ZONE).slice(0, 7);
  }

  async isLocked(orgId: string, first: string): Promise<boolean> {
    const [l] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.fin_period_lock where organization_id = ${orgId}::uuid and month = ${first}::date`;
    return l !== undefined;
  }

  // ------------------------------------------------------------------ settings

  async rates(): Promise<PayRates> {
    const [r] = await this.prisma.$queryRaw<{ value: unknown }[]>`select value from chat.config where key = 'payroll.rates'`;
    return r ? ratesFromConfig(r.value) : DEFAULT_RATES;
  }

  async settings(actorId: string) {
    await this.gate(actorId);
    return { rates: await this.rates() };
  }

  async setSettings(actorId: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    if (!isOwner(w.viewer)) throw forbidden('only the owner changes the payroll rates');
    const next = parseRatesPatch(body, await this.rates());
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        insert into chat.config (key, value, scope, description) values ('payroll.rates', ${JSON.stringify(ratesToConfig(next))}::jsonb, 'global', 'PD-82 payroll rates')
        on conflict (key) do update set value = excluded.value`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.rates_changed', entity: 'config', entityId: w.orgId, after: { key: 'payroll.rates' }, reason: 'payroll rates changed' });
    });
    return { rates: next };
  }

  // ------------------------------------------------------------------ payees

  /** The teacher or staff member a slip is for, with their settings; 404 for anyone outside the viewer's departments. */
  async payeeOf(w: Who, kind: PayeeKind, id: string, deptHint?: PayDept): Promise<PayeeCtx> {
    parseUuid(id, 'id');
    if (kind === 'teacher') {
      const [t] = await this.prisma.$queryRaw<{ id: string; name: string; row_id: string | null; time_kind: TimeKind | null }[]>`
        select t.id::text as id, t.name, p.id::text as row_id, p.time_kind
          from chat.teacher t left join chat.payroll_payee p on p.teacher_id = t.id
         where t.id = ${id}::uuid and t.organization_id = ${w.orgId}::uuid`;
      if (!t || !canSeeDept(w.viewer, 'teaching')) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payee', 404);
      return { kind, id, name: t.name, dept: 'teaching', staffId: null, role: null, rowId: t.row_id, timeKind: t.time_kind, currency: null, baseMinor: null };
    }
    const [s] = await this.prisma.$queryRaw<{ id: string; name: string; role: string; row_id: string | null; dept: PayDept | null; time_kind: TimeKind | null; currency: string | null; base_minor: bigint | null }[]>`
      select s.id::text as id, s.name, s.role, p.id::text as row_id, p.dept, p.time_kind, p.currency, p.base_minor
        from chat.staff s left join chat.payroll_payee p on p.staff_id = s.id
       where s.id = ${id}::uuid and s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null`;
    const dept = s?.dept ?? deptHint ?? null;
    if (!s || !dept || !canSeeDept(w.viewer, dept)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payee', 404);
    return {
      kind, id, name: s.name, dept, staffId: s.id, role: s.role, rowId: s.row_id, timeKind: s.time_kind, currency: s.currency,
      baseMinor: s.base_minor === null ? null : toNum(s.base_minor),
    };
  }

  /** The payee row (created for a teacher the first time an input is recorded), locked for this transaction. */
  private async lockedRow(tx: Prisma.TransactionClient, w: Who, p: PayeeCtx): Promise<string> {
    if (p.rowId === null) {
      if (p.kind !== 'teacher') throw invalid('set this person up first (department, salary)');
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.payroll_payee (teacher_id, dept, updated_by) values (${p.id}::uuid, 'teaching', ${w.staffId}::uuid)
        on conflict (teacher_id) do update set updated_at = chat.payroll_payee.updated_at returning id::text`;
      p.rowId = r.id;
    }
    await tx.$queryRaw`select 1 from chat.payroll_payee where id = ${p.rowId}::uuid for update`;
    return p.rowId;
  }

  async setPayee(actorId: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const kind = parsePayeeKind(body.kind);
    const id = parseUuid(body.id, 'id');
    const timeKind = parseTimeKind(body.timeKind);
    if (kind === 'teacher') {
      const p = await this.payeeOf(w, 'teacher', id);
      if (!canInputFor(w.viewer, 'teaching', { staffId: null, role: null })) throw forbidden('you do not set up teachers');
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        await tx.$executeRaw`update chat.payroll_payee set time_kind = ${timeKind}, updated_by = ${w.staffId}::uuid, updated_at = now() where id = ${row}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.payee_set', entity: 'payroll_payee', entityId: row, after: { kind, dept: 'teaching' }, reason: 'payroll settings of a teacher' });
      });
      return { ok: true };
    }
    const dept = parsePayDept(body.dept);
    if (dept === 'teaching') throw invalid('a staff member is paid in sales, operations, supervision or marketing');
    if (!canSeeDept(w.viewer, dept)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    const [cur] = await this.prisma.$queryRaw<{ role: string; row_id: string | null; dept: PayDept | null; currency: string | null; base_minor: bigint | null }[]>`
      select s.role, p.id::text as row_id, p.dept, p.currency, p.base_minor
        from chat.staff s left join chat.payroll_payee p on p.staff_id = s.id
       where s.id = ${id}::uuid and s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null`;
    if (!cur) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such person', 404);
    if (cur.dept !== null && cur.dept !== dept) throw closed('that person is set up in another department');
    // Who may be set up here: the people the department's PD-75 tab lists for this viewer (members; managers, and anyone for marketing, by the owner).
    if (cur.row_id === null && !(await this.tabs.people(w, dept)).some((x) => x.id === id)) throw forbidden('that person is not in this department');
    if (!canInputFor(w.viewer, dept, { staffId: id, role: cur.role })) throw forbidden('a manager\'s own pay, and anyone outside your department, is set up by the owner only');
    const currency = parseCurrency(body.currency ?? cur.currency ?? 'EGP');
    const baseMinor = body.base !== undefined ? parseMinor(body.base, 'base') : cur.base_minor;
    if (baseMinor === null) throw invalid('base (the monthly salary) is required');
    await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.payroll_payee (staff_id, dept, time_kind, currency, base_minor, updated_by)
        values (${id}::uuid, ${dept}, ${timeKind}, ${currency}, ${baseMinor}, ${w.staffId}::uuid)
        on conflict (staff_id) do update set time_kind = excluded.time_kind, currency = excluded.currency, base_minor = excluded.base_minor, updated_by = excluded.updated_by, updated_at = now()
        returning id::text`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.payee_set', entity: 'payroll_payee', entityId: row.id, after: { kind, dept }, reason: 'payroll settings of a staff member' });
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------ the payees of a department

  async list(actorId: string, rawDept: unknown, monthQuery: string | undefined) {
    const { w, dept } = await this.onDept(actorId, rawDept);
    const month = monthQuery || this.thisMonth();
    const first = parseMonth(month);
    const payees = await this.deptPayees(w, dept);
    const views = await this.viewsFor(w, first, payees);
    if (!isOwner(w.viewer)) {
      for (const p of payees.filter((x) => x.staffId !== null)) {
        await this.prisma.$executeRaw`
          insert into chat.fin_view_log (organization_id, viewer_id, subject_staff_id, subject_kind, via)
          values (${w.orgId}::uuid, ${w.staffId}::uuid, ${p.staffId}::uuid, 'pay', ${`payroll_engine:${dept}`})`;
      }
    }
    const configured = new Set(payees.map((p) => p.id));
    const candidates = dept === 'teaching' ? [] : (await this.tabs.people(w, dept)).filter((x) => !configured.has(x.id) && canInputFor(w.viewer, dept, { staffId: x.id, role: x.role }));
    const usd = views.filter((v) => v.status !== 'draft').reduce((n, v) => n + (v.usd?.netUsdMinor ?? 0), 0);
    return {
      month, dept, locked: await this.isLocked(w.orgId, first),
      slips: views,
      candidates: candidates.map((c) => ({ id: c.id, name: c.name })),
      totals: {
        approvedUsdMinor: usd,
        draftCount: views.filter((v) => v.status === 'draft').length,
        approvedCount: views.filter((v) => v.status === 'approved').length,
        paidCount: views.filter((v) => v.status === 'paid').length,
        sentCount: views.filter((v) => v.sentAt !== null).length,
      },
    };
  }

  /** The people paid in a department: teaching is every active teacher; a staff department is whoever was set up in it. */
  private async deptPayees(w: Who, dept: PayDept): Promise<PayeeCtx[]> {
    if (dept === 'teaching') {
      const rows = await this.prisma.$queryRaw<{ id: string; name: string; row_id: string | null; time_kind: TimeKind | null }[]>`
        select t.id::text as id, t.name, p.id::text as row_id, p.time_kind
          from chat.teacher t left join chat.payroll_payee p on p.teacher_id = t.id
         where t.organization_id = ${w.orgId}::uuid and t.is_active and t.left_at is null order by t.name`;
      return rows.map((t) => ({ kind: 'teacher' as const, id: t.id, name: t.name, dept, staffId: null, role: null, rowId: t.row_id, timeKind: t.time_kind, currency: null, baseMinor: null }));
    }
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; role: string; row_id: string; time_kind: TimeKind | null; currency: string; base_minor: bigint }[]>`
      select s.id::text as id, s.name, s.role, p.id::text as row_id, p.time_kind, p.currency, p.base_minor
        from chat.payroll_payee p join chat.staff s on s.id = p.staff_id
       where p.organization_id = ${w.orgId}::uuid and p.dept = ${dept} and s.is_active and s.left_at is null order by s.name`;
    return rows
      .filter((s) => canInputFor(w.viewer, dept, { staffId: s.id, role: s.role }) || isOwner(w.viewer))
      .map((s) => ({ kind: 'staff' as const, id: s.id, name: s.name, dept, staffId: s.id, role: s.role, rowId: s.row_id, timeKind: s.time_kind, currency: s.currency, baseMinor: toNum(s.base_minor) }));
  }

  /**
   * PD-85: the payslip was sent. One row per approved slip (it goes with the slip when un-approved); a retry of the same message changes
   * nothing, a new message (a resend) moves the time. Returns false when the payee has no approved slip for the month.
   */
  async recordSent(actorId: string, payee: PayeeCtx, month: string, messageId: string): Promise<boolean> {
    if (!payee.rowId) return false;
    const first = parseMonth(month);
    const n = await this.prisma.$executeRaw`
      insert into chat.payroll_slip_send (slip_id, organization_id, payee_id, month, sent_by, message_id)
      select s.id, s.organization_id, s.payee_id, s.month, ${actorId}::uuid, ${messageId}::uuid
        from chat.payroll_slip s where s.payee_id = ${payee.rowId}::uuid and s.month = ${first}::date
      on conflict (slip_id) do update set sent_at = now(), sent_by = excluded.sent_by, message_id = excluded.message_id
        where chat.payroll_slip_send.message_id is distinct from excluded.message_id`;
    return n > 0;
  }

  async slip(actorId: string, rawKind: unknown, id: string, monthQuery: string | undefined) {
    const w = await this.gate(actorId);
    const payee = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    const month = monthQuery || this.thisMonth();
    const [view] = await this.viewsFor(w, parseMonth(month), [payee]);
    return { month, locked: await this.isLocked(w.orgId, parseMonth(month)), slip: view };
  }

  // ------------------------------------------------------------------ the computation

  /** The rate to read for a currency on the day the month's slips are read: today, or the month's last day once it is over. */
  private async unitsPerUsd(orgId: string, currency: string, first: string): Promise<number | null> {
    const day = rateDayFor(first, localDay(new Date(), ACADEMY_ZONE));
    const [r] = await this.prisma.$queryRaw<{ units_per_usd: string }[]>`select units_per_usd::text from chat.fin_rate_on(${orgId}::uuid, ${currency}, ${day}::date)`;
    return r ? Number(r.units_per_usd) : null;
  }

  async conversionFor(orgId: string, currency: string, first: string): Promise<Conversion> {
    const [slipPerUsd, egpPerUsd] = await Promise.all([this.unitsPerUsd(orgId, currency, first), currency === 'EGP' ? null : this.unitsPerUsd(orgId, 'EGP', first)]);
    return { slipPerUsd, egpPerUsd: currency === 'EGP' ? slipPerUsd : egpPerUsd };
  }

  /** Every payee's slip for the month: the frozen snapshot where one is approved, else computed now. */
  async viewsFor(w: Who, first: string, payees: PayeeCtx[]): Promise<SlipView[]> {
    if (payees.length === 0) return [];
    const month = first.slice(0, 7);
    const rowIds = payees.flatMap((p) => (p.rowId ? [p.rowId] : []));
    const stored = rowIds.length === 0 ? [] : await this.prisma.$queryRaw<SlipRow[]>`
      select id::text, payee_id::text, status, currency, lines, net_minor, rate_units_per_usd::text, net_usd_minor, approved_at, paid_at
        from chat.payroll_slip where payee_id = any(${rowIds}::uuid[]) and month = ${first}::date`;
    const kpi = rowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ payee_id: string; kpi_hit: boolean }[]>`
      select payee_id::text, kpi_hit from chat.payroll_month_input where payee_id = any(${rowIds}::uuid[]) and month = ${first}::date`;
    const history = rowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ payee_id: string; by_name: string | null; at: Date; reason: string }[]>`
      select h.payee_id::text, s.name as by_name, h.at, h.reason from chat.payroll_slip_history h left join chat.staff s on s.id = h.by_staff_id
       where h.payee_id = any(${rowIds}::uuid[]) and h.month = ${first}::date order by h.at`;
    const locked = await this.isLocked(w.orgId, first);
    // PD-85: a teacher's type (from the terms in force that month and the working time), their subject, and which slips were sent.
    const teacherIds = payees.filter((p) => p.kind === 'teacher').map((p) => p.id);
    const [terms, subjects] = teacherIds.length === 0 ? [[], new Map<string, string | null>()] as const : await Promise.all([this.pay.terms(teacherIds, first), this.pay.subjects(teacherIds)]);
    const slipIds = stored.map((s) => s.id);
    const sent = slipIds.length === 0 ? [] : await this.prisma.$queryRaw<{ slip_id: string; sent_at: Date }[]>`
      select slip_id::text, sent_at from chat.payroll_slip_send where slip_id = any(${slipIds}::uuid[])`;
    const draftPayees = payees.filter((p) => !stored.some((s) => s.payee_id === p.rowId));
    const drafts = await this.compute(w, first, draftPayees, kpi);
    return payees.map((p) => {
      const s = stored.find((x) => x.payee_id === p.rowId);
      const base = {
        key: `${p.kind}:${p.id}`, month,
        payee: {
          kind: p.kind, id: p.id, name: p.name, dept: p.dept, timeKind: p.timeKind,
          teacherType: p.kind === 'teacher' ? teacherTypeOf(terms.find((t) => t.teacher_id === p.id)?.salary_type, p.timeKind) : null,
          subject: p.kind === 'teacher' ? (subjects.get(p.id) ?? null) : null,
        },
        sentAt: s ? (sent.find((x) => x.slip_id === s.id)?.sent_at ?? null) : null,
        kpiHit: kpi.find((k) => k.payee_id === p.rowId)?.kpi_hit ?? false,
        unapprovals: history.filter((h) => h.payee_id === p.rowId).map((h) => ({ byName: h.by_name, at: h.at, reason: h.reason })),
        canInput: !locked && !s && canInputFor(w.viewer, p.dept, { staffId: p.staffId, role: p.role }),
      };
      if (s) {
        return {
          ...base, status: s.status, currency: s.currency, lines: s.lines,
          earningsMinor: s.lines.filter((l) => l.sign === 1).reduce((n, l) => n + l.amountMinor, 0),
          deductionsMinor: s.lines.filter((l) => l.sign === -1).reduce((n, l) => n + l.amountMinor, 0),
          netMinor: toNum(s.net_minor), blockers: [], warnings: [],
          usd: { rateUnitsPerUsd: Number(s.rate_units_per_usd), netUsdMinor: toNum(s.net_usd_minor) },
          approvedAt: s.approved_at, paidAt: s.paid_at,
          canApprove: false, canUnapprove: !locked && s.status === 'approved' && isOwner(w.viewer), canMarkPaid: !locked && s.status === 'approved' && isOwner(w.viewer),
        };
      }
      const d = drafts.get(p.id)!;
      return {
        ...base, status: 'draft' as const, currency: d.currency, lines: d.slip.lines, earningsMinor: d.slip.earningsMinor, deductionsMinor: d.slip.deductionsMinor,
        netMinor: d.slip.netMinor, blockers: d.slip.blockers, warnings: d.slip.warnings, usd: null, approvedAt: null, paidAt: null,
        canApprove: !locked && canApprove(w.viewer, p.staffId) && d.slip.blockers.length === 0,
        canUnapprove: false, canMarkPaid: false,
      };
    });
  }

  /** The draft slips of these payees for the month: a handful of queries for all of them, never one per payee. */
  private async compute(w: Who, first: string, payees: PayeeCtx[], kpi: { payee_id: string; kpi_hit: boolean }[]): Promise<Map<string, { currency: string; slip: Slip; events: AwardEvent[] }>> {
    const out = new Map<string, { currency: string; slip: Slip; events: AwardEvent[] }>();
    if (payees.length === 0) return out;
    const month = first.slice(0, 7);
    const rates = await this.rates();
    const teachers = payees.filter((p) => p.kind === 'teacher');
    const rowIds = payees.flatMap((p) => (p.rowId ? [p.rowId] : []));
    const teacherIds = teachers.map((t) => t.id);

    const terms = teacherIds.length === 0 ? [] : await this.pay.terms(teacherIds, first);
    // The decided deductions priced by PD-26 (and the rewards priced by PD-18): live rows only, a correction replaces its original.
    const adjustments = teacherIds.length === 0 ? [] : await this.pay.adjustments(teacherIds, first);
    const unpriced = teacherIds.length === 0 ? [] : await this.pay.unpriced(teacherIds, first);
    const lines = rowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ id: string; payee_id: string; kind: 'bonus' | 'deduction'; amount_minor: bigint; reason: string }[]>`
      select id::text, payee_id::text, kind, amount_minor, reason from chat.payroll_line where payee_id = any(${rowIds}::uuid[]) and month = ${first}::date order by created_at, id`;
    const advances = rowIds.length === 0 ? [] : await this.advanceStates(rowIds);
    const awardStaff = payees.filter((p) => p.staffId !== null && (p.dept === 'sales' || p.dept === 'operations')).map((p) => p.staffId!);
    const awardEvents = awardStaff.length === 0 ? [] : await this.awardEvents(first, awardStaff);

    // The hourly teachers' lessons: counted by chat.lesson_counts (the one rule) or a held trial whose student subscribed; paid only with a report.
    const hourlyIds = teachers.filter((t) => terms.find((x) => x.teacher_id === t.id)?.salary_type === 'hourly').map((t) => t.id);
    const lessonRows = hourlyIds.length === 0 ? [] : await this.prisma.$queryRaw<{ teacher_id: string; minutes: number; kind: string; name_requested: boolean; has_report: boolean }[]>`
      select l.teacher_id::text, round(extract(epoch from (l.ends_at - l.starts_at)) / 60)::int as minutes, l.kind,
             exists (select 1 from chat.payroll_name_request n where n.learner_id = l.learner_id and n.teacher_id = l.teacher_id) as name_requested,
             -- A trial has no written report by design (the Sales outcome closes it); a subscribed one is paid like any lesson.
             (l.kind = 'trial' or exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null)) as has_report
        from chat.lesson l
       where l.teacher_id = any(${hourlyIds}::uuid[]) and chat.academy_month(l.starts_at) = ${first}::date
         and (chat.lesson_counts(l)
              or (l.kind = 'trial' and l.outcome = 'held'
                  and exists (select 1 from chat.trial_outcome t where t.lesson_id = l.id and t.result = 'subscribed')))`;

    const conv = new Map<string, Conversion>();
    for (const p of payees) {
      const t = p.kind === 'teacher' ? terms.find((x) => x.teacher_id === p.id) : undefined;
      const currency = p.kind === 'teacher' ? (t?.currency ?? 'EGP') : (p.currency ?? 'EGP');
      if (!conv.has(currency)) conv.set(currency, await this.conversionFor(w.orgId, currency, first));
      const base: Base = p.kind === 'teacher'
        ? (t ? (t.salary_type === 'shift' ? { type: 'fixed', monthlyMinor: toNum(t.monthly) } : { type: 'hourly', hourlyMinor: toNum(t.hourly) }) : null)
        : (p.baseMinor === null ? null : { type: 'fixed', monthlyMinor: p.baseMinor });
      const mine = lessonRows.filter((r) => r.teacher_id === p.id);
      const paid: PaidLesson[] = mine.filter((r) => r.has_report).map((r) => ({ minutes: r.minutes, nameRequested: r.name_requested, trial: r.kind === 'trial' }));
      const manualOf = (kind: 'bonus' | 'deduction'): InputLine[] => lines.filter((l) => l.payee_id === p.rowId && l.kind === kind)
        .map((l) => ({ id: l.id, amountMinor: toNum(l.amount_minor), reason: l.reason, source: 'manual' as const }));
      const adj = adjustments.filter((a) => a.teacher_id === p.id);
      const fromFile = (kind: 'bonus' | 'deduction'): InputLine[] => adj.filter((a) => a.kind === kind).map((a) => ({
        id: a.id, amountMinor: toNum(a.amount), reason: a.reason, source: a.decision ? 'discipline' as const : 'file' as const,
        meta: { decision: a.decision, violationKind: a.violation_kind },
      }));
      const events = awardEvents.filter((e) => e.staffId === p.staffId && AWARD_DEPT[e.kind] === p.dept);
      const awards: AwardCounts = {};
      for (const e of events) awards[e.kind] = (awards[e.kind] ?? 0) + 1;
      const slip = buildSlip({
        month, currency, timeKind: p.timeKind, base, lessons: paid, lessonsWithoutReport: mine.filter((r) => !r.has_report).length,
        kpiHit: kpi.find((k) => k.payee_id === p.rowId)?.kpi_hit ?? false, rates, conversion: conv.get(currency)!,
        bonuses: [...fromFile('bonus'), ...manualOf('bonus')],
        deductions: [...fromFile('deduction'), ...manualOf('deduction')],
        advances: advances.filter((a) => a.payeeRowId === p.rowId),
        unpricedDeductions: unpriced.find((u) => u.teacher_id === p.id)?.n ?? 0,
        awards,
      });
      out.set(p.id, { currency, slip, events });
    }
    return out;
  }

  /**
   * PD-84: the paid subscriptions of the month that earn these staff members a bonus, none already paid on an approved slip.
   * A subscription is "paid" when it came from a payment request or an instalment plan and is not voided (a refund voids it, so it drops
   * out of a draft; an approved slip is frozen and is not clawed back). "New" = the child has no earlier paid or carried-over subscription.
   * Sales earns on the family's Sales owner (chat.family_sales_owner); Operations on the child's supervisor (chat.learner_supervision).
   * The month is the academy month the subscription was created in, so a subscription belongs to exactly one month.
   */
  async awardEvents(first: string, staffIds: string[]): Promise<AwardEvent[]> {
    const rows = await this.prisma.$queryRaw<{ id: string; plan_months: number | null; prior_paid: boolean; cross_sell: boolean; sales_owner: string | null; supervisor: string | null }[]>`
      select s.id::text, s.plan_months,
             exists (select 1 from chat.learner_subscription p
                      where p.learner_id = s.learner_id and p.voided_at is null and p.source in ('payment_request', 'instalment_plan', 'backfill')
                        and (p.created_at, p.id) < (s.created_at, s.id)) as prior_paid,
             exists (select 1 from chat.payroll_cross_sell x where x.subscription_id = s.id) as cross_sell,
             (select o.staff_id::text from chat.family_sales_owner o where o.family_id = s.family_id) as sales_owner,
             (select v.supervisor_id::text from chat.learner_supervision v where v.learner_id = s.learner_id) as supervisor
        from chat.learner_subscription s
       where s.voided_at is null and s.source in ('payment_request', 'instalment_plan') and chat.academy_month(s.created_at) = ${first}::date
       order by s.created_at, s.id`;
    const awarded = await this.prisma.$queryRaw<{ subscription_id: string; kind: string }[]>`
      select subscription_id::text, kind from chat.payroll_award where subscription_id = any(${rows.map((r) => r.id)}::uuid[])`;
    const out: AwardEvent[] = [];
    for (const r of rows) {
      const kind = awardOf({ id: r.id, planMonths: r.plan_months, priorPaid: r.prior_paid, crossSell: r.cross_sell });
      if (kind === null || awarded.some((a) => a.subscription_id === r.id && a.kind === kind)) continue;
      const staffId = AWARD_DEPT[kind] === 'sales' ? r.sales_owner : r.supervisor;
      if (staffId !== null && staffIds.includes(staffId)) out.push({ subscriptionId: r.id, kind, staffId });
    }
    return out;
  }

  /** Each advance with what is still owed (amount minus the installments recorded by approved slips). */
  async advanceStates(rowIds: string[]): Promise<(AdvanceState & { payeeRowId: string })[]> {
    const rows = await this.prisma.$queryRaw<{ id: string; payee_id: string; amount_minor: bigint; installment_minor: bigint; start_month: string; note: string | null; taken: bigint }[]>`
      select a.id::text, a.payee_id::text, a.amount_minor, a.installment_minor, to_char(a.start_month, 'YYYY-MM-DD') as start_month, a.note,
             coalesce((select sum(d.amount_minor) from chat.payroll_advance_deduction d where d.advance_id = a.id), 0)::bigint as taken
        from chat.payroll_advance a where a.payee_id = any(${rowIds}::uuid[]) order by a.start_month, a.created_at`;
    return rows.map((a) => ({
      id: a.id, payeeRowId: a.payee_id, amountMinor: toNum(a.amount_minor), installmentMinor: toNum(a.installment_minor), startMonth: a.start_month,
      remainingMinor: toNum(a.amount_minor) - toNum(a.taken), note: a.note,
    }));
  }

  // ------------------------------------------------------------------ inputs (the manager ticks and enters; nothing is calculated by hand)

  private async inputsFor(actorId: string, rawKind: unknown, id: string, rawMonth: unknown) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!canInputFor(w.viewer, p.dept, { staffId: p.staffId, role: p.role })) throw forbidden('you do not enter inputs for this person');
    const first = parseMonth(rawMonth);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    return { w, p, first };
  }

  private mapError(e: unknown): unknown {
    const text = e instanceof Error ? e.message : '';
    if (/payslip is approved: un-approve it first/.test(text)) return closed('this month\'s payslip is approved: un-approve it first');
    if (/nobody approves their own pay/.test(text)) return forbidden('nobody approves their own pay');
    if (/payslip is approved by the finance owner/.test(text)) return forbidden('only the owner approves a payslip');
    if (/payslip is read-only/.test(text)) return closed('an approved payslip is read-only');
    return mapLedgerError(e);
  }

  async setKpi(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const { w, p, first } = await this.inputsFor(actorId, rawKind, id, body.month);
    if (typeof body.kpiHit !== 'boolean') throw invalid('kpiHit must be true or false');
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        await tx.$executeRaw`
          insert into chat.payroll_month_input (payee_id, month, kpi_hit, updated_by) values (${row}::uuid, ${first}::date, ${body.kpiHit}, ${w.staffId}::uuid)
          on conflict (payee_id, month) do update set kpi_hit = excluded.kpi_hit, updated_by = excluded.updated_by, updated_at = now()`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.kpi_set', entity: 'payroll_payee', entityId: row, after: { month: body.month, kpiHit: body.kpiHit }, reason: 'KPI ticked by supervision' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async addLine(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const { w, p, first } = await this.inputsFor(actorId, rawKind, id, body.month);
    const kind = body.kind;
    if (kind !== 'bonus' && kind !== 'deduction') throw invalid('kind must be bonus or deduction');
    const amount = parseMinor(body.amount);
    const reason = parseText(body.reason, 'reason', 200);
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        const [l] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_line (payee_id, month, kind, amount_minor, reason, created_by) values (${row}::uuid, ${first}::date, ${kind}, ${amount}, ${reason}, ${w.staffId}::uuid) returning id::text`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.line_added', entity: 'payroll_line', entityId: l.id, after: { kind, month: body.month }, reason: `payslip ${kind}` });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async removeLine(actorId: string, lineId: string) {
    const w = await this.gate(actorId);
    parseUuid(lineId, 'id');
    const [l] = await this.prisma.$queryRaw<{ payee_id: string; month: string; teacher_id: string | null; staff_id: string | null; dept: PayDept }[]>`
      select l.payee_id::text, to_char(l.month, 'YYYY-MM-DD') as month, p.teacher_id::text, p.staff_id::text, p.dept
        from chat.payroll_line l join chat.payroll_payee p on p.id = l.payee_id where l.id = ${lineId}::uuid and l.organization_id = ${w.orgId}::uuid`;
    if (!l) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such line', 404);
    const p = await this.payeeOf(w, l.teacher_id ? 'teacher' : 'staff', (l.teacher_id ?? l.staff_id)!);
    if (!canInputFor(w.viewer, p.dept, { staffId: p.staffId, role: p.role })) throw forbidden('you do not enter inputs for this person');
    if (await this.isLocked(w.orgId, l.month)) throw closed('that month is locked: it cannot change');
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.lockedRow(tx, w, p);
        await tx.$executeRaw`delete from chat.payroll_line where id = ${lineId}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.line_removed', entity: 'payroll_line', entityId: lineId, after: { month: l.month.slice(0, 7) }, reason: 'payslip line removed before approval' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, l.month.slice(0, 7));
  }

  // ------------------------------------------------------------------ approve, pay, un-approve

  async approve(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!isOwner(w.viewer)) throw forbidden('only the owner approves a payslip');
    if (!canApprove(w.viewer, p.staffId)) throw forbidden('nobody approves their own pay');
    const first = parseMonth(body.month);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    if (p.staffId !== null) {
      const [dup] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.salary_entry where payee_staff_id = ${p.staffId}::uuid and month = ${first}::date`;
      if (dup) throw closed('that person already has a salary entered for this month on a payroll tab: remove it first');
    }
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        const [exists] = await tx.$queryRaw<{ one: number }[]>`select 1 as one from chat.payroll_slip where payee_id = ${row}::uuid and month = ${first}::date`;
        if (exists) throw closed('that payslip is already approved');
        // Computed while this payee's row is locked: nobody can change an input between the numbers and the snapshot.
        const kpi = await tx.$queryRaw<{ payee_id: string; kpi_hit: boolean }[]>`select payee_id::text, kpi_hit from chat.payroll_month_input where payee_id = ${row}::uuid and month = ${first}::date`;
        const d = (await this.compute(w, first, [p], kpi)).get(p.id)!;
        if (d.slip.blockers.length > 0) throw closed(`the payslip cannot be approved yet: ${d.slip.blockers.join(', ')}`);
        const rate = await this.unitsPerUsd(w.orgId, d.currency, first);
        if (rate === null) throw new CommError(CommErrorCode.FINANCE_NO_RATE, `no ${d.currency} rate is known for this month`, 409);
        const netUsd = toUsdMinor(BigInt(d.slip.netMinor), rate);
        const [s] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_slip (payee_id, dept, month, currency, lines, net_minor, rate_units_per_usd, net_usd_minor, approved_by)
          values (${row}::uuid, ${p.dept}, ${first}::date, ${d.currency}, ${JSON.stringify(d.slip.lines)}::jsonb, ${d.slip.netMinor}, ${rate}, ${netUsd}, ${w.staffId}::uuid)
          returning id::text`;
        for (const l of d.slip.lines.filter((x) => x.key === 'advance')) {
          await tx.$executeRaw`insert into chat.payroll_advance_deduction (advance_id, slip_id, amount_minor) values (${String(l.detail.advanceId)}::uuid, ${s.id}::uuid, ${l.amountMinor})`;
        }
        // PD-84: each subscription that paid a bonus on this slip is recorded, so it can never pay twice (a unique key backs this).
        for (const l of d.slip.lines.filter((x) => x.detail.rateSet === true && x.amountMinor > 0)) {
          for (const e of d.events.filter((x) => x.kind === l.key)) {
            await tx.$executeRaw`insert into chat.payroll_award (subscription_id, kind, slip_id, staff_id, amount_minor) values (${e.subscriptionId}::uuid, ${e.kind}, ${s.id}::uuid, ${e.staffId}::uuid, ${Number(l.detail.perMinor)})`;
          }
        }
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_approved', entity: 'payroll_slip', entityId: s.id, after: { dept: p.dept, month: body.month, payee: p.name }, reason: 'payslip approved' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async markPaid(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!isOwner(w.viewer)) throw forbidden('only the owner marks a payslip paid');
    const first = parseMonth(body.month);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    try {
      await this.prisma.$transaction(async (tx) => {
        const rowId = await this.lockedRow(tx, w, p);
        const [s] = await tx.$queryRaw<{ id: string; status: string }[]>`select id::text, status from chat.payroll_slip where payee_id = ${rowId}::uuid and month = ${first}::date for update`;
        if (!s) throw closed('only an approved payslip is marked paid');
        if (s.status === 'paid') throw closed('that payslip is already paid');
        await tx.$executeRaw`update chat.payroll_slip set status = 'paid', paid_by = ${w.staffId}::uuid, paid_at = now() where id = ${s.id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_paid', entity: 'payroll_slip', entityId: s.id, after: { dept: p.dept, month: body.month, payee: p.name }, reason: 'payslip paid' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  /** إلغاء الاعتماد: the owner alone, with a reason, before it is paid. The slip goes back to a draft; its history row keeps who, when, why and the old lines. */
  async unapprove(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!isOwner(w.viewer)) throw forbidden('only the owner takes an approval back');
    const reason = parseText(body.reason, 'reason', 200);
    const first = parseMonth(body.month);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    try {
      await this.prisma.$transaction(async (tx) => {
        const rowId = await this.lockedRow(tx, w, p);
        const [s] = await tx.$queryRaw<{ id: string; status: string; net_minor: bigint; currency: string; lines: unknown }[]>`
          select id::text, status, net_minor, currency, lines from chat.payroll_slip where payee_id = ${rowId}::uuid and month = ${first}::date for update`;
        if (!s) throw closed('only an approved payslip can be un-approved');
        if (s.status === 'paid') throw closed('a paid payslip cannot be un-approved');
        await tx.$executeRaw`
          insert into chat.payroll_slip_history (payee_id, month, action, by_staff_id, reason, was_status, net_minor, currency, lines)
          values (${rowId}::uuid, ${first}::date, 'unapproved', ${w.staffId}::uuid, ${reason}, ${s.status}, ${s.net_minor}, ${s.currency}, ${JSON.stringify(s.lines)}::jsonb)`;
        await tx.$executeRaw`delete from chat.payroll_slip where id = ${s.id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_unapproved', entity: 'payroll_slip', entityId: s.id, after: { dept: p.dept, month: body.month, payee: p.name }, reason });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }
}
