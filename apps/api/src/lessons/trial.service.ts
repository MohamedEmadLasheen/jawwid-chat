import { Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ALL_TEACHERS } from '../platform/teacher-scope';
import { teacherReadiness } from '../platform/teacher-readiness';
import { ActorKind, CardKind, LessonKind, LessonOutcome, StaffRole } from '../communication/contracts/vocab';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { LessonService, cancelReminders, dateField, invalid, stateError, textField } from './lesson.service';
import { SchedulingService } from './scheduling.service';
import { TrialGroupService } from './trial-group.service';
import { academyToday, assertTrialTimeFree, trialDays } from './trial-times';
import { NewStudentsService } from '../new-students/new-students.service';
import { bookingLocationOf, parseBookingLocation, recordBookingLocation } from '../new-students/booking-location';
import { dashboardTile, type DashboardTile } from '../dashboard/dashboard-tile';

const NOT_SUBSCRIBED_REASONS: ReadonlySet<string> = new Set(['price', 'schedule', 'not_ready', 'chose_other', 'no_response', 'other']);
const MAX_RANGE_DAYS = 93;
/** GET /trials without from/to: this many days either side of now, at most this many trials (PD-44 counts the same). */
const LIST_WINDOW_DAYS = 31;
const LIST_LIMIT = 1000;
/** How far back the trial group's card looks for trials to record or correct. */
const GROUP_WINDOW_DAYS = 60;
/** How far ahead the trial group's card lists booked trials that have not started yet. */
const UPCOMING_WINDOW_DAYS = 31;

const TRIAL_INCLUDE = {
  prospect: {
    select: {
      id: true, displayName: true, level: true, learnerId: true,
      students: { select: { displayName: true, level: true, note: true }, orderBy: { position: 'asc' } },
    },
  },
  teacher: { select: { id: true, name: true } },
  report: true,
  trialOutcome: true,
} as const;
type TrialRow = Prisma.LessonGetPayload<{ include: typeof TRIAL_INCLUDE }>;

type TrialStanding = 'sales' | 'manager' | 'teacher';

/**
 * PD-11 T4 and the trial journey (owner decisions 2026-10-20): trial lessons
 * and each trial's ONE outcome.
 *
 *   the teacher      reports the trial from the app: attended (with a short
 *                    report) or did not attend
 *   a supervisor     records the outcome from the "+ -> Trial" card: no_show
 *                    (either department), subscribed with the form, or not
 *                    subscribed with a reason (Sales); Sales corrects it
 *
 * Jawwid Chat is the only source of truth: "subscribed" is final when Sales
 * records it, and nothing waits for or tells Core. Sales records prospects and
 * books trials (the Teachers department may book too); a prospect is a display
 * name only (BR-2). The subscription form, which does carry the parent's
 * contact details, lives in src/new-students, confined (G-07).
 *
 * A trial is a chat.lesson row (kind 'trial'), so the teacher's time, free
 * slots and the exclusion constraint already account for it. LessonService
 * never sees trials; this service is their only reader and writer.
 *
 * Every change posts its card into the teacher's trial group
 * (TrialGroupService), in the same transaction as the record. An outcome card
 * carries the result only: the reason, the form and its prices never reach the
 * group, which the teacher reads.
 */
