import { lengthMarker } from './length-marker';
import { Injectable, Optional } from '@nestjs/common';
import { packageLockEnforced } from '../platform/subscription-lock';
import { loadSubjectTags, subjectPart } from '../student-subjects/subject-tags';
import { addedSubjectPackages } from '../student-subjects/subject-packages';
import { PermissionService } from '../platform/permissions/permission.service';
import { PrismaService } from '../platform/prisma.service';
import { AuthorizationService } from '../platform/authorization.service';
import { CommError, CommErrorCode } from '../platform/errors';
import type { Actor } from '../platform/types';
import { scopeCovers } from '../platform/teacher-scope';
import { ConversationService } from '../communication/conversations/conversation.service';
import { ActorKind } from '../communication/contracts/vocab';
import { childSubscriptions, academyToday } from '../billing/subscription-reads';
import { NOT_LIVE_MAKEUP_OUTCOMES } from '../communication/messages/owed-makeup';
import { LessonService, MAKEUP_CAUSES } from './lesson.service';
import { NOT_A_MOVED_ORIGINAL, supersededSuspended } from './lesson-listing';
import { LessonReasonService, type ReasonRef } from './lesson-reason.service';

/** What a lesson is, for the supervisor's panel -- one plain state per lesson, derived here and nowhere on screen. */
export type PanelState =
  | 'upcoming' | 'waiting_report' | 'counted' | 'not_counted' | 'returned' | 'makeup_owed' | 'made_up'
  | 'paused' | 'moved' | 'cancelled' | 'voided';

/** Outcomes a counting decision cannot touch (nothing counts either way). */
const NO_COUNTING = new Set(['voided', 'rescheduled', 'suspended']);
const PANEL_FROM_DAYS = 90;
const PANEL_AHEAD_DAYS = 14;
const MAX_LESSONS = 200;

interface Raw {
  id: string;
  counts: boolean;
  default_counts: boolean;
  owes_makeup: boolean;
  makeup_booked: boolean;
  ordinal: number | null;
  allowance: number | null;
}

/**
 * PD-63 stage 4: what the supervisor's lesson panel shows -- the package, every lesson with the state it is in, its basis, its
 * reason, the apology position -- and the cross-student list. Everything on it is the database's answer
 * (chat.lesson_counts, chat.lesson_owes_makeup, chat.apology_position, the ledger); this only joins and names it.
 * Staff who stand to the child as its supervisor or the Teachers department (the lesson-standing rule) read it; a parent, a
 * teacher or any other staff member is refused.
 */
