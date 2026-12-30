import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { Prisma, TeacherViolation } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ALL_TEACHERS, pageRowVisible, scopeCovers, type PageScope } from '../platform/teacher-scope';
import { PermissionService } from '../platform/permissions/permission.service';
import { complaintAbout, familiesOfComplaints } from '../teacher-file/complaint-family';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { CommEvent } from '../communication/contracts/events';
import { ActorKind, CardKind } from '../communication/contracts/vocab';
import { dashboardTile, type DashboardTile } from '../dashboard/dashboard-tile';
import { CardPoster } from '../supervision/card-poster';
import { SupervisionConversationService } from '../supervision/supervision-conversation.service';
import { renderPd012CardBody, type CardLanguage } from '../supervision/pd012-cards';
import { LessonService } from '../lessons/lesson.service';
import { lessonPosition } from '../billing/subscription-reads';
import { TrialService } from '../lessons/trial.service';
import { daysBetween, isoDate, todayIn } from '../leave/leave.service';
import { DECISIONS, Decision, decisionForStep, isSuspension, needsReason, stepsOf } from './ladder';

type Tx = Prisma.TransactionClient;

const MAX_TEXT = 1000;
const MONTH_RE = /^\d{4}-\d{2}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_TIME_ZONE = 'Africa/Cairo';

/** The lists of the Teacher Supervision page (PD-26), by what happened. */
const KIND_FILTERS = {
  late: ['late'],
  cancellations: ['teacher_apology', 'teacher_no_show'],
  absences: ['teacher_apology', 'teacher_no_show', 'absence'],
  complaints: ['complaint'],
} as const;

/**
 * PD-12 S2: the teacher discipline ladder.
 *
 * Violations are recorded by the database itself -- a trigger writes one the
 * moment a lesson closes `teacher_apology` or `teacher_no_show` -- or by the
 * Teachers department recording a held lesson as late (from
 * `teacher.late_threshold_minutes`). Each one is decided ONCE by a person:
 *
 *   warning                a card in the teacher's supervision conversation
 *   first/second deduction the card, and `teacher.deduction_applied` to Core
 *                          payroll -- the amount is payroll's, never typed here
 *   temporary suspension   PD-11 days off for the window (so make-up booking
 *                          skips it; they never count against leave), the
 *                          card, `teacher.suspended` to Core/HR; open lessons in
 *                          the window are cancelled for the families
 *   permanent suspension   refused while the teacher still has students (move
 *                          them first, PD-11 transfer); their open lessons are
 *                          cancelled FIRST, while the teacher is still live (a
 *                          trial's card goes to the teacher's trial group, which
 *                          needs one) -- if any cannot be, nothing is decided;
 *                          then, in one transaction that refuses over any lesson
 *                          still open, the card, `teacher.suspended`, the login
 *                          closed and its waiting codes superseded (as PD-43's
 *                          offboarding), and the teacher deactivated through
 *                          chat.deactivate_principal (RT-032: signed out
 *                          everywhere)
 *   excused                kept on record, no longer counted
 *
 * The suggested step is computed on every read (ladder.ts); choosing anything
 * else needs a reason, and the step that was suggested is stored with the
 * decision.
 */