@Injectable()
export class TrialService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly lessons: LessonService,
    private readonly scheduling: SchedulingService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly groups: TrialGroupService,
    private readonly forms: NewStudentsService,
  ) {}

  // ------------------------------------------------------------------
  // Prospects
  // ------------------------------------------------------------------

  async createProspect(actorId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSales(actor);
    const displayName = textField(body, 'displayName', 120, true) as string;
    const level = textField(body, 'level', 80, false);
    const note = textField(body, 'note', 1000, false);
    const owner = await this.defaultOwner(actor);
    const p = await this.prisma.$transaction(async (tx) => {
      const created = await tx.trialProspect.create({
        data: { organizationId: actor.organizationId as string, displayName, level, note, createdBy: actor.actorId, ownerStaffId: owner },
      });
      await tx.trialStudent.create({
        data: { prospectId: created.id, organizationId: created.organizationId, position: 1, displayName, level, note },
      });
      await this.audit.audit(tx, {
        actorId: actor.actorId, action: 'trial.prospect_recorded', entity: 'trial_prospect', entityId: created.id,
        after: { displayName }, reason: 'prospect recorded',
      });
      return created;
    });
    return { id: p.id, displayName: p.displayName, level: p.level, note: p.note, createdAt: p.createdAt.toISOString() };
  }

  async prospects(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    // PD-59: a Sales REPRESENTATIVE reaches only the prospects assigned to them; everyone else who may
    // read prospects (Sales manager, super admin, Operations, the Teachers department) reads as before.
    const own = await this.repScope(actor);
    const rows = await this.prisma.trialProspect.findMany({
      where: { organizationId: actor.organizationId, ...(own ? { ownerStaffId: own } : {}) },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    return {
      prospects: rows.map((p) => ({
        id: p.id, displayName: p.displayName, level: p.level, note: p.note,
        learnerId: p.learnerId, createdAt: p.createdAt.toISOString(),
      })),
    };
  }

  // ------------------------------------------------------------------
  // Booking
  // ------------------------------------------------------------------

  /**
   * The organization's active teachers -- who a trial can be booked with, and
   * who the subscription form assigns. Names, and (PD-43) whether each is still
   * being set up: a warning beside the name, never a refusal (owner Q5).
   */
  async teachers(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    const rows = await this.prisma.teacher.findMany({
      where: { organizationId: actor.organizationId, isActive: true, leftAt: null },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    });
    const readiness = await teacherReadiness(this.prisma, rows.map((r) => r.id));
    return { teachers: rows.map((r) => ({ ...r, readiness: readiness.get(r.id) ?? null })) };
  }

  /**
   * The teacher's times for a trial of `durationMinutes` (default 30), `days` calendar days from `from`
   * (default: today, 14 days; no limit on how far ahead). Every day is returned, a day with no lessons fully
   * open. A start is closed only when the teacher has another lesson overlapping it (trial-times.ts): the
   * lessons that close it are listed per day, and the teacher's usual hours and days off are reported, not applied.
   */
  async slots(actorId: string, teacherId: string, durationMinutes?: string, fromDay?: string, days?: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    const teacher = await this.orgTeacher(actor, teacherId);
    const duration = durationMinutes === undefined ? 30 : Number(durationMinutes);
    if (!Number.isInteger(duration) || duration < 15 || duration > 120) throw invalid('durationMinutes: 15 to 120');
    const count = days === undefined ? 14 : Number(days);
    if (!Number.isInteger(count) || count < 1 || count > 31) throw invalid('days: 1 to 31');
    if (fromDay !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(fromDay)) throw invalid('from: a day, YYYY-MM-DD');
    if (fromDay !== undefined && new Date(`${fromDay}T12:00:00Z`).toISOString().slice(0, 10) !== fromDay) throw invalid('from: a real day, YYYY-MM-DD');
    const from = fromDay ?? (await academyToday(this.prisma));
    const step = await this.scheduling.slotStepMinutes();
    const grid = await trialDays(this.prisma, teacher.id, from, count, duration, step);
    return {
      teacherId: teacher.id,
      durationMinutes: duration,
      stepMinutes: step,
      zone: grid.zone,
      from,
      days: grid.days,
      slots: grid.days.flatMap((d) => d.times.filter((t) => t.free).map((t) => t.startsAt)),
    };
  }

  /**
   * Book a trial into one of the teacher's real free times -- the trial desk
   * (Sales, Operations) or the Teachers department. The students are typed in
   * the booking itself (`students`: 1 to 10 of {name, level?, note?}; siblings
   * or a small group share one booking and one outcome). `prospectId`, an
   * already recorded party, is still accepted.
   */
  async book(actorId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    const students = body.students === undefined ? null : bookingStudents(body.students);
    const prospectId = students ? null : uuid(body.prospectId, 'prospectId');
    const teacher = await this.orgTeacher(actor, uuid(body.teacherId, 'teacherId'));
    const startsAt = dateField(body, 'startsAt');
    const duration = body.durationMinutes === undefined ? 30 : Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 15 || duration > 120) throw invalid('durationMinutes: 15 to 120');
    // PD-45 "At booking too": optional; kept beside the prospect, never on the trial (BR-2).
    const location = parseBookingLocation(body.location);
    const existing = prospectId
      ? await this.prisma.trialProspect.findFirst({
          where: { id: prospectId, organizationId: actor.organizationId, ...((await this.repScope(actor)) ? { ownerStaffId: actor.actorId } : {}) },
        })
      : null;
    if (prospectId && !existing) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'prospect not found');
    // A trial booked twice: a recorded prospect that still has a trial waiting is moved or cancelled, not booked again.
    if (existing) {
      const waiting = await this.prisma.lesson.findFirst({
        where: { prospectId: existing.id, kind: LessonKind.TRIAL, outcome: null, startsAt: { gt: new Date() } },
        select: { id: true, startsAt: true },
      });
      if (waiting) {
        throw new CommError(CommErrorCode.LESSON_STATE, 'this prospect already has a trial booked; move or cancel it instead of booking another', 409, {
          trialId: waiting.id, startsAt: waiting.startsAt.toISOString(),
        });
      }
    }
    const trial = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        await assertTrialTimeFree(tx, teacher.id, startsAt, duration);
        const prospect = existing ?? (await this.recordParty(tx, actor, students as BookingStudent[]));
        await recordBookingLocation(tx, { prospectId: prospect.id, organizationId: prospect.organizationId, location, by: actor.actorId });
        const created = await this.lessons.writer.create(tx, 'trial', {
          organizationId: actor.organizationId as string,
          kind: LessonKind.TRIAL,
          prospectId: prospect.id,
          teacherId: teacher.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + duration * 60_000),
          createdByKind: 'staff',
          createdBy: actor.actorId,
        }, TRIAL_INCLUDE);
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'trial.booked', entity: 'lesson', entityId: created.id,
          after: { prospectId: prospect.id, teacherId: teacher.id, startsAt: startsAt.toISOString() }, reason: 'trial booked',
        });
        await this.groups.postCard(tx, created, actor, CardKind.TRIAL_BOOKED, {
          students: created.prospect?.students.map((x) => x.displayName) ?? [],
        });
        return created;
      }),
    );
    return this.dto(trial);
  }

  /**
   * Trials in [from, to): Sales and the Teachers department see all; a teacher
   * sees their own (and never the conversion's reason or note).
   */
  async list(actorId: string, query: { from?: string; to?: string; teacherId?: string }) {
    const actor = await this.conversations.requireActor(actorId);
    const standing = await this.listStanding(actor);
    // PD-35: the Teachers department lists the trials of the teachers in its scope.
    const scope = standing === 'manager' ? await this.lessons.teacherScope.scopeOf(actor) : ALL_TEACHERS;
    const now = Date.now();
    const from = query.from ? parse(query.from, 'from') : new Date(now - LIST_WINDOW_DAYS * 86_400_000);
    const to = query.to ? parse(query.to, 'to') : new Date(now + LIST_WINDOW_DAYS * 86_400_000);
    if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) throw invalid(`from/to: at most ${MAX_RANGE_DAYS} days`);
    if (query.teacherId !== undefined && !isUuid(query.teacherId)) throw invalid('teacherId: must be a uuid');
    const rows = await this.prisma.lesson.findMany({
      where: {
        organizationId: actor.organizationId,
        kind: LessonKind.TRIAL,
        startsAt: { gte: from, lt: to },
        // A moved trial lives on as its new row; the old one is history.
        OR: [{ outcome: null }, { outcome: { not: LessonOutcome.RESCHEDULED } }],
        ...(standing === 'teacher' ? { teacherId: actor.actorId } : query.teacherId ? { teacherId: query.teacherId } : {}),
        ...(scope.all ? {} : { AND: [{ teacherId: { in: [...scope.teacherIds] } }] }),
      },
      include: TRIAL_INCLUDE,
      // The id breaks ties, so the page and its Dashboard count (PD-44) take the same LIST_LIMIT.
      orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
      take: LIST_LIMIT,
    });
    return { trials: rows.map((r) => this.dto(r, standing)) };
  }

  /**
   * PD-44: the Dashboard's trial tiles -- the Trials page's two working tabs,
   * counted over its default window (LIST_WINDOW_DAYS either side of now) with
   * `list`'s own predicates and scope, and trialOutcomeOf's rule in SQL:
   *
   *   trials.awaiting   no decision recorded, and started with nothing
   *                     recorded or attended ("Needs an outcome")
   *   trials.upcoming   no decision, nothing recorded, not started yet
   *
   * The trial desk (Sales, Operations, the super admin) counts every trial,
   * the Teachers department those of its PD-35 scope; anyone else gets no tile.
   * Only the trials the page lists are counted -- the first LIST_LIMIT by
   * start, the id breaking ties, as `list` orders them -- and `capped` says
   * the window holds more ("N+"). One statement after the standing.
   */
  async dashboardCounts(actorId: string, now: Date = new Date()): Promise<DashboardTile[]> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF) throw new CommError(CommErrorCode.LESSON_DENIED, 'trials belong to Sales and the Teachers department');
    const standing = await this.standing(actor, '');
    if (standing !== 'sales' && standing !== 'manager') return [];
    const scope = standing === 'manager' ? await this.lessons.teacherScope.scopeOf(actor) : ALL_TEACHERS;
    const all = scope.all;
    const ids = scope.all ? [] : [...scope.teacherIds];
    const from = new Date(now.getTime() - LIST_WINDOW_DAYS * 86_400_000);
    const to = new Date(now.getTime() + LIST_WINDOW_DAYS * 86_400_000);
    const [r] = await this.prisma.$queryRaw<Array<{ awaiting: number; awaiting_oldest: Date | null; upcoming: number; seen: number }>>`
      WITH listed AS (
        SELECT l.id, l.starts_at, l.outcome, o.lesson_id IS NOT NULL AS decided
          FROM chat.lesson l
          LEFT JOIN chat.trial_outcome o ON o.lesson_id = l.id
         WHERE l.organization_id = ${actor.organizationId}::uuid
           AND l.kind = 'trial'
           AND l.starts_at >= ${from}::timestamptz AND l.starts_at < ${to}::timestamptz
           AND (l.outcome IS NULL OR l.outcome <> 'rescheduled')
           AND (${all}::boolean OR l.teacher_id = ANY (${ids}::uuid[]))
         ORDER BY l.starts_at, l.id
         LIMIT ${LIST_LIMIT + 1}
      ),
      page AS (SELECT * FROM listed ORDER BY starts_at, id LIMIT ${LIST_LIMIT})
      SELECT (SELECT count(*)::int FROM page
               WHERE NOT decided AND ((outcome IS NULL AND starts_at <= ${now}::timestamptz) OR outcome = 'held')) AS awaiting,
             (SELECT min(starts_at) FROM page
               WHERE NOT decided AND ((outcome IS NULL AND starts_at <= ${now}::timestamptz) OR outcome = 'held')) AS awaiting_oldest,
             (SELECT count(*)::int FROM page WHERE NOT decided AND outcome IS NULL AND starts_at > ${now}::timestamptz) AS upcoming,
             (SELECT count(*)::int FROM listed) AS seen`;
    const capped = (r?.seen ?? 0) > LIST_LIMIT;
    return [
      dashboardTile('trials.awaiting', r?.awaiting ?? 0, r?.awaiting_oldest ?? null, capped),
      dashboardTile('trials.upcoming', r?.upcoming ?? 0, null, capped),
    ];
  }

  // ------------------------------------------------------------------
  // The teacher's fact: attendance
  // ------------------------------------------------------------------

  /**
   * The prospect attended (`attended: true`, with what was covered) or did not.
   * The trial's own teacher records it; the Teachers department may record an
   * absence. The database clock decides "after the start".
   */
  async attendance(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    const attended = body.attended;
    if (attended !== true && attended !== false) throw invalid('attended: true or false');
    if (attended && standing !== 'teacher') throw new CommError(CommErrorCode.LESSON_DENIED, 'the trial report is the teacher\'s');
    if (!attended && standing === 'sales') throw new CommError(CommErrorCode.LESSON_DENIED, 'attendance is the teacher\'s fact');
    if (trial.outcome !== null) throw stateError('this trial is already closed');
    if (Date.now() < trial.startsAt.getTime()) throw stateError('the trial has not started yet');
    const covered = attended ? (textField(body, 'covered', 1000, true) as string) : null;
    const note = textField(body, 'note', 2000, false);
    const rating = body.rating === undefined || body.rating === null ? null : Number(body.rating);
    if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) throw invalid('rating: an integer from 1 to 5');

    await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await this.lessons.writer.update(tx, 'trial', trial.id, {
          outcome: attended ? LessonOutcome.HELD : LessonOutcome.STUDENT_NO_SHOW,
          outcomeNote: attended ? null : note,
          outcomeByKind: actor.kind,
          outcomeBy: actor.actorId,
          outcomeAt: new Date(),
        });
        if (attended) {
          await tx.lessonReport.create({
            data: { lessonId: trial.id, organizationId: trial.organizationId, teacherId: trial.teacherId, covered: covered as string, rating, note, enteredBy: trial.teacherId },
          });
        }
        await this.lessons.emitClosed(tx, updated, false);
        await this.groups.postCard(tx, trial, actor, attended ? CardKind.TRIAL_REPORT : CardKind.TRIAL_NO_SHOW,
          attended ? { covered, rating, note } : { note });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: attended ? 'trial.attended' : 'trial.no_show', entity: 'lesson', entityId: trial.id,
          after: { outcome: updated.outcome }, reason: attended ? 'trial report' : (note ?? 'prospect did not attend'),
        });
      }),
    );
    return this.get(actorId, lessonId);
  }

  /**
   * Move a booked trial that has not started: another time, length or teacher.
   * The trial desk or the Teachers department. As every lesson move in PD-11,
   * the old row becomes `rescheduled` (its reminders cancelled) and the trial
   * continues as a new row for the same students -- so reminders, free times and
   * history stay right. The new time must be free for the teacher once the old
   * one is released, which is checked inside the same transaction.
   */
  async reschedule(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    if (standing === 'teacher') throw new CommError(CommErrorCode.LESSON_DENIED, 'a trial is moved by a supervisor');
    if (trial.outcome !== null || trial.startsAt.getTime() <= Date.now()) {
      throw stateError('only a trial that has not started can be moved');
    }
    const teacher = body.teacherId === undefined || body.teacherId === null
      ? await this.orgTeacher(actor, trial.teacherId)
      : await this.orgTeacher(actor, uuid(body.teacherId, 'teacherId'));
    const startsAt = dateField(body, 'startsAt');
    const current = Math.round((trial.endsAt.getTime() - trial.startsAt.getTime()) / 60_000);
    const duration = body.durationMinutes === undefined ? current : Number(body.durationMinutes);
    if (!Number.isInteger(duration) || duration < 15 || duration > 120) throw invalid('durationMinutes: 15 to 120');
    if (teacher.id === trial.teacherId && startsAt.getTime() === trial.startsAt.getTime() && duration === current) {
      throw stateError('nothing changed');
    }
    const previousWhen = await this.groups.when(trial.startsAt, 'ar');

    const moved = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        await this.lessons.writer.update(tx, 'trial', trial.id, { outcome: LessonOutcome.RESCHEDULED, outcomeNote: 'trial moved', outcomeByKind: ActorKind.STAFF, outcomeBy: actor.actorId, outcomeAt: new Date() });
        await cancelReminders(tx, trial.id);
        await assertTrialTimeFree(tx, teacher.id, startsAt, duration);
        const created = await this.lessons.writer.create(tx, 'trial', {
          organizationId: trial.organizationId,
          kind: LessonKind.TRIAL,
          prospectId: trial.prospectId,
          teacherId: teacher.id,
          startsAt,
          endsAt: new Date(startsAt.getTime() + duration * 60_000),
          createdByKind: 'staff',
          createdBy: actor.actorId,
        }, TRIAL_INCLUDE);
        const students = created.prospect?.students.map((x) => x.displayName) ?? [];
        if (teacher.id === trial.teacherId) {
          await this.groups.postCard(tx, created, actor, CardKind.TRIAL_RESCHEDULED, { previousWhen, students });
        } else {
          // The old teacher's group learns it left; the new teacher's group gets the booking.
          await this.groups.postCard(tx, trial, actor, CardKind.TRIAL_RESCHEDULED, { movedAway: true, previousWhen, students });
          await this.groups.postCard(tx, created, actor, CardKind.TRIAL_BOOKED, { students });
        }
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'trial.rescheduled', entity: 'lesson', entityId: created.id,
          before: { lessonId: trial.id, teacherId: trial.teacherId, startsAt: trial.startsAt.toISOString() },
          after: { teacherId: teacher.id, startsAt: startsAt.toISOString(), durationMinutes: duration },
          reason: 'trial moved',
        });
        return created;
      }),
    );
    return this.dto(moved, standing);
  }

  /**
   * Cancel a trial. Sales or the Teachers department cancel it, before it happens or when nobody held it, with a
   * reason. The trial's own teacher can apologise for it before it starts (also with a reason): the trial closes as a
   * teacher apology, the teacher's time is freed, and the group -- where the trial desk sits -- is told.
   */
  async cancel(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    const reason = textField(body, 'reason', 1000, true) as string;
    if (trial.outcome !== null) throw stateError('this trial is already closed');
    const byTeacher = standing === 'teacher';
    if (byTeacher && Date.now() >= trial.startsAt.getTime()) throw stateError('a teacher apologises for a trial before it starts');
    await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await this.lessons.writer.update(tx, 'trial', trial.id, {
          outcome: byTeacher ? LessonOutcome.TEACHER_APOLOGY : LessonOutcome.ADMIN_CANCELLED,
          outcomeNote: reason, outcomeByKind: actor.kind, outcomeBy: actor.actorId, outcomeAt: new Date(),
        });
        await cancelReminders(tx, trial.id);
        await this.lessons.emitClosed(tx, updated, false);
        await this.groups.postCard(tx, trial, actor, CardKind.TRIAL_CANCELLED, byTeacher ? { reason, byTeacher: true } : { reason });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: byTeacher ? 'trial.teacher_apologised' : 'trial.cancelled', entity: 'lesson', entityId: trial.id,
          after: { outcome: updated.outcome }, reason,
        });
      }),
    );
    return this.get(actorId, lessonId);
  }

  // ------------------------------------------------------------------
  // The trial's one outcome (trial journey)
  // ------------------------------------------------------------------

  /**
   * The "+ -> Trial" card's three options, for a trial that has started:
   *
   *   no_show         the student did not attend. Either supervisor (Sales or
   *                   the Teachers department).
   *   subscribed      with Sales' subscription form (parent, children, payment),
   *                   kept on the New Students page and never in the group.
   *   not_subscribed  with a reason (fixed list) and its details, kept with
   *                   Sales and never in the group.
   *
   * Subscribed / not subscribed are Sales' alone, and mark the trial attended
   * if the teacher has not. Chat is the only source of truth: nothing here
   * waits for, or tells, Jawwid Core. One outcome per trial, enforced by the
   * database (chat.trial_outcome's key); a second one is a correction.
   */
  async outcome(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    const result = body.result;
    if (result !== 'no_show' && result !== 'subscribed' && result !== 'not_subscribed') {
      throw invalid('result: no_show, subscribed or not_subscribed');
    }
    if (standing === 'teacher') throw new CommError(CommErrorCode.LESSON_DENIED, 'a trial\'s outcome is recorded by a supervisor');
    if (result !== 'no_show' && standing !== 'sales') {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'whether the student subscribed is recorded by Sales');
    }
    if (Date.now() < trial.startsAt.getTime()) throw stateError('the trial has not started yet');
    if (trial.trialOutcome) throw stateError('this trial\'s outcome is already recorded; correct it instead');
    if (trial.outcome !== null && trial.outcome !== LessonOutcome.HELD && trial.outcome !== LessonOutcome.STUDENT_NO_SHOW) {
      throw stateError('this trial did not take place');
    }
    if (trial.outcome === LessonOutcome.STUDENT_NO_SHOW) {
      throw stateError('the teacher recorded that the student did not attend; correct it instead');
    }
    if (result === 'no_show' && trial.outcome === LessonOutcome.HELD) {
      throw stateError('the teacher reported that the student attended; Sales can correct it');
    }
    const decision = await this.decision(actor.organizationId as string, result, body);

    await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        await this.attend(tx, trial, actor, result === 'no_show' ? LessonOutcome.STUDENT_NO_SHOW : LessonOutcome.HELD);
        await tx.trialOutcome.create({
          data: {
            lessonId: trial.id, organizationId: trial.organizationId, result,
            reasonCode: decision.reasonCode, note: decision.note, recordedBy: actor.actorId,
          },
        });
        if (decision.form) {
          await this.forms.recordInTx(tx, { lessonId: trial.id, organizationId: trial.organizationId, form: decision.form, by: actor.actorId });
        }
        // The result only: the reason, the form and the prices stay out of the group.
        await this.groups.postCard(tx, trial, actor, result === 'no_show' ? CardKind.TRIAL_NO_SHOW : CardKind.TRIAL_DECISION, { result });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: `trial.${result}`, entity: 'lesson', entityId: trial.id,
          after: { result, reasonCode: decision.reasonCode }, reason: result,
        });
      }),
    );
    return this.get(actorId, lessonId);
  }

  /**
   * Correct a trial's outcome -- Sales (or the super admin), with why. The trial
   * keeps ONE outcome: the record is changed in place, its previous value lands
   * in chat.trial_outcome_revision (written by the database), and statistics,
   * which read the current outcome, count it once. Moving to "subscribed"
   * needs the form; moving away withdraws it from New Students (kept).
   */
  async correct(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    if (standing !== 'sales') throw new CommError(CommErrorCode.LESSON_DENIED, 'a trial\'s outcome is corrected by Sales');
    const result = body.result;
    if (result !== 'no_show' && result !== 'subscribed' && result !== 'not_subscribed') {
      throw invalid('result: no_show, subscribed or not_subscribed');
    }
    const why = textField(body, 'why', 1000, true) as string;
    const current = trial.trialOutcome?.result
      ?? (trial.outcome === LessonOutcome.STUDENT_NO_SHOW ? 'no_show' : null);
    if (current === null) throw stateError('this trial has no outcome to correct yet');
    const decision = await this.decision(actor.organizationId as string, result, body);
    if (current === result && result !== 'not_subscribed') {
      throw stateError(result === 'subscribed' ? 'already subscribed; edit the subscription form instead' : 'the outcome is already that');
    }

    await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT set_config('chat.correcting_trial', 'on', true), set_config('chat.trial_correction_reason', ${why}, true)`;
        const attendance = result === 'no_show' ? LessonOutcome.STUDENT_NO_SHOW : LessonOutcome.HELD;
        if (trial.outcome !== attendance) {
          await this.lessons.writer.update(tx, 'trial', trial.id, { outcome: attendance, outcomeNote: null, outcomeByKind: ActorKind.STAFF, outcomeBy: actor.actorId, outcomeAt: new Date() });
        }
        if (trial.trialOutcome) {
          await tx.trialOutcome.update({
            where: { lessonId: trial.id },
            data: { result, reasonCode: decision.reasonCode, note: decision.note, correctedBy: actor.actorId },
          });
        } else {
          // The teacher's own "did not attend" had no supervisor's record yet.
          await tx.trialOutcome.create({
            data: { lessonId: trial.id, organizationId: trial.organizationId, result, reasonCode: decision.reasonCode, note: decision.note, recordedBy: actor.actorId },
          });
        }
        if (decision.form) {
          await this.forms.recordInTx(tx, { lessonId: trial.id, organizationId: trial.organizationId, form: decision.form, by: actor.actorId });
        } else if (current === 'subscribed') {
          await this.forms.withdrawInTx(tx, { lessonId: trial.id, by: actor.actorId });
        }
        await tx.$executeRaw`SELECT set_config('chat.correcting_trial', 'off', true), set_config('chat.trial_correction_reason', '', true)`;
        await this.groups.postCard(tx, trial, actor, CardKind.TRIAL_CORRECTION, { result });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'trial.corrected', entity: 'lesson', entityId: trial.id,
          before: { result: current }, after: { result, reasonCode: decision.reasonCode }, reason: why,
        });
      }),
    );
    return this.get(actorId, lessonId);
  }

  /**
   * PD-45: what Sales' subscription form starts with for this trial -- the
   * location given at booking, which Sales confirm or change (plan §5.5). Sales'
   * own: the Teachers department may book but never reads it back, and the
   * trial's teacher never sees it.
   */
  async subscriptionPrefill(actorId: string, lessonId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    if (standing !== 'sales') throw new CommError(CommErrorCode.LESSON_DENIED, 'the subscription form is Sales\'');
    return { location: await bookingLocationOf(this.prisma, actor.organizationId as string, trial.prospectId) };
  }

  /** Change a subscribed trial's form (a typo, a new schedule). Sales. Nothing is posted. */
  async updateSubscription(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    if (standing !== 'sales') throw new CommError(CommErrorCode.LESSON_DENIED, 'the subscription form is Sales\'');
    if (trial.trialOutcome?.result !== 'subscribed') throw stateError('this trial is not subscribed');
    const form = await this.forms.validate(actor.organizationId as string, body.subscription);
    await this.prisma.$transaction(async (tx) => {
      await this.forms.updateInTx(tx, { lessonId: trial.id, form, by: actor.actorId });
      await this.audit.audit(tx, {
        actorId: actor.actorId, action: 'trial.subscription_updated', entity: 'lesson', entityId: trial.id,
        after: { children: form.children.length }, reason: 'subscription form updated',
      });
    });
    return this.forms.get(actor.organizationId as string, trial.id);
  }

  /** The outcome's own data, validated before anything is written. */
  private async decision(organizationId: string, result: 'no_show' | 'subscribed' | 'not_subscribed', body: Record<string, unknown>) {
    if (result === 'subscribed') {
      return { reasonCode: null, note: null, form: await this.forms.validate(organizationId, body.subscription) };
    }
    if (result === 'not_subscribed') {
      const r = body.reason;
      if (typeof r !== 'string' || !NOT_SUBSCRIBED_REASONS.has(r)) throw invalid(`reason: one of ${[...NOT_SUBSCRIBED_REASONS].join(', ')}`);
      const note = textField(body, 'note', 1000, r === 'other');
      return { reasonCode: r, note, form: null };
    }
    return { reasonCode: null, note: null, form: null };
  }

  /** Mark the trial attended / not attended by a supervisor, unless it already is (same transaction). */
  private async attend(tx: Prisma.TransactionClient, trial: TrialRow, actor: Actor, outcome: string) {
    if (trial.outcome === outcome) return;
    const updated = await this.lessons.writer.update(tx, 'trial', trial.id, { outcome, outcomeNote: null, outcomeByKind: ActorKind.STAFF, outcomeBy: actor.actorId, outcomeAt: new Date() });
    await this.lessons.emitClosed(tx, updated, false);
  }

  // ------------------------------------------------------------------
  // The trial group
  // ------------------------------------------------------------------

  /** Open a teacher's trial group from the Admin Web. Sales or the Teachers department. */
  async openGroup(actorId: string, teacherId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    const teacher = await this.orgTeacher(actor, teacherId);
    return this.groups.open(actor, teacher.id);
  }

  openOwnGroup(actorId: string) {
    return this.groups.openOwn(actorId);
  }

  ticketsFor(actorId: string, conversationId: string) {
    return this.groups.ticketsFor(actorId, conversationId);
  }

  /**
   * What the Admin Web's "+ -> Trial" card needs in one trial group: who the
   * caller is there (member, permanent, may join or leave), what they may
   * record, and the teacher's trials -- those awaiting an outcome first, then
   * the booked ones that have not started (shown, not recordable yet), then the
   * recent ones that have an outcome (to correct). Each is named by its
   * student and time, so trials sharing a group are never confused.
   */
  async groupContext(actorId: string, conversationId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const standing = await this.requireSalesOrManager(actor);
    const context = await this.groups.context(actor, conversationId);
    const teacherId = context.teacher?.id as string;
    const now = Date.now();
    const rows = await this.prisma.lesson.findMany({
      where: {
        organizationId: actor.organizationId, kind: LessonKind.TRIAL, teacherId,
        OR: [
          // Started within the window: awaiting an outcome, or recorded (to correct).
          {
            startsAt: { lte: new Date(now), gte: new Date(now - GROUP_WINDOW_DAYS * 86_400_000) },
            OR: [{ outcome: null }, { outcome: { in: [LessonOutcome.HELD, LessonOutcome.STUDENT_NO_SHOW] } }],
          },
          // Booked and not started yet: listed so the supervisor sees it, but
          // an outcome is accepted only once it starts (the database's rule).
          { startsAt: { gt: new Date(now), lte: new Date(now + UPCOMING_WINDOW_DAYS * 86_400_000) }, outcome: null },
        ],
      },
      include: TRIAL_INCLUDE,
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    const trials = rows.map((r) => this.dto(r, standing));
    const open = trials.filter((t) => t.outcome === 'awaiting').reverse();
    const upcoming = trials.filter((t) => t.outcome === 'upcoming').reverse();
    const closed = trials.filter((t) => t.outcome !== 'awaiting' && t.outcome !== 'upcoming');
    return {
      ...context,
      can: { noShow: true, decide: standing === 'sales', correct: standing === 'sales' },
      // Awaiting an outcome (oldest first), then upcoming (soonest first), then recorded (newest first).
      trials: [...open, ...upcoming, ...closed].slice(0, 50),
    };
  }

  async joinGroup(actorId: string, conversationId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    await this.groups.join(actor, conversationId);
    return this.groupContext(actorId, conversationId);
  }

  async leaveGroup(actorId: string, conversationId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireSalesOrManager(actor);
    await this.groups.leave(actor, conversationId);
    return this.groupContext(actorId, conversationId);
  }

  // ------------------------------------------------------------------
  // New students: the page and its setup are NewStudentEnrolmentService's (PD-16).
  // ------------------------------------------------------------------

  /** The booking's party: one prospect, named by its students, and the students in order. */
  private async recordParty(tx: Prisma.TransactionClient, actor: Actor, students: BookingStudent[]) {
    const levels = [...new Set(students.map((x) => x.level).filter((x): x is string => x !== null))];
    const created = await tx.trialProspect.create({
      data: {
        organizationId: actor.organizationId as string,
        displayName: joinNames(students.map((x) => x.name)),
        level: levels.length === 1 ? levels[0] : null,
        note: null,
        createdBy: actor.actorId,
        ownerStaffId: await this.defaultOwner(actor),
      },
    });
    await tx.trialStudent.createMany({
      data: students.map((x, i) => ({
        prospectId: created.id, organizationId: created.organizationId, position: i + 1,
        displayName: x.name, level: x.level, note: x.note,
      })),
    });
    await this.audit.audit(tx, {
      actorId: actor.actorId, action: 'trial.prospect_recorded', entity: 'trial_prospect', entityId: created.id,
      after: { students: students.length }, reason: 'recorded with the booking',
    });
    return created;
  }

  // ------------------------------------------------------------------
  // Internals
  // ------------------------------------------------------------------

  async get(actorId: string, lessonId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const { trial, standing } = await this.load(actor, lessonId);
    return this.dto(trial, standing);
  }

  private async load(actor: Actor, lessonId: string): Promise<{ trial: TrialRow; standing: TrialStanding }> {
    if (!isUuid(lessonId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'trial not found');
    const trial = await this.prisma.lesson.findFirst({
      where: { id: lessonId, kind: LessonKind.TRIAL, organizationId: actor.organizationId },
      include: TRIAL_INCLUDE,
    });
    if (!trial) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'trial not found');
    const standing = await this.standing(actor, trial.teacherId);
    if (!standing) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'trial not found');
    return { trial, standing };
  }

  /**
   * The trial desk first (Sales or Operations: the conversion is theirs), then
   * the Teachers department, then the trial's own teacher.
   */
  private async standing(actor: Actor, teacherId: string): Promise<TrialStanding | null> {
    if (!actor.isActive || !actor.organizationId) return null;
    if (actor.kind === ActorKind.TEACHER) return actor.actorId === teacherId ? 'teacher' : null;
    if (actor.kind !== ActorKind.STAFF) return null;
    // The trial desk: Sales and Operations work trials alike (owner, 2026-10-21).
    if (
      actor.staffRole === StaffRole.SUPER_ADMIN
      || (await this.lessons.inDepartment(actor, 'sales'))
      || (await this.lessons.inDepartment(actor, 'operations'))
    ) return 'sales';
    if (await this.lessons.isManager(actor)) {
      // PD-35: one teacher's trials are the Teachers department's for a teacher in its scope.
      if (teacherId && !(await this.lessons.teacherScope.covers(actor, teacherId))) return null;
      return 'manager';
    }
    return null;
  }

  private async listStanding(actor: Actor): Promise<TrialStanding> {
    if (actor.kind === ActorKind.TEACHER && actor.isActive) return 'teacher';
    const s = await this.standing(actor, '');
    if (!s) throw new CommError(CommErrorCode.LESSON_DENIED, 'trials belong to Sales and the Teachers department');
    return s;
  }

  /**
   * PD-59: a Sales REPRESENTATIVE -- a Sales-department member who is not its manager, not the super
   * admin, and not also on the trial desk through Operations or the Teachers department. Their reads
   * of prospects are scoped to the ones assigned to them; the returned id is theirs. Null for everyone
   * else (existing approved rules: nothing changes for them).
   */
  private async repScope(actor: Actor): Promise<string | null> {
    if (actor.kind !== ActorKind.STAFF || actor.staffRole === StaffRole.SUPER_ADMIN || !actor.organizationId) return null;
    const [r] = await this.prisma.$queryRaw<Array<{ role: string | null }>>`SELECT chat.sales_department_role(${actor.actorId}::uuid) AS role`;
    if (r?.role !== 'member') return null;
    if ((await this.lessons.inDepartment(actor, 'operations')) || (await this.lessons.isManager(actor))) return null;
    return actor.actorId;
  }

  /**
   * PD-59: a prospect recorded here is owned by its creator when that is Sales staff (member or manager),
   * so the representative sees what they record; an Operations, Teachers-department or super-admin creator
   * leaves it unassigned (reached by the Sales manager and the super admin until assigned).
   */
  private async defaultOwner(actor: Actor): Promise<string | null> {
    if (actor.kind !== ActorKind.STAFF || actor.staffRole === StaffRole.SUPER_ADMIN || !actor.organizationId) return null;
    const [r] = await this.prisma.$queryRaw<Array<{ role: string | null }>>`SELECT chat.sales_department_role(${actor.actorId}::uuid) AS role`;
    if (r?.role !== 'member' && r?.role !== 'manager') return null;
    if ((await this.lessons.inDepartment(actor, 'operations')) || (await this.lessons.isManager(actor))) return null;
    return actor.actorId;
  }

  private async requireSales(actor: Actor) {
    if ((await this.standing(actor, '')) !== 'sales') {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'prospects are recorded by Sales');
    }
  }

  private async requireSalesOrManager(actor: Actor): Promise<'sales' | 'manager'> {
    const s = await this.standing(actor, '');
    if (s !== 'sales' && s !== 'manager') throw new CommError(CommErrorCode.LESSON_DENIED, 'trials belong to Sales and the Teachers department');
    return s;
  }

  private async orgTeacher(actor: Actor, teacherId: string) {
    const teacher = isUuid(teacherId)
      ? await this.prisma.teacher.findFirst({ where: { id: teacherId, organizationId: actor.organizationId, isActive: true, leftAt: null } })
      : null;
    if (!teacher) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'teacher not found');
    return teacher;
  }

  /**
   * A trial as each reader may see it. `outcome` is the trial's ONE outcome:
   * upcoming, awaiting (started, nothing recorded or attended without a
   * decision), no_show, subscribed, not_subscribed, or cancelled. A teacher
   * never sees why a student did not subscribe.
   */
  private dto(t: TrialRow, standing: TrialStanding = 'sales') {
    const o = t.trialOutcome;
    const outcome = trialOutcomeOf(t);
    return {
      id: t.id,
      prospect: { id: t.prospect?.id ?? '', displayName: t.prospect?.displayName ?? '', level: t.prospect?.level ?? null },
      students: (t.prospect?.students ?? []).map((x) => ({ name: x.displayName, level: x.level, note: x.note })),
      teacher: t.teacher,
      startsAt: t.startsAt.toISOString(),
      endsAt: t.endsAt.toISOString(),
      durationMinutes: Math.round((t.endsAt.getTime() - t.startsAt.getTime()) / 60_000),
      attendance: t.outcome === LessonOutcome.HELD ? 'attended'
        : t.outcome === LessonOutcome.STUDENT_NO_SHOW ? 'no_show'
        : t.outcome === null ? (Date.now() < t.startsAt.getTime() ? 'upcoming' : 'awaiting')
        : t.outcome,
      report: t.report ? { covered: t.report.covered, rating: t.report.rating, note: t.report.note } : null,
      outcome,
      ...(standing !== 'teacher' && o
        ? {
            outcomeDetail: {
              reason: o.reasonCode, note: o.note, recordedAt: o.recordedAt.toISOString(),
              correctedAt: o.correctedAt?.toISOString() ?? null,
            },
          }
        : {}),
    };
  }
}

interface BookingStudent {
  name: string;
  level: string | null;
  note: string | null;
}

/** The students typed in a booking: 1 to 10, each a name with an optional level and note. */
function bookingStudents(v: unknown): BookingStudent[] {
  if (!Array.isArray(v) || v.length < 1 || v.length > 10) throw invalid('students: 1 to 10');
  return v.map((raw, i) => {
    if (typeof raw !== 'object' || raw === null) throw invalid(`students[${i}]: required`);
    const o = raw as Record<string, unknown>;
    return {
      name: textField({ name: o.name }, 'name', 120, true) as string,
      level: textField({ level: o.level }, 'level', 80, false),
      note: textField({ note: o.note }, 'note', 1000, false),
    };
  });
}

/** The booking's label: its students' names, joined in the script they are written in. */
export function joinNames(names: string[]): string {
  return names.join(names.some((n) => /[\u0600-\u06FF]/.test(n)) ? '، ' : ', ');
}

function uuid(v: unknown, key: string): string {
  if (typeof v !== 'string' || !isUuid(v)) throw invalid(`${key}: must be a uuid`);
  return v;
}

function parse(v: string, key: string): Date {
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(v)) throw invalid(`${key}: an ISO-8601 timestamp`);
  return d;
}

export type TrialOutcomeName = 'upcoming' | 'awaiting' | 'no_show' | 'subscribed' | 'not_subscribed' | 'cancelled';

/** The trial's one outcome -- the same rule as chat.teacher_trial_stats. */
export function trialOutcomeOf(t: { outcome: string | null; startsAt: Date; trialOutcome: { result: string } | null }): TrialOutcomeName {
  if (t.trialOutcome) return t.trialOutcome.result as TrialOutcomeName;
  if (t.outcome === LessonOutcome.STUDENT_NO_SHOW) return 'no_show';
  if (t.outcome === null) return Date.now() < t.startsAt.getTime() ? 'upcoming' : 'awaiting';
  if (t.outcome === LessonOutcome.HELD) return 'awaiting';
  return 'cancelled';
}
