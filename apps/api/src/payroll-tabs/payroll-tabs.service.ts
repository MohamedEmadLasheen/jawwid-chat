import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind } from '../communication/contracts/vocab';
import { ACADEMY_ZONE, localDay } from '../occasions/occasion-rules';
import { closed, forbidden, invalid, optionalText, parseCurrency, parseMinor, parseMonth, parseText, parseUuid, toUsdMinor } from '../finance/finance-rules';
import { mapLedgerError } from '../finance/finance.service';
import { MoneyOutService } from '../money-out/money-out.service';
import {
  TAB_DEPARTMENT_KIND, canApproveSalary, canEditSalary, canUnapproveSalary, canRecordFor, canRecordOnTab, canSeeTab, inTeachersDepartment, isOwner, isPayTab, parsePayTab, parseTab, rateDayFor, tabsFor,
  type PayTab, type Tab, type TabViewer,
} from './payroll-tabs-rules';

/** A department the viewer manages. */
export interface ManagedDepartment { id: string; name: string; kind: string }
export interface Who { orgId: string; staffId: string; viewer: TabViewer; tabs: Tab[]; managed: ManagedDepartment[] }

interface EntryRow {
  id: string; tab: PayTab; payee_staff_id: string | null; payee_name: string | null; payee_label: string | null; currency: string; amount_minor: bigint;
  rate_units_per_usd: string; amount_usd_minor: bigint; note: string | null; status: 'entered' | 'approved'; entered_by: string; entered_by_name: string | null;
  approved_at: Date | null;
}

interface HistoryRow { entry_id: string; by_name: string | null; at: Date; reason: string }

export interface PersonRow { id: string; name: string; is_manager: boolean; role: string }

/**
 * PD-75 payroll tabs (المرتبات): per-department salary tabs and the Operations "other expenses" tab.
 *
 * Behind chat.config feature.payroll_tabs (PD-86: the row switches the feature on; `{"enabled": false}` switches it off; `staff` is no longer
 * a list of who may see it -- the rules decide: the owner, the manager of any department, a member of a Teachers department); then the
 * rules in payroll-tabs-rules.ts decide the tabs and the actions. Every other caller gets a 404, a tab someone may not see a 404, an action they may not do a 403. Salaries are
 * entered (by the tab's manager or the owner), approved by the owner and are then read-only; a locked month is frozen. Approved
 * totals are read by the month result. Audit rows carry names, never amounts.
 */