@Injectable()
export class DisciplineService {
  private readonly logger = new Logger(DisciplineService.name);
  private readonly permissions: PermissionService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly supervision: SupervisionConversationService,
    private readonly cards: CardPoster,
    private readonly lessons: LessonService,
    private readonly outbox: OutboxService,
    private readonly config: AppConfigService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly trials: TrialService,
    @Optional() permissions?: PermissionService,
  ) {
    this.permissions = permissions ?? new PermissionService(prisma);
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  /**
   * The organization's violations: `open` (default -- the "needs decision"
   * queue, oldest first), `decided` or `all`; optionally one month (YYYY-MM),
   * one teacher, and `late` or `cancellations` only.
   */
  async list(actorId: string, query: { state?: string; month?: string; teacherId?: string; kind?: string }) {
    const supervisor = await this.supervisorOrNone(actorId);
    // PD-52 PR-5: Sales reads the lateness on the trials it reads, and nothing else.
    const sales = supervisor ? null : await this.salesPage(actorId);
    const actor = supervisor ?? sales?.actor;
    if (!actor) throw disciplineDenied();
    const state = query.state ?? 'open';
    if (!['open', 'decided', 'all'].includes(state)) throw invalid('state: open | decided | all');
    if (query.month !== undefined && !MONTH_RE.test(query.month)) throw invalid('month: YYYY-MM');
    if (query.teacherId !== undefined && !isUuid(query.teacherId)) throw invalid('teacherId: a uuid');
    if (query.kind !== undefined && !(query.kind in KIND_FILTERS)) throw invalid(`kind: ${Object.keys(KIND_FILTERS).join(' | ')}`);

    // Owner 2026-12-17: Operations and Sales (the clerks) also see every teacher's open and excused
    // lateness and absences -- what they may record and excuse -- and never a ladder step or a decision
    // that is a deduction or a suspension (forClerk). Their own teachers' rows stay whole, as before.
    const clerk = await this.supervision.teacherScope.recordsClerk(actor);
    const everyone = clerk ? await this.clerkRows(actor, { ...query, state }) : [];
    if (sales) return { violations: (await this.dtos(everyone)).map(forClerk) };
    // PD-35: the violations of the teachers in the caller's scope.
    const page = await this.supervision.teacherScope.pageRowsOf(actor);
    const { rows } = await this.listed(actor, page, { ...query, state });
    if (everyone.length === 0) return { violations: await this.dtos(rows) };
    const own = new Set(rows.map((r) => r.id));
    const more = everyone.filter((r) => !own.has(r.id));
    const merged = [...(await this.dtos(rows)), ...(await this.dtos(more)).map(forClerk)];
    return { violations: merged.sort((x, y) => (state === 'open' ? x.occurredAt.localeCompare(y.occurredAt) : y.occurredAt.localeCompare(x.occurredAt))) };
  }

  /** The clerks' rows: every teacher's, but only what is still open or was excused, never an upheld complaint. */
  private async clerkRows(actor: Actor, query: { state: string; month?: string; teacherId?: string; kind?: string }): Promise<TeacherViolation[]> {
    const all: PageScope = { teachers: ALL_TEACHERS, whole: ALL_TEACHERS, learnerIds: new Set(), familyIds: new Set() };
    const { rows } = await this.listed(actor, all, query);
    return rows.filter((r) => r.kind !== 'complaint' && (r.decision === null || r.decision === Decision.EXCUSED));
  }

  /**
   * PD-44: the Dashboard's tiles for the Teacher Supervision page's two
   * decision queues -- Absences (`kind=absences`) and Lateness (`kind=late`),
   * each `state=open` -- as `list` finds them (listed: the same scope, the
   * same 500 candidates, standing() and visible()), so each count is the
   * list's length. `capped` when the candidates reached the list's limit.
   * Staff off the page get no tile; non-staff are refused as there.
   */
  async dashboardCounts(actorId: string): Promise<DashboardTile[]> {
    const actor = await this.supervisorOrNone(actorId);
    if (!actor) return [];
    const page = await this.supervision.teacherScope.pageRowsOf(actor);
    const clerk = await this.supervision.teacherScope.recordsClerk(actor);
    const tile = async (key: string, kind: keyof typeof KIND_FILTERS) => {
      const { rows, candidates } = await this.listed(actor, page, { state: 'open', kind });
      // Owner 2026-12-17: the tile equals the page's list, which also holds a clerk's open rows of every teacher.
      const own = new Set(rows.map((r) => r.id));
      const more = clerk ? (await this.clerkRows(actor, { state: 'open', kind })).filter((r) => !own.has(r.id)) : [];
      const all = [...rows, ...more].sort((x, y) => x.occurredAt.getTime() - y.occurredAt.getTime());
      return dashboardTile(key, all.length, all[0]?.occurredAt ?? null, candidates >= LIST_LIMIT);
    };
    return [await tile('absences.open', 'absences'), await tile('lateness.open', 'late')];
  }

  /** What `list` shows: the page's scope, the filters, LIST_LIMIT candidates, then standing() and visible(). */
  private async listed(
    actor: Actor,
    page: PageScope,
    query: { state: string; month?: string; teacherId?: string; kind?: string },
  ): Promise<{ rows: TeacherViolation[]; candidates: number }> {
    const scope = page.teachers;
    const where: Prisma.TeacherViolationWhereInput = {
      organizationId: actor.organizationId,
      ...(scope.all ? {} : { AND: [{ teacherId: { in: [...scope.teacherIds] } }] }),
      ...(query.state === 'open' ? { decision: null } : query.state === 'decided' ? { decision: { not: null } } : {}),
      ...(query.month ? { month: new Date(`${query.month}-01T00:00:00Z`) } : {}),
      ...(query.teacherId ? { teacherId: query.teacherId } : {}),
      ...(query.kind ? { kind: { in: [...KIND_FILTERS[query.kind as keyof typeof KIND_FILTERS]] } } : {}),
    };
    const found = await this.prisma.teacherViolation.findMany({
      where,
      orderBy: query.state === 'open' ? { occurredAt: 'asc' } : { occurredAt: 'desc' },
      take: LIST_LIMIT,
    });
    return { rows: await this.visible(page, await this.standing(found)), candidates: found.length };
  }

  /** One teacher's month: the count that sets the next step, the violations, and their suspensions. */
  async teacherMonth(actorId: string, teacherId: string, month?: string) {
    const actor = await this.requireSupervisor(actorId);
    const teacher = await this.requireTeacher(actor, teacherId);
    const m = month ?? todayIn(await this.timeZone()).slice(0, 7);
    if (!MONTH_RE.test(m)) throw invalid('month: YYYY-MM');
    const rows = await this.standing(await this.prisma.teacherViolation.findMany({
      where: { teacherId: teacher.id, month: new Date(`${m}-01T00:00:00Z`) },
      orderBy: { occurredAt: 'asc' },
    }));
    // The count is the teacher's (it sets the next step); the rows listed are the caller's (P2-4).
    const counted = rows.filter((r) => r.decision !== Decision.EXCUSED).length;
    const shown = await this.visible(await this.supervision.teacherScope.pageRowsOf(actor), rows);
    const suspensions = await this.prisma.teacherSuspension.findMany({
      where: { teacherId: teacher.id },
      orderBy: { startsOn: 'desc' },
      take: 20,
    });
    return {
      teacher: { id: teacher.id, name: teacher.name, isActive: teacher.isActive && teacher.leftAt === null },
      month: m,
      counted,
      nextStep: decisionForStep(counted + 1),
      violations: await this.dtos(shown),
      suspensions: suspensions.map((s) => ({
        id: s.id,
        kind: s.kind,
        startsOn: isoDate(s.startsOn),
        endsOn: s.endsOn ? isoDate(s.endsOn) : null,
        reason: s.reason,
        createdAt: s.createdAt.toISOString(),
      })),
    };
  }

  // ------------------------------------------------------------------
  // Recording lateness
  // ------------------------------------------------------------------

  async recordLateness(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const supervisor = await this.supervisorOrNone(actorId);
    const sales = supervisor ? null : await this.salesPage(actorId);
    const actor = supervisor ?? sales?.actor;
    if (!actor) throw disciplineDenied();
    if (!isUuid(lessonId)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'lesson not found');
    const lesson = await this.prisma.lesson.findFirst({ where: { id: lessonId, organizationId: actor.organizationId } });
    if (!lesson) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'lesson not found');
    // Owner 2026-12-17: Operations and Sales record lateness on any teacher's held lesson (the database's
    // guard, chat.is_teacher_records_clerk, says the same); everyone else keeps the page's scope.
    if (!(await this.supervision.teacherScope.recordsClerk(actor))) {
      await this.supervision.requireTeacherInPageScope(actor, lesson.teacherId, CommErrorCode.DISCIPLINE_NOT_FOUND);
      // P2-4: an Operations supervisor records lateness on their own families' lessons only.
      if (!pageRowVisible(await this.supervision.teacherScope.pageRowsOf(actor), lesson.teacherId, { learnerId: lesson.learnerId })) {
        throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'lesson not found');
      }
    }
    const minutes = body.minutes;
    if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 240) {
      throw invalid('minutes: a whole number of minutes, 1 to 240');
    }
    const threshold = Number(await this.config.get('teacher.late_threshold_minutes'));
    if (minutes < threshold) {
      throw stateError(`a lesson counts as late from ${threshold} minutes; this is not a violation`);
    }
    const note = textField(body, 'note', false);
    const row = await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.teacherViolation.create({
          data: {
            organizationId: lesson.organizationId,
            teacherId: lesson.teacherId,
            lessonId: lesson.id,
            kind: 'late',
            occurredAt: lesson.startsAt,
            month: new Date(0), // set by the trigger from the lesson, in the academy's month
            lateMinutes: minutes,
            recordedBy: actor.actorId,
            note,
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'teacher.lateness_recorded',
          entity: 'teacher',
          entityId: lesson.teacherId,
          after: { violationId: created.id, lessonId: lesson.id, minutes },
          reason: note ?? 'lateness recorded',
        });
        return created;
      }),
    );
    const [dto] = await this.dtos([row]);
    // Sales never reads the ladder; Operations does for its own families' lessons, and not for another's (clerk).
    const own = !sales && (await this.supervision.teacherScope.recordsClerk(actor))
      ? pageRowVisible(await this.supervision.teacherScope.pageRowsOf(actor), lesson.teacherId, { learnerId: lesson.learnerId, prospectId: lesson.prospectId })
      : !sales;
    return { violation: own ? dto : forClerk(dto!) };
  }

  // ------------------------------------------------------------------
  // PD-26: incidents that are not a lesson's
  // ------------------------------------------------------------------

  /**
   * An absence the teacher never reported, with no lesson to close (a missed
   * meeting, a shift). When there IS a lesson, close it as the teacher's
   * absence instead (POST /lessons/:id/teacher-no-show): that records the
   * violation by itself, and the family is told.
   */
  async recordAbsence(actorId: string, teacherId: string, body: Record<string, unknown>) {
    const supervisor = await this.supervisorOrNone(actorId);
    const actor = supervisor ?? (await this.clerkActor(actorId));
    if (!actor) throw disciplineDenied();
    // Owner 2026-12-17: Operations and Sales record an absence of any teacher of the organization.
    const teacher = (await this.supervision.teacherScope.recordsClerk(actor)) ? await this.requireOrgTeacher(actor, teacherId) : await this.requireTeacher(actor, teacherId);
    const tz = await this.timeZone();
    const day = dateField(body, 'occurredOn');
    if (!day) throw invalid('occurredOn: required, YYYY-MM-DD');
    if (day > todayIn(tz)) throw stateError('an absence is recorded once it has happened');
    const note = textField(body, 'note', true) as string;
    const [{ at }] = await this.prisma.$queryRaw<Array<{ at: Date }>>`
      SELECT (${day}::date::timestamp AT TIME ZONE ${tz}) AS at`;
    const row = await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.teacherViolation.create({
          data: {
            organizationId: teacher.organizationId,
            teacherId: teacher.id,
            kind: 'absence',
            occurredAt: at,
            month: new Date(0), // set by the trigger, in the academy's month
            recordedBy: actor.actorId,
            note,
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'teacher.absence_recorded',
          entity: 'teacher',
          entityId: teacher.id,
          after: { violationId: created.id, occurredOn: day },
          reason: note,
        });
        return created;
      }),
    );
    const [dto] = await this.dtos([row]);
    // Owner 2026-12-17: a clerk reads no ladder step on a teacher outside their own rows.
    const own = supervisor !== null && (!(await this.supervision.teacherScope.recordsClerk(actor)) || pageRowVisible(await this.supervision.teacherScope.pageRowsOf(actor), teacher.id, null));
    return { violation: own ? dto : forClerk(dto!) };
  }

  /**
   * An upheld complaint joins the same monthly ladder as absences and lateness
   * (PD-26): it becomes a violation, decided like any other. Once.
   */
  async upholdComplaint(actorId: string, complaintId: string, body: Record<string, unknown>) {
    const actor = await this.requireSupervisor(actorId);
    if (!isUuid(complaintId)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'complaint not found');
    const complaint = await this.prisma.teacherSupervisionEntry.findFirst({
      where: { id: complaintId, organizationId: actor.organizationId ?? '', kind: 'complaint' },
    });
    if (!complaint) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'complaint not found');
    await this.supervision.requireTeacherInPageScope(actor, complaint.teacherId, CommErrorCode.DISCIPLINE_NOT_FOUND);
    const about = complaintAbout(complaint, await familiesOfComplaints(this.prisma, [complaint]));
    if (!pageRowVisible(await this.supervision.teacherScope.pageRowsOf(actor), complaint.teacherId, about)) {
      throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'complaint not found');
    }
    // PD-52 (review of #374): a complaint entered by mistake is never upheld. The
    // database refuses it too, under the complaint's row lock, so a void and an
    // uphold racing each other cannot both land.
    if (await this.prisma.teacherSupervisionEntry.findFirst({ where: { refersTo: complaint.id, kind: 'entry_void' }, select: { id: true } })) {
      throw stateError('this complaint was voided; it is not upheld');
    }
    const note = textField(body, 'note', false);
    const row = await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.teacherViolation.create({
          data: {
            organizationId: complaint.organizationId,
            teacherId: complaint.teacherId,
            kind: 'complaint',
            complaintEntryId: complaint.id,
            occurredAt: complaint.createdAt, // the trigger sets it from the complaint
            month: new Date(0),
            recordedBy: actor.actorId,
            note,
          },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'teacher.complaint_upheld',
          entity: 'teacher',
          entityId: complaint.teacherId,
          after: { violationId: created.id, complaintId: complaint.id },
          reason: note ?? 'complaint upheld',
        });
        return created;
      }),
    );
    return { violation: (await this.dtos([row]))[0] };
  }

  // ------------------------------------------------------------------
  // Deciding
  // ------------------------------------------------------------------

  async decide(actorId: string, violationId: string, body: Record<string, unknown>) {
    const supervisor = await this.supervisorOrNone(actorId);
    const actor = supervisor ?? (await this.clerkActor(actorId));
    if (!actor) throw disciplineDenied();
    const clerk = await this.supervision.teacherScope.recordsClerk(actor);
    // The route admits the excuse key beside the decide keys; each decision needs its own (as entryKeyAllows does).
    const keys = (await this.permissions.profileOf(actor)).permissions;
    const mayDecide = keys.has('teacher_supervision.record') || keys.has('teacher_attendance.decide');
    const mayExcuse = clerk && keys.has('teacher_attendance.excuse');
    const excusing = body.decision === Decision.EXCUSED;
    if (!mayDecide && !(excusing && mayExcuse)) throw disciplineDenied();
    let violation: TeacherViolation | null = null;
    let outsideOwnRows = false; // a clerk's excuse of a teacher outside their own rows: the answer carries no ladder
    if (supervisor && mayDecide) {
      try {
        violation = await this.load(supervisor, violationId);
      } catch (e) {
        // Outside the page's scope, a clerk still excuses (below); anyone else is refused as before.
        if (!(clerk && excusing && e instanceof CommError && e.code === CommErrorCode.DISCIPLINE_NOT_FOUND)) throw e;
      }
    }
    if (!violation) {
      // Owner 2026-12-17: Operations and Sales excuse a lateness or an absence of any teacher -- that decision, nothing else.
      if (!(clerk && excusing && mayExcuse)) throw disciplineDenied();
      violation = await this.loadForExcuse(actor, violationId);
      outsideOwnRows = true;
    }
    if (violation.decision !== null) throw stateError('this violation has already been decided');
    const decision = body.decision;
    if (typeof decision !== 'string' || !DECISIONS.has(decision)) {
      throw invalid(`decision: one of ${[...DECISIONS].join(', ')}`);
    }
    const step = await this.stepOf(violation);
    const note = textField(body, 'note', false);
    if (needsReason(decision as Decision, step) && !note) {
      throw invalid(
        decision === Decision.EXCUSED ? 'note: say why it is excused' : `note: the suggested step is ${decisionForStep(step)}; say why you chose another`,
      );
    }

    const tz = await this.timeZone();
    const today = todayIn(tz);
    let window: { startsOn: string; endsOn: string | null } | null = null;
    if (decision === Decision.TEMPORARY_SUSPENSION) {
      const days = Number(await this.config.get('teacher.suspension_default_days'));
      const startsOn = dateField(body, 'startsOn') ?? today;
      const endsOn = dateField(body, 'endsOn') ?? daysBetween(startsOn, addDays(startsOn, days - 1)).at(-1)!;
      if (startsOn < today) throw stateError('a suspension starts today or later');
      if (endsOn < startsOn) throw invalid('endsOn: on or after startsOn');
      if (daysBetween(startsOn, endsOn).length > 92) throw invalid('a temporary suspension lasts at most 92 days');
      window = { startsOn, endsOn };
    } else if (decision === Decision.PERMANENT_SUSPENSION) {
      const students = await this.prisma.learner.count({ where: { teacherId: violation.teacherId } });
      if (students > 0) {
        throw stateError(`move this teacher's ${students} student(s) to other teachers first (Schedules › Transfer)`);
      }
      window = { startsOn: today, endsOn: null };
    }

    const colliding = window ? await this.openLessonsIn(violation.teacherId, window, tz) : [];
    if (colliding.length > 0 && body.cancelCollidingLessons !== true) {
      throw new CommError(
        CommErrorCode.DISCIPLINE_LESSONS_COLLIDE,
        `${colliding.length} open lesson(s) fall inside the suspension; decide with cancelCollidingLessons to cancel them`,
        409,
      );
    }

    const teacher = await this.conversations.requireActor(violation.teacherId);
    const context = await this.cardContext(violation);
    const cancelReason = teacher.locale === 'en' ? 'The teacher is suspended' : 'المعلم موقوف';
    const permanent = decision === Decision.PERMANENT_SUSPENSION;

    // A permanent suspension deactivates the teacher, so their lessons are
    // cancelled before it, while they are still live (as PD-43's offboarding).
    // One that cannot be cancelled stops the decision: nothing is deactivated.
    const cancelled: string[] = [];
    if (permanent) {
      const notCancelled = await this.cancelLessons(actorId, violation.teacherId, colliding, cancelReason, cancelled);
      if (notCancelled.length > 0) {
        throw new CommError(
          CommErrorCode.DISCIPLINE_NOT_CANCELLED,
          `${notCancelled.length} lesson(s) could not be cancelled; the teacher is not suspended`,
          409,
          { cancelledLessons: cancelled, notCancelled },
        );
      }
    }

    await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        let suspensionId: string | null = null;
        if (window && isSuspension(decision)) {
          const suspension = await tx.teacherSuspension.create({
            data: {
              organizationId: violation.organizationId,
              teacherId: violation.teacherId,
              kind: decision === Decision.TEMPORARY_SUSPENSION ? 'temporary' : 'permanent',
              startsOn: asDate(window.startsOn),
              endsOn: window.endsOn ? asDate(window.endsOn) : null,
              reason: note ?? `ladder step ${step}`,
              createdBy: actor.actorId,
            },
          });
          suspensionId = suspension.id;
          if (window.endsOn) {
            const already = new Set(
              (await tx.teacherDayOff.findMany({
                where: { teacherId: violation.teacherId, day: { gte: asDate(window.startsOn), lte: asDate(window.endsOn) } },
                select: { day: true },
              })).map((d) => isoDate(d.day)),
            );
            for (const day of daysBetween(window.startsOn, window.endsOn)) {
              if (already.has(day)) continue; // already off (leave, a day off): still unavailable
              await tx.teacherDayOff.create({
                data: {
                  organizationId: violation.organizationId,
                  teacherId: violation.teacherId,
                  day: asDate(day),
                  reason: 'Suspended',
                  createdBy: actor.actorId,
                  suspensionId,
                },
              });
            }
          }
        }
        await tx.teacherViolation.update({
          where: { id: violation.id },
          data: { decision, suggestedStep: step, decisionNote: note, decidedBy: actor.actorId, suspensionId },
        });

        if (decision !== Decision.EXCUSED) {
          const kind =
            decision === Decision.WARNING
              ? CardKind.DISCIPLINE_WARNING
              : decision === Decision.DEDUCTION_1 || decision === Decision.DEDUCTION_2
                ? CardKind.DISCIPLINE_DEDUCTION
                : CardKind.DISCIPLINE_SUSPENSION;
          const payload = {
            violationId: violation.id,
            ...context,
            step: decision === Decision.DEDUCTION_2 ? 2 : decision === Decision.DEDUCTION_1 ? 1 : step,
            note,
            ...(window
              ? { kind: decision === Decision.PERMANENT_SUSPENSION ? 'permanent' : 'temporary', startsOn: window.startsOn, endsOn: window.endsOn }
              : {}),
          };
          const conv = await this.supervision.ensureInTx(tx, violation.teacherId, violation.organizationId, actor.actorId).catch(() => null);
          if (conv) {
            await this.cards.post(tx, conv, actor, { kind, payload, body: renderPd012CardBody(kind, payload, langOf(teacher)) });
          }
        }
        if (decision === Decision.DEDUCTION_1 || decision === Decision.DEDUCTION_2) {
          await this.outbox.enqueue(tx, CommEvent.TEACHER_DEDUCTION_APPLIED, {
            teacherId: violation.teacherId,
            violationId: violation.id,
            step: decision === Decision.DEDUCTION_2 ? 2 : 1,
            month: isoDate(violation.month).slice(0, 7),
          });
        }
        if (window && suspensionId) {
          await this.outbox.enqueue(tx, CommEvent.TEACHER_SUSPENDED, {
            teacherId: violation.teacherId,
            suspensionId,
            violationId: violation.id,
            kind: decision === Decision.PERMANENT_SUSPENSION ? 'permanent' : 'temporary',
            startsOn: window.startsOn,
            endsOn: window.endsOn,
          });
        }
        let login: ClosedLogin | null = null;
        if (permanent) {
          // Nothing open may outlive the teacher: a lesson booked since the
          // cancellations above refuses the whole decision.
          const [{ open }] = await tx.$queryRaw<Array<{ open: number }>>`
            SELECT count(*)::int AS open FROM chat.lesson l
             WHERE l.teacher_id = ${violation.teacherId}::uuid AND l.outcome IS NULL
               AND (l.starts_at AT TIME ZONE ${tz})::date >= ${today}::date`;
          if (open > 0) {
            throw new CommError(
              CommErrorCode.DISCIPLINE_LESSONS_COLLIDE,
              `${open} open lesson(s) remain; the teacher is not suspended -- decide again to cancel them`,
              409,
            );
          }
          const why = `permanent suspension: ${note ?? `ladder step ${step}`}`;
          // The login closes with the teacher, as PD-43's offboarding closes it
          // (chat.offboard_teacher): a waiting first sign-in or reset code can
          // no longer activate it.
          login = await closeLoginInTx(tx, violation.teacherId, why, actor.actorId);
          // RT-032: the teacher's sessions are revoked through the journal, and a
          // node's completion barrier confirms it after this commit.
          await tx.$queryRaw`
            SELECT chat.deactivate_principal('teacher', ${violation.teacherId}::uuid, ${why},
                                             ${actor.actorId}::uuid, 'deactivated')::text`;
        }
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: `teacher.discipline_${decision}`,
          entity: 'teacher',
          entityId: violation.teacherId,
          after: {
            violationId: violation.id,
            suggestedStep: step,
            suspensionId,
            collidingLessons: colliding.map((l) => l.id),
            ...(login ? { login } : {}),
          },
          reason: note ?? `ladder step ${step}`,
        });
      }),
    );

    // A temporary suspension: the teacher stays live, so the lessons are
    // cancelled after it is recorded. The families are told through each
    // lesson's own cancellation card.
    const notCancelled = permanent ? [] : await this.cancelLessons(actorId, violation.teacherId, colliding, cancelReason, cancelled);
    const fresh = await this.prisma.teacherViolation.findUniqueOrThrow({ where: { id: violation.id } });
    const [shown] = await this.dtos([fresh]);
    return { violation: outsideOwnRows ? forClerk(shown!) : shown, cancelledLessons: cancelled.length, notCancelled };
  }

  /** Cancels each lesson (a trial as a trial); `cancelled` collects the ids that were. Returns those that were not. */
  private async cancelLessons(
    actorId: string,
    teacherId: string,
    lessons: ReadonlyArray<{ id: string; kind: string }>,
    reason: string,
    cancelled: string[],
  ): Promise<Array<{ lessonId: string; reason: string }>> {
    const notCancelled: Array<{ lessonId: string; reason: string }> = [];
    for (const lesson of lessons) {
      try {
        // A trial (PD-11 T4) is cancelled as a trial: LessonService never sees one.
        if (lesson.kind === 'trial') await this.trials.cancel(actorId, lesson.id, { reason });
        else await this.lessons.cancel(actorId, lesson.id, { reason }, 'teacher_suspended');
        cancelled.push(lesson.id);
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e);
        this.logger.warn(`lesson ${lesson.id} inside suspension of ${teacherId} was not cancelled: ${why}`);
        notCancelled.push({ lessonId: lesson.id, reason: why });
      }
    }
    return notCancelled;
  }

  // ------------------------------------------------------------------

  /** The step this violation stands at now, among its teacher's month. */
  private async stepOf(v: TeacherViolation): Promise<number> {
    const month = await this.standing(await this.prisma.teacherViolation.findMany({
      where: { teacherId: v.teacherId, month: v.month },
      select: { id: true, teacherId: true, occurredAt: true, month: true, decision: true, suggestedStep: true, lessonId: true, kind: true },
    }));
    return stepsOf(month.map((m) => ({ ...m, month: isoDate(m.month), decidedStep: m.suggestedStep }))).get(v.id) ?? 1;
  }

  private async openLessonsIn(teacherId: string, window: { startsOn: string; endsOn: string | null }, tz: string) {
    return this.prisma.$queryRaw<Array<{ id: string; kind: string }>>`
      SELECT l.id::text AS id, l.kind
        FROM chat.lesson l
       WHERE l.teacher_id = ${teacherId}::uuid
         AND l.outcome IS NULL
         AND (l.starts_at AT TIME ZONE ${tz})::date >= ${window.startsOn}::date
         AND (${window.endsOn}::date IS NULL OR (l.starts_at AT TIME ZONE ${tz})::date <= ${window.endsOn}::date)
       ORDER BY l.starts_at`;
  }

  /** What a card says about the violation: what, whose lesson, which day (in the academy's calendar). */
  private async cardContext(v: TeacherViolation) {
    const lesson = v.lessonId
      ? await this.prisma.lesson.findUnique({ where: { id: v.lessonId }, select: { learnerId: true, subjectId: true, learner: { select: { name: true } } } })
      : null;
    // "Lesson 3 of 10": the lesson's place in the child's subscription, as the other lesson cards show it. Absent without one.
    const position = lesson?.learnerId ? await lessonPosition(this.prisma, lesson.learnerId, lesson.subjectId) : null;
    return {
      ...(position ? { lessonNumber: position.n, lessonTotal: position.m } : {}),
      violationKind: v.kind,
      lateMinutes: v.lateMinutes,
      learnerName: lesson?.learner?.name ?? null,
      lessonDay: todayIn(await this.timeZone(), v.occurredAt),
    };
  }

  private async dtos(rows: TeacherViolation[]) {
    if (rows.length === 0) return [];
    // Every violation of the teacher-months involved, so each step is computed in its whole month.
    const keys = [...new Set(rows.map((r) => `${r.teacherId}|${isoDate(r.month)}`))];
    const all = await this.standing(await this.prisma.teacherViolation.findMany({
      where: { OR: keys.map((k) => ({ teacherId: k.split('|')[0], month: asDate(k.split('|')[1]) })) },
      select: { id: true, teacherId: true, occurredAt: true, month: true, decision: true, suggestedStep: true, lessonId: true, kind: true },
    }));
    const steps = stepsOf(all.map((m) => ({ ...m, month: isoDate(m.month), decidedStep: m.suggestedStep })));
    const lessons = await this.prisma.lesson.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.lessonId).filter((x): x is string => !!x))] } },
      select: { id: true, kind: true, startsAt: true, outcomeNote: true, excuseCategory: true, learner: { select: { name: true } } },
    });
    const lessonOf = new Map(lessons.map((l) => [l.id, l]));
    const teachers = await this.prisma.teacher.findMany({
      where: { id: { in: [...new Set(rows.map((r) => r.teacherId))] } },
      select: { id: true, name: true },
    });
    const teacherName = new Map(teachers.map((t) => [t.id, t.name]));
    const staffIds = [...new Set(rows.flatMap((r) => [r.recordedBy, r.decidedBy]).filter((x): x is string => !!x))];
    const staff = staffIds.length ? await this.prisma.staff.findMany({ where: { id: { in: staffIds } }, select: { id: true, name: true } }) : [];
    const staffName = new Map(staff.map((s) => [s.id, s.name]));
    const suspensions = await this.prisma.teacherSuspension.findMany({
      where: { id: { in: rows.map((r) => r.suspensionId).filter((x): x is string => !!x) } },
    });
    const suspensionOf = new Map(suspensions.map((s) => [s.id, s]));
    const complaintIds = rows.map((r) => r.complaintEntryId).filter((x): x is string => !!x);
    const complaints = complaintIds.length
      ? await this.prisma.teacherSupervisionEntry.findMany({
          where: { id: { in: complaintIds } },
          select: { id: true, body: true, complaintSource: true, createdAt: true },
        })
      : [];
    const complaintOf = new Map(complaints.map((c) => [c.id, c]));

    return rows.map((r) => {
      const step = r.suggestedStep ?? steps.get(r.id) ?? 1;
      const lesson = r.lessonId ? lessonOf.get(r.lessonId) : undefined;
      const s = r.suspensionId ? suspensionOf.get(r.suspensionId) : undefined;
      const c = r.complaintEntryId ? complaintOf.get(r.complaintEntryId) : undefined;
      return {
        id: r.id,
        kind: r.kind,
        teacher: { id: r.teacherId, name: teacherName.get(r.teacherId) ?? null },
        // PD-26: null for an absence without a lesson, and an upheld complaint.
        lesson: r.lessonId
          ? {
              id: r.lessonId,
              // trial | regular, so lateness reads in two lists (PD-26). A make-up is a regular lesson.
              kind: lesson?.kind === 'trial' ? 'trial' : 'regular',
              startsAt: lesson?.startsAt.toISOString() ?? null,
              learnerName: lesson?.learner?.name ?? null,
              note: lesson?.outcomeNote ?? null,
              // PD-50, shown on PD-52's Excuses & absences (staff only): travel | illness | exams | emergency | other.
              excuseCategory: lesson?.excuseCategory ?? null,
            }
          : null,
        complaint: c ? { id: c.id, body: c.body, from: c.complaintSource, createdAt: c.createdAt.toISOString() } : null,
        occurredAt: r.occurredAt.toISOString(),
        month: isoDate(r.month).slice(0, 7),
        lateMinutes: r.lateMinutes,
        note: r.note,
        recordedBy: r.recordedBy ? { id: r.recordedBy, name: staffName.get(r.recordedBy) ?? null } : null,
        step,
        suggestedDecision: decisionForStep(step),
        decision: r.decision,
        decisionNote: r.decisionNote,
        decidedBy: r.decidedBy ? { id: r.decidedBy, name: staffName.get(r.decidedBy) ?? null } : null,
        decidedAt: r.decidedAt?.toISOString() ?? null,
        suspension: s ? { id: s.id, kind: s.kind, startsOn: isoDate(s.startsOn), endsOn: s.endsOn ? isoDate(s.endsOn) : null } : null,
      };
    });
  }

  /** An open lateness or absence of any teacher of the organization, for a clerk's excuse. An upheld complaint is not one. */
  private async loadForExcuse(actor: Actor, id: string): Promise<TeacherViolation> {
    if (!isUuid(id)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'violation not found');
    const v = await this.prisma.teacherViolation.findFirst({ where: { id, organizationId: actor.organizationId, kind: { not: 'complaint' } } });
    if (!v || (await this.standing([v])).length === 0) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'violation not found');
    return v;
  }

  /** The teacher of the caller's organization, for a clerk: no scope to narrow it (the clerks' rule). */
  private async requireOrgTeacher(actor: Actor, teacherId: string) {
    if (!isUuid(teacherId)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'teacher not found');
    const t = await this.prisma.teacher.findFirst({ where: { id: teacherId, organizationId: actor.organizationId ?? '' } });
    if (!t) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'teacher not found');
    return t;
  }

  /** The staff caller when they are Operations or Sales (a clerk of the teacher records); null for anyone else. */
  private async clerkActor(actorId: string): Promise<Actor | null> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) throw disciplineDenied();
    return (await this.supervision.teacherScope.recordsClerk(actor)) ? actor : null;
  }

  private async load(actor: Actor, id: string): Promise<TeacherViolation> {
    if (!isUuid(id)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'violation not found');
    const v = await this.prisma.teacherViolation.findFirst({ where: { id, organizationId: actor.organizationId } });
    if (!v || (await this.standing([v])).length === 0) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'violation not found');
    await this.supervision.requireTeacherInPageScope(actor, v.teacherId, CommErrorCode.DISCIPLINE_NOT_FOUND);
    if ((await this.visible(await this.supervision.teacherScope.pageRowsOf(actor), [v])).length === 0) {
      throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'violation not found');
    }
    return v;
  }

  /**
   * P2-4: of an Operations-only teacher's violations, those about another
   * family's child do not show -- lateness or an absence on their lesson, or
   * the upheld complaint of another family. Teacher-level ones (an absence with
   * no lesson, a management complaint) do.
   */
  private async visible<T extends { id: string; teacherId: string; lessonId: string | null; complaintEntryId: string | null }>(
    page: PageScope,
    rows: T[],
  ): Promise<T[]> {
    const partial = rows.filter((r) => !scopeCovers(page.whole, r.teacherId));
    if (partial.length === 0) return rows;
    const scope = this.supervision.teacherScope;
    // PD-52 PR-5: a trial's row is about its trial family (Sales reads it; Operations does not).
    const aboutOf = await scope.lessonsAbout(partial.map((r) => r.lessonId).filter((x): x is string => !!x));
    const complaintIds = partial.map((r) => r.complaintEntryId).filter((x): x is string => !!x);
    const complaints = complaintIds.length
      ? await this.prisma.teacherSupervisionEntry.findMany({
          where: { id: { in: complaintIds } },
          select: { id: true, parentFeedbackId: true, conversationId: true, complaintSource: true },
        })
      : [];
    const familyOf = await familiesOfComplaints(this.prisma, complaints);
    const complaintOf = new Map(complaints.map((c) => [c.id, c]));
    return rows.filter((r) => {
      if (r.lessonId) return pageRowVisible(page, r.teacherId, aboutOf.get(r.lessonId) ?? { learnerId: null });
      const c = r.complaintEntryId ? complaintOf.get(r.complaintEntryId) : undefined;
      return pageRowVisible(page, r.teacherId, c ? complaintAbout(c, familyOf) : null);
    });
  }

  /**
   * PD-15: the violations that still stand. A lesson whose outcome was
   * corrected away from the teacher's apology or absence (or, for lateness,
   * away from held) withdraws its UNDECIDED violation: it no longer counts
   * toward the month's ladder and cannot be decided. A decision already taken
   * stays on record -- reversing one is the Teachers department's own act.
   */
  private async standing<T extends { lessonId: string | null; kind: string; decision: string | null }>(rows: T[]): Promise<T[]> {
    const open = rows.filter((r) => r.decision === null && r.lessonId !== null);
    if (open.length === 0) return rows;
    const lessons = await this.prisma.lesson.findMany({
      where: { id: { in: [...new Set(open.map((r) => r.lessonId as string))] } },
      select: { id: true, outcome: true },
    });
    const outcomeOf = new Map(lessons.map((l) => [l.id, l.outcome]));
    // An absence or an upheld complaint has no lesson to be corrected: it stands.
    return rows.filter(
      (r) => r.decision !== null || r.lessonId === null || outcomeOf.get(r.lessonId) === (r.kind === 'late' ? 'held' : r.kind),
    );
  }

  /** PD-52 PR-5: Sales on the teacher-records pages -- its rows -- or null for anyone else. */
  private async salesPage(actorId: string): Promise<{ actor: Actor; page: PageScope } | null> {
    const actor = await this.conversations.requireActor(actorId);
    const scope = this.supervision.teacherScope;
    if (!(await scope.salesBasis(actor))) return null;
    return { actor, page: await scope.salesRowsOf(actor) };
  }

  private async requireSupervisor(actorId: string): Promise<Actor> {
    const actor = await this.supervisorOrNone(actorId);
    if (!actor) throw disciplineDenied();
    return actor;
  }

  /** The supervisor, or null for staff off the page (PD-44: no tile); anyone not staff is refused. */
  private async supervisorOrNone(actorId: string): Promise<Actor | null> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) throw disciplineDenied();
    // PD-26 amendment: the Teachers department, or an Operations supervisor for
    // the teachers of their families (narrowed below by the page scope).
    return (await this.supervision.pageAccess(actor)).canSupervise ? actor : null;
  }

  private async requireTeacher(actor: Actor, teacherId: string) {
    if (!isUuid(teacherId)) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'teacher not found');
    const t = await this.prisma.teacher.findFirst({ where: { id: teacherId, organizationId: actor.organizationId ?? '' } });
    if (!t) throw new CommError(CommErrorCode.DISCIPLINE_NOT_FOUND, 'teacher not found');
    await this.supervision.requireTeacherInPageScope(actor, t.id, CommErrorCode.DISCIPLINE_NOT_FOUND);
    return t;
  }

  private async timeZone(): Promise<string> {
    const row = await this.prisma.config.findUnique({ where: { key: 'schedule.timezone' } });
    const tz = typeof row?.value === 'string' ? row.value : DEFAULT_TIME_ZONE;
    try {
      new Intl.DateTimeFormat('en', { timeZone: tz });
      return tz;
    } catch {
      return DEFAULT_TIME_ZONE;
    }
  }

  /** Map the database's refusal to a stable code: the triggers have the last word. */
  private async write<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof CommError) throw e;
      const message = e instanceof Error ? e.message : String(e);
      const code = (e as { code?: string }).code;
      if (code === 'P2002' || /teacher_violation_once_per_lesson|Unique constraint failed/.test(message)) {
        throw stateError('this lesson already has that violation recorded', { reason: 'already_recorded' });
      }
      if (/23514|check_violation|42501|insufficient_privilege/.test(message)) {
        throw stateError(/message: "([^"]+)"/.exec(message)?.[1] ?? 'discipline does not allow this');
      }
      throw e;
    }
  }
}