@Injectable()
export class LessonPanelService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly lessons: LessonService,
    private readonly reasons: LessonReasonService,
    // Whether the caller holds `lessons.manage` -- the key POST /lessons/:id/counting asks. Optional: built from prisma when absent.
    @Optional() permissions?: PermissionService,
  ) {
    this.permissions = permissions ?? new PermissionService(prisma);
  }

  private readonly permissions: PermissionService;

  /** The children of one staff actor's lesson authority among `learners`. */
  private async visible<T extends { id: string; teacherId: string | null; familyId: string; organizationId: string }>(actor: Actor, learners: T[]): Promise<T[]> {
    if (actor.kind !== ActorKind.STAFF) throw new CommError(CommErrorCode.LESSON_DENIED, 'the lesson panel is for staff');
    const now = new Date();
    const [teachers, supervised] = await Promise.all([this.lessons.teachersFacts(actor), this.lessons.supervisedLearnerIds(actor, now)]);
    const supervisedSet = new Set(supervised);
    return learners.filter((l) => {
      const standing = this.authz.lessonStanding(
        actor,
        { organizationId: l.organizationId, teacherId: l.teacherId ?? '', familyId: l.familyId },
        { teachersDepartment: teachers.department && scopeCovers(teachers.scope, l.teacherId), supervisesLearner: supervisedSet.has(l.id) },
      );
      return standing === 'manager' || standing === 'supervisor';
    });
  }

  /** The panel of one conversation: each child it is about, their package and their lessons. */
  async forConversation(actorId: string, conversationId: string) {
    const { conversation } = await this.conversations.readWithMembers(conversationId, actorId);
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) throw new CommError(CommErrorCode.LESSON_DENIED, 'the lesson panel is for staff');
    const ids = await this.lessons.learnersOf(conversation);
    const learners = await this.visible(
      actor,
      ids.length === 0 ? [] : await this.prisma.learner.findMany({
        where: { id: { in: ids }, organizationId: conversation.organizationId },
        select: { id: true, name: true, teacherId: true, familyId: true, organizationId: true },
        orderBy: { name: 'asc' },
      }),
    );
    const month = (await academyMonth(this.prisma));
    // The route reads on lessons.view; the three actions are lessons.manage's -- a reader without it is shown no action at all.
    const canAct = await this.permissions.has(actor, 'lessons.manage');
    const children = [];
    for (const l of learners) children.push(await this.child(l, month, canAct));
    return { canAct, children };
  }

  private async child(l: { id: string; name: string; familyId: string }, month: string, canAct: boolean) {
    const today = await academyToday(this.prisma);
    const [sub] = await childSubscriptions(this.prisma, l.familyId, [l.id]);
    const from = new Date(Date.now() - PANEL_FROM_DAYS * 86_400_000);
    const to = new Date(Date.now() + PANEL_AHEAD_DAYS * 86_400_000);
    // Real lessons only: a moved original is hidden (the new lesson says where it came from), and a pause row whose
    // slot a live lesson holds again is history. Counting is untouched: it reads the database, not this list.
    const org = await this.prisma.learner.findUnique({ where: { id: l.id }, select: { organizationId: true } });
    const superseded = org ? await supersededSuspended(this.prisma, { organizationId: org.organizationId, learnerId: l.id, from, to }) : [];
    const rows = await this.prisma.lesson.findMany({
      where: {
        learnerId: l.id, kind: { not: 'trial' }, startsAt: { gte: from, lt: to },
        AND: [NOT_A_MOVED_ORIGINAL], ...(superseded.length > 0 ? { id: { notIn: superseded } } : {}),
      },
      include: {
        report: { select: { deletedAt: true, lessonNumber: true, lessonTotal: true } }, teacher: { select: { id: true, name: true } },
        movedFromLesson: { select: { startsAt: true } },
      },
      orderBy: { startsAt: 'desc' },
      take: MAX_LESSONS,
    });
    const ids = rows.map((r) => r.id);
    const raws = ids.length === 0 ? [] : await this.prisma.$queryRaw<Raw[]>`
      SELECT l.id::text AS id,
             chat.lesson_counts(l) AS counts,
             chat.lesson_counts_default(l.kind, l.outcome, l.absence_basis) AS default_counts,
             (l.outcome IS NOT NULL AND chat.lesson_owes_makeup(l.id, ${[...MAKEUP_CAUSES]}::text[])) AS owes_makeup,
             EXISTS (SELECT 1 FROM chat.lesson m
                      WHERE m.makeup_for = l.id AND m.kind = 'makeup'
                        AND (m.outcome IS NULL OR m.outcome <> ALL (${[...NOT_LIVE_MAKEUP_OUTCOMES]}::text[]))) AS makeup_booked,
             p.ordinal, p.allowance
        FROM chat.lesson l
        LEFT JOIN LATERAL chat.apology_position(l.id) p ON true
       WHERE l.id = ANY(${ids}::uuid[])`;
    const rawOf = new Map(raws.map((r) => [r.id, r]));
    const decisions = ids.length === 0 ? [] : await this.prisma.lessonCountDecision.findMany({
      where: { lessonId: { in: ids } },
      orderBy: [{ decidedAt: 'desc' }, { id: 'desc' }],
    });
    const decisionOf = new Map<string, (typeof decisions)[number]>();
    for (const d of decisions) {
      const lesson = rows.find((r) => r.id === d.lessonId);
      if (lesson && d.lessonOutcome === lesson.outcome && !decisionOf.has(d.lessonId)) decisionOf.set(d.lessonId, d);
    }
    const countingReasons = await this.reasons.findMany('counting', 'supervisor', [...new Set([...decisionOf.values()].map((d) => d.reasonCode))]);
    const studentReasons = await this.reasons.findMany('absence', 'student', rows.map((r) => r.excuseCategory));
    const teacherReasons = await this.reasons.findMany('absence', 'teacher', rows.map((r) => r.excuseCategory));
    // PD-79: the length change in force on each lesson (a merge names the lesson it removed from the list).
    const liveChanges = ids.length === 0 ? [] : await this.prisma.lessonLengthChange.findMany({
      where: { lessonId: { in: ids }, undoneAt: null },
      include: { mergedLesson: { select: { id: true, startsAt: true, endsAt: true } } },
    });
    const changeOf = new Map(liveChanges.map((c) => [c.lessonId, c]));
    const now = Date.now();
    // PD-97: each lesson names its subject, only for a student who has added subjects.
    const subjectTags = await loadSubjectTags(this.prisma, [l.id]);
    const lessons = rows.map((r) => {
      const raw = rawOf.get(r.id)!;
      const decision = decisionOf.get(r.id) ?? null;
      const teacherSide = r.outcome === 'teacher_apology' || r.outcome === 'teacher_no_show';
      const reason: ReasonRef | null = r.excuseCategory ? (teacherSide ? teacherReasons : studentReasons).get(r.excuseCategory) ?? null : null;
      const state = panelState({
        outcome: r.outcome, startsAt: r.startsAt, endsAt: r.endsAt, now,
        counts: raw.counts, defaultCounts: raw.default_counts, decision: decision?.decision ?? null,
        owesMakeup: raw.owes_makeup, makeupBooked: raw.makeup_booked,
      });
      const countable = (r.kind === 'regular' || r.kind === 'makeup') && r.outcome !== null && !NO_COUNTING.has(r.outcome) && r.absenceBasis !== 'teacher_apology';
      return {
        id: r.id,
        ...subjectPart(subjectTags, l.id, r.subjectId),
        kind: r.kind,
        startsAt: r.startsAt.toISOString(),
        endsAt: r.endsAt.toISOString(),
        // PD-79: package lessons this lesson is (2 when merged), its minutes, and the label a report of it carries.
        weight: r.weight,
        minutes: Math.round((r.endsAt.getTime() - r.startsAt.getTime()) / 60_000),
        originalMinutes: r.originalMinutes,
        lengthMarker: lengthMarker(r, r.report ? { n: r.report.lessonNumber, m: r.report.lessonTotal } : null),
        lengthChange: (() => {
          const c = changeOf.get(r.id);
          return c
            ? {
                kind: c.kind, scope: c.scope, batchId: c.batchId, changedAt: c.changedAt.toISOString(),
                mergedLesson: c.mergedLesson ? { id: c.mergedLesson.id, startsAt: c.mergedLesson.startsAt.toISOString() } : null,
              }
            : null;
        })(),
        // Where a moved lesson was before (its original is hidden from the list); null for a lesson never moved.
        movedFromStartsAt: r.movedFromLesson?.startsAt.toISOString() ?? null,
        teacher: { id: r.teacher.id, name: r.teacher.name },
        outcome: r.outcome,
        state,
        counts: raw.counts,
        absenceBasis: r.absenceBasis,
        reason: reason ? { code: reason.code, labelAr: reason.labelAr, labelEn: reason.labelEn } : null,
        decision: decision
          ? {
              decision: decision.decision,
              note: decision.reasonNote,
              decidedAt: decision.decidedAt.toISOString(),
              reason: pick(countingReasons.get(decision.reasonCode)),
            }
          : null,
        apologyPosition: raw.ordinal === null ? null : { ordinal: raw.ordinal, allowance: raw.allowance },
        // What a supervisor may do to this lesson now: the three actions of POST /lessons/:id/counting.
        acts: {
          count: canAct && countable && !raw.counts,
          notCount: canAct && countable && raw.counts,
          rewrite: canAct && (r.outcome === 'held' || (r.outcome === null && r.endsAt.getTime() < now)),
          // PD-79: "تغيير مدة الحصة" (merge / extend) and its undo. The server decides again, by the person's standing.
          changeLength: canAct && (r.kind === 'regular' || r.kind === 'makeup') && (r.outcome === null || r.outcome === 'held' || r.outcome === 'student_no_show') && !changeOf.has(r.id),
          undoLength: canAct && changeOf.has(r.id),
        },
      };
    });
    const apologiesThisMonth = await this.apologiesIn(l.id, month);
    const closed = (await this.prisma.$queryRaw<Array<{ c: boolean }>>`SELECT chat.learner_package_closed(${l.id}::uuid) AS c`)[0]?.c === true;
    // PD-63 stage 5: the child's study paused for a date range, and the days the package window moves by.
    const pauses = await this.prisma.learnerSuspension.findMany({
      where: { learnerId: l.id, kind: 'temporary' },
      orderBy: { startsOn: 'desc' },
      take: 50,
    });
    const active = pauses.find((p) => p.status === 'active') ?? null;
    const pausedDays = sub?.current
      ? pausedDaysOf(pauses.map((p) => ({
          startsOn: p.startsOn.toISOString().slice(0, 10),
          returnOn: p.returnOn ? p.returnOn.toISOString().slice(0, 10) : null,
          endedOn: p.endedAt ? p.endedAt.toISOString().slice(0, 10) : null,
        })), sub.current.startsOn)
      : 0;
    const endsOn = sub?.current ? endOf(sub.current.startsOn, sub.current.planMonths) : null;
    return {
      learner: { id: l.id, name: l.name },
      package: sub && sub.current
        ? {
            lessonsIncluded: sub.lessonsIncluded,
            lessonsUsed: sub.lessonsUsed,
            lessonsLeft: sub.lessonsLeft,
            startsOn: sub.current.startsOn,
            endsOn,
            // The days this package was paused for: the window runs that many days longer.
            pausedDays,
            endsOnWithPauses: endsOn && pausedDays > 0 ? addDays(endsOn, pausedDays) : endsOn,
            planMonths: sub.current.planMonths,
            state: sub.state,
            // PD-63 stage 4: no lessons left (the state), and whether the group is actually closed to the family (the switch).
            finished: closed || (active !== null && sub.lessonsLeft !== null && sub.lessonsLeft <= 0),
            groupClosed: closed && packageLockEnforced(),
            today,
          }
        : null,
      // The pause in force or coming (a temporary one); null when none. The supervisor ends or moves it from here.
      pause: active
        ? {
            id: active.id,
            startsOn: active.startsOn.toISOString().slice(0, 10),
            returnOn: active.returnOn ? active.returnOn.toISOString().slice(0, 10) : null,
            reasonCode: active.reasonCode,
            note: active.note,
            state: active.startsOn.toISOString().slice(0, 10) > today ? 'upcoming' : 'active',
          }
        : null,
      apologies: apologiesThisMonth,
      lessons,
      // PD-97: the packages of the student's ADDED subjects (absent for a student with one subject).
      ...(subjectTags.primary.has(l.id) ? { subjectPackages: (await addedSubjectPackages(this.prisma, [l.id])).get(l.id) ?? [] } : {}),
    };
  }

  /** This month's apologies of one child, and the allowance they count against. */
  private async apologiesIn(learnerId: string, month: string): Promise<{ used: number; allowance: number; month: string }> {
    const [r] = await this.prisma.$queryRaw<Array<{ used: number; allowance: number }>>`
      SELECT (SELECT count(*)::int FROM chat.lesson o
               WHERE o.learner_id = ${learnerId}::uuid AND o.kind <> 'trial'
                 AND o.absence_basis IN ('apology_within_allowance', 'apology_over_allowance')
                 AND chat.academy_month(o.starts_at) = ${month}::date) AS used,
             chat.config_num('lessons.apology_allowance_per_month')::int AS allowance`;
    return { used: r?.used ?? 0, allowance: r?.allowance ?? 0, month: month.slice(0, 7) };
  }

  /** Every child with a package in the actor's authority: remaining lessons, this month's apologies, what waits on someone. */
  async overview(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) throw new CommError(CommErrorCode.LESSON_DENIED, 'the lesson panel is for staff');
    const withPackage = await this.prisma.learnerSubscription.findMany({
      where: { organizationId: actor.organizationId, voidedAt: null }, distinct: ['learnerId'], select: { learnerId: true },
    });
    const candidates = await this.prisma.learner.findMany({
      where: { organizationId: actor.organizationId, id: { in: withPackage.map((r) => r.learnerId) } },
      select: { id: true, name: true, teacherId: true, familyId: true, organizationId: true },
      orderBy: { name: 'asc' },
      take: 1000,
    });
    const learners = await this.visible(actor, candidates);
    if (learners.length === 0) return { children: [] };
    const ids = learners.map((l) => l.id);
    const month = await academyMonth(this.prisma);
    const waiting = await this.prisma.$queryRaw<Array<{ learner_id: string; no_report: number; pending_rulings: number; owed_makeups: number }>>`
      SELECT l.learner_id::text AS learner_id,
             count(*) FILTER (WHERE l.outcome IS NULL AND l.ends_at < now() AND l.kind IN ('regular', 'makeup'))::int AS no_report,
             count(*) FILTER (WHERE EXISTS (SELECT 1 FROM chat.lesson_ruling r
                                             WHERE r.lesson_id = l.id AND r.kind = 'late_apology' AND r.decision IS NULL))::int AS pending_rulings,
             count(*) FILTER (WHERE l.outcome IS NOT NULL AND chat.lesson_owes_makeup(l.id, ${[...MAKEUP_CAUSES]}::text[]))::int AS owed_makeups
        FROM chat.lesson l
       WHERE l.learner_id = ANY(${ids}::uuid[]) AND l.kind <> 'trial' AND l.starts_at > now() - make_interval(days => ${PANEL_FROM_DAYS}::int)
       GROUP BY l.learner_id`;
    const waitOf = new Map(waiting.map((w) => [w.learner_id, w]));
    const apologies = await this.prisma.$queryRaw<Array<{ learner_id: string; used: number }>>`
      SELECT o.learner_id::text AS learner_id, count(*)::int AS used FROM chat.lesson o
       WHERE o.learner_id = ANY(${ids}::uuid[]) AND o.kind <> 'trial'
         AND o.absence_basis IN ('apology_within_allowance', 'apology_over_allowance')
         AND chat.academy_month(o.starts_at) = ${month}::date
       GROUP BY o.learner_id`;
    const apologyOf = new Map(apologies.map((a) => [a.learner_id, a.used]));
    const closedRows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT x::text AS id FROM unnest(${ids}::uuid[]) AS x WHERE chat.learner_package_closed(x)`;
    const closedSet = new Set(closedRows.map((c) => c.id));
    const [{ allowance }] = await this.prisma.$queryRaw<Array<{ allowance: number }>>`SELECT chat.config_num('lessons.apology_allowance_per_month')::int AS allowance`;
    const families = [...new Set(learners.map((l) => l.familyId))];
    const subs = new Map<string, Awaited<ReturnType<typeof childSubscriptions>>[number]>();
    for (const f of families) {
      for (const s of await childSubscriptions(this.prisma, f, learners.filter((l) => l.familyId === f).map((l) => l.id))) subs.set(s.child.id, s);
    }
    return {
      allowance,
      month: month.slice(0, 7),
      children: learners.map((l) => {
        const s = subs.get(l.id);
        const w = waitOf.get(l.id);
        const waits = { noReport: w?.no_report ?? 0, pendingRulings: w?.pending_rulings ?? 0, owedMakeups: w?.owed_makeups ?? 0 };
        return {
          learner: { id: l.id, name: l.name },
          lessonsIncluded: s?.lessonsIncluded ?? null,
          lessonsLeft: s?.lessonsLeft ?? null,
          state: s?.state ?? 'open',
          finished: closedSet.has(l.id),
          groupClosed: closedSet.has(l.id) && packageLockEnforced(),
          apologiesThisMonth: apologyOf.get(l.id) ?? 0,
          waiting: { ...waits, total: waits.noReport + waits.pendingRulings + waits.owedMakeups },
        };
      }),
    };
  }
}

function pick(r: ReasonRef | undefined): { code: string; labelAr: string; labelEn: string } | null {
  return r ? { code: r.code, labelAr: r.labelAr, labelEn: r.labelEn } : null;
}

async function academyMonth(prisma: PrismaService): Promise<string> {
  const [r] = await prisma.$queryRaw<Array<{ m: string }>>`SELECT chat.academy_month(now())::text AS m`;
  return r!.m;
}

/** `date` plus `n` days (YYYY-MM-DD). */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/**
 * PD-63 stage 5: how many days a package was paused for -- every temporary pause that began on or after the package's first day,
 * from its start to its return date, or to the day it was ended when that came first. Pure.
 */
export function pausedDaysOf(
  pauses: Array<{ startsOn: string; returnOn: string | null; endedOn: string | null }>,
  packageStartsOn: string,
): number {
  let days = 0;
  for (const p of pauses) {
    if (p.returnOn === null || p.startsOn < packageStartsOn) continue;
    const until = p.endedOn !== null && p.endedOn < p.returnOn ? p.endedOn : p.returnOn;
    days += Math.max(0, Math.round((Date.parse(`${until}T00:00:00Z`) - Date.parse(`${p.startsOn}T00:00:00Z`)) / 86_400_000));
  }
  return days;
}

/** The last day a package covers: its start plus its months, less a day; null for an open-ended one. */
export function endOf(startsOn: string, planMonths: number | null): string | null {
  if (!planMonths) return null;
  const d = new Date(`${startsOn}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + planMonths);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/** One plain state for a lesson, from what the database answered. Pure. */
export function panelState(i: {
  outcome: string | null; startsAt: Date; endsAt: Date; now: number;
  counts: boolean; defaultCounts: boolean; decision: string | null; owesMakeup: boolean; makeupBooked: boolean;
}): PanelState {
  if (i.outcome === null) return i.startsAt.getTime() > i.now ? 'upcoming' : 'waiting_report';
  if (i.outcome === 'voided') return 'voided';
  if (i.outcome === 'rescheduled') return 'moved';
  if (i.outcome === 'suspended') return 'paused';
  if (i.outcome === 'admin_cancelled') return i.owesMakeup ? 'makeup_owed' : i.makeupBooked ? 'made_up' : 'cancelled';
  if (i.counts) return 'counted';
  if (i.decision === 'not_counted' && i.defaultCounts) return 'returned';
  if (i.makeupBooked) return 'made_up';
  if (i.owesMakeup) return 'makeup_owed';
  return 'not_counted';
}
