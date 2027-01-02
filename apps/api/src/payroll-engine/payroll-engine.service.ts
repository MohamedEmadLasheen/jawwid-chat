import { TeacherPayFeedReader } from '../teacher-file/teacher-pay-feed.reader';
import { StudentTierReader } from './student-tier.reader';
import { isTierLesson, scopeUsesTier, tierRateFor, tiersApplyTo, type StudentCount, type TeacherScope, type TierSettings } from './student-tier-rules';
import { Inject, Injectable, Optional } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, forbidden, invalid, parseCurrency, parseMinor, parseMonth, parseText, parseUuid, toUsdMinor } from '../finance/finance-rules';
import { mapLedgerError } from '../finance/finance.service';
import { PayrollTabsService, type Who } from '../payroll-tabs/payroll-tabs.service';
import { ManagementNoticesService } from '../communication/notifications/management-notices.service';
import {
  type AdvanceState, type AwardCounts, type AwardKind, type Base, type BaseChange, type Conversion, type GroupPaidLesson, type InputLine, type ItemKind, type ItemLineInput, type PaidLesson, type PayDept, type PayRates, type PayeeKind, type PerUsd, type Slip, type SlipLine, type TeacherType, type TimeKind,
  type SlipStatus, type SubmissionStatus,
  AWARD_DEPT, DEFAULT_RATES, DEPT_KIND, inferPayDept, PAY_DEPTS, awardOf, baseForMonth, buildSlip, canApprove, canInputFor, canSeeDept, canSeePayee, canSubmitDepartment, canWithdrawSubmission, convertMinor, deptsFor, groupRateInSlip, inputsOpen, isOwner,
  parseItemCurrency, parseItemKind, parsePayDept, parsePayeeKind, parseRatesPatch, parseTimeKind, rateDayFor, slipStatus, teacherTypeOf, ratesFromConfig, ratesToConfig, automaticAwardsOn,
} from './payroll-rules';

/** Who a slip is for, as the engine needs it. `rowId` is null for a teacher nobody has configured yet. */
export interface PayeeCtx {
  kind: PayeeKind;
  id: string;
  name: string;
  dept: PayDept;
  staffId: string | null;
  role: string | null;
  /** Set as the manager of a department (or a manager / the owner by role): such a person's pay is the owner's to enter and nobody else sees it. */
  isManager: boolean;
  rowId: string | null;
  timeKind: TimeKind | null;
  currency: string | null;
  baseMinor: number | null;
}

/** PD-87: where one person's month stands with the owner (see `standingFor`). */
export interface Standing {
  submitted: boolean;
  rate: SlipRateInfo | null;
  returnNote: ReturnNote | null;
  personalReturn: boolean;
  departmentId: string | null;
}

/** One paid subscription that earns a person a bonus this month (PD-84). */
export interface AwardEvent { subscriptionId: string; kind: AwardKind; staffId: string }

/** PD-86: a teacher's month beside the pay, for the Teachers Supervision tab. All counts of the academy month; `minutesWithReport` is the hours paid on. */
export interface TeacherMonthStats {
  lessonsWithReport: number;
  minutesWithReport: number;
  /** PD-94: group lessons with a report (one per lesson) and their minutes, apart from the private ones above. */
  groupLessonsWithReport?: number;
  groupMinutesWithReport?: number;
  trialsSubscribed: number;
  trialsNotSubscribed: number;
  absences: number;
  lateness: number;
  apologies: number;
  /** The deductions of the lateness / discipline page that are lines of this slip. */
  disciplineDeductions: number;
  disciplineDeductionMinor: number;
  /** Decided deductions of the month that have no amount yet: they are not in the pay, and the slip says so. */
  disciplineUnpriced: number;
}

/** PD-86: one department of a payroll department and where its month stands. */
export interface SubmissionView {
  id: string;
  name: string;
  status: 'open' | SubmissionStatus;
  submittedAt: Date | null;
  submittedByName: string | null;
  /** The people of this department who are on the payroll list of this view. */
  people: number;
  canSubmit: boolean;
  canWithdraw: boolean;
  /** PD-87: the owner or this department's manager keeps its items (not a Teachers member; never the teachers pay tab). */
  canManageItems: boolean;
  /** PD-87: the owner's note while the department is returned to its manager. */
  returnNote: ReturnNote | null;
  /** PD-87: the rate frozen with the submission. */
  rateEgpPerUsd: number | null;
}

/** PD-87: one item of the person's department with this month's count (what the manager types). */
export interface SlipItem { id: string; name: string; kind: ItemKind; unitMinor: number; currency: string; count: number }
/** PD-87: the EGP-per-USD rate behind the slip: frozen (the department was submitted, or the slip approved) or today's. */
export interface SlipRateInfo { egpPerUsd: number; date: string | null; source: string | null; frozen: boolean }
/** PD-87: who changed what, on a payslip. Amounts appear only to people who may open the slip (the slip route is the gate). */
export interface SlipActivity { at: Date; byName: string | null; action: string; detail: Record<string, unknown> }
/** PD-87: the owner returned this person (or their whole department) to the manager, with a note. */
export interface ReturnNote { note: string; byName: string | null; at: Date; scope: 'department' | 'person' }

export interface SlipView {
  key: string;
  month: string;
  /** `submitted`: the manager handed the department to the owner (PD-86); inputs are locked for the manager until it is withdrawn or approved. */
  status: SlipStatus;
  stats: TeacherMonthStats | null;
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
  /** PD-87: the department's items with this month's counts (a staff payee's open slip, single-slip reads only). */
  items: SlipItem[];
  rate: SlipRateInfo | null;
  /** PD-87: the owner may return this person to the manager (a submitted, unapproved slip). */
  canReturn: boolean;
  returnNote: ReturnNote | null;
  activity: SlipActivity[];
}

interface SlipRow {
  id: string; payee_id: string; status: 'approved' | 'paid'; currency: string; lines: SlipLine[]; net_minor: bigint; rate_units_per_usd: string;
  net_usd_minor: bigint; approved_at: Date; paid_at: Date | null;
}

const toNum = (v: unknown) => Number(v ?? 0);

/** The pay departments of an organization department kind (Teachers: the teachers' payroll and the supervision team's own). */
const PAY_DEPTS_OF = (kind: string): PayDept[] => PAY_DEPTS.filter((d) => DEPT_KIND[d] === kind);