function invalid(reason: string) {
  return new CommError(CommErrorCode.VALIDATION, reason, 400);
}

function stateError(reason: string, detail?: Record<string, unknown>) {
  return new CommError(CommErrorCode.DISCIPLINE_STATE, reason, 409, detail);
}

function textField(body: Record<string, unknown>, field: string, required: boolean): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null || (typeof raw === 'string' && raw.trim() === '')) {
    if (required) throw invalid(`${field}: required`);
    return null;
  }
  if (typeof raw !== 'string') throw invalid(`${field}: must be text`);
  if (raw.trim().length > MAX_TEXT) throw invalid(`${field}: at most ${MAX_TEXT} characters`);
  return raw.trim();
}

function dateField(body: Record<string, unknown>, field: string): string | null {
  const raw = body[field];
  if (raw === undefined || raw === null) return null;
  if (typeof raw !== 'string' || !DATE_RE.test(raw) || isoDate(asDate(raw)) !== raw) throw invalid(`${field}: a date, YYYY-MM-DD`);
  return raw;
}

function asDate(day: string): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

function addDays(day: string, n: number): string {
  return isoDate(new Date(asDate(day).getTime() + n * 86_400_000));
}

function langOf(actor: Actor): CardLanguage {
  return actor.locale === 'en' ? 'en' : 'ar';
}