@Injectable()
export class PayrollTabsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly moneyOut: MoneyOutService,
  ) {}

  // ------------------------------------------------------------------ who

  /**
   * The viewer behind the flag and the role rules (null: the feature is off, or this person has no part in payroll). PD-86: the gate is
   * a rule, not a list -- the owner (super_admin), the manager of any department, and a member of a Teachers department (any staff
   * role) pass, so a new manager or member has access at once and an existing one without any list edit. The payroll engine (PD-82)
   * gates on the same answer.
   */
  async who(actorId: string): Promise<Who | null> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) return null;
    const [cfg] = await this.prisma.$queryRaw<{ on: boolean }[]>`
      select coalesce((value ->> 'enabled') is distinct from 'false', true) as on from chat.config where key = 'feature.payroll_tabs'`;
    if (!cfg?.on) return null;
    const owner = actor.staffRole === 'super_admin';
    // PD-86: payroll exists only inside an organization with an active owner (a super_admin) who can approve it.
    const [own] = await this.prisma.$queryRaw<{ ok: boolean }[]>`
      select exists (select 1 from chat.staff where organization_id = ${actor.organizationId}::uuid and role = 'super_admin' and is_active and left_at is null) as ok`;
    if (!own?.ok) return null;
    const managed = owner
      ? []
      : await this.prisma.$queryRaw<ManagedDepartment[]>`
          select id::text as id, display_name as name, kind from chat.department
           where manager_id = ${actor.actorId}::uuid and organization_id = ${actor.organizationId}::uuid and kind in ('operations', 'sales', 'teachers') order by display_name`;
    const member = owner
      ? []
      : await this.prisma.$queryRaw<{ kind: string }[]>`
          select d.kind from chat.department_member m join chat.department d on d.id = m.department_id
           where m.staff_id = ${actor.actorId}::uuid and d.organization_id = ${actor.organizationId}::uuid`;
    const viewer: TabViewer = {
      staffId: actor.actorId, role: actor.staffRole,
      managedKinds: new Set(managed.map((m) => m.kind)), memberKinds: new Set(member.map((m) => m.kind)),
    };
    // A manager of a custom (general) department has no payroll department: nothing to open, so the feature is not offered.
    if (!owner && tabsFor(viewer).length === 0 && !inTeachersDepartment(viewer)) return null;
    return { orgId: actor.organizationId, staffId: actor.actorId, viewer, tabs: tabsFor(viewer), managed };
  }

  private async reader(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  private async onTab(actorId: string, raw: unknown): Promise<{ w: Who; tab: Tab }> {
    const w = await this.reader(actorId);
    const tab = parseTab(raw);
    if (!canSeeTab(w.viewer, tab)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return { w, tab };
  }

  async access(actorId: string) {
    const w = await this.who(actorId);
    if (!w) return { enabled: false, tabs: [] as { tab: Tab; canRecord: boolean; canApprove: boolean }[] };
    return {
      enabled: true,
      tabs: w.tabs.map((tab) => ({ tab, canRecord: canRecordOnTab(w.viewer, tab), canApprove: isOwner(w.viewer) && tab !== 'other' })),
    };
  }

  // ------------------------------------------------------------------ people

  /** Who a salary can be recorded for on a tab, as this viewer sees it. */
  async people(w: Who, tab: PayTab): Promise<PersonRow[]> {
    if (tab === 'marketing') {
      if (!isOwner(w.viewer)) return [];
      return this.prisma.$queryRaw<PersonRow[]>`
        select s.id::text as id, s.name, false as is_manager, s.role from chat.staff s
         where s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null and s.role <> 'super_admin' order by s.name`;
    }
    const kind = TAB_DEPARTMENT_KIND[tab]!;
    // PD-86: a manager lists only the people of the department(s) they manage, never a manager (themself included); the owner every department of the kind.
    const mine = w.managed.filter((d) => d.kind === kind).map((d) => d.id);
    const members = await this.prisma.$queryRaw<PersonRow[]>`
      select distinct s.id::text as id, s.name, false as is_manager, s.role
        from chat.department d join chat.department_member m on m.department_id = d.id join chat.staff s on s.id = m.staff_id
       where d.organization_id = ${w.orgId}::uuid and d.kind = ${kind} and s.is_active and s.left_at is null
         and (${isOwner(w.viewer)}::boolean or (d.id = any(${mine}::uuid[]) and s.id <> ${w.staffId}::uuid
              and s.role not in ('manager', 'super_admin') and not exists (select 1 from chat.department x where x.manager_id = s.id)))
       order by s.name`;
    if (!isOwner(w.viewer)) return members;
    const managers = await this.prisma.$queryRaw<PersonRow[]>`
      select s.id::text as id, s.name, true as is_manager, s.role
        from chat.department d join chat.staff s on s.id = d.manager_id
       where d.organization_id = ${w.orgId}::uuid and d.kind = ${kind} and s.is_active and s.left_at is null`;
    return [...managers, ...members];
  }

  /**
   * PD-86: may this viewer see this staff member's pay on this tab? The owner: anyone. A manager: only a non-manager member of a
   * department they manage -- never their own pay, never another manager's.
   */
  private async visiblePayee(w: Who, staffId: string | null, tab: PayTab): Promise<boolean> {
    if (isOwner(w.viewer)) return true;
    if (staffId === null || staffId === w.staffId) return false;
    const kind = TAB_DEPARTMENT_KIND[tab];
    if (kind === null) return false;
    const [r] = await this.prisma.$queryRaw<{ ok: boolean }[]>`
      select (exists (select 1 from chat.department_member m join chat.department d on d.id = m.department_id
                       where m.staff_id = ${staffId}::uuid and d.manager_id = ${w.staffId}::uuid and d.kind = ${kind}
                         and d.organization_id = ${w.orgId}::uuid)
              and not exists (select 1 from chat.department x where x.manager_id = ${staffId}::uuid)
              and not exists (select 1 from chat.staff s where s.id = ${staffId}::uuid and s.role in ('manager', 'super_admin'))) as ok`;
    return r?.ok === true;
  }

  /**
   * PD-86: has the department this person belongs to (of this kind) been submitted to the owner for the month? Then a manager's inputs
   * are locked. `staffId` null: the Teachers department as a whole (teachers belong to every Teachers department).
   */
  async isSubmitted(orgId: string, kind: string, staffId: string | null, first: string): Promise<boolean> {
    const [r] = await this.prisma.$queryRaw<{ one: number }[]>`
      select 1 as one from chat.payroll_submission s join chat.department d on d.id = s.department_id
       where s.organization_id = ${orgId}::uuid and s.month = ${first}::date and d.kind = ${kind}
         and (${staffId}::uuid is null or exists (select 1 from chat.department_member m where m.department_id = d.id and m.staff_id = ${staffId}::uuid))
       limit 1`;
    return r !== undefined;
  }

  // ------------------------------------------------------------------ the pay tabs: list

  private async isLocked(orgId: string, first: string): Promise<boolean> {
    const [l] = await this.prisma.$queryRaw<{ one: number }[]>`select 1 as one from chat.fin_period_lock where organization_id = ${orgId}::uuid and month = ${first}::date`;
    return l !== undefined;
  }

  private toRow(w: Who, r: EntryRow, locked: boolean, history: HistoryRow[] = []) {
    const tab = r.tab;
    const editable = !locked && canEditSalary(w.viewer, tab, r.status, r.entered_by);
    return {
      id: r.id,
      tab,
      payee: { staffId: r.payee_staff_id, name: r.payee_label ?? r.payee_name ?? '' },
      currency: r.currency,
      amountMinor: Number(r.amount_minor),
      rateUnitsPerUsd: Number(r.rate_units_per_usd),
      usdMinor: Number(r.amount_usd_minor),
      note: r.note,
      status: r.status,
      enteredByName: r.entered_by_name,
      approvedAt: r.approved_at,
      canEdit: editable,
      canApprove: !locked && r.status === 'entered' && canApproveSalary(w.viewer, r.payee_staff_id),
      canUnapprove: !locked && canUnapproveSalary(w.viewer, r.status),
      unapprovals: history.filter((h) => h.entry_id === r.id).map((h) => ({ byName: h.by_name, at: h.at, reason: h.reason })),
    };
  }

  private static readonly SELECT = Prisma.sql`
    select e.id::text as id, e.tab, e.payee_staff_id::text as payee_staff_id, e.payee_name, ps.name as payee_label, e.currency, e.amount_minor,
           e.rate_units_per_usd::text as rate_units_per_usd, e.amount_usd_minor, e.note, e.status, e.entered_by::text as entered_by, es.name as entered_by_name, e.approved_at
      from chat.salary_entry e
      left join chat.staff ps on ps.id = e.payee_staff_id
      left join chat.staff es on es.id = e.entered_by`;

  async list(actorId: string, rawTab: unknown, monthQuery: string | undefined) {
    const { w, tab } = await this.onTab(actorId, rawTab);
    if (!isPayTab(tab)) throw invalid('the other-expenses tab has its own list');
    const month = monthQuery || localDay(new Date(), ACADEMY_ZONE).slice(0, 7);
    const first = parseMonth(month);
    const all = await this.prisma.$queryRaw<EntryRow[]>`
      ${PayrollTabsService.SELECT} where e.organization_id = ${w.orgId}::uuid and e.tab = ${tab} and e.month = ${first}::date order by ps.name nulls last, e.payee_name, e.entered_at`;
    // PD-86: a manager never sees their own salary, another manager's, or anyone outside their department -- in the rows or in the totals.
    const rows = isOwner(w.viewer) ? all : (await Promise.all(all.map(async (r) => ((await this.visiblePayee(w, r.payee_staff_id, tab)) ? r : null)))).filter((r): r is EntryRow => r !== null);
    const locked = await this.isLocked(w.orgId, first);
    const history = rows.length === 0 ? [] : await this.prisma.$queryRaw<HistoryRow[]>`
      select h.entry_id::text as entry_id, s.name as by_name, h.at, h.reason
        from chat.salary_entry_history h left join chat.staff s on s.id = h.by_staff_id
       where h.entry_id = any(${rows.map((r) => r.id)}::uuid[]) order by h.at`;
    // PD-75: every read of a person's pay by someone who is not the owner is logged (who and when).
    if (!isOwner(w.viewer)) await this.logViews(w, rows, tab);
    const approved = rows.filter((r) => r.status === 'approved').reduce((a, r) => a + Number(r.amount_usd_minor), 0);
    const pending = rows.filter((r) => r.status === 'entered').reduce((a, r) => a + Number(r.amount_usd_minor), 0);
    const people = canRecordOnTab(w.viewer, tab) && !locked ? await this.people(w, tab) : [];
    return {
      month, tab, locked,
      canRecord: canRecordOnTab(w.viewer, tab),
      canApprove: isOwner(w.viewer),
      rows: rows.map((r) => this.toRow(w, r, locked, history)),
      totals: { approvedUsdMinor: approved, pendingUsdMinor: pending },
      people: people.map((p) => ({ id: p.id, name: p.name, isManager: p.is_manager })),
      allowsTypedName: tab === 'marketing' && isOwner(w.viewer),
    };
  }

  private async logViews(w: Who, rows: EntryRow[], tab: PayTab) {
    const ids = [...new Set(rows.flatMap((r) => (r.payee_staff_id ? [r.payee_staff_id] : [])))];
    for (const id of ids) {
      await this.prisma.$executeRaw`
        insert into chat.fin_view_log (organization_id, viewer_id, subject_staff_id, subject_kind, via)
        values (${w.orgId}::uuid, ${w.staffId}::uuid, ${id}::uuid, 'pay', ${`payroll_tabs:${tab}`})`;
    }
  }

  // ------------------------------------------------------------------ the pay tabs: writes

  private async rate(orgId: string, currency: string, first: string) {
    const day = rateDayFor(first, localDay(new Date(), ACADEMY_ZONE));
    const [r] = await this.prisma.$queryRaw<{ units_per_usd: string; rate_date: string }[]>`
      select units_per_usd::text, to_char(rate_date, 'YYYY-MM-DD') as rate_date from chat.fin_rate_on(${orgId}::uuid, ${currency}, ${day}::date)`;
    if (!r) throw new CommError(CommErrorCode.FINANCE_NO_RATE, `no ${currency} rate is known for ${day}`, 409);
    return { unitsPerUsd: Number(r.units_per_usd), date: r.rate_date };
  }

  private async assertMonthOpen(orgId: string, first: string) {
    if (await this.isLocked(orgId, first)) throw closed('that month is locked: it cannot change');
  }

  /** PD-86: a manager does not change the pay of a department already submitted to the owner (the owner can). */
  private async assertNotSubmitted(w: Who, tab: PayTab, staffId: string | null, first: string) {
    const kind = TAB_DEPARTMENT_KIND[tab];
    if (isOwner(w.viewer) || kind === null || staffId === null) return;
    if (await this.isSubmitted(w.orgId, kind, staffId, first)) throw closed('this department was submitted to the owner: withdraw it first');
  }

  async create(actorId: string, rawTab: unknown, body: Record<string, unknown>) {
    const { w, tab: anyTab } = await this.onTab(actorId, rawTab);
    const tab = parsePayTab(anyTab);
    const first = parseMonth(body.month);
    const currency = parseCurrency(body.currency ?? 'EGP');
    const amount = parseMinor(body.amount);
    const note = optionalText(body.note, 'note', 200);
    const staffId = body.staffId === undefined || body.staffId === '' || body.staffId === null ? null : parseUuid(body.staffId, 'staffId');
    const name = optionalText(body.payeeName, 'payeeName', 120);
    if ((staffId === null) === (name === null)) throw invalid('name one person: pick a staff member' + (tab === 'marketing' ? ' or type a name' : ''));
    if (name !== null && !(tab === 'marketing' && isOwner(w.viewer))) throw forbidden('only the owner types a name, and only on the marketing tab');
    if (!canRecordOnTab(w.viewer, tab)) throw forbidden('you do not record salaries on this tab');
    if (staffId !== null) {
      const eligible = (await this.people(w, tab)).find((p) => p.id === staffId);
      const payee = eligible ?? (await this.payeeOf(w, staffId, tab));
      if (!canRecordFor(w.viewer, tab, { staffId, role: payee.role, isManager: payee.is_manager, inTabDepartment: eligible !== undefined })) {
        throw forbidden(isOwner(w.viewer) ? 'that person is not in this tab\'s department' : 'a manager\'s own salary, and anyone outside your department, is entered by the owner only');
      }
    }
    const approveNow = body.approve === true;
    if (approveNow && !canApproveSalary(w.viewer, staffId)) throw forbidden('only the owner approves a salary, and never their own');
    await this.assertMonthOpen(w.orgId, first);
    await this.assertNotSubmitted(w, tab, staffId, first);
    // PD-82: a person with a payroll-engine payslip for the month is paid by it, never twice.
    if (staffId !== null) {
      const [dup] = await this.prisma.$queryRaw<{ one: number }[]>`
        select 1 as one from chat.payroll_slip s join chat.payroll_payee p on p.id = s.payee_id where p.staff_id = ${staffId}::uuid and s.month = ${first}::date`;
      if (dup) throw closed('that person already has an approved payslip for this month');
    }
    const r = await this.rate(w.orgId, currency, first);
    const usd = toUsdMinor(amount, r.unitsPerUsd);
    if (usd <= 0n) throw invalid('that amount is too small to record');
    let id: string;
    try {
      id = await this.prisma.$transaction(async (tx) => {
        const [row] = await tx.$queryRaw<{ id: string }[]>`
          insert into chat.salary_entry (organization_id, month, tab, payee_staff_id, payee_name, currency, amount_minor, rate_units_per_usd, rate_date, amount_usd_minor, note,
                                         status, entered_by, approved_by, approved_at)
          values (${w.orgId}::uuid, ${first}::date, ${tab}, ${staffId}::uuid, ${name}, ${currency}, ${amount}, ${r.unitsPerUsd}, ${r.date}::date, ${usd}, ${note},
                  ${approveNow ? 'approved' : 'entered'}, ${w.staffId}::uuid, ${approveNow ? w.staffId : null}::uuid, ${approveNow ? new Date() : null})
          returning id::text`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_tabs.salary_entered', entity: 'salary_entry', entityId: row.id, after: { tab, month: body.month, currency, approved: approveNow }, reason: 'salary recorded' });
        return row.id;
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.one(w, id);
  }

  /** A payee that is not in the viewer's list of eligible people (so the rules can refuse them with the right reason). */
  private async payeeOf(w: Who, staffId: string, tab: PayTab): Promise<PersonRow> {
    const [s] = await this.prisma.$queryRaw<PersonRow[]>`
      select s.id::text as id, s.name, exists (select 1 from chat.department d where d.manager_id = s.id) as is_manager, s.role
        from chat.staff s where s.id = ${staffId}::uuid and s.organization_id = ${w.orgId}::uuid and s.is_active and s.left_at is null`;
    if (!s) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such person', 404);
    void tab;
    return s;
  }

  private async one(w: Who, id: string) {
    const [r] = await this.prisma.$queryRaw<(EntryRow & { month: string })[]>`
      ${PayrollTabsService.SELECT} where e.id = ${id}::uuid and e.organization_id = ${w.orgId}::uuid`;
    if (!r || !canSeeTab(w.viewer, r.tab) || !(await this.visiblePayee(w, r.payee_staff_id, r.tab))) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such salary', 404);
    const [m] = await this.prisma.$queryRaw<{ month: string }[]>`select to_char(month, 'YYYY-MM-DD') as month from chat.salary_entry where id = ${id}::uuid`;
    const history = await this.prisma.$queryRaw<HistoryRow[]>`
      select h.entry_id::text as entry_id, s.name as by_name, h.at, h.reason
        from chat.salary_entry_history h left join chat.staff s on s.id = h.by_staff_id where h.entry_id = ${id}::uuid order by h.at`;
    return this.toRow(w, r, m ? await this.isLocked(w.orgId, m.month) : false, history);
  }

  private async load(w: Who, id: string) {
    const [r] = await this.prisma.$queryRaw<{ id: string; tab: PayTab; month: string; status: 'entered' | 'approved'; entered_by: string; payee_staff_id: string | null; currency: string; amount_minor: bigint }[]>`
      select id::text, tab, to_char(month, 'YYYY-MM-DD') as month, status, entered_by::text, payee_staff_id::text, currency, amount_minor
        from chat.salary_entry where id = ${parseUuid(id, 'id')}::uuid and organization_id = ${w.orgId}::uuid`;
    if (!r || !canSeeTab(w.viewer, r.tab) || !(await this.visiblePayee(w, r.payee_staff_id, r.tab))) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'no such salary', 404);
    return r;
  }

  async update(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.reader(actorId);
    const cur = await this.load(w, id);
    if (cur.status === 'approved') throw closed('an approved salary is read-only');
    if (!canEditSalary(w.viewer, cur.tab, cur.status, cur.entered_by)) throw forbidden('you can change only the salaries you entered');
    await this.assertMonthOpen(w.orgId, cur.month);
    await this.assertNotSubmitted(w, cur.tab, cur.payee_staff_id, cur.month);
    const currency = parseCurrency(body.currency ?? cur.currency);
    const amount = body.amount === undefined ? cur.amount_minor : parseMinor(body.amount);
    const note = body.note === undefined ? undefined : optionalText(body.note, 'note', 200);
    const r = await this.rate(w.orgId, currency, cur.month);
    const usd = toUsdMinor(amount, r.unitsPerUsd);
    if (usd <= 0n) throw invalid('that amount is too small to record');
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`
          update chat.salary_entry set currency = ${currency}, amount_minor = ${amount}, rate_units_per_usd = ${r.unitsPerUsd}, rate_date = ${r.date}::date, amount_usd_minor = ${usd},
                 note = case when ${note === undefined} then note else ${note ?? null} end
           where id = ${id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_tabs.salary_changed', entity: 'salary_entry', entityId: id, after: { tab: cur.tab, currency }, reason: 'salary changed before approval' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.one(w, id);
  }

  async remove(actorId: string, id: string) {
    const w = await this.reader(actorId);
    const cur = await this.load(w, id);
    if (cur.status === 'approved') throw closed('an approved salary is read-only');
    if (!canEditSalary(w.viewer, cur.tab, cur.status, cur.entered_by)) throw forbidden('you can remove only the salaries you entered');
    await this.assertMonthOpen(w.orgId, cur.month);
    await this.assertNotSubmitted(w, cur.tab, cur.payee_staff_id, cur.month);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`delete from chat.salary_entry where id = ${id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_tabs.salary_removed', entity: 'salary_entry', entityId: id, after: { tab: cur.tab }, reason: 'salary removed before approval' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return { id, removed: true };
  }

  async approve(actorId: string, id: string) {
    const w = await this.reader(actorId);
    const cur = await this.load(w, id);
    if (!isOwner(w.viewer)) throw forbidden('only the owner approves a salary');
    if (!canApproveSalary(w.viewer, cur.payee_staff_id)) throw forbidden('nobody approves their own pay');
    if (cur.status === 'approved') throw closed('that salary is already approved');
    await this.assertMonthOpen(w.orgId, cur.month);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`update chat.salary_entry set status = 'approved', approved_by = ${w.staffId}::uuid, approved_at = now() where id = ${id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_tabs.salary_approved', entity: 'salary_entry', entityId: id, after: { tab: cur.tab }, reason: 'salary approved' });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.one(w, id);
  }

  /** The owner takes an approval back: a reason is required, the row returns to entered, who/when/why is kept. A locked month refuses it. */
  async unapprove(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.reader(actorId);
    const cur = await this.load(w, id);
    if (!canUnapproveSalary(w.viewer, cur.status)) {
      if (!isOwner(w.viewer)) throw forbidden('only the owner takes an approval back');
      throw closed('only an approved salary can be un-approved');
    }
    const reason = parseText(body.reason, 'reason', 200);
    await this.assertMonthOpen(w.orgId, cur.month);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`insert into chat.salary_entry_history (organization_id, entry_id, action, by_staff_id, reason) values (${w.orgId}::uuid, ${id}::uuid, 'unapproved', ${w.staffId}::uuid, ${reason})`;
        await tx.$executeRaw`update chat.salary_entry set status = 'entered', approved_by = null, approved_at = null where id = ${id}::uuid`;
        await this.audit.audit(tx, { actorId: w.staffId, action: 'payroll_tabs.salary_unapproved', entity: 'salary_entry', entityId: id, after: { tab: cur.tab }, reason });
      });
    } catch (e) {
      throw this.mapError(e);
    }
    return this.one(w, id);
  }

  private mapError(e: unknown): unknown {
    const text = e instanceof Error ? e.message : '';
    if (/approved salary is read-only/.test(text)) return closed('an approved salary is read-only');
    if (/nobody approves their own pay/.test(text)) return forbidden('nobody approves their own pay');
    if (/only the finance owner un-approves/.test(text)) return forbidden('only the owner takes an approval back');
    if (/only an approved salary is un-approved/.test(text)) return closed('only an approved salary can be un-approved');
    if (/salary is approved by the finance owner/.test(text)) return forbidden('only the owner approves a salary');
    if (/23505|already exists|duplicate key|salary_entry_one_per_staff/.test(text)) return closed('that person already has a salary on this tab for this month: change that one');
    return mapLedgerError(e);
  }

  // ------------------------------------------------------------------ the other-expenses tab (the phase-4 ledger)

  async listOther(actorId: string, monthQuery: string | undefined) {
    const { w } = await this.onTab(actorId, 'other');
    const month = monthQuery || localDay(new Date(), ACADEMY_ZONE).slice(0, 7);
    const first = parseMonth(month);
    const data = await this.moneyOut.listOperationsOther(w.orgId, month);
    if (!isOwner(w.viewer)) {
      await this.prisma.$transaction((tx) =>
        this.audit.audit(tx, { actorId: w.staffId, action: 'money_out.viewed', entity: 'expense', entityId: w.orgId, after: { what: 'payroll_other' }, reason: 'the Operations manager read the other expenses' }));
    }
    return { month, tab: 'other' as const, locked: await this.isLocked(w.orgId, first), canRecord: canRecordOnTab(w.viewer, 'other'), ...data };
  }

  async createOther(actorId: string, body: Record<string, unknown>) {
    const { w } = await this.onTab(actorId, 'other');
    if (!canRecordOnTab(w.viewer, 'other')) throw forbidden('you do not record expenses on this tab');
    return this.moneyOut.createOperationsExpense({ orgId: w.orgId, staffId: w.staffId }, body);
  }
}