/**
 * PD-82 payroll engine: every payslip's numbers are computed here, from data; the manager only ticks and enters inputs.
 *
 * Behind chat.config feature.payroll_tabs and the same role rules as PD-75 (PD-86: the owner sees every department; a manager only
 * their own department's people, never their own pay; a member of a Teachers department the teachers' payroll; marketing is the owner's
 * alone). The manager enters everything for their people and SUBMITS the department to the owner, who approves it. A DRAFT slip is computed on every read (it cannot drift);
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
    private readonly tiers: StudentTierReader = new StudentTierReader(prisma),
    // Management app notices (payroll sent / approved / returned). Optional so a hand-built engine behaves exactly as before.
    @Optional() private readonly notices?: ManagementNoticesService,
  ) {}

  /**
   * Tell the owner (payroll sent) or a department's manager (approved, returned). The people are those the PAYROLL gate admits
   * (`tabs.who`, the rule every payroll endpoint uses): the owner, or the manager of THAT department. Never an amount in the
   * notice; never allowed to fail the payroll action that caused it.
   */
  private async noticePayroll(kind: 'payroll_submitted' | 'payroll_approved' | 'payroll_returned', orgId: string, departmentId: string, once: string): Promise<void> {
    const notices = this.notices;
    if (!notices) return;
    await notices.safely(kind, async () => {
      const toOwner = kind === 'payroll_submitted';
      const recipients = toOwner ? await notices.superAdmins(orgId) : await notices.departmentManager(departmentId);
      await notices.tell({
        kind, organizationId: orgId, recipients, once,
        subject: { type: 'payroll_department', id: departmentId },
        authorize: async (id) => {
          const who = await this.tabs.who(id);
          if (!who) return false;
          return toOwner ? isOwner(who.viewer) : who.managed.some((d) => d.id === departmentId);
        },
      });
    });
  }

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
    if (!w) return { enabled: false, isOwner: false, canSubmit: false, departments: [] as { dept: PayDept; canInput: boolean; canApprove: boolean }[] };
    return {
      enabled: true,
      isOwner: isOwner(w.viewer),
      /** The manager of a department hands it to the owner (a Teachers member or the owner does not). */
      canSubmit: w.managed.length > 0 && !isOwner(w.viewer),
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

  /** PD-86: is this staff member a member of a department the viewer manages, of the kind that pays this payroll department? */
  async inManagedDepartment(w: Who, staffId: string, dept: PayDept): Promise<boolean> {
    const kind = DEPT_KIND[dept];
    if (kind === null) return false;
    const mine = w.managed.filter((d) => d.kind === kind).map((d) => d.id);
    if (mine.length === 0) return false;
    const [r] = await this.prisma.$queryRaw<{ one: number }[]>`
      select 1 as one from chat.department_member m where m.staff_id = ${staffId}::uuid and m.department_id = any(${mine}::uuid[]) limit 1`;
    return r !== undefined;
  }

  /** The teacher or staff member a slip is for, with their settings; 404 for anyone outside the viewer's departments (a manager's own pay and other managers' included). */
  async payeeOf(w: Who, kind: PayeeKind, id: string, deptHint?: PayDept, opts: { former?: boolean; inferDept?: boolean } = {}): Promise<PayeeCtx> {
    parseUuid(id, 'id');
    if (kind === 'former') {
      // PD-73: the person was deleted completely; only their approved or paid slips remain, and only the owner reads or pays them.
      const [f] = opts.former && isOwner(w.viewer)
        ? await this.prisma.$queryRaw<{ id: string; name: string; dept: PayDept; time_kind: TimeKind | null }[]>`
            select p.id::text as id, p.person_name as name, p.dept, p.time_kind from chat.payroll_payee p
             where p.id = ${id}::uuid and p.organization_id = ${w.orgId}::uuid and p.purged_at is not null`
        : [];
      if (!f) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payee', 404);
      return { kind, id: f.id, name: f.name, dept: f.dept, staffId: null, role: null, isManager: false, rowId: f.id, timeKind: f.time_kind, currency: null, baseMinor: null };
    }
    if (kind === 'teacher') {
      const [t] = await this.prisma.$queryRaw<{ id: string; name: string; row_id: string | null; time_kind: TimeKind | null }[]>`
        select t.id::text as id, t.name, p.id::text as row_id, p.time_kind
          from chat.teacher t left join chat.payroll_payee p on p.teacher_id = t.id
         where t.id = ${id}::uuid and t.organization_id = ${w.orgId}::uuid`;
      if (!t || !canSeeDept(w.viewer, 'teaching')) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payee', 404);
      return { kind, id, name: t.name, dept: 'teaching', staffId: null, role: null, isManager: false, rowId: t.row_id, timeKind: t.time_kind, currency: null, baseMinor: null };
    }
    const [s] = await this.prisma.$queryRaw<{ id: string; name: string; role: string; is_manager: boolean; row_id: string | null; dept: PayDept | null; time_kind: TimeKind | null; currency: string | null; base_minor: bigint | null }[]>`
      select s.id::text as id, s.name, s.role, (s.role in ('manager', 'super_admin') or exists (select 1 from chat.department d where d.manager_id = s.id)) as is_manager,
             p.id::text as row_id, p.dept, p.time_kind, p.currency, p.base_minor
        from chat.staff s left join chat.payroll_payee p on p.staff_id = s.id
       where s.id = ${id}::uuid and s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null`;
    let dept = s?.dept ?? deptHint ?? null;
    // Advances only: a person with no salary record yet still has a file; their department is read from where they belong.
    if (s && !dept && opts.inferDept) {
      const kinds = await this.prisma.$queryRaw<{ kind: string }[]>`
        select d.kind from chat.department_member m join chat.department d on d.id = m.department_id where m.staff_id = ${id}::uuid
        union select d.kind from chat.department d where d.manager_id = ${id}::uuid`;
      dept = inferPayDept(kinds.map((k) => k.kind));
    }
    const facts = s ? { staffId: s.id, role: s.role, isManager: s.is_manager } : null;
    if (!s || !dept || !facts || !canSeePayee(w.viewer, dept, facts, isOwner(w.viewer) ? true : await this.inManagedDepartment(w, s.id, dept))) {
      throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such payee', 404);
    }
    return {
      kind, id, name: s.name, dept, staffId: s.id, role: s.role, isManager: s.is_manager, rowId: s.row_id, timeKind: s.time_kind, currency: s.currency,
      baseMinor: s.base_minor === null ? null : toNum(s.base_minor),
    };
  }

  // ------------------------------------------------------------------ submission (PD-86)

  /**
   * For each person, where their month stands with the owner (PD-86/87): is their department submitted (any state), the rate frozen with that
   * submission, the open note of a return (the person's own, else the department's), and their department. A manager's own row is the owner's:
   * never "submitted". A person the owner returned individually is open for the manager again although the department stays submitted.
   */
  async standingFor(orgId: string, first: string, payees: PayeeCtx[]): Promise<(p: PayeeCtx) => Standing> {
    const none: Standing = { submitted: false, rate: null, returnNote: null, personalReturn: false, departmentId: null };
    const subs = await this.prisma.$queryRaw<{ department_id: string; kind: string; rate: string | null; rate_date: string | null; rate_source: string | null }[]>`
      select s.department_id::text, d.kind, s.rate_egp_per_usd::text as rate, to_char(s.rate_date, 'YYYY-MM-DD') as rate_date, s.rate_source
        from chat.payroll_submission s join chat.department d on d.id = s.department_id
       where s.organization_id = ${orgId}::uuid and s.month = ${first}::date`;
    const returns = await this.prisma.$queryRaw<{ department_id: string; payee_id: string | null; note: string; by_name: string | null; at: Date; kind: string }[]>`
      select r.department_id::text, r.payee_id::text, r.note, b.name as by_name, r.at, d.kind
        from chat.payroll_return r join chat.department d on d.id = r.department_id left join chat.staff b on b.id = r.by_staff_id
       where r.organization_id = ${orgId}::uuid and r.month = ${first}::date and r.resolved_at is null order by r.at desc`;
    if (subs.length === 0 && returns.length === 0) return () => none;
    const staffIds = payees.flatMap((p) => (p.staffId ? [p.staffId] : []));
    const members = staffIds.length === 0 ? [] : await this.prisma.$queryRaw<{ staff_id: string; department_id: string }[]>`
      select staff_id::text, department_id::text from chat.department_member where staff_id = any(${staffIds}::uuid[])`;
    const deptKindsOf = (p: PayeeCtx) => (p.kind === 'teacher' ? 'teachers' : DEPT_KIND[p.dept]);
    return (p) => {
      if (p.isManager) return none;
      const kind = deptKindsOf(p);
      const mine = (x: { department_id: string; kind: string }) => x.kind === kind && (p.kind === 'teacher' || members.some((m) => m.staff_id === p.staffId && m.department_id === x.department_id));
      const sub = subs.find(mine);
      const own = returns.find((r) => r.payee_id !== null && r.payee_id === p.rowId && mine(r));
      const dep = returns.find((r) => r.payee_id === null && mine(r));
      const note = own ?? dep ?? null;
      const found = sub ?? own ?? dep ?? null;
      return {
        submitted: sub !== undefined && own === undefined,
        rate: sub?.rate ? { egpPerUsd: Number(sub.rate), date: sub.rate_date, source: sub.rate_source, frozen: true } : null,
        returnNote: note ? { note: note.note, byName: note.by_name, at: note.at, scope: note.payee_id === null ? 'department' : 'person' } : null,
        personalReturn: own !== undefined,
        departmentId: found ? found.department_id : null,
      };
    };
  }

  async submittedFor(orgId: string, first: string, payees: PayeeCtx[]): Promise<(p: PayeeCtx) => boolean> {
    const st = await this.standingFor(orgId, first, payees);
    return (p) => st(p).submitted;
  }

  /** A manager does not change a person of a department already submitted to the owner; the owner can. */
  async assertOpenForInput(w: Who, p: PayeeCtx, first: string) {
    if (isOwner(w.viewer)) return;
    const submitted = (await this.submittedFor(w.orgId, first, [p]))(p);
    if (!inputsOpen(w.viewer, submitted)) throw closed('this department was submitted to the owner: withdraw it first');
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
      await this.assertOpenForInput(w, p, parseMonth(this.thisMonth()));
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
    const [cur] = await this.prisma.$queryRaw<{ role: string; is_manager: boolean; row_id: string | null; dept: PayDept | null; currency: string | null; base_minor: bigint | null }[]>`
      select s.role, exists (select 1 from chat.department d where d.manager_id = s.id) as is_manager, p.id::text as row_id, p.dept, p.currency, p.base_minor
        from chat.staff s left join chat.payroll_payee p on p.staff_id = s.id
       where s.id = ${id}::uuid and s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null`;
    if (!cur) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such person', 404);
    if (cur.dept !== null && cur.dept !== dept) throw closed('that person is set up in another department');
    // Who may be set up here: the people the department's PD-75 tab lists for this viewer (members; managers, and anyone for marketing, by the owner).
    // PD-86: a manager sets up only the people of a department they manage, set up already or not.
    if ((cur.row_id === null || !isOwner(w.viewer)) && !(await this.tabs.people(w, dept)).some((x) => x.id === id)) throw forbidden('that person is not in this department');
    if (!canInputFor(w.viewer, dept, { staffId: id, role: cur.role, isManager: cur.is_manager })) throw forbidden('a manager\'s own pay, and anyone outside your department, is set up by the owner only');
    // PD-87: a base edit takes effect from the month being edited (this month unless the screen says another) and stays for the months after;
    // earlier months keep what they had, and the change is recorded with who made it. A locked month, an approved slip or a submitted department refuse it.
    const effective = parseMonth(body.month ?? this.thisMonth());
    await this.assertOpenForInput(w, { kind: 'staff', id, name: '', dept, staffId: id, role: cur.role, isManager: cur.is_manager, rowId: cur.row_id, timeKind: null, currency: null, baseMinor: null }, effective);
    const currency = parseCurrency(body.currency ?? cur.currency ?? 'EGP');
    const baseMinor = body.base !== undefined ? parseMinor(body.base, 'base') : cur.base_minor;
    if (baseMinor === null) throw invalid('base (the monthly salary) is required');
    const changed = cur.row_id !== null && cur.base_minor !== null && (BigInt(cur.base_minor) !== BigInt(baseMinor) || cur.currency !== currency);
    if (changed) {
      if (await this.isLocked(w.orgId, effective)) throw closed('that month is locked: it cannot change');
      const [approved] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.payroll_slip where payee_id = ${cur.row_id}::uuid and month = ${effective}::date`;
      if (approved) throw closed('this month\'s payslip is approved: un-approve it first');
    }
    await this.prisma.$transaction(async (tx) => {
      const [row] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.payroll_payee (staff_id, dept, time_kind, currency, base_minor, updated_by)
        values (${id}::uuid, ${dept}, ${timeKind}, ${currency}, ${baseMinor}, ${w.staffId}::uuid)
        on conflict (staff_id) do update set time_kind = excluded.time_kind, currency = excluded.currency, base_minor = excluded.base_minor, updated_by = excluded.updated_by, updated_at = now()
        returning id::text`;
      if (changed) {
        await tx.$executeRaw`
          insert into chat.payroll_base_change (payee_id, effective_month, base_minor, currency, prior_base_minor, prior_currency, by_staff_id)
          values (${row.id}::uuid, ${effective}::date, ${baseMinor}, ${currency}, ${cur.base_minor}, ${cur.currency}, ${w.staffId}::uuid)`;
        // The file's own figure is the one in force now: the change with the latest effective month (a change of an earlier month does not replace a later one).
        await tx.$executeRaw`
          update chat.payroll_payee p set base_minor = c.base_minor, currency = c.currency
            from (select base_minor, currency from chat.payroll_base_change where payee_id = ${row.id}::uuid order by effective_month desc, at desc limit 1) c
           where p.id = ${row.id}::uuid`;
        await this.logEvent(tx, w, {
          payeeRowId: row.id, first: effective, action: 'base_changed',
          detail: { fromMinor: Number(cur.base_minor), fromCurrency: cur.currency, toMinor: Number(baseMinor), toCurrency: currency },
        });
      }
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.payee_set', entity: 'payroll_payee', entityId: row.id, after: { kind, dept }, reason: 'payroll settings of a staff member' });
    });
    return { ok: true };
  }

  // ------------------------------------------------------------------ the payees of a department

  async list(actorId: string, rawDept: unknown, monthQuery: string | undefined) {
    const { w, dept } = await this.onDept(actorId, rawDept);
    const month = monthQuery || this.thisMonth();
    const first = parseMonth(month);
    const payees = await this.deptPayees(w, dept, first);
    const views = await this.viewsFor(w, first, payees);
    if (!isOwner(w.viewer)) {
      for (const p of payees.filter((x) => x.staffId !== null)) {
        await this.prisma.$executeRaw`
          insert into chat.fin_view_log (organization_id, viewer_id, subject_staff_id, subject_kind, via)
          values (${w.orgId}::uuid, ${w.staffId}::uuid, ${p.staffId}::uuid, 'pay', ${`payroll_engine:${dept}`})`;
      }
    }
    const configured = new Set(payees.map((p) => p.id));
    const candidates = dept === 'teaching' ? [] : (await this.tabs.people(w, dept)).filter((x) => !configured.has(x.id) && canInputFor(w.viewer, dept, { staffId: x.id, role: x.role, isManager: x.is_manager }));
    const usd = views.filter((v) => v.status === 'approved' || v.status === 'paid').reduce((n, v) => n + (v.usd?.netUsdMinor ?? 0), 0);
    const locked = await this.isLocked(w.orgId, first);
    return {
      month, dept, locked,
      slips: views,
      candidates: candidates.map((c) => ({ id: c.id, name: c.name })),
      departments: await this.submissionsOf(w, dept, first, payees, locked),
      totals: {
        approvedUsdMinor: usd,
        draftCount: views.filter((v) => v.status === 'draft').length,
        submittedCount: views.filter((v) => v.status === 'submitted').length,
        approvedCount: views.filter((v) => v.status === 'approved').length,
        paidCount: views.filter((v) => v.status === 'paid').length,
        sentCount: views.filter((v) => v.sentAt !== null).length,
      },
    };
  }

  /**
   * PD-86: the departments behind this payroll department and where each one stands for the month: `open` (the manager is entering),
   * `submitted` (with the owner), `approved`. A manager sees only the departments they manage (a Teachers member the Teachers
   * departments, read-only); the owner every department of the kind.
   */
  async submissionsOf(w: Who, dept: PayDept, first: string, payees: PayeeCtx[], locked: boolean): Promise<SubmissionView[]> {
    const kind = DEPT_KIND[dept];
    if (kind === null) return [];
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; manager_id: string | null; sub_status: SubmissionStatus | null; submitted_at: Date | null; by_name: string | null; rate: string | null }[]>`
      select d.id::text as id, d.display_name as name, d.manager_id::text, s.status as sub_status, s.submitted_at, b.name as by_name, s.rate_egp_per_usd::text as rate
        from chat.department d
        left join chat.payroll_submission s on s.department_id = d.id and s.month = ${first}::date
        left join chat.staff b on b.id = s.submitted_by
       where d.organization_id = ${w.orgId}::uuid and d.kind = ${kind} order by d.display_name`;
    const mine = new Set(w.managed.map((d) => d.id));
    const visible = rows.filter((d) => isOwner(w.viewer) || mine.has(d.id) || (kind === 'teachers' && w.viewer.memberKinds?.has('teachers') === true));
    const staffIds = payees.flatMap((p) => (p.staffId ? [p.staffId] : []));
    const members = staffIds.length === 0 ? [] : await this.prisma.$queryRaw<{ staff_id: string; department_id: string }[]>`
      select staff_id::text, department_id::text from chat.department_member where staff_id = any(${staffIds}::uuid[])`;
    const managed = w.managed.map((d) => d.id);
    const notes = await this.prisma.$queryRaw<{ department_id: string; note: string; by_name: string | null; at: Date }[]>`
      select r.department_id::text, r.note, b.name as by_name, r.at from chat.payroll_return r left join chat.staff b on b.id = r.by_staff_id
       where r.organization_id = ${w.orgId}::uuid and r.month = ${first}::date and r.payee_id is null and r.resolved_at is null order by r.at desc`;
    return visible.map((d) => {
      const people = kind === 'teachers' ? payees.length : members.filter((m) => m.department_id === d.id).length;
      const status: 'open' | SubmissionStatus = d.sub_status ?? 'open';
      return {
        id: d.id, name: d.name, status, submittedAt: d.submitted_at, submittedByName: d.by_name, people,
        canSubmit: !locked && status === 'open' && people > 0 && canSubmitDepartment(w.viewer, managed, d.id),
        canWithdraw: !locked && status === 'submitted' && (isOwner(w.viewer) || mine.has(d.id)),
        canManageItems: dept !== 'teaching' && (isOwner(w.viewer) || mine.has(d.id)),
        returnNote: (() => { const n = notes.find((x) => x.department_id === d.id); return n ? { note: n.note, byName: n.by_name, at: n.at, scope: 'department' as const } : null; })(),
        rateEgpPerUsd: d.rate === null ? null : Number(d.rate),
      };
    });
  }

  /**
   * The people paid in a department: teaching is every active teacher; a staff department is whoever was set up in it. PD-86: a manager
   * gets only the people of the department(s) they manage, never a manager (their own pay included).
   */
  async deptPayees(w: Who, dept: PayDept, first?: string): Promise<PayeeCtx[]> {
    const live = await this.livePayees(w, dept);
    if (!first || !isOwner(w.viewer)) return live;
    // PD-73: a person deleted completely stays on the month their slips are in, so those slips are still seen and paid.
    const former = await this.prisma.$queryRaw<{ id: string; name: string; time_kind: TimeKind | null }[]>`
      select p.id::text as id, p.person_name as name, p.time_kind from chat.payroll_payee p
       where p.organization_id = ${w.orgId}::uuid and p.dept = ${dept} and p.purged_at is not null
         and exists (select 1 from chat.payroll_slip s where s.payee_id = p.id and s.month = ${first}::date)
       order by p.person_name`;
    return [...live, ...former.map((f) => ({ kind: 'former' as const, id: f.id, name: f.name, dept, staffId: null, role: null, isManager: false, rowId: f.id, timeKind: f.time_kind, currency: null, baseMinor: null }))];
  }

  private async livePayees(w: Who, dept: PayDept): Promise<PayeeCtx[]> {
    if (dept === 'teaching') {
      const rows = await this.prisma.$queryRaw<{ id: string; name: string; row_id: string | null; time_kind: TimeKind | null }[]>`
        select t.id::text as id, t.name, p.id::text as row_id, p.time_kind
          from chat.teacher t left join chat.payroll_payee p on p.teacher_id = t.id
         where t.organization_id = ${w.orgId}::uuid and t.is_active and t.left_at is null order by t.name`;
      return rows.map((t) => ({ kind: 'teacher' as const, id: t.id, name: t.name, dept, staffId: null, role: null, isManager: false, rowId: t.row_id, timeKind: t.time_kind, currency: null, baseMinor: null }));
    }
    const kind = DEPT_KIND[dept];
    const mine = w.managed.filter((d) => d.kind === kind).map((d) => d.id);
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; role: string; is_manager: boolean; row_id: string; time_kind: TimeKind | null; currency: string; base_minor: bigint }[]>`
      select s.id::text as id, s.name, s.role, (s.role in ('manager', 'super_admin') or exists (select 1 from chat.department x where x.manager_id = s.id)) as is_manager,
             p.id::text as row_id, p.time_kind, p.currency, p.base_minor
        from chat.payroll_payee p join chat.staff s on s.id = p.staff_id
       where p.organization_id = ${w.orgId}::uuid and p.dept = ${dept} and s.is_active and s.left_at is null
         and (${isOwner(w.viewer)}::boolean or (s.id <> ${w.staffId}::uuid and exists (select 1 from chat.department_member m where m.staff_id = s.id and m.department_id = any(${mine}::uuid[]))))
       order by s.name`;
    return rows
      .filter((s) => isOwner(w.viewer) || canInputFor(w.viewer, dept, { staffId: s.id, role: s.role, isManager: s.is_manager }))
      .map((s) => ({ kind: 'staff' as const, id: s.id, name: s.name, dept, staffId: s.id, role: s.role, isManager: s.is_manager, rowId: s.row_id, timeKind: s.time_kind, currency: s.currency, baseMinor: toNum(s.base_minor) }));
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
    const payee = await this.payeeOf(w, parsePayeeKind(rawKind), id, undefined, { former: true });
    const month = monthQuery || this.thisMonth();
    const [view] = await this.viewsFor(w, parseMonth(month), [payee], { detail: true });
    return { month, locked: await this.isLocked(w.orgId, parseMonth(month)), slip: view };
  }

  // ------------------------------------------------------------------ the computation

  /** The rate to read for a currency on the day the month's slips are read: today, or the month's last day once it is over. */
  private async unitsPerUsd(orgId: string, currency: string, first: string): Promise<number | null> {
    const day = rateDayFor(first, localDay(new Date(), ACADEMY_ZONE));
    const [r] = await this.prisma.$queryRaw<{ units_per_usd: string }[]>`select units_per_usd::text from chat.fin_rate_on(${orgId}::uuid, ${currency}, ${day}::date)`;
    return r ? Number(r.units_per_usd) : null;
  }

  /** PD-87: today's EGP per USD for a month's books (today, or the month's last day once it is over), with its date and where it came from. */
  async egpRateInfo(orgId: string, first: string): Promise<{ egpPerUsd: number; date: string; source: string } | null> {
    const day = rateDayFor(first, localDay(new Date(), ACADEMY_ZONE));
    const [r] = await this.prisma.$queryRaw<{ units_per_usd: string; rate_date: string; source: string }[]>`
      select units_per_usd::text, to_char(rate_date, 'YYYY-MM-DD') as rate_date, source from chat.fin_rate_on(${orgId}::uuid, 'EGP', ${day}::date)`;
    return r ? { egpPerUsd: Number(r.units_per_usd), date: r.rate_date, source: r.source } : null;
  }

  /** Units of each currency per USD for the month; `egp` overrides the EGP rate (the one frozen with a submission). */
  private async perUsdFor(orgId: string, first: string, live: number | null): Promise<(egp: number | null) => PerUsd> {
    const [aed, sar] = await Promise.all([this.unitsPerUsd(orgId, 'AED', first), this.unitsPerUsd(orgId, 'SAR', first)]);
    return (egp) => ({ USD: 1, AED: aed, SAR: sar, EGP: egp ?? live });
  }

  /** Today's units per USD for EGP, USD and AED: the one source the departments' items use (the owner's override of today wins). Null where unknown. */
  async fxToday(orgId: string): Promise<PerUsd> {
    const first = parseMonth(this.thisMonth());
    const live = (await this.egpRateInfo(orgId, first))?.egpPerUsd ?? null;
    const all = (await this.perUsdFor(orgId, first, live))(null);
    return { USD: 1, EGP: all.EGP ?? null, AED: all.AED ?? null };
  }

  async conversionFor(orgId: string, currency: string, first: string): Promise<Conversion> {
    const [slipPerUsd, egpPerUsd] = await Promise.all([this.unitsPerUsd(orgId, currency, first), currency === 'EGP' ? null : this.unitsPerUsd(orgId, 'EGP', first)]);
    return { slipPerUsd, egpPerUsd: currency === 'EGP' ? slipPerUsd : egpPerUsd };
  }

  /** Every payee's slip for the month: the frozen snapshot where one is approved, else computed now. */
  async viewsFor(w: Who, first: string, payees: PayeeCtx[], opts: { detail?: boolean } = {}): Promise<SlipView[]> {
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
    const standing = await this.standingFor(w.orgId, first, payees);
    const drafts = await this.compute(w, first, draftPayees, kpi, (p) => standing(p).rate?.egpPerUsd ?? null);
    const submitted = (p: PayeeCtx) => standing(p).submitted;
    // PD-87: who changed what, on the one slip being opened (never in the lists).
    const events = !opts.detail || rowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ payee_id: string | null; department_id: string | null; at: Date; by_name: string | null; action: string; detail: Record<string, unknown> }[]>`
      select e.payee_id::text, e.department_id::text, e.at, s.name as by_name, e.action, e.detail
        from chat.payroll_event e left join chat.staff s on s.id = e.by_staff_id
       where e.organization_id = ${w.orgId}::uuid and e.month = ${first}::date
         and (e.payee_id = any(${rowIds}::uuid[]) or (e.payee_id is null and e.department_id = any(${payees.flatMap((p) => { const d = standing(p).departmentId; return d ? [d] : []; })}::uuid[])))
       order by e.at, e.id`;
    const stats = teacherIds.length === 0 ? new Map<string, TeacherMonthStats>() : await this.teacherStats(first, teacherIds);
    const liveRate = draftPayees.some((p) => p.kind === 'staff') ? await this.egpRateInfo(w.orgId, first) : null;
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
        canInput: !locked && !s && canInputFor(w.viewer, p.dept, p) && inputsOpen(w.viewer, submitted(p)),
        stats: null as TeacherMonthStats | null,
        returnNote: s ? null : standing(p).returnNote,
        canReturn: !locked && !s && isOwner(w.viewer) && standing(p).submitted && !p.isManager,
        activity: events.filter((e) => (e.payee_id !== null && e.payee_id === p.rowId) || (e.payee_id === null && e.department_id !== null && e.department_id === standing(p).departmentId))
          .map((e) => ({ at: e.at, byName: e.by_name, action: e.action, detail: e.detail })),
      };
      if (s) {
        return {
          ...base, status: s.status, currency: s.currency, lines: s.lines, stats: this.withDiscipline(stats.get(p.id), s.lines),
          earningsMinor: s.lines.filter((l) => l.sign === 1).reduce((n, l) => n + l.amountMinor, 0),
          deductionsMinor: s.lines.filter((l) => l.sign === -1).reduce((n, l) => n + l.amountMinor, 0),
          netMinor: toNum(s.net_minor), blockers: [], warnings: [],
          usd: { rateUnitsPerUsd: Number(s.rate_units_per_usd), netUsdMinor: toNum(s.net_usd_minor) },
          approvedAt: s.approved_at, paidAt: s.paid_at, items: [], rate: s.currency === 'EGP' ? { egpPerUsd: Number(s.rate_units_per_usd), date: null, source: null, frozen: true } : null,
          canApprove: false, canUnapprove: !locked && s.status === 'approved' && isOwner(w.viewer) && p.kind !== 'former', canMarkPaid: !locked && s.status === 'approved' && isOwner(w.viewer),
        };
      }
      const d = drafts.get(p.id)!;
      return {
        ...base, status: slipStatus(null, submitted(p)), stats: this.withDiscipline(stats.get(p.id), d.slip.lines), currency: d.currency, lines: d.slip.lines, earningsMinor: d.slip.earningsMinor, deductionsMinor: d.slip.deductionsMinor,
        netMinor: d.slip.netMinor, blockers: d.slip.blockers, warnings: d.slip.warnings, usd: null, approvedAt: null, paidAt: null,
        items: opts.detail ? d.items : [],
        rate: p.kind === 'staff' && d.egpPerUsd !== null ? (standing(p).rate ?? { egpPerUsd: d.egpPerUsd, date: liveRate?.date ?? null, source: liveRate?.source ?? null, frozen: false }) : null,
        canApprove: !locked && canApprove(w.viewer, p.staffId) && d.slip.blockers.length === 0,
        canUnapprove: false, canMarkPaid: false,
      };
    });
  }

  /**
   * PD-86: the lesson stats a Teachers Supervision member reads next to a teacher's pay -- from the same rules as the pay (a lesson counts when
   * chat.lesson_counts says so; a report is a live lesson_report) and the lateness page's records (chat.teacher_violation). Aggregated here
   * for the payroll tab only: nothing of the Teacher File's finance or stats routes is widened.
   */
  async teacherStats(first: string, teacherIds: string[]): Promise<Map<string, TeacherMonthStats>> {
    const lessons = await this.prisma.$queryRaw<{ teacher_id: string; lessons: number; minutes: number; group_lessons: number; group_minutes: number; subscribed: number; not_subscribed: number }[]>`
      select l.teacher_id::text,
             count(*) filter (where l.kind <> 'trial' and l.group_id is null and chat.lesson_counts(l)
                                and exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null))::int as lessons,
             coalesce(sum(round(extract(epoch from (l.ends_at - l.starts_at)) / 60)) filter (where l.kind <> 'trial' and l.group_id is null and chat.lesson_counts(l)
                                and exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null)), 0)::int as minutes,
             count(*) filter (where l.group_id is not null and chat.lesson_counts(l)
                                and exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null))::int as group_lessons,
             coalesce(sum(round(extract(epoch from (l.ends_at - l.starts_at)) / 60)) filter (where l.group_id is not null and chat.lesson_counts(l)
                                and exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null)), 0)::int as group_minutes,
             count(*) filter (where l.kind = 'trial' and o.result = 'subscribed')::int as subscribed,
             count(*) filter (where l.kind = 'trial' and o.result = 'not_subscribed')::int as not_subscribed
        from chat.lesson l left join chat.trial_outcome o on o.lesson_id = l.id
       where l.teacher_id = any(${teacherIds}::uuid[]) and chat.academy_month(l.starts_at) = ${first}::date
       group by l.teacher_id`;
    const violations = await this.prisma.$queryRaw<{ teacher_id: string; kind: string; n: number }[]>`
      select teacher_id::text, kind, count(*)::int as n from chat.teacher_violation
       where teacher_id = any(${teacherIds}::uuid[]) and month = ${first}::date group by teacher_id, kind`;
    const unpriced = teacherIds.length === 0 ? [] : await this.pay.unpriced(teacherIds, first);
    const out = new Map<string, TeacherMonthStats>();
    for (const id of teacherIds) {
      const l = lessons.find((x) => x.teacher_id === id);
      const n = (kind: string) => violations.find((v) => v.teacher_id === id && v.kind === kind)?.n ?? 0;
      out.set(id, {
        lessonsWithReport: l?.lessons ?? 0, minutesWithReport: l?.minutes ?? 0, groupLessonsWithReport: l?.group_lessons ?? 0, groupMinutesWithReport: l?.group_minutes ?? 0, trialsSubscribed: l?.subscribed ?? 0, trialsNotSubscribed: l?.not_subscribed ?? 0,
        absences: n('teacher_no_show') + n('absence'), lateness: n('late'), apologies: n('teacher_apology'), disciplineDeductions: 0, disciplineDeductionMinor: 0,
        disciplineUnpriced: unpriced.find((u) => u.teacher_id === id)?.n ?? 0,
      });
    }
    return out;
  }

  /** The deductions that came from the lateness / discipline page are lines of the slip; their count and amount sit beside the other stats. */
  private withDiscipline(stats: TeacherMonthStats | undefined, lines: SlipLine[]): TeacherMonthStats | null {
    if (!stats) return null;
    const mine = lines.filter((l) => l.key === 'deduction' && l.detail.source === 'discipline');
    return { ...stats, disciplineDeductions: mine.length, disciplineDeductionMinor: mine.reduce((n, l) => n + l.amountMinor, 0) };
  }

  /** The draft slips of these payees for the month: a handful of queries for all of them, never one per payee. */
  private async compute(
    w: Who, first: string, payees: PayeeCtx[], kpi: { payee_id: string; kpi_hit: boolean }[], frozenEgp: (p: PayeeCtx) => number | null = () => null,
  ): Promise<Map<string, { currency: string; slip: Slip; events: AwardEvent[]; items: SlipItem[]; egpPerUsd: number | null }>> {
    const out = new Map<string, { currency: string; slip: Slip; events: AwardEvent[]; items: SlipItem[]; egpPerUsd: number | null }>();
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
    const lines = rowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ id: string; payee_id: string; kind: ItemKind; amount_minor: bigint; reason: string; name: string | null; currency: string | null }[]>`
      select id::text, payee_id::text, kind, amount_minor, reason, name, currency from chat.payroll_line where payee_id = any(${rowIds}::uuid[]) and month = ${first}::date order by created_at, id`;
    // PD-87: the departments' items, this month's counts, and the base-salary changes of the staff payees.
    const staffPayees = payees.filter((p) => p.kind === 'staff');
    const staffIds = staffPayees.map((p) => p.staffId!);
    const itemRows = staffIds.length === 0 ? [] : await this.prisma.$queryRaw<{ staff_id: string; id: string; name: string; kind: ItemKind; amount_minor: bigint; currency: string; dkind: string }[]>`
      select m.staff_id::text, i.id::text, i.name, i.kind, i.amount_minor, i.currency, d.kind as dkind
        from chat.payroll_item i join chat.department d on d.id = i.department_id join chat.department_member m on m.department_id = i.department_id
       where m.staff_id = any(${staffIds}::uuid[]) and i.removed_at is null and d.organization_id = ${w.orgId}::uuid order by i.created_at, i.seed_key, i.id`;
    const staffRowIds = staffPayees.flatMap((p) => (p.rowId ? [p.rowId] : []));
    const counts = staffRowIds.length === 0 ? [] : await this.prisma.$queryRaw<{ payee_id: string; item_id: string; count: number }[]>`
      select payee_id::text, item_id::text, count from chat.payroll_item_count where payee_id = any(${staffRowIds}::uuid[]) and month = ${first}::date`;
    const changes = staffRowIds.length === 0 ? [] : await this.prisma.$queryRaw<(BaseChange & { payee_id: string })[]>`
      select payee_id::text, to_char(effective_month, 'YYYY-MM-DD') as "effectiveMonth", base_minor::float8 as "baseMinor", currency,
             prior_base_minor::float8 as "priorBaseMinor", prior_currency as "priorCurrency", at::text as at
        from chat.payroll_base_change where payee_id = any(${staffRowIds}::uuid[])`;
    const liveEgp = staffPayees.length === 0 ? null : await this.egpRateInfo(w.orgId, first);
    const perUsdOf = staffPayees.length === 0 ? null : await this.perUsdFor(w.orgId, first, liveEgp?.egpPerUsd ?? null);
    const advances = rowIds.length === 0 ? [] : await this.advanceStates(rowIds);
    const awardStaff = payees.filter((p) => p.staffId !== null && (p.dept === 'sales' || p.dept === 'operations')).map((p) => p.staffId!);
    const awardEvents = awardStaff.length === 0 || !automaticAwardsOn() ? [] : await this.awardEvents(first, awardStaff);

    // The hourly teachers' lessons: counted by chat.lesson_counts (the one rule) or a held trial whose student subscribed; paid only with a report.
    const hourlyIds = teachers.filter((t) => terms.find((x) => x.teacher_id === t.id)?.salary_type === 'hourly').map((t) => t.id);
    const lessonRows = hourlyIds.length === 0 ? [] : await this.prisma.$queryRaw<{ teacher_id: string; minutes: number; kind: string; name_requested: boolean; has_report: boolean; category: string | null; course_id: string | null; learner_id: string | null; is_arab: boolean | null; group_id: string | null; group_rate: string | null; group_currency: string | null }[]>`
      select l.teacher_id::text, round(extract(epoch from (l.ends_at - l.starts_at)) / 60)::int as minutes, l.kind,
             -- PD-93 amendment: the lesson's OWN subject (an added subject is its own course), else the student's main course.
             c.category as category, c.id::text as course_id, l.learner_id::text as learner_id,
             (select m.is_arab from chat.learner_arab_mark m where m.learner_id = l.learner_id) as is_arab,
             exists (select 1 from chat.payroll_name_request n where n.learner_id = l.learner_id and n.teacher_id = l.teacher_id) as name_requested,
             -- A trial has no written report by design (the Sales outcome closes it); a subscribed one is paid like any lesson.
             (l.kind = 'trial' or exists (select 1 from chat.lesson_report r where r.lesson_id = l.id and r.deleted_at is null)) as has_report,
             -- PD-94: a group lesson, or a trial for a whole group, is paid on its own line at the group's rate in force on the lesson's day.
             coalesce(l.group_id, tp.lesson_group_id)::text as group_id, gp.hourly_rate::text as group_rate, gp.currency as group_currency
        from chat.lesson l
        left join chat.learner_subject js on js.id = l.subject_id
        left join chat.learner_enrollment en on en.learner_id = l.learner_id and l.subject_id is null
        left join chat.course c on c.id = coalesce(js.course_id, en.course_id)
        left join chat.trial_prospect tp on tp.id = l.prospect_id
        left join lateral (select p.hourly_rate, p.currency from chat.lesson_group_pay p
                            where p.group_id = coalesce(l.group_id, tp.lesson_group_id)
                              and (p.teacher_id is null or p.teacher_id = l.teacher_id)
                              and p.effective_from <= (l.starts_at at time zone ${ACADEMY_ZONE})::date
                            order by (p.teacher_id is not null) desc, p.effective_from desc, p.created_at desc limit 1) gp on true
       where l.teacher_id = any(${hourlyIds}::uuid[]) and chat.academy_month(l.starts_at) = ${first}::date
         and (chat.lesson_counts(l)
              or (l.kind = 'trial' and l.outcome = 'held'
                  and exists (select 1 from chat.trial_outcome t where t.lesson_id = l.id and t.result = 'subscribed')))`;
    // The group rates are in the group's own currency: read each one's conversion once.
    const groupConv = new Map<string, Conversion>();
    for (const c of new Set(lessonRows.flatMap((r) => (r.group_id && r.group_currency ? [r.group_currency] : [])))) groupConv.set(c, await this.conversionFor(w.orgId, c, first));

    // PD-93: from the first tier month, an hourly teacher whose profile says Arabs or both is paid by their number of students.
    const tierSettings: TierSettings | null = hourlyIds.length > 0 && tiersApplyTo(first, await this.tiers.settings()) ? await this.tiers.settings() : null;
    const teacherScopes = tierSettings ? await this.tiers.scopes(hourlyIds) : new Map<string, TeacherScope | null>();
    const tierScopes = new Map([...teacherScopes].filter(([, sc]) => scopeUsesTier(sc)));
    const tierCounts: Map<string, StudentCount> = tierSettings && tierScopes.size > 0 ? await this.tiers.counts(tierScopes, first, tierSettings) : new Map();

    const conv = new Map<string, Conversion>();
    for (const p of payees) {
      const t = p.kind === 'teacher' ? terms.find((x) => x.teacher_id === p.id) : undefined;
      // PD-87: every staff salary is paid in EGP (the file's base and every item are converted); a teacher keeps the currency of the pay terms.
      const currency = p.kind === 'teacher' ? (t?.currency ?? 'EGP') : 'EGP';
      const perUsd: PerUsd | null = perUsdOf ? perUsdOf(frozenEgp(p)) : null;
      if (p.kind === 'teacher' && !conv.has(currency)) conv.set(currency, await this.conversionFor(w.orgId, currency, first));
      const staffConv: Conversion | null = perUsd ? { slipPerUsd: perUsd.EGP ?? null, egpPerUsd: perUsd.EGP ?? null } : null;
      const extraBlockers: ('no_rate')[] = [];
      let base: Base;
      if (p.kind === 'teacher') {
        base = t ? (t.salary_type === 'shift' ? { type: 'fixed', monthlyMinor: toNum(t.monthly) } : { type: 'hourly', hourlyMinor: toNum(t.hourly) }) : null;
      } else if (p.baseMinor === null) {
        base = null;
      } else {
        const file = baseForMonth(first, { baseMinor: p.baseMinor, currency: p.currency ?? 'EGP' }, changes.filter((c) => c.payee_id === p.rowId));
        const egp = convertMinor(file.baseMinor, file.currency, 'EGP', perUsd ?? {});
        if (egp === null) { extraBlockers.push('no_rate'); base = { type: 'fixed', monthlyMinor: 0 }; }
        else base = { type: 'fixed', monthlyMinor: egp, ...(file.currency === 'EGP' ? {} : { original: { minor: file.baseMinor, currency: file.currency } }) };
      }
      const all = lessonRows.filter((r) => r.teacher_id === p.id);
      // PD-94: group lessons never reach `lessons` (no name-request, no +10 KPI, no tier): they go in `groupLessons` at the group's rate.
      const mine = all.filter((r) => r.group_id === null);
      const groupMine = all.filter((r) => r.group_id !== null);
      const groupLessons: GroupPaidLesson[] = [];
      for (const r of groupMine.filter((x) => x.has_report)) {
        const rateMinor = groupRateInSlip(r.group_rate, r.group_currency, currency, conv.get(currency), r.group_currency ? groupConv.get(r.group_currency) : undefined);
        if (rateMinor === undefined) { extraBlockers.push('no_rate'); continue; }
        groupLessons.push({ minutes: r.minutes, rateMinor, trial: r.kind === 'trial', groupId: r.group_id! });
      }
      const myScope = tierScopes.get(p.id) ?? null;
      const myCount = tierCounts.get(p.id);
      // PD-94: only private lessons can be tier hours (`mine` holds no group lesson and no group trial).
      const paid: PaidLesson[] = mine.filter((r) => r.has_report).map((r) => ({
        minutes: r.minutes, nameRequested: r.name_requested, trial: r.kind === 'trial',
        tier: myCount !== undefined && r.kind !== 'trial' && isTierLesson(myScope, r.is_arab, r.category, r.course_id, new Set(myCount.optIns), r.learner_id !== null && myCount.addedLearners.includes(r.learner_id)),
      }));
      const manualOf = (kind: 'bonus' | 'deduction'): InputLine[] => p.kind === 'staff' ? [] : lines.filter((l) => l.payee_id === p.rowId && l.kind === kind)
        .map((l) => ({ id: l.id, amountMinor: toNum(l.amount_minor), reason: l.reason, source: 'manual' as const }));
      // PD-87: a staff member's items (count x amount) and the ad-hoc lines of this one person (their own currency; an old line is in the file's currency).
      const myItems = p.kind === 'staff'
        ? itemRows.filter((i) => i.staff_id === p.staffId && i.dkind === DEPT_KIND[p.dept]).filter((i, n, all) => all.findIndex((x) => x.id === i.id) === n)
        : [];
      const countOf = (itemId: string) => counts.find((c) => c.payee_id === p.rowId && c.item_id === itemId)?.count ?? 0;
      const itemInputs: ItemLineInput[] = p.kind === 'staff' ? [
        ...myItems.filter((i) => countOf(i.id) > 0).map((i) => ({ source: 'item' as const, name: i.name, kind: i.kind, count: countOf(i.id), unitMinor: toNum(i.amount_minor), currency: i.currency, refId: i.id })),
        ...lines.filter((l) => l.payee_id === p.rowId).map((l) => ({ source: 'adhoc' as const, name: l.name ?? l.reason, kind: l.kind, count: 1, unitMinor: toNum(l.amount_minor), currency: l.currency ?? p.currency ?? 'EGP', refId: l.id, reason: l.reason })),
      ] : [];
      const adj = adjustments.filter((a) => a.teacher_id === p.id);
      const fromFile = (kind: 'bonus' | 'deduction'): InputLine[] => adj.filter((a) => a.kind === kind).map((a) => ({
        id: a.id, amountMinor: toNum(a.amount), reason: a.reason, source: a.decision ? 'discipline' as const : 'file' as const,
        meta: { decision: a.decision, violationKind: a.violation_kind },
      }));
      const events = awardEvents.filter((e) => e.staffId === p.staffId && AWARD_DEPT[e.kind] === p.dept);
      const awards: AwardCounts = {};
      for (const e of events) awards[e.kind] = (awards[e.kind] ?? 0) + 1;
      const slip = buildSlip({
        month, currency, timeKind: p.timeKind, base, lessons: paid, groupLessons, lessonsWithoutReport: all.filter((r) => !r.has_report).length,
        ...(myCount && tierSettings ? { tier: { rateMinor: tierRateFor(myCount.count, tierSettings), students: myCount.count } } : {}),
        kpiHit: kpi.find((k) => k.payee_id === p.rowId)?.kpi_hit ?? false, rates, conversion: p.kind === 'staff' ? staffConv! : conv.get(currency)!,
        items: itemInputs, ...(perUsd ? { perUsd } : {}), extraBlockers,
        bonuses: [...fromFile('bonus'), ...manualOf('bonus')],
        deductions: [...fromFile('deduction'), ...manualOf('deduction')],
        advances: advances.filter((a) => a.payeeRowId === p.rowId),
        unpricedDeductions: unpriced.find((u) => u.teacher_id === p.id)?.n ?? 0,
        awards,
      });
      out.set(p.id, {
        currency, slip, events, egpPerUsd: perUsd?.EGP ?? null,
        items: myItems.map((i) => ({ id: i.id, name: i.name, kind: i.kind, unitMinor: toNum(i.amount_minor), currency: i.currency, count: countOf(i.id) })),
      });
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
    const rows = await this.prisma.$queryRaw<{ id: string; payee_id: string; amount_minor: bigint; installment_minor: bigint; start_month: string; note: string | null; taken: bigint; currency: string }[]>`
      select a.id::text, a.payee_id::text, a.amount_minor, a.installment_minor, to_char(a.start_month, 'YYYY-MM-DD') as start_month, a.note, a.currency,
             coalesce((select sum(d.amount_minor) from chat.payroll_advance_deduction d where d.advance_id = a.id), 0)::bigint as taken
        from chat.payroll_advance a where a.payee_id = any(${rowIds}::uuid[]) order by a.start_month, a.created_at`;
    return rows.map((a) => ({
      id: a.id, payeeRowId: a.payee_id, amountMinor: toNum(a.amount_minor), installmentMinor: toNum(a.installment_minor), startMonth: a.start_month,
      remainingMinor: toNum(a.amount_minor) - toNum(a.taken), note: a.note, currency: a.currency,
    }));
  }

  // ------------------------------------------------------------------ inputs (the manager ticks and enters; nothing is calculated by hand)

  private async inputsFor(actorId: string, rawKind: unknown, id: string, rawMonth: unknown) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!canInputFor(w.viewer, p.dept, p)) throw forbidden('you do not enter inputs for this person');
    const first = parseMonth(rawMonth);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    await this.assertOpenForInput(w, p, first);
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

  /** PD-87: one row of "who changed what" (amounts included: only people who may open the slip read it). */
  async logEvent(tx: Prisma.TransactionClient, w: Who, e: { payeeRowId: string | null; departmentId?: string | null; first: string; action: string; detail?: Record<string, unknown> }) {
    await tx.$executeRaw`
      insert into chat.payroll_event (organization_id, payee_id, department_id, month, action, by_staff_id, detail)
      values (${w.orgId}::uuid, ${e.payeeRowId}::uuid, ${e.departmentId ?? null}::uuid, ${e.first}::date, ${e.action}, ${w.staffId}::uuid, ${JSON.stringify(e.detail ?? {})}::jsonb)`;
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
        await this.logEvent(tx, w, { payeeRowId: row, first, action: 'kpi_set', detail: { kpiHit: body.kpiHit } });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async addLine(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const { w, p, first } = await this.inputsFor(actorId, rawKind, id, body.month);
    const staff = p.kind === 'staff';
    // PD-87: a staff member's ad-hoc line has a name, a type (bonus / KPI / deduction) and its own currency; a teacher's keeps bonus / deduction in the slip's currency.
    const kind = staff ? parseItemKind(body.kind) : body.kind;
    if (kind !== 'bonus' && kind !== 'deduction' && !(staff && kind === 'kpi')) throw invalid('kind must be bonus or deduction');
    const amount = parseMinor(body.amount);
    const reasonText = body.reason === undefined || body.reason === null || body.reason === '' ? null : parseText(body.reason, 'reason', 200);
    const name = staff ? parseText(body.name ?? reasonText, 'name', 80) : null;
    const reason = reasonText ?? name ?? parseText(body.reason, 'reason', 200);
    const currency = staff ? (body.currency === undefined || body.currency === null || body.currency === '' ? 'EGP' : parseItemCurrency(body.currency)) : null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        const [l] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_line (payee_id, month, kind, amount_minor, reason, name, currency, created_by)
          values (${row}::uuid, ${first}::date, ${kind}, ${amount}, ${reason}, ${name}, ${currency}, ${w.staffId}::uuid) returning id::text`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.line_added', entity: 'payroll_line', entityId: l.id, after: { kind, month: body.month }, reason: `payslip ${kind}` });
        await this.logEvent(tx, w, { payeeRowId: row, first, action: 'line_added', detail: { name: name ?? reason, kind, amountMinor: Number(amount), currency: currency ?? p.currency ?? 'EGP', reason } });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  /**
   * PD-87: the counts of this month for a staff member: how many times each item of their department applies (0 removes the count).
   * Only items of THEIR department count; the manager never types an amount here.
   */
  async setCounts(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const { w, p, first } = await this.inputsFor(actorId, rawKind, id, body.month);
    if (p.kind !== 'staff') throw invalid('items are for staff payslips; a teacher\'s pay has its own rules');
    if (!Array.isArray(body.counts) || body.counts.length === 0 || body.counts.length > 200) throw invalid('counts must be a list of { itemId, count }');
    const wanted = new Map<string, number>();
    for (const c of body.counts as unknown[]) {
      const o = c && typeof c === 'object' ? (c as Record<string, unknown>) : {};
      const itemId = parseUuid(o.itemId, 'itemId');
      const n = o.count;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100000) throw invalid('count must be a whole number, 0 or more');
      wanted.set(itemId, n);
    }
    const mine = await this.prisma.$queryRaw<{ id: string; name: string }[]>`
      select i.id::text, i.name from chat.payroll_item i join chat.department d on d.id = i.department_id join chat.department_member m on m.department_id = i.department_id
       where m.staff_id = ${p.staffId}::uuid and i.removed_at is null and d.organization_id = ${w.orgId}::uuid and d.kind = ${DEPT_KIND[p.dept]}`;
    for (const itemId of wanted.keys()) if (!mine.some((i) => i.id === itemId)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such item', 404);
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        for (const [itemId, n] of wanted) {
          const [cur] = await tx.$queryRaw<{ count: number }[]>`select count from chat.payroll_item_count where payee_id = ${row}::uuid and month = ${first}::date and item_id = ${itemId}::uuid`;
          const before = cur?.count ?? 0;
          if (before === n) continue;
          if (n === 0) await tx.$executeRaw`delete from chat.payroll_item_count where payee_id = ${row}::uuid and month = ${first}::date and item_id = ${itemId}::uuid`;
          else {
            await tx.$executeRaw`
              insert into chat.payroll_item_count (payee_id, month, item_id, count, updated_by) values (${row}::uuid, ${first}::date, ${itemId}::uuid, ${n}, ${w.staffId}::uuid)
              on conflict (payee_id, month, item_id) do update set count = excluded.count, updated_by = excluded.updated_by, updated_at = now()`;
          }
          await this.logEvent(tx, w, { payeeRowId: row, first, action: 'count_set', detail: { item: mine.find((i) => i.id === itemId)!.name, from: before, to: n } });
          await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.count_set', entity: 'payroll_payee', entityId: row, after: { month: first.slice(0, 7), item: mine.find((i) => i.id === itemId)!.name }, reason: 'department item count' });
        }
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async removeLine(actorId: string, lineId: string) {
    const w = await this.gate(actorId);
    parseUuid(lineId, 'id');
    const [l] = await this.prisma.$queryRaw<{ payee_id: string; month: string; teacher_id: string | null; staff_id: string | null; dept: PayDept; name: string | null; reason: string; kind: string; amount_minor: bigint; currency: string | null }[]>`
      select l.payee_id::text, to_char(l.month, 'YYYY-MM-DD') as month, p.teacher_id::text, p.staff_id::text, p.dept, l.name, l.reason, l.kind, l.amount_minor, l.currency
        from chat.payroll_line l join chat.payroll_payee p on p.id = l.payee_id where l.id = ${lineId}::uuid and l.organization_id = ${w.orgId}::uuid`;
    if (!l) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such line', 404);
    const p = await this.payeeOf(w, l.teacher_id ? 'teacher' : 'staff', (l.teacher_id ?? l.staff_id)!);
    if (!canInputFor(w.viewer, p.dept, p)) throw forbidden('you do not enter inputs for this person');
    if (await this.isLocked(w.orgId, l.month)) throw closed('that month is locked: it cannot change');
    await this.assertOpenForInput(w, p, l.month);
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.lockedRow(tx, w, p);
        await tx.$executeRaw`delete from chat.payroll_line where id = ${lineId}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.line_removed', entity: 'payroll_line', entityId: lineId, after: { month: l.month.slice(0, 7) }, reason: 'payslip line removed before approval' });
        await this.logEvent(tx, w, { payeeRowId: l.payee_id, first: l.month, action: 'line_removed', detail: { name: l.name ?? l.reason, kind: l.kind, amountMinor: toNum(l.amount_minor), currency: l.currency ?? p.currency ?? 'EGP' } });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, l.month.slice(0, 7));
  }

  // ------------------------------------------------------------------ submit, withdraw, approve a department (PD-86)

  /** Anyone paid through a department who is still to be approved: its set-up staff (not its manager) and, for Teachers, every active teacher. */
  private async paidPeopleCount(orgId: string, dep: { id: string; kind: string }, first: string, unapprovedOnly: boolean): Promise<number> {
    const payDepts = PAY_DEPTS_OF(dep.kind);
    const [r] = await this.prisma.$queryRaw<{ n: number }[]>`
      select (
        (select count(*) from chat.payroll_payee p join chat.staff s on s.id = p.staff_id join chat.department_member m on m.staff_id = s.id and m.department_id = ${dep.id}::uuid
          where p.organization_id = ${orgId}::uuid and p.dept = any(${payDepts}::text[]) and s.is_active and s.left_at is null and s.role not in ('manager', 'super_admin')
            and not exists (select 1 from chat.department x where x.manager_id = s.id)
            and (not ${unapprovedOnly}::boolean or not exists (select 1 from chat.payroll_slip sl where sl.payee_id = p.id and sl.month = ${first}::date)))
        + case when ${dep.kind} = 'teachers' then
            (select count(*) from chat.teacher t where t.organization_id = ${orgId}::uuid and t.is_active and t.left_at is null
                and (not ${unapprovedOnly}::boolean or not exists (select 1 from chat.payroll_payee p join chat.payroll_slip sl on sl.payee_id = p.id where p.teacher_id = t.id and sl.month = ${first}::date)))
          else 0 end
      )::int as n`;
    return r?.n ?? 0;
  }

  /** The manager of a department hands its month to the owner. From then on the manager's inputs are locked (until it is withdrawn or approved). */
  async submit(actorId: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const first = parseMonth(body.month);
    if (isOwner(w.viewer)) throw forbidden('the owner approves a department; only its manager submits it');
    if (w.managed.length === 0) throw forbidden('only the manager of a department submits it');
    const id = body.departmentId === undefined || body.departmentId === null || body.departmentId === ''
      ? (w.managed.length === 1 ? w.managed[0]!.id : null)
      : parseUuid(body.departmentId, 'departmentId');
    if (id === null) throw invalid('departmentId is required: you manage more than one department');
    const dep = w.managed.find((d) => d.id === id);
    if (!dep || !canSubmitDepartment(w.viewer, w.managed.map((d) => d.id), id)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    if ((await this.paidPeopleCount(w.orgId, dep, first, false)) === 0) throw closed('nothing to submit: nobody is set up in this department yet');
    // PD-87: the rate of the day is frozen with the submission (every payslip of the department is read at it until the owner returns it).
    const rate = await this.egpRateInfo(w.orgId, first);
    const [row] = await this.prisma.$transaction(async (tx) => {
      const r = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.payroll_submission (organization_id, department_id, month, submitted_by, rate_egp_per_usd, rate_date, rate_source)
        values (${w.orgId}::uuid, ${dep.id}::uuid, ${first}::date, ${w.staffId}::uuid, ${rate?.egpPerUsd ?? null}, ${rate?.date ?? null}::date, ${rate?.source ?? null})
        on conflict (department_id, month) do nothing returning id::text`;
      if (r.length > 0) {
        await tx.$executeRaw`update chat.payroll_return set resolved_at = now() where department_id = ${dep.id}::uuid and month = ${first}::date and resolved_at is null`;
        await this.logEvent(tx, w, { payeeRowId: null, departmentId: dep.id, first, action: 'submitted', detail: { department: dep.name, rate: rate?.egpPerUsd ?? null } });
      } else {
        // Already submitted: the manager pressing it again is the answer to a person the owner returned (the department stays with the owner).
        const n = await tx.$executeRaw`update chat.payroll_return set resolved_at = now() where department_id = ${dep.id}::uuid and month = ${first}::date and resolved_at is null and payee_id is not null`;
        if (n > 0) {
          await this.logEvent(tx, w, { payeeRowId: null, departmentId: dep.id, first, action: 'resubmitted', detail: { department: dep.name, people: n } });
          return [{ id: 'resubmitted' }];
        }
      }
      if (r.length > 0) await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.department_submitted', entity: 'payroll_submission', entityId: r[0]!.id, after: { department: dep.name, month: body.month }, reason: 'department payroll submitted to the owner' });
      return r;
    });
    if (!row) throw closed('this department was already submitted for the month');
    // A fresh submission is its own notice; pressing it again after a person's return is "sent" again (once per minute at most).
    await this.noticePayroll('payroll_submitted', w.orgId, dep.id, row.id === 'resubmitted' ? `${dep.id}:${first}:re:${Math.floor(Date.now() / 60_000)}` : row.id);
    return { departmentId: dep.id, month: first.slice(0, 7), status: 'submitted' as const };
  }

  /** A slip of this department already approved by the owner? Then the manager can no longer take the submission back. */
  private async anySlipApproved(orgId: string, dep: { id: string; kind: string }, first: string): Promise<boolean> {
    const payDepts = PAY_DEPTS_OF(dep.kind);
    const [r] = await this.prisma.$queryRaw<{ one: number }[]>`
      select 1 as one from chat.payroll_slip s join chat.payroll_payee p on p.id = s.payee_id
       where p.organization_id = ${orgId}::uuid and s.month = ${first}::date
         and ((${dep.kind} = 'teachers' and p.teacher_id is not null)
              or (p.dept = any(${payDepts}::text[]) and exists (select 1 from chat.department_member m where m.staff_id = p.staff_id and m.department_id = ${dep.id}::uuid)))
       limit 1`;
    return r !== undefined;
  }

  /** The manager takes the submission back until the owner approves; the owner can send it back any time before. Inputs open again. */
  async withdraw(actorId: string, rawDepartmentId: string, monthQuery: string | undefined) {
    const w = await this.gate(actorId);
    const id = parseUuid(rawDepartmentId, 'departmentId');
    const first = parseMonth(monthQuery);
    const managesIt = w.managed.some((d) => d.id === id);
    if (!isOwner(w.viewer) && !managesIt) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    const [row] = await this.prisma.$queryRaw<{ id: string; status: SubmissionStatus; name: string; kind: string }[]>`
      select s.id::text, s.status, d.display_name as name, d.kind from chat.payroll_submission s join chat.department d on d.id = s.department_id
       where s.department_id = ${id}::uuid and s.month = ${first}::date and s.organization_id = ${w.orgId}::uuid`;
    if (!row) throw closed('this department was not submitted for that month');
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    const anyApproved = await this.anySlipApproved(w.orgId, { id, kind: row.kind }, first);
    if (!canWithdrawSubmission(w.viewer, managesIt, row.status, anyApproved)) throw closed('the owner already approved this payroll: it cannot be withdrawn');
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`delete from chat.payroll_submission where id = ${row.id}::uuid and status = 'submitted'`;
      await this.logEvent(tx, w, { payeeRowId: null, departmentId: id, first, action: 'withdrawn', detail: { department: row.name } });
      await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.department_withdrawn', entity: 'payroll_submission', entityId: row.id, after: { department: row.name, month: first.slice(0, 7) }, reason: 'department payroll taken back' });
    });
    return { departmentId: id, month: first.slice(0, 7), status: 'open' as const };
  }

  /**
   * PD-87: the owner returns a submitted department to its manager, with a note the manager reads until they submit again. The department
   * is open for the manager again (its frozen rate is released). Refused once any of its slips is approved (un-approve that one first).
   */
  async returnDepartment(actorId: string, rawDept: unknown, body: Record<string, unknown>) {
    const { w, dept } = await this.onDept(actorId, rawDept);
    if (!isOwner(w.viewer)) throw forbidden('only the owner returns a department to its manager');
    const kind = DEPT_KIND[dept];
    if (kind === null) throw invalid('marketing has no department');
    const first = parseMonth(body.month);
    const note = parseText(body.note, 'note', 300);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    const only = body.departmentId === undefined || body.departmentId === null || body.departmentId === '' ? null : parseUuid(body.departmentId, 'departmentId');
    const subs = await this.prisma.$queryRaw<{ id: string; department_id: string; name: string; status: SubmissionStatus }[]>`
      select s.id::text, s.department_id::text, d.display_name as name, s.status from chat.payroll_submission s join chat.department d on d.id = s.department_id
       where s.organization_id = ${w.orgId}::uuid and s.month = ${first}::date and d.kind = ${kind} and (${only}::uuid is null or s.department_id = ${only}::uuid)`;
    if (subs.length === 0) throw closed('this department was not submitted for that month');
    for (const sub of subs) {
      if (sub.status !== 'submitted' || (await this.anySlipApproved(w.orgId, { id: sub.department_id, kind }, first))) throw closed('this payroll is already approved: take an approval back first');
    }
    const returnIds: Array<{ departmentId: string; id: string }> = [];
    await this.prisma.$transaction(async (tx) => {
      for (const sub of subs) {
        await tx.$executeRaw`delete from chat.payroll_submission where id = ${sub.id}::uuid and status = 'submitted'`;
        await tx.$executeRaw`update chat.payroll_return set resolved_at = now() where department_id = ${sub.department_id}::uuid and month = ${first}::date and resolved_at is null`;
        const [ret] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_return (organization_id, department_id, payee_id, month, note, by_staff_id)
          values (${w.orgId}::uuid, ${sub.department_id}::uuid, null, ${first}::date, ${note}, ${w.staffId}::uuid) returning id::text`;
        returnIds.push({ departmentId: sub.department_id, id: ret!.id });
        await this.logEvent(tx, w, { payeeRowId: null, departmentId: sub.department_id, first, action: 'returned_department', detail: { department: sub.name, note } });
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.department_returned', entity: 'payroll_submission', entityId: sub.id, after: { department: sub.name, month: first.slice(0, 7) }, reason: 'department payroll returned to its manager' });
      }
    });
    for (const r of returnIds) await this.noticePayroll('payroll_returned', w.orgId, r.departmentId, r.id);
    return { month: first.slice(0, 7), dept, departments: subs.map((x) => ({ id: x.department_id, name: x.name, status: 'open' as const })) };
  }

  /** PD-87: the owner returns ONE person to the manager (their department stays with the owner), with a note; the manager fixes it and submits again. */
  async returnSlip(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id);
    if (!isOwner(w.viewer)) throw forbidden('only the owner returns a payslip to its manager');
    if (p.isManager) throw forbidden('a manager\'s own pay is the owner\'s: there is nobody to return it to');
    const first = parseMonth(body.month);
    const note = parseText(body.note, 'note', 300);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    const st = (await this.standingFor(w.orgId, first, [p]))(p);
    if (!st.submitted || !st.departmentId) throw closed('this department was not submitted: there is nothing to return');
    let personReturnId: string | null = null;
    try {
      await this.prisma.$transaction(async (tx) => {
        const row = await this.lockedRow(tx, w, p);
        const [slip] = await tx.$queryRaw<{ one: number }[]>`select 1 as one from chat.payroll_slip where payee_id = ${row}::uuid and month = ${first}::date`;
        if (slip) throw closed('this payslip is approved: take the approval back first');
        await tx.$executeRaw`update chat.payroll_return set resolved_at = now() where payee_id = ${row}::uuid and month = ${first}::date and resolved_at is null`;
        const [ret] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_return (organization_id, department_id, payee_id, month, note, by_staff_id)
          values (${w.orgId}::uuid, ${st.departmentId}::uuid, ${row}::uuid, ${first}::date, ${note}, ${w.staffId}::uuid) returning id::text`;
        personReturnId = ret!.id;
        await this.logEvent(tx, w, { payeeRowId: row, departmentId: st.departmentId, first, action: 'returned', detail: { note } });
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_returned', entity: 'payroll_payee', entityId: row, after: { month: first.slice(0, 7), payee: p.name }, reason: 'payslip returned to its manager' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    if (personReturnId) await this.noticePayroll('payroll_returned', w.orgId, st.departmentId, personReturnId);
    return this.slip(actorId, p.kind, p.id, first.slice(0, 7));
  }

  /** PD-87: today's EGP per USD (automatic: the daily job in chat.fin_fx_rate; the owner's override wins for its day) and whether this viewer may override it. */
  async rate(actorId: string, monthQuery: string | undefined) {
    const w = await this.gate(actorId);
    const first = parseMonth(monthQuery || this.thisMonth());
    return { month: first.slice(0, 7), rate: await this.egpRateInfo(w.orgId, first), canOverride: isOwner(w.viewer) };
  }

  /** PD-87: only the owner overrides the rate; it is the rate of today's books (a manual row wins for its day) and is audited. */
  async setRate(actorId: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    if (!isOwner(w.viewer)) throw forbidden('only the owner overrides the exchange rate');
    const rate = typeof body.rate === 'number' ? body.rate : typeof body.rate === 'string' && /^\d{1,6}(\.\d{1,6})?$/.test(body.rate) ? Number(body.rate) : NaN;
    if (!(rate >= 1 && rate <= 1000)) throw invalid('the rate must be EGP per 1 USD, between 1 and 1000');
    const note = body.note === undefined || body.note === null || body.note === '' ? null : parseText(body.note, 'note', 200);
    // The rate the month's payslips read: today's for the current month, the month's last day for a finished one.
    const first = parseMonth(body.month ?? this.thisMonth());
    const day = rateDayFor(first, localDay(new Date(), ACADEMY_ZONE));
    await this.prisma.$transaction(async (tx) => {
      const [r] = await tx.$queryRaw<{ id: string }[]>`
        insert into chat.fin_fx_rate (organization_id, currency, rate_date, units_per_usd, source, note, created_by)
        values (${w.orgId}::uuid, 'EGP', ${day}::date, ${rate}, 'manual', ${note}, ${w.staffId}::uuid) returning id::text`;
      await this.audit.audit(tx, { actorId: w.staffId, action: 'finance.rate_overridden', entity: 'fin_fx_rate', entityId: r.id, after: { currency: 'EGP', date: day }, reason: note ?? 'payroll rate override' });
      // The month's slips that are not approved yet follow the edited rate, the ones already submitted to the owner too (every department):
      // the rate frozen with a submission is replaced. An approved slip keeps its own rate (chat.payroll_slip), an approved department keeps its
      // record, a slip's status does not change, advances stay in EGP.
      await tx.$executeRaw`
        update chat.payroll_submission set rate_egp_per_usd = ${rate}, rate_date = ${day}::date, rate_source = 'manual'
         where organization_id = ${w.orgId}::uuid and month = ${first}::date and status = 'submitted'`;
    });
    return this.rate(actorId, first.slice(0, 7));
  }

  /**
   * The owner approves the submitted payroll of a payroll department in one action: every payslip of the submitted department(s) that can
   * be approved is approved (one by one, with the same rules as a single approval); a slip with a blocker (no salary set, a negative net...)
   * is left a draft and listed in `skipped` so the owner can fix and approve it. The submission is then "approved" (the manager stays
   * locked out). A manager's own slip is not part of it: the owner approves that one by itself.
   */
  async approveDepartment(actorId: string, rawDept: unknown, body: Record<string, unknown>) {
    const { w, dept } = await this.onDept(actorId, rawDept);
    if (!isOwner(w.viewer)) throw forbidden('only the owner approves a department');
    const kind = DEPT_KIND[dept];
    if (kind === null) throw invalid('marketing has no department: approve each payslip');
    const first = parseMonth(body.month);
    if (await this.isLocked(w.orgId, first)) throw closed('that month is locked: it cannot change');
    const only = body.departmentId === undefined || body.departmentId === null || body.departmentId === '' ? null : parseUuid(body.departmentId, 'departmentId');
    const subs = await this.prisma.$queryRaw<{ id: string; department_id: string; name: string }[]>`
      select s.id::text, s.department_id::text, d.display_name as name from chat.payroll_submission s join chat.department d on d.id = s.department_id
       where s.organization_id = ${w.orgId}::uuid and s.month = ${first}::date and d.kind = ${kind}
         and (${only}::uuid is null or s.department_id = ${only}::uuid) order by d.display_name`;
    if (subs.length === 0) throw closed('no department was submitted for this month: nothing to approve');
    const ids = subs.map((x) => x.department_id);
    const payees = await this.deptPayees(w, dept);
    const staffIds = payees.flatMap((p) => (p.staffId ? [p.staffId] : []));
    const members = staffIds.length === 0 ? [] : await this.prisma.$queryRaw<{ staff_id: string }[]>`
      select distinct staff_id::text from chat.department_member where staff_id = any(${staffIds}::uuid[]) and department_id = any(${ids}::uuid[])`;
    const eligible = payees.filter((p) => p.kind === 'teacher' || (!p.isManager && members.some((m) => m.staff_id === p.staffId)));
    const approved: string[] = [];
    const skipped: { key: string; name: string; reason: string }[] = [];
    const standing = await this.standingFor(w.orgId, first, eligible);
    for (const p of eligible) {
      if (standing(p).personalReturn) { skipped.push({ key: `${p.kind}:${p.id}`, name: p.name, reason: 'returned to the manager' }); continue; }
      const { slip } = await this.slip(actorId, p.kind, p.id, first.slice(0, 7));
      if (slip.status === 'approved' || slip.status === 'paid') continue;
      try {
        await this.approve(actorId, p.kind, p.id, { month: first.slice(0, 7) });
        approved.push(`${p.kind}:${p.id}`);
      } catch (e) {
        if (!(e instanceof CommError)) throw e;
        skipped.push({ key: `${p.kind}:${p.id}`, name: p.name, reason: e.message });
      }
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        update chat.payroll_submission set status = 'approved', approved_by = ${w.staffId}::uuid, approved_at = now() where id = any(${subs.map((x) => x.id)}::uuid[]) and status = 'submitted'`;
      for (const sub of subs) {
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.department_approved', entity: 'payroll_submission', entityId: sub.id, after: { department: sub.name, dept, month: body.month, approved: approved.length, skipped: skipped.length }, reason: 'department payroll approved by the owner' });
      }
    });
    for (const sub of subs) await this.noticePayroll('payroll_approved', w.orgId, sub.department_id, sub.id);
    return { month: first.slice(0, 7), dept, approved: approved.length, skipped, departments: subs.map((x) => ({ id: x.department_id, name: x.name, status: 'approved' as const })) };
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
        const frozen = (await this.standingFor(w.orgId, first, [p]))(p).rate?.egpPerUsd ?? null;
        const d = (await this.compute(w, first, [p], kpi, () => frozen)).get(p.id)!;
        if (d.slip.blockers.length > 0) throw closed(`the payslip cannot be approved yet: ${d.slip.blockers.join(', ')}`);
        // PD-87: a staff slip (EGP) is approved at the rate frozen with its department's submission; otherwise at the rate of the day.
        const rate = p.kind === 'staff' && d.currency === 'EGP' && frozen !== null ? frozen : await this.unitsPerUsd(w.orgId, d.currency, first);
        if (rate === null) throw new CommError(CommErrorCode.FINANCE_NO_RATE, `no ${d.currency} rate is known for this month`, 409);
        const netUsd = toUsdMinor(BigInt(d.slip.netMinor), rate);
        const [s] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.payroll_slip (payee_id, dept, month, currency, lines, net_minor, rate_units_per_usd, net_usd_minor, approved_by)
          values (${row}::uuid, ${p.dept}, ${first}::date, ${d.currency}, ${JSON.stringify(d.slip.lines)}::jsonb, ${d.slip.netMinor}, ${rate}, ${netUsd}, ${w.staffId}::uuid)
          returning id::text`;
        // The installment is recorded in the advance's own currency (EGP), not the slip's: the balance never drifts with a rate.
        for (const l of d.slip.lines.filter((x) => x.key === 'advance')) {
          await tx.$executeRaw`insert into chat.payroll_advance_deduction (advance_id, slip_id, amount_minor) values (${String(l.detail.advanceId)}::uuid, ${s.id}::uuid, ${Number(l.detail.takenMinor ?? l.amountMinor)})`;
        }
        // PD-84: each subscription that paid a bonus on this slip is recorded, so it can never pay twice (a unique key backs this).
        for (const l of d.slip.lines.filter((x) => x.detail.rateSet === true && x.amountMinor > 0)) {
          for (const e of d.events.filter((x) => x.kind === l.key)) {
            await tx.$executeRaw`insert into chat.payroll_award (subscription_id, kind, slip_id, staff_id, amount_minor) values (${e.subscriptionId}::uuid, ${e.kind}, ${s.id}::uuid, ${e.staffId}::uuid, ${Number(l.detail.perMinor)})`;
          }
        }
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_approved', entity: 'payroll_slip', entityId: s.id, after: { dept: p.dept, month: body.month, payee: p.name }, reason: 'payslip approved' });
        await tx.$executeRaw`update chat.payroll_return set resolved_at = now() where payee_id = ${row}::uuid and month = ${first}::date and resolved_at is null`;
        await this.logEvent(tx, w, { payeeRowId: row, first, action: 'approved', detail: { netMinor: d.slip.netMinor, rate } });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }

  async markPaid(actorId: string, rawKind: unknown, id: string, body: Record<string, unknown>) {
    const w = await this.gate(actorId);
    const p = await this.payeeOf(w, parsePayeeKind(rawKind), id, undefined, { former: true });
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
        await this.logEvent(tx, w, { payeeRowId: rowId, first, action: 'paid' });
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
        // PD-86: the department is no longer fully approved: it goes back to "submitted" (the manager stays locked out; the owner edits).
        await tx.$executeRaw`
          update chat.payroll_submission set status = 'submitted', approved_by = null, approved_at = null
           where status = 'approved' and month = ${first}::date and organization_id = ${w.orgId}::uuid
             and department_id in (select d.id from chat.department d
                                    where d.organization_id = ${w.orgId}::uuid and d.kind = ${DEPT_KIND[p.dept]}
                                      and (${p.staffId === null}::boolean or exists (select 1 from chat.department_member m where m.department_id = d.id and m.staff_id = ${p.staffId}::uuid)))`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_engine.slip_unapproved', entity: 'payroll_slip', entityId: s.id, after: { dept: p.dept, month: body.month, payee: p.name }, reason });
        await this.logEvent(tx, w, { payeeRowId: rowId, first, action: 'unapproved', detail: { reason } });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.slip(actorId, p.kind, p.id, String(body.month));
  }
}
