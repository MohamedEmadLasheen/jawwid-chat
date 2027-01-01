import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { IDENTITY_SERVICE } from '../platform/tokens';
import type { IdentityService } from '../platform/identity.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { ACADEMY_ZONE } from '../platform/time-zone';
import { FIXED_PER_USD } from '../finance/finance-rules';
import { monthRange } from '../money-in/money-in-rules';
import { PayrollEngineService } from '../payroll-engine/payroll-engine.service';
import { buildReport, type OverdueRow, type Report, type StaffEntry } from './supervisor-month-report';
import { FIRST_MONTH, classifyPackages, perUsdFor, type LearnerFacts, type PayRow } from './supervisor-month-rules';

interface Who {
  orgId: string;
  staffId: string;
  owner: boolean;
  scope: { departmentIds: Set<string>; tags: ('sales' | 'operations')[] } | null;
}

type PayRaw = {
  payment_id: string; family_id: string | null; learner_id: string | null; trial_lesson_id: string | null; child_name: string | null;
  paid_on: string; amount_minor: bigint; refunded_minor: bigint; currency: string; department: 'sales' | 'operations';
  credited: string | null; package_key: string; plan_months: number | null; lessons_included: number | null;
  added_subject_id: string | null; added_subject_name: string | null; group_name: string | null; instalment: boolean;
};

/**
 * PD-103: "حصيلة المشرفات". Who may read it: the super admin (every supervisor) and a department manager (the supervisors of the
 * departments they manage). Everyone else gets a 404 -- the page and the server agree. Read only: nothing here writes.
 */