/** What closing a permanently suspended teacher's login did, for the audit row. */
interface ClosedLogin {
  accountId: string;
  /** The account's status before: `active`, `provisioned`, `suspended` or already `deactivated`. */
  statusBefore: string;
  /** Waiting first sign-in and reset codes superseded. */
  supersededCodes: number;
}

/**
 * The teacher's login, closed whatever state it was in, and every waiting code
 * superseded -- chat.offboard_teacher's own steps (PD-43), so a first sign-in
 * code issued before the suspension cannot activate the account after it.
 * An active login goes through chat.deactivate_principal (RT-032); one never
 * used (provisioned) or suspended is simply deactivated. Null: no login.
 */
async function closeLoginInTx(tx: Tx, teacherId: string, reason: string, actorId: string): Promise<ClosedLogin | null> {
  const [account] = await tx.$queryRaw<Array<{ id: string; status: string }>>`
    SELECT a.id::text AS id, a.status
      FROM chat.teacher t JOIN chat.account a ON a.id = t.account_id
     WHERE t.id = ${teacherId}::uuid
       FOR UPDATE OF a`;
  if (!account) return null;
  if (account.status === 'active') {
    await tx.$queryRaw`
      SELECT chat.deactivate_principal('account', ${account.id}::uuid, ${reason}, ${actorId}::uuid, 'deactivated')::text`;
  } else if (account.status === 'provisioned' || account.status === 'suspended') {
    await tx.$executeRaw`
      UPDATE chat.account SET status = 'deactivated', is_active = false, deactivated_at = coalesce(deactivated_at, now())
       WHERE id = ${account.id}::uuid`;
  }
  const supersededCodes = await tx.$executeRaw`
    UPDATE chat.password_reset_code SET superseded_at = now()
     WHERE account_id = ${account.id}::uuid AND used_at IS NULL AND superseded_at IS NULL`;
  return { accountId: account.id, statusBefore: account.status, supersededCodes };
}

/** The violations list's page size; the Dashboard tiles flag `capped` at it (PD-44). */
const LIST_LIMIT = 500;

function disciplineDenied(): CommError {
  return new CommError(CommErrorCode.DISCIPLINE_DENIED, 'discipline is the Teachers department\'s and, for the teachers of their families, Operations\'');
}

/**
 * PD-52 PR-5: a violation as Sales reads it -- what happened and who recorded
 * it, never the ladder: no step, suggestion or decision (plan §5.4).
 */
/**
 * Owner 2026-12-17: a violation as Operations and Sales read it outside their own rows -- what happened, who
 * recorded it and, when it was excused, that. Never the ladder (no step or suggestion), a deduction, a
 * suspension or the sentence behind one. Only open and excused rows reach here (clerkRows).
 */
function forClerk<T extends Record<string, unknown>>(v: T): T {
  return { ...v, step: null, suggestedDecision: null, suspension: null };
}