@Injectable()
export class SupervisorMonthService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    private readonly payroll: PayrollEngineService,
  ) {}

  private async who(actorId: string): Promise<Who | null> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.staffRole) return null;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return { orgId: actor.organizationId, staffId: actor.actorId, owner: true, scope: null };
    if (actor.staffRole !== StaffRole.MANAGER) return null;
    const managed = await this.prisma.$queryRaw<{ id: string; kind: string }[]>`
      select d.id::text, d.kind from chat.department d where d.manager_id = ${actor.actorId}::uuid and d.organization_id = ${actor.organizationId}::uuid`;
    if (managed.length === 0) return null;
    return {
      orgId: actor.organizationId,
      staffId: actor.actorId,
      owner: false,
      scope: {
        departmentIds: new Set(managed.map((m) => m.id)),
        tags: managed.flatMap((m) => (m.kind === 'sales' || m.kind === 'operations' ? [m.kind] : [])),
      },
    };
  }

  private async reader(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return w;
  }

  async access(actorId: string): Promise<{ enabled: boolean }> {
    return { enabled: (await this.who(actorId)) !== null };
  }

  private async today(): Promise<string> {
    const [r] = await this.prisma.$queryRaw<{ d: string }[]>`select to_char((now() at time zone ${ACADEMY_ZONE})::date, 'YYYY-MM-DD') as d`;
    return r!.d;
  }

  private async monthParam(month: string | undefined): Promise<string> {
    const m = month ?? (await this.today()).slice(0, 7);
    let range;
    try { range = monthRange(m); } catch { throw new CommError(CommErrorCode.FINANCE_INVALID, 'month: YYYY-MM', 400); }
    void range;
    if (m < FIRST_MONTH) throw new CommError(CommErrorCode.FINANCE_INVALID, `month: ${FIRST_MONTH} or later`, 400);
    return m;
  }

  /** The SQL that reads payments as rows the rules understand. `where` picks which. */
  private payRows(where: Prisma.Sql): Promise<PayRaw[]> {
    return this.prisma.$queryRaw<PayRaw[]>`
      select p.id::text as payment_id, p.family_id::text, coalesce(p.learner_id, rq.learner_id, fi.learner_id, sc.id)::text as learner_id,
             p.trial_lesson_id::text, p.child_name, to_char(p.paid_on, 'YYYY-MM-DD') as paid_on, p.amount_minor, p.currency, p.department,
             coalesce((select sum(r.amount_minor) from chat.payment_refund r where r.payment_id = p.id), 0)::bigint as refunded_minor,
             p.credited_supervisor_id::text as credited,
             coalesce('plan:' || fi.plan_id::text, 'req:' || p.request_id::text, 'pay:' || p.id::text) as package_key,
             coalesce(rq.plan_months,
                      (select s.plan_months from chat.learner_subscription s where s.voided_at is null and (s.request_id = rq.id or (fi.plan_id is not null and s.plan_ref = fi.plan_id)) limit 1),
                      (select sp.plan_months from chat.subject_package sp where sp.voided_at is null and sp.request_id = rq.id limit 1))::int as plan_months,
             coalesce(rq.lessons_included,
                      (select s.lessons_included from chat.learner_subscription s where s.voided_at is null and (s.request_id = rq.id or (fi.plan_id is not null and s.plan_ref = fi.plan_id)) limit 1),
                      (select sp.lessons_included from chat.subject_package sp where sp.voided_at is null and sp.request_id = rq.id limit 1))::int as lessons_included,
             rq.subject_id::text as added_subject_id, sc_course.name as added_subject_name, g.name as group_name,
             (p.instalment_id is not null) as instalment
        from chat.payment p
        left join chat.payment_request rq on rq.id = p.request_id
        left join chat.family_instalment fi on fi.id = p.instalment_id
        left join lateral (select l.id from chat.learner l where l.family_id = p.family_id
                            and (select count(*) from chat.learner x where x.family_id = p.family_id) = 1 limit 1) sc on true
        left join chat.learner_subject js on js.id = rq.subject_id
        left join chat.course sc_course on sc_course.id = js.course_id
        left join chat.lesson_group_member gm on gm.id = rq.lesson_group_member_id
        left join chat.lesson_group g on g.id = gm.group_id
       where p.voided_at is null and ${where}`;
  }

  private toRow(r: PayRaw): PayRow {
    return {
      source: 'payment', paymentId: r.payment_id, packageKey: r.package_key, familyId: r.family_id, learnerId: r.learner_id,
      trialLessonId: r.trial_lesson_id, childName: r.child_name, paidOn: r.paid_on, amountMinor: Number(r.amount_minor),
      refundedMinor: Number(r.refunded_minor), currency: r.currency, department: r.department, creditedSupervisorId: r.credited,
      planMonths: r.plan_months, lessonsIncluded: r.lessons_included, addedSubjectId: r.added_subject_id,
      addedSubjectName: r.added_subject_name, groupName: r.group_name, instalment: r.instalment,
    };
  }

  /** The whole month for one viewer. Reads are batched: no query per student. */
  async compute(actorId: string, monthQuery: string | undefined): Promise<{ month: string; report: Report; rate: { egpPerUsd: number; date: string; source: string } | null }> {
    const w = await this.reader(actorId);
    const month = await this.monthParam(monthQuery);
    const { start, end } = monthRange(month);
    const org = w.orgId;

    const monthRaw = await this.payRows(Prisma.sql`p.organization_id = ${org}::uuid and p.paid_on >= ${start}::date and p.paid_on < ${end}::date`);
    const rows: PayRow[] = monthRaw.map((r) => this.toRow(r));
    // Matched Stripe charges that are not a Chat payment: money in, but no student behind them.
    const stripe = await this.prisma.$queryRaw<{ id: string; family_id: string | null; paid_on: string; amount_minor: bigint; refunded_minor: bigint; currency: string; department: 'sales' | 'operations' }[]>`
      select m.id::text, m.family_id::text, to_char(m.paid_on, 'YYYY-MM-DD') as paid_on, m.amount_minor, m.refunded_minor, m.currency, m.department
        from chat.money_in_v m
       where m.source = 'stripe' and m.organization_id = ${org}::uuid and m.paid_on >= ${start}::date and m.paid_on < ${end}::date and m.department is not null`;
    for (const s of stripe) {
      rows.push({
        source: 'stripe', paymentId: s.id, packageKey: `stripe:${s.id}`, familyId: s.family_id, learnerId: null, trialLessonId: null, childName: null,
        paidOn: s.paid_on, amountMinor: Number(s.amount_minor), refundedMinor: Number(s.refunded_minor), currency: s.currency,
        department: s.department, creditedSupervisorId: null, planMonths: null, lessonsIncluded: null, addedSubjectId: null,
        addedSubjectName: null, groupName: null, instalment: false,
      });
    }

    const paymentRows = rows.filter((r) => r.source === 'payment');
    const learnerIds = [...new Set(paymentRows.flatMap((r) => (r.learnerId ? [r.learnerId] : [])))];
    const familyIds = [...new Set(paymentRows.flatMap((r) => (r.familyId ? [r.familyId] : [])))];
    const trialIds = [...new Set(paymentRows.flatMap((r) => (r.trialLessonId ? [r.trialLessonId] : [])))];

    // Every earlier payment of those families: the history a package's type is decided from.
    const historyRaw = familyIds.length === 0 && trialIds.length === 0 ? [] : await this.payRows(Prisma.sql`
      p.organization_id = ${org}::uuid and p.paid_on < ${end}::date
      and (p.family_id = any(${familyIds}::uuid[]) or p.trial_lesson_id = any(${trialIds}::uuid[]))`);
    const history = historyRaw.map((r) => this.toRow(r));
    const histLearners = [...new Set(history.flatMap((r) => (r.learnerId ? [r.learnerId] : [])))];

    const facts = await this.learnerFacts(histLearners);
    const mainPackages = new Map<string, string>(); // learner|day pairs whose last lesson is needed
    const pairs: { learnerId: string; day: string }[] = [];
    {
      const firstOf = new Map<string, { learnerId: string | null; day: string }>();
      for (const r of history) {
        const cur = firstOf.get(r.packageKey);
        if (!cur || r.paidOn < cur.day) firstOf.set(r.packageKey, { learnerId: r.learnerId ?? cur?.learnerId ?? null, day: r.paidOn });
        else if (!cur.learnerId && r.learnerId) cur.learnerId = r.learnerId;
      }
      for (const v of firstOf.values()) if (v.learnerId && !mainPackages.has(`${v.learnerId}|${v.day}`)) {
        mainPackages.set(`${v.learnerId}|${v.day}`, v.day);
        pairs.push({ learnerId: v.learnerId, day: v.day });
      }
    }
    const lastLessons = await this.lastLessons(pairs);
    const packages = classifyPackages(history, facts, (l, d) => lastLessons.get(`${l}|${d}`) ?? null);
    // The month's rows of a package come from the same history; a Stripe row has no package of its own.

    const overdue = await this.overdue(org, end, await this.today());
    const staffIds = new Set<string>();
    for (const r of rows) if (r.creditedSupervisorId) staffIds.add(r.creditedSupervisorId);
    for (const f of facts.values()) if (f.trialSupervisorId) staffIds.add(f.trialSupervisorId);
    for (const o of overdue) if (o.supervisorId) staffIds.add(o.supervisorId);
    const staff = await this.staffEntries([...staffIds]);

    const rate = await this.payroll.egpRateInfo(org, `${month}-01`);
    const perUsd = perUsdFor(rate?.egpPerUsd ?? null, FIXED_PER_USD);
    const report = buildReport({ month, rows, packages, facts, staff, overdue, perUsd, scope: w.scope });
    return { month, report, rate };
  }

  private async learnerFacts(ids: readonly string[]): Promise<Map<string, LearnerFacts>> {
    const out = new Map<string, LearnerFacts>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{
      id: string; name: string; family_id: string; family_name: string | null; main_subject: string | null; has_enrolment: boolean;
      trial_lesson: string | null; trial_sup: string | null; carried: boolean; current_sup: string | null;
    }[]>`
      select l.id::text, l.name, l.family_id::text, f.display_name as family_name, c.name as main_subject,
             (e.id is not null) as has_enrolment, e.lesson_id::text as trial_lesson, chat.trial_supervisor(e.lesson_id)::text as trial_sup,
             exists (select 1 from chat.learner_subscription s where s.learner_id = l.id and s.source = 'carried_over' and s.voided_at is null) as carried,
             ls.supervisor_id::text as current_sup
        from chat.learner l
        left join chat.family f on f.id = l.family_id
        left join chat.learner_enrollment en on en.learner_id = l.id
        left join chat.course c on c.id = en.course_id
        left join chat.learner_supervision ls on ls.learner_id = l.id
        left join lateral (select x.id, x.lesson_id from chat.student_enrolment x where l.id = any (x.learner_ids) order by x.assigned_at, x.id limit 1) e on true
       where l.id = any(${[...ids]}::uuid[])`;
    for (const r of rows) {
      out.set(r.id, {
        learnerId: r.id, name: r.name, familyId: r.family_id, familyName: r.family_name, mainSubject: r.main_subject,
        trialOrigin: r.trial_lesson !== null, trialSupervisorId: r.trial_sup, carriedOver: r.carried, loadedBefore: !r.has_enrolment,
        currentSupervisorId: r.current_sup,
      });
    }
    return out;
  }

  /** The day of each student's last HELD lesson before a day (private lessons only). */
  private async lastLessons(pairs: readonly { learnerId: string; day: string }[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    if (pairs.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ learner_id: string; day: string; last_on: string | null }[]>`
      select t.learner_id::text, t.day::text, (
               select to_char(max((l.starts_at at time zone ${ACADEMY_ZONE})::date), 'YYYY-MM-DD') from chat.lesson l
                where l.learner_id = t.learner_id and l.outcome = 'held' and l.kind = 'regular' and l.group_id is null
                  and (l.starts_at at time zone ${ACADEMY_ZONE})::date < t.day) as last_on
        from unnest(${pairs.map((p) => p.learnerId)}::uuid[], ${pairs.map((p) => p.day)}::date[]) as t(learner_id, day)`;
    for (const r of rows) if (r.last_on) out.set(`${r.learner_id}|${r.day}`, r.last_on);
    return out;
  }

  /** Instalments due by the end of the month (or today) and not collected by then. They belong to the student's supervisor NOW. */
  private async overdue(org: string, end: string, today: string): Promise<OverdueRow[]> {
    const rows = await this.prisma.$queryRaw<{
      id: string; learner_id: string | null; child_name: string | null; family_name: string | null; amount_minor: bigint; currency: string; due_on: string; sup: string | null;
    }[]>`
      select i.id::text, e.lid::text as learner_id, l.name as child_name, f.display_name as family_name, i.amount_minor, i.currency,
             to_char(i.due_date, 'YYYY-MM-DD') as due_on, ls.supervisor_id::text as sup
        from chat.family_instalment i
        left join chat.family f on f.id = i.family_id
        left join lateral (select coalesce(i.learner_id, (select x.id from chat.learner x where x.family_id = i.family_id
                              and (select count(*) from chat.learner y where y.family_id = i.family_id) = 1 limit 1)) as lid) e on true
        left join chat.learner l on l.id = e.lid
        left join chat.learner_supervision ls on ls.learner_id = e.lid
       where i.organization_id = ${org}::uuid and i.voided_at is null
         and i.due_date < ${end}::date and i.due_date <= ${today}::date
         and (i.paid_on is null or i.paid_on >= ${end}::date)`;
    return rows.map((r) => ({
      instalmentId: r.id, learnerId: r.learner_id, childName: r.child_name, familyName: r.family_name, amountMinor: Number(r.amount_minor),
      currency: r.currency, dueOn: r.due_on, supervisorId: r.sup,
    }));
  }

  private async staffEntries(ids: readonly string[]): Promise<Map<string, StaffEntry>> {
    const out = new Map<string, StaffEntry>();
    if (ids.length === 0) return out;
    const rows = await this.prisma.$queryRaw<{ id: string; name: string; dept_id: string | null; dept_kind: string | null; dept_name: string | null }[]>`
      select s.id::text, s.name, d.id::text as dept_id, d.kind as dept_kind, d.display_name as dept_name
        from chat.staff s
        left join lateral (select d2.* from chat.department_member m join chat.department d2 on d2.id = m.department_id
                            where m.staff_id = s.id order by d2.kind, d2.id limit 1) d on true
       where s.id = any(${[...ids]}::uuid[])`;
    for (const r of rows) out.set(r.id, { name: r.name, department: r.dept_id ? { id: r.dept_id, kind: r.dept_kind ?? '', name: r.dept_name ?? '' } : null });
    return out;
  }

  // ---- The two reads -------------------------------------------------

  async list(actorId: string, month: string | undefined) {
    const { month: m, report, rate } = await this.compute(actorId, month);
    return {
      month: m,
      firstMonth: FIRST_MONTH,
      rate,
      rows: report.rows,
      total: report.total,
      undecided: report.undecided,
      paidByCurrency: report.paidByCurrency,
    };
  }

  async detail(actorId: string, staffId: string, month: string | undefined) {
    if (!/^[0-9a-f-]{36}$/i.test(staffId)) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    const { month: m, report, rate } = await this.compute(actorId, month);
    const d = report.details.get(staffId);
    if (!d) throw new CommError(CommErrorCode.FINANCE_NOT_FOUND, 'not found', 404);
    return { month: m, rate, detail: d };
  }
}
