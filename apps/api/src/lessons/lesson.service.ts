import { Inject, Injectable, Optional } from '@nestjs/common';
import { Conversation, Lesson, LessonCorrection, LessonReport, LessonRuling, Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AppConfigService } from '../platform/app-config.service';
import { teacherBusyFields, teacherHasLessonAt } from './trial-times';
import { AuthorizationService, type LessonAct, type LessonStanding } from '../platform/authorization.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, SUBSCRIPTION_LOCK } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { CommEvent } from '../communication/contracts/events';
import { conversationState, needsReply } from '../communication/contracts/dto';
import {
  ActorKind,
  CardKind,
  ConversationType,
  LessonKind,
  LessonOutcome,
  MessageType,
  Moderation,
  OnBehalfMode,
  Origin,
  ReceiptState,
  RulingDecision,
  RulingKind,
  StaffRole,
  Visibility,
} from '../communication/contracts/vocab';
import { renderCardBody, type CardLanguage } from './lesson-card';
import { LessonReasonService, reasonOnCard, type ReasonRef } from './lesson-reason.service';
import { MAKEUP_OWED_CARD_KINDS, owesMakeup } from '../communication/messages/owed-makeup';
import { COVERED_TOPICS, NEXT_TASKS } from './report-vocab';
import { lessonPosition } from '../billing/subscription-reads';
import { loadSubjectTags, subjectPart } from '../student-subjects/subject-tags';
import { lengthMarker } from './length-marker';
import type { SubscriptionLockReader } from '../platform/subscription-lock';
import { TeacherScopeService, scopeCovers, type TeacherScope } from '../platform/teacher-scope';
import { StaffAccessBasis } from '../platform/staff-scope';
import { LessonWriter, changeOfOutcome } from './lesson-writer';
import { NOT_A_MOVED_ORIGINAL, supersededSuspended } from './lesson-listing';
import { GroupLessons } from './group-lessons';
import { GROUP_LESSON_CHAT, NoGroupLessonChat, type GroupLessonChat } from './group-lesson-chat';
import { ReportMaterials, hasMaterials, parseReportMaterials, type CardPractice, type ReportMaterialsInput } from '../materials/report-materials';

/** PD-35: no teacher -- the scope of someone outside the Teachers department. */
const NO_TEACHERS: TeacherScope = { all: false, teacherIds: new Set() };

export type Tx = Prisma.TransactionClient;

/**
 * A LEARNER's lesson -- every lesson but a trial. Trials (kind 'trial', for a
 * prospect, no learner) are TrialService's: every query here excludes them
 * (LEARNER_LESSON) and narrows with learnerLesson(), so a learner is always there.
 */
export type LessonWithRelations = Lesson & {
  learnerId: string;
  report: LessonReport | null;
  rulings: LessonRuling[];
  corrections?: LessonCorrection[];
  learner: { id: string; name: string; familyId: string };
  teacher: { id: string; name: string };
  /** PD-31: where a moved lesson went (LESSON_INCLUDE loads it). */
  movedToLesson?: { startsAt: Date } | null;
  movedFromLesson?: { startsAt: Date } | null;
};

/** The `where` fragment that keeps trials out of every learner-lesson query. */
// PD-94: a group lesson (group_id set, no learner) is GroupLessons'; every learner-lesson query leaves it out.
export const LEARNER_LESSON = { kind: { not: 'trial' }, groupId: null } as const;

type LessonRow = Prisma.LessonGetPayload<{ include: typeof LESSON_INCLUDE }>;

/** A row from a LEARNER_LESSON query, typed as what it is. A trial here is answered as unknown. */
export function learnerLesson(l: LessonRow): LessonWithRelations {
  if (l.learner === null || l.learnerId === null) {
    throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
  }
  return l as LessonWithRelations;
}

/**
 * What a card is about: a lesson, or -- for a regular-time change -- a learner
 * with no one lesson (`id` null). Its group is the learner's (groupFor).
 */
export interface CardSubject {
  id: string | null;
  learnerId: string;
  organizationId: string;
  teacherId: string;
  /** PD-97: the added subject the lesson belongs to; absent / null = the primary subject. */
  subjectId?: string | null;
}

/** The key of the one card that announces this lesson change (PD-46 §3.4). */
export function cardKey(lesson: { id: string; revision: bigint | number }, change: string): string {
  return `lesson:${lesson.id}:${String(lesson.revision)}:${change}`;
}

/** How a card is posted: `idempotencyKey` makes the post once-only (PD-46 §3.4). */
export interface CardOptions {
  idempotencyKey?: string;
}

export const LESSON_INCLUDE = {
  report: true,
  rulings: true,
  corrections: { orderBy: { correctedAt: 'asc' } },
  learner: { select: { id: true, name: true, familyId: true } },
  teacher: { select: { id: true, name: true } },
  // PD-31: where a moved lesson went, and where a moved-in lesson came from.
  movedToLesson: { select: { startsAt: true } },
  movedFromLesson: { select: { startsAt: true } },
} as const;

/** Where an open lesson is in its day, as the needs-action list and the clients sort it. */
export type LessonPhase = 'upcoming' | 'in_progress' | 'awaiting_close' | 'overdue' | 'closed';

/** A late apology is accepted this long after the start -- chat.guard_lesson_ruling's rule. */
const LATE_APOLOGY_HOURS = 48;
/**
 * How far back "+" looks for a lesson still owed its report. A report has no
 * deadline (close() refuses only a closed lesson), but the ticket query used to
 * look back only LATE_APOLOGY_HOURS, so a lesson left unreported for two days
 * vanished from the chat while the Schedule still counted it as "needs a
 * report" (owner, 2026-10-24). The Teachers department's needs-action queue
 * escalates it in the meantime; this only bounds the query.
 */
export const REPORT_LOOKBACK_DAYS = 60;
const MAX_TEXT = 1000;
const MAX_NOTE = 2000;
/** PD-15: the short "details" lines beside the quick choices. */
const MAX_SHORT = 500;
const MAX_RANGE_DAYS = 93;

/**
 * PD-9 / PD-11: lessons and their tickets.
 *
 * Every ticket changes exactly one record and posts exactly one card, in ONE
 * transaction: the outcome, the report, the ruling and the card commit
 * together or not at all, so the parent never reads a report the statistics do
 * not count, nor the other way round.
 *
 * Who may act is AuthorizationService's (lessonStanding / canRecordLessonAct).
 * Whether the lesson's state and the clock allow it is pre-checked here for a
 * clear refusal and decided, authoritatively, by the triggers of 20261018120000
 * against the database clock.
 */
/** A teacher's zone when none is recorded: "today" for pauses and their notices. */
export const DEFAULT_ZONE = 'Africa/Cairo';

@Injectable()
export class LessonService {
  readonly teacherScope: TeacherScopeService;
  readonly reasons: LessonReasonService;
  /** PD-46: every write of chat.lesson, announced in its own transaction. */
  readonly writer: LessonWriter;
  /** PD-94: group lessons (one lesson, many students). */
  readonly groups: GroupLessons;
  private groupChat: GroupLessonChat = new NoGroupLessonChat();

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly outbox: OutboxService,
    private readonly config: AppConfigService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    // PD-29: practice and memorization marks written with the report. Optional
    // so the positional construction in the unit harnesses does not change.
    @Optional() readonly reportMaterials?: ReportMaterials,
    // PD-30: a child locked for payment gets no new lesson. Required from the
    // container (a missing provider fails boot); a positional harness
    // construction without it refuses nothing.
    @Inject(SUBSCRIPTION_LOCK) private readonly locks?: SubscriptionLockReader,
    // PD-35: which teachers a Teachers-department member works on. Never a
    // department-wide default: a construction without it reads the real switch.
    @Optional() teacherScope?: TeacherScopeService,
    // PD-63 stage 2: the reasons table. A positional harness without it reads the table directly.
    @Optional() reasons?: LessonReasonService,
    // PD-94: where a group lesson's cards go (the group's chat). Until it is bound, a group lesson posts no card.
    @Optional() @Inject(GROUP_LESSON_CHAT) groupChat?: GroupLessonChat,
  ) {
    if (groupChat) this.groupChat = groupChat;
    this.teacherScope = teacherScope ?? new TeacherScopeService(prisma);
    this.reasons = reasons ?? new LessonReasonService(prisma);
    this.writer = new LessonWriter(prisma);
    this.groups = new GroupLessons({ prisma, authz, conversations, writer: this.writer, audit, lessons: this, chat: () => this.groupChat });
  }

  /**
   * PD-30: no lesson is booked for a child whose group is locked for payment
   * (lessons used up after the grace lessons, or an instalment overdue) --
   * not a make-up, not one the Teachers department adds. An exception lifts
   * the lock; staff grant it rather than booking around it. Off with
   * SUBSCRIPTION_LOCK_ENFORCED.
   */
  async assertMayBook(learnerId: string, opts: { makeup?: boolean; subjectId?: string | null } = {}): Promise<void> {
    // PD-97: for an ADDED subject only an overdue instalment (the family's, whole) and that subject's own package lock refuse;
    // the primary package's balance says nothing about it.
    const lock = this.locks?.enforced
      ? opts.subjectId ? ((await this.locks.lockOf(learnerId)) === 'overdue' ? 'overdue' : null) : (await this.locks.isLocked(learnerId)) ? 'locked' : null
      : null;
    if (lock !== null) {
      throw new CommError(
        CommErrorCode.SUBSCRIPTION_LOCKED,
        'this child\'s lessons are paused until the subscription is renewed or the overdue instalment is paid',
      );
    }
    // PD-63 stage 4: a package with no lessons left takes no NEW lesson. A make-up the academy owes (a lesson that did
    // not count) is not a new lesson of the package and is still booked.
    const closed = opts.subjectId ? await this.locks?.subjectClosed(opts.subjectId) : await this.locks?.packageClosedFor(learnerId);
    if (!opts.makeup && this.locks?.packageEnforced && closed) {
      throw new CommError(
        CommErrorCode.PACKAGE_CLOSED,
        'this child\'s package has no lessons left; renew it before booking a new lesson',
      );
    }
  }

  // ------------------------------------------------------------------
  // Scheduling
  // ------------------------------------------------------------------

  /** One lesson for a learner, with the learner's assigned teacher. Teachers department only. */
  /**
   * Add one lesson (Admin Web "Add lesson"). With an Idempotency-Key
   * (CHATSCHED-007) a retry of the same request answers the lesson the first
   * one created -- the same body under the same key, by the same person --
   * instead of 409 "the teacher already has a lesson"; the same key with
   * another body is a 409 of its own.
   */
  async schedule(actorId: string, body: Record<string, unknown>, idempotencyKey?: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireManager(actor);
    const learnerId = uuidField(body, 'learnerId');
    const startsAt = dateField(body, 'startsAt');
    const endsAt = dateField(body, 'endsAt');
    const makeupFor = optionalUuidField(body, 'makeupFor');
    const subjectInput = optionalUuidField(body, 'subjectId');
    if (endsAt <= startsAt) throw invalid('endsAt: must be after startsAt');
    const key = idempotencyKey === undefined || idempotencyKey === '' ? null : idempotencyKey;
    if (key !== null && (key.length > 200 || !/^[\x21-\x7e]+$/.test(key))) throw invalid('Idempotency-Key: 1-200 visible characters');

    const learner = await this.prisma.learner.findFirst({
      where: { id: learnerId, organizationId: actor.organizationId },
      select: { id: true, teacherId: true, familyId: true },
    });
    // PD-35: a learner of a teacher outside the caller's scope reads as unknown.
    if (!learner || (learner.teacherId && !(await this.teacherScope.covers(actor, learner.teacherId)))) {
      throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'learner not found');
    }
    if (!learner.teacherId) throw stateError('the learner has no assigned teacher');
    // PD-97: a lesson of an ADDED subject is taught by that subject's teacher; a make-up keeps the subject of the lesson it replaces.
    let subjectId: string | null = subjectInput ?? null;
    if (makeupFor && !subjectId) {
      subjectId = (await this.prisma.lesson.findUnique({ where: { id: makeupFor }, select: { subjectId: true } }))?.subjectId ?? null;
    }
    let teacherId: string = learner.teacherId;
    if (subjectId) {
      const subject = await this.prisma.learnerSubject.findFirst({ where: { id: subjectId, learnerId: learner.id, endedAt: null } });
      if (!subject) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'subject not found');
      if (!(await this.teacherScope.covers(actor, subject.teacherId))) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'subject not found');
      teacherId = subject.teacherId;
    }
    await this.assertMayBook(learner.id, { makeup: makeupFor !== null && makeupFor !== undefined, subjectId });
    const lang = await this.languageOf({ learner: { familyId: learner.familyId } });

    // A make-up booked by hand over another lesson of the teacher is saved with a note, never refused (owner, 2026-12-17).
    let busy = false;
    const lesson = await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        if (key !== null) {
          // Requests of one key are taken one after the other, so the second
          // finds what the first created (a P2002 would abort the transaction).
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'lesson-create:' + actor.actorId + ':' + key}, 0))`;
          const earlier = await tx.lesson.findFirst({ where: { createdBy: actor.actorId, createKey: key }, include: LESSON_INCLUDE });
          if (earlier) {
            const same = earlier.learnerId === learnerId && earlier.startsAt.getTime() === startsAt.getTime()
              && earlier.endsAt.getTime() === endsAt.getTime() && earlier.makeupFor === (makeupFor ?? null)
              && earlier.subjectId === subjectId;
            if (!same) throw stateError('this Idempotency-Key was used for another lesson; use a new key');
            return learnerLesson(earlier);
          }
        }
        // TEACHER-API-002 / CHATSCHED-005: never in the past, never on a leave day.
        await this.assertOpenTime(teacherId, startsAt, 'a lesson', tx);
        const created = await this.writer.create(tx, 'created', {
          organizationId: actor.organizationId as string,
          learnerId,
          teacherId,
          ...(subjectId ? { subjectId } : {}),
          kind: makeupFor ? LessonKind.MAKEUP : LessonKind.REGULAR,
          makeupFor,
          startsAt,
          endsAt,
          createdBy: actor.actorId,
          createKey: key,
        }, LESSON_INCLUDE).then(learnerLesson);
        if (makeupFor) busy = await teacherHasLessonAt(tx, created.teacherId, created.startsAt, created.endsAt, created.id);
        // CHATSCHED-001: the family hears of a lesson added outside the weekly
        // times, like any other lesson change.
        await this.postCard(tx, created, actor, CardKind.LESSON_SCHEDULED, this.cardBase(created), lang, {
          idempotencyKey: cardKey(created, 'created'),
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'lesson.scheduled',
          entity: 'lesson',
          entityId: created.id,
          after: { learnerId, teacherId: created.teacherId, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(), ...(subjectId ? { subjectId } : {}) },
          reason: makeupFor ? 'make-up lesson scheduled' : 'lesson scheduled',
        });
        return created;
      }),
    );
    const dto = {
      ...this.toDto(lesson, 'manager', new Date(), await this.escalationMs()),
      ...subjectPart(await loadSubjectTags(this.prisma, [lesson.learnerId]), lesson.learnerId, lesson.subjectId),
    };
    return makeupFor ? { ...dto, ...teacherBusyFields(busy) } : dto;
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  /** The children among `learnerIds` whose package ended (the group is locked). Empty when the package lock is off. */
  private async stoppedLearners(learnerIds: ReadonlyArray<string | null>): Promise<Set<string>> {
    const ids = [...new Set(learnerIds.filter((x): x is string => x !== null))];
    if (ids.length === 0 || !this.locks?.packageEnforced) return new Set();
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT x::text AS id FROM unnest(${ids}::uuid[]) AS x WHERE chat.learner_package_closed(x)`;
    return new Set(rows.map((r) => r.id));
  }

  /** PD-97: the ADDED subjects (among these ids) whose package ended. Only their own lessons stop. */
  private async stoppedSubjects(subjectIds: ReadonlyArray<string | null>): Promise<Set<string>> {
    const ids = [...new Set(subjectIds.filter((x): x is string => x !== null))];
    if (ids.length === 0 || !this.locks?.packageEnforced) return new Set();
    const rows = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT x::text AS id FROM unnest(${ids}::uuid[]) AS x WHERE chat.subject_package_closed(x)`;
    return new Set(rows.map((r) => r.id));
  }

  /**
   * The lessons the caller may see in [from, to): a teacher, their own; a
   * contact, their family's children's; the Teachers department, any (filtered
   * by teacherId / learnerId); a supervisor, the children they supervise.
   */
  async list(actorId: string, query: { from?: string; to?: string; teacherId?: string; learnerId?: string }) {
    const actor = await this.conversations.requireActor(actorId);
    if (!actor.isActive || !actor.organizationId) throw new CommError(CommErrorCode.LESSON_DENIED, 'inactive actor');
    const now = new Date();
    const from = query.from ? parseDate(query.from, 'from') : new Date(now.getTime() - 7 * 86_400_000);
    const to = query.to ? parseDate(query.to, 'to') : new Date(now.getTime() + 28 * 86_400_000);
    if (to <= from || to.getTime() - from.getTime() > MAX_RANGE_DAYS * 86_400_000) {
      throw invalid(`from/to: a window of at most ${MAX_RANGE_DAYS} days`);
    }
    if (query.teacherId !== undefined && !isUuid(query.teacherId)) throw invalid('teacherId: must be a uuid');
    if (query.learnerId !== undefined && !isUuid(query.learnerId)) throw invalid('learnerId: must be a uuid');

    const where: Prisma.LessonWhereInput = {
      ...LEARNER_LESSON,
      organizationId: actor.organizationId,
      startsAt: { gte: from, lt: to },
      ...(query.teacherId ? { teacherId: query.teacherId } : {}),
      ...(query.learnerId ? { learnerId: query.learnerId } : {}),
    };
    let standing: LessonStanding;
    // PD-35: a teacher supervisor under strict scope stands as 'manager' to their
    // own teachers' lessons only, and as the PD-8 supervisor to the rest.
    let narrowedTo: ReadonlySet<string> | null = null;
    // PD-94: which group lessons this viewer reads (the same people, by the same rules, as for a private lesson).
    let groupMode: { all: boolean; teacherIds?: string[]; supervisedLearners?: string[] } = { all: false };
    if (actor.kind === ActorKind.TEACHER) {
      standing = 'teacher';
      where.teacherId = actor.actorId;
      if (query.teacherId && query.teacherId !== actor.actorId) return { lessons: [] };
    } else if (actor.kind === ActorKind.CONTACT) {
      standing = 'family';
      where.learner = { familyId: actor.familyId };
    } else if (actor.kind === ActorKind.STAFF) {
      // The same rule as AuthorizationService.lessonStanding: the super admin
      // reads every lesson (PD-8), not only the learners they supervise.
      const teachers = await this.teachersFacts(actor);
      if (actor.staffRole === StaffRole.SUPER_ADMIN || (teachers.department && teachers.scope.all)) {
        standing = 'manager';
        groupMode = { all: true };
      } else if (teachers.department && !teachers.scope.all) {
        standing = 'supervisor';
        narrowedTo = teachers.scope.teacherIds;
        groupMode = { all: false, teacherIds: [...narrowedTo], supervisedLearners: await this.supervisedLearnerIds(actor, now) };
        where.OR = [
          { teacherId: { in: [...narrowedTo] } },
          { learnerId: { in: await this.supervisedLearnerIds(actor, now, query.learnerId) } },
        ];
      } else {
        standing = 'supervisor';
        where.learnerId = { in: await this.supervisedLearnerIds(actor, now, query.learnerId) };
        groupMode = { all: false, supervisedLearners: await this.supervisedLearnerIds(actor, now) };
      }
    } else {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'only people take part in lessons');
    }

    // A moved original is no lesson (hidden); a paused or payment-held row whose slot was filled again is history,
    // not a second lesson at that time. Both left out IN THE QUERY, so the row limit counts only what is shown.
    where.AND = [NOT_A_MOVED_ORIGINAL];
    const superseded = await supersededSuspended(this.prisma, { organizationId: actor.organizationId, from, to });
    if (superseded.length > 0) where.id = { notIn: superseded };
    const rows = await this.prisma.lesson.findMany({
      where,
      include: LESSON_INCLUDE,
      orderBy: { startsAt: 'asc' },
      take: 1000,
    });
    const escalation = await this.escalationMs();
    // Group package lock: a lesson still to come of a child whose package ended is STOPPED until renewal -- the teacher reads
    // it as such and does not wait for a student who will not come.
    const upcoming = rows.filter((r) => r.outcome === null && r.startsAt > now);
    const stopped = await this.stoppedLearners(upcoming.filter((r) => r.subjectId === null).map((r) => r.learnerId));
    const stoppedSubject = await this.stoppedSubjects(upcoming.map((r) => r.subjectId));
    const subjectTags = await loadSubjectTags(this.prisma, rows.map((r) => r.learnerId));
    const privateLessons = rows.map((r) => {
      const l = learnerLesson(r);
      const own: LessonStanding = narrowedTo?.has(l.teacherId) ? 'manager' : standing;
      return {
        ...this.toDto(l, own, now, escalation),
        acts: this.actsFor(actor, own, l, now),
        ...(r.outcome === null && r.startsAt > now && (r.subjectId ? stoppedSubject.has(r.subjectId) : stopped.has(r.learnerId as string)) ? { packageStopped: true } : {}),
        ...subjectPart(subjectTags, r.learnerId, r.subjectId),
      };
    });
    // PD-94: group lessons, as ONE lesson each. A viewer with no group lesson gets exactly the list they always had.
    const groupLessons = await this.groups.list(actor, { from, to, teacherId: query.teacherId, learnerId: query.learnerId }, groupMode, now, escalation);
    if (groupLessons.length === 0) return { lessons: privateLessons };
    return { lessons: [...privateLessons, ...groupLessons].sort((a, b) => a.startsAt.localeCompare(b.startsAt)) };
  }

  /** The actor behind an id (for routes that hand an Actor to GroupLessons). */
  conversations_actor(actorId: string): Promise<Actor> {
    return this.conversations.requireActor(actorId);
  }

  /** PD-63 stage 3: whether the lesson counts toward the package right now (chat.lesson_counts), read inside the transaction. */
  async countsNow(tx: Tx, lessonId: string): Promise<boolean> {
    const [r] = await tx.$queryRaw<Array<{ counts: boolean }>>`
      SELECT chat.lesson_counts(l) AS counts FROM chat.lesson l WHERE l.id = ${lessonId}::uuid`;
    return r?.counts === true;
  }

  /** "Apology 2 of 2 this month" for a student's apology; null for any other lesson. The allowance is chat.config's. */
  async apologyPosition(lessonId: string): Promise<{ ordinal: number; allowance: number; month: string } | null> {
    const [r] = await this.prisma.$queryRaw<Array<{ ordinal: number; allowance: number; month: Date }>>`
      SELECT ordinal, allowance, month FROM chat.apology_position(${lessonId}::uuid)`;
    return r ? { ordinal: r.ordinal, allowance: r.allowance, month: r.month.toISOString().slice(0, 7) } : null;
  }

  /** PD-68: what an apology filed now for this lesson would be (chat.apology_outlook); null for a lesson no package counts. */
  async apologyOutlook(lessonId: string): Promise<{ used: number; allowance: number; month: string; willCount: boolean } | null> {
    const [r] = await this.prisma.$queryRaw<Array<{ used: number; allowance: number; month: Date; will_count: boolean }>>`
      SELECT used, allowance, month, will_count FROM chat.apology_outlook(${lessonId}::uuid)`;
    return r ? { used: r.used, allowance: r.allowance, month: r.month.toISOString().slice(0, 7), willCount: r.will_count } : null;
  }

  async get(actorId: string, lessonId: string, forTimes = false): Promise<Awaited<ReturnType<LessonService['getPrivate']>>> {
    const actor = await this.conversations.requireActor(actorId);
    // PD-94: a group lesson is read by its own rules (a parent: their own child's line only). Same fields as a private lesson's.
    const group = await this.groups.get(actor, lessonId);
    if (group) return group as unknown as Awaited<ReturnType<LessonService['getPrivate']>>;
    return this.getPrivate(actor, lessonId, forTimes);
  }

  private async getPrivate(actor: Actor, lessonId: string, forTimes: boolean) {
    const { lesson, standing } = await this.load(actor, lessonId, forTimes);
    const now = new Date();
    const request = await this.requestView(lesson.id, standing);
    // PD-70: while a request waits, the requester has nothing more to file for this lesson.
    const acts = this.actsFor(actor, standing, lesson, now).filter(
      (a) => !(request?.status === 'pending' && (standing === 'family' || standing === 'teacher') && (a === 'apology' || a === 'teacher_apology')),
    );
    const numbering = acts.includes('report') ? await this.suggestedNumbering(lesson.learnerId, lesson.subjectId) : null;
    const dto = this.toDto(lesson, standing, now, await this.escalationMs());
    return {
      ...dto,
      ...subjectPart(await loadSubjectTags(this.prisma, [lesson.learnerId]), lesson.learnerId, lesson.subjectId),
      // PD-79: before a report exists, the marker takes its numbers from the place the report form would start at.
      ...(!lesson.report && numbering ? this.markerPart(lesson, { n: numbering.suggestedLessonNumber, m: numbering.suggestedLessonTotal ?? null }) : {}),
      acts,
      // PD-63 stage 3: which apology of the month this is, out of the allowance -- the supervisor's panel.
      ...(standing === 'manager' || standing === 'supervisor' ? { apologyAllowance: await this.apologyPosition(lesson.id) } : {}),
      // PD-68: what an apology filed now would be, for whoever may file one (the family, or staff for it).
      ...(acts.includes('apology') || acts.includes('late_apology') || acts.includes('late_excuse') ? { apologyOutlook: await this.apologyOutlook(lesson.id) } : {}),
      // PD-15: the number the report form starts from, as "+" offers it.
      // PD-30: with M, the lessons of the subscription it falls in.
      ...(numbering ?? {}),
      // PD-70: the apology request on this lesson and where it stands: pending, approved or rejected.
      apologyRequest: request,
    };
  }

  /**
   * The tickets the caller may open on this one lesson now -- what "+" would
   * offer for it, so the teacher's Schedule can act on any lesson, not only the
   * one a chat shows. Advisory, like ticketsFor: each is decided again on submit.
   */
  actsFor(actor: Actor, standing: LessonStanding, lesson: LessonWithRelations, now: Date): LessonAct[] {
    return availableActs(lesson, now).filter((act) => this.authz.canRecordLessonAct(actor, standing, act).allowed);
  }

  /**
   * The Teachers department's queue: lessons still open after their end (the
   * overdue ones first) and rulings waiting for a decision. A query, not a
   * stored list: it cannot drift from the lessons it describes.
   */
  async needsAction(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireManager(actor);
    const now = new Date();
    const escalation = await this.escalationMs();
    // PD-35: the queue of the teachers in the caller's scope.
    const scope = await this.teacherScope.scopeOf(actor);
    const ours = (teacherId: string | null | undefined) => scopeCovers(scope, teacherId);
    const open = await this.prisma.lesson.findMany({
      where: { ...LEARNER_LESSON, organizationId: actor.organizationId, outcome: null, endsAt: { lte: now } },
      include: LESSON_INCLUDE,
      orderBy: { endsAt: 'asc' },
      take: 500,
    }).then((rows) => rows.map(learnerLesson).filter((l) => ours(l.teacherId)));
    const rulings = (await this.prisma.lessonRuling.findMany({
      where: { organizationId: actor.organizationId, decision: null },
      include: { lesson: { include: LESSON_INCLUDE } },
      orderBy: { openedAt: 'asc' },
      take: 500,
    })).filter((r) => ours(r.lesson.teacherId));
    // PD-70: the apology requests waiting for a decision -- a parent's or a teacher's, nothing counts until one is approved.
    const apologyRequests = (await this.prisma.apologyRequest.findMany({
      where: { organizationId: actor.organizationId, status: 'pending', lesson: { learnerId: { not: null } } },
      include: { lesson: { include: LESSON_INCLUDE } },
      orderBy: { requestedAt: 'asc' },
      take: 500,
    })).filter((r) => ours(r.lesson.teacherId));
    const lessons = open.map((l) => this.toDto(l, 'manager', now, escalation));
    // PD-11 T2: teacher-cancelled lessons nobody replaced within the window, and
    // families waiting for an answer about their regular times.
    const windowDays = Number(await this.config.get('lesson.makeup_window_days'));
    const owed = (await this.owedMakeups(actor.organizationId as string, { closedDaysAgo: windowDays })).filter((l) => ours(l.teacherId));
    const pending = await this.prisma.scheduleChangeRequest.findMany({
      where: { organizationId: actor.organizationId, status: 'pending' },
      orderBy: { createdAt: 'asc' },
      take: 500,
    });
    const learners = new Map(
      (await this.prisma.learner.findMany({ where: { id: { in: pending.map((r) => r.learnerId) } }, select: { id: true, name: true, teacherId: true } }))
        .map((l) => [l.id, l]),
    );
    const requests = pending.filter((r) => ours(learners.get(r.learnerId)?.teacherId));
    const learnerNames = new Map([...learners.values()].map((l) => [l.id, l.name]));
    return {
      overdue: lessons.filter((l) => l.phase === 'overdue'),
      awaitingClose: lessons.filter((l) => l.phase === 'awaiting_close'),
      rulings: rulings.map((r) => ({
        ...rulingDto(r),
        lesson: this.toDto(learnerLesson(r.lesson), 'manager', now, escalation),
      })),
      apologyRequests: await Promise.all(apologyRequests.map(async (r) => ({
        id: r.id,
        side: r.side,
        requestedAt: r.requestedAt.toISOString(),
        reason: r.reasonNote,
        reasonCode: r.reasonCode,
        ...(r.side === 'student' && r.warnedWillCount !== null
          ? { warning: { used: r.warnedUsed, allowance: r.warnedAllowance, willCount: r.warnedWillCount } }
          : {}),
        lesson: this.toDto(learnerLesson(r.lesson), 'manager', now, escalation),
      }))),
      makeupsOverdue: owed.map((l) => this.toDto(l, 'manager', now, escalation)),
      // PD-11 T3: paused learners coming back within the notice window -- the
      // team's half of the return notice (the family's half is a card). "Today"
      // is the pause's own, exactly as LifecycleService.sweep reads it (the
      // learner's teacher's zone), never the database's UTC current_date: the two
      // disagreed for the hours after local midnight.
      returningSoon: (
        await this.prisma.$queryRaw<Array<{ id: string; learner_id: string; name: string; return_on: Date; teacher_id: string | null }>>`
          SELECT s.id::text AS id, s.learner_id::text AS learner_id, l.name, s.return_on, l.teacher_id::text AS teacher_id
            FROM chat.learner_suspension s JOIN chat.learner l ON l.id = s.learner_id
           WHERE s.organization_id = ${actor.organizationId}::uuid AND s.status = 'active' AND s.kind = 'temporary'
             AND s.return_on - ${Number(await this.config.get('lesson.return_notice_days'))}::int
                 <= (now() AT TIME ZONE coalesce(
                      chat.teacher_zone(l.teacher_id),
                      ${DEFAULT_ZONE}))::date
           ORDER BY s.return_on`
      ).filter((r) => ours(r.teacher_id)).map((r) => ({
        suspensionId: r.id,
        learner: { id: r.learner_id, name: r.name },
        returnOn: r.return_on.toISOString().slice(0, 10),
      })),
      scheduleRequests: requests.map((r) => ({
        id: r.id,
        learner: { id: r.learnerId, name: learnerNames.get(r.learnerId) ?? '' },
        slots: r.slots,
        note: r.note,
        createdAt: r.createdAt.toISOString(),
      })),
    };
  }

  /**
   * Lessons the teacher did not give that still owe the family a make-up: no
   * live make-up replaces them and no supervisor has recorded what was done
   * instead. Optionally only those closed at least `closedDaysAgo` days ago by
   * the DATABASE clock (the follow-up window -- outcome_at is written by that
   * clock, so it is measured by it too) and only for `learnerIds`.
   */
  async owedMakeups(
    organizationId: string,
    opts: { closedDaysAgo?: number; learnerIds?: string[]; since?: Date; causes?: readonly string[] } = {},
  ): Promise<LessonWithRelations[]> {
    // The follow-up queue stays the teacher's misses only; a family's own
    // apology owes a make-up (PD-15) but is never escalated.
    const causes = [...(opts.causes ?? TEACHER_MAKEUP_CAUSES)];
    const ids = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT l.id::text AS id
        FROM chat.lesson l
       WHERE l.organization_id = ${organizationId}::uuid
         -- An index-friendly first cut; the rule itself is chat.lesson_owes_makeup,
         -- the one PD-47's makeup_owed tasks read too (never re-implemented).
         AND (l.outcome = ANY(${causes}::text[])
              OR ('teacher_cancelled' = ANY(${causes}::text[]) AND l.outcome = 'admin_cancelled' AND l.cancel_cause IS NOT NULL))
         AND chat.lesson_owes_makeup(l.id, ${causes}::text[])
         AND (${opts.closedDaysAgo ?? null}::int IS NULL OR l.outcome_at <= now() - make_interval(days => ${opts.closedDaysAgo ?? null}::int))
         AND (${opts.since ?? null}::timestamptz IS NULL OR l.starts_at >= ${opts.since ?? null}::timestamptz)
         AND (${opts.learnerIds ?? null}::uuid[] IS NULL OR l.learner_id = ANY(${opts.learnerIds ?? null}::uuid[]))
       ORDER BY l.outcome_at ASC
       LIMIT 500`;
    if (ids.length === 0) return [];
    return this.prisma.lesson.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      include: LESSON_INCLUDE,
      orderBy: { outcomeAt: 'asc' },
    }).then((rows) => rows.map(learnerLesson));
  }

  /**
   * The lesson tickets the caller may open in one conversation right now --
   * what the client puts under "+". Advisory, exactly like canCall: each ticket
   * is re-decided when it is submitted.
   */
  /**
   * CHATSCHED-002 (PD-46 §3.4, owner Q2): a lesson card is history and is
   * never rewritten, but nobody should act on an old time. For every lesson a
   * time-announcing card in this conversation is about, where that lesson is
   * NOW: the end of its move chain (moved_from), its time and a plain status.
   * The family's view: no reason, no recorder. The same read check as every
   * conversation route; the times are those its own later cards announce.
   */
  async lessonNow(actorId: string, conversationId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const tenant = this.authz.canActInOrganization(actor, conv.organizationId);
    if (!tenant.allowed) throw new CommError(tenant.code, tenant.reason, 404);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    const read = await this.conversations.canReadResolved(actor, conv, membership);
    if (!read.allowed) throw new CommError(read.code, read.reason);
    const rows = await this.prisma.$queryRaw<Array<{ lesson_id: string; current_id: string; starts_at: Date; ends_at: Date; outcome: string | null; merged: boolean }>>`
      WITH RECURSIVE carded AS (
        SELECT c.lesson_id, max(m.seq) AS last_seq
          FROM chat.message_card c
          JOIN chat.message m ON m.id = c.message_id
         WHERE m.conversation_id = ${conv.id}::uuid
           AND m.deleted_at IS NULL
           AND c.lesson_id IS NOT NULL
           AND c.kind = ANY(${TIMED_CARD_KINDS}::text[])
         GROUP BY c.lesson_id
         ORDER BY last_seq DESC
         LIMIT ${LESSON_NOW_LIMIT}
      ), chain AS (
        SELECT l.id AS origin, l.id AS cur, 0 AS depth
          FROM carded JOIN chat.lesson l ON l.id = carded.lesson_id
         WHERE l.organization_id = ${conv.organizationId}::uuid
        UNION ALL
        SELECT chain.origin, n.id, chain.depth + 1
          FROM chain JOIN chat.lesson n ON n.moved_from = chain.cur
         WHERE chain.depth < 50
      )
      SELECT DISTINCT ON (chain.origin)
             chain.origin::text AS lesson_id, l.id::text AS current_id, l.starts_at, l.ends_at, l.outcome,
             -- PD-79: a lesson a supervisor merged into the one before it (a live length change names it).
             EXISTS (SELECT 1 FROM chat.lesson_length_change c WHERE c.merged_lesson_id = l.id AND c.undone_at IS NULL) AS merged
        FROM chain JOIN chat.lesson l ON l.id = chain.cur
       ORDER BY chain.origin, chain.depth DESC`;
    return {
      lessons: rows.map((r) => ({
        lessonId: r.lesson_id,
        currentLessonId: r.current_id,
        startsAt: r.starts_at.toISOString(),
        endsAt: r.ends_at.toISOString(),
        status: r.merged && r.outcome === LessonOutcome.RESCHEDULED ? 'merged' : nowStatus(r.outcome),
      })),
    };
  }

  async ticketsFor(actorId: string, conversationId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const conv = await this.conversations.requireConversation(conversationId);
    const tenant = this.authz.canActInOrganization(actor, conv.organizationId);
    if (!tenant.allowed) throw new CommError(tenant.code, tenant.reason, 404);
    const membership = await this.conversations.membershipOf(conv.id, actor.actorId);
    // The one read check every conversation route makes: someone who may not
    // read the conversation is refused (403), not told it has no tickets. A
    // reader who is not a member (staff in scope) still gets none to act on.
    const read = await this.conversations.canReadResolved(actor, conv, membership);
    if (!read.allowed) throw new CommError(read.code, read.reason);
    // PD-70: the primary is seated in her families' chats; the substitute who holds her handover (basis 'handover') and the colleague
    // who holds a live PD-33 backup (basis 'backup') read them without a seat -- both read live on each request -- and are given the
    // same cards, otherwise the apology, teacher apology, late excuse and make-up cards never appear for them. Any other reader who
    // is not a member (the super admin, a manager) still gets none to act on.
    const basis = actor.kind === ActorKind.STAFF ? await this.conversations.staffAccess(actor, conv) : null;
    const covering = basis === StaffAccessBasis.HANDOVER || basis === StaffAccessBasis.BACKUP;
    if ((!membership && !covering) || conv.archivedAt) return { tickets: [] };
    const learnerIds = await this.learnersOf(conv);
    if (learnerIds.length === 0) return { tickets: [] };
    const now = new Date();
    const rows = await this.prisma.lesson.findMany({
      where: {
        learnerId: { in: learnerIds },
        organizationId: conv.organizationId,
        OR: [
          { startsAt: { gte: new Date(now.getTime() - LATE_APOLOGY_HOURS * 3_600_000), lte: new Date(now.getTime() + 14 * 86_400_000) } },
          // An open lesson from before that is still owed its report.
          { outcome: null, startsAt: { gte: new Date(now.getTime() - REPORT_LOOKBACK_DAYS * 86_400_000), lte: now } },
        ],
      },
      include: LESSON_INCLUDE,
      orderBy: { startsAt: 'asc' },
    }).then((found) => found.map(learnerLesson));
    const tickets: Array<{
      ticket: LessonAct | 'change_lesson_time';
      /** Null for a ticket about the learner rather than one lesson (a regular-time change). */
      lessonId: string | null;
      learner: { id: string; name: string };
      startsAt: string | null;
      endsAt: string | null;
      /** PD-97: only for a student with added subjects. */
      subject?: { id: string | null; name: string };
      /** PD-15, a report ticket only: the number the report form starts from. */
      suggestedLessonNumber?: number;
      /** PD-30: the M of "Lesson N of M", when the child has a subscription. */
      suggestedLessonTotal?: number;
      /**
       * PD-68, an apology ticket only: how many apologies the child has used in the lesson's month, the allowance, and whether
       * this one would count (be taken from the package, with no make-up) -- so the sheet can say so BEFORE it is sent.
       */
      apologyOutlook?: { used: number; allowance: number; month: string; willCount: boolean };
    }> = [];
    // PD-15: a staff member's standing is computed exactly as load() computes
    // it, so the child's supervisor sees the excuse cards in the group.
    const staff = actor.kind === ActorKind.STAFF;
    const teachers = staff ? await this.teachersFacts(actor) : { department: false, scope: NO_TEACHERS };
    const supervised = new Set(staff && !(teachers.department && teachers.scope.all) ? await this.supervisedLearnerIds(actor, now) : []);
    const standingFor = (l: { learnerId: string } & Parameters<LessonService['scopeOf']>[0]) =>
      this.authz.lessonStanding(actor, this.scopeOf(l), {
        teachersDepartment: teachers.department && scopeCovers(teachers.scope, l.teacherId),
        supervisesLearner: supervised.has(l.learnerId),
      });
    const lessonNumbers = new Map<string, { suggestedLessonNumber: number; suggestedLessonTotal?: number }>();
    const ticketSubjects = await loadSubjectTags(this.prisma, rows.map((r) => r.learnerId));
    // PD-70: a lesson with an apology request waiting offers its family and its teacher no second apology.
    const waiting = new Set(
      (await this.prisma.apologyRequest.findMany({ where: { lessonId: { in: rows.map((r) => r.id) }, status: 'pending' }, select: { lessonId: true } }))
        .map((r) => r.lessonId),
    );
    for (const l of rows) {
      const standing = standingFor(l);
      if (!standing) continue;
      for (const act of availableActs(l, now)) {
        if (waiting.has(l.id) && (standing === 'family' || standing === 'teacher') && (act === 'apology' || act === 'teacher_apology')) continue;
        if (this.authz.canRecordLessonAct(actor, standing, act).allowed) {
          let numbering: { suggestedLessonNumber: number; suggestedLessonTotal?: number } | undefined;
          if (act === 'report') {
            const numberingKey = `${l.learnerId}:${l.subjectId ?? ''}`;
            if (!lessonNumbers.has(numberingKey)) lessonNumbers.set(numberingKey, await this.suggestedNumbering(l.learnerId, l.subjectId));
            numbering = lessonNumbers.get(numberingKey);
          }
          const outlook = act === 'apology' || act === 'late_apology' || act === 'late_excuse' ? await this.apologyOutlook(l.id) : null;
          tickets.push({
            ticket: act,
            lessonId: l.id,
            learner: { id: l.learner.id, name: l.learner.name },
            ...subjectPart(ticketSubjects, l.learnerId, l.subjectId),
            startsAt: l.startsAt.toISOString(),
            endsAt: l.endsAt.toISOString(),
            ...(numbering ?? {}),
            // PD-79: the report form of a merged or extended lesson says so at the top.
            ...this.markerPart(l, numbering ? { n: numbering.suggestedLessonNumber, m: numbering.suggestedLessonTotal ?? null } : null),
            ...(outlook ? { apologyOutlook: outlook } : {}),
          });
        }
      }
    }

    // PD-11 T2 / PD-15: the make-ups owed here -- after a teacher's or a
    // student's apology -- and asking for new regular times.
    const owed = await this.owedMakeups(conv.organizationId, {
      learnerIds,
      since: new Date(now.getTime() - 60 * 86_400_000),
      causes: MAKEUP_CAUSES,
    });
    for (const l of owed) {
      const standing = standingFor(l);
      if (standing && this.authz.canRecordLessonAct(actor, standing, 'book_makeup').allowed) {
        tickets.push({
          ticket: 'book_makeup',
          lessonId: l.id,
          learner: { id: l.learner.id, name: l.learner.name },
          startsAt: l.startsAt.toISOString(),
          endsAt: l.endsAt.toISOString(),
        });
      }
    }
    if (actor.kind === ActorKind.CONTACT) {
      const learners = await this.prisma.learner.findMany({
        where: { id: { in: learnerIds }, familyId: actor.familyId, organizationId: conv.organizationId },
        select: { id: true, name: true, teacherId: true },
      });
      for (const learner of learners) {
        const scope = { organizationId: conv.organizationId, teacherId: learner.teacherId ?? '', familyId: actor.familyId as string };
        const standing = this.authz.lessonStanding(actor, scope, { teachersDepartment: false, supervisesLearner: false });
        if (!standing || !this.authz.canRecordLessonAct(actor, standing, 'request_schedule_change').allowed) continue;
        const [slots, pending] = await Promise.all([
          this.prisma.learnerScheduleSlot.count({ where: { learnerId: learner.id, validTo: null } }),
          this.prisma.scheduleChangeRequest.count({ where: { learnerId: learner.id, status: 'pending' } }),
        ]);
        if (slots > 0 && pending === 0) {
          tickets.push({
            ticket: 'request_schedule_change',
            lessonId: null,
            learner: { id: learner.id, name: learner.name },
            startsAt: null,
            endsAt: null,
          });
        }
      }
    }
    // PD-31: one "Change lesson time" per child for the family and the child's
    // teacher -- the client asks "this lesson only" or "every week" and each
    // path is decided again on submit. `request_schedule_change` above stays for
    // builds that predate it.
    if (actor.kind === ActorKind.CONTACT || actor.kind === ActorKind.TEACHER) {
      const learners = await this.prisma.learner.findMany({
        where: {
          id: { in: learnerIds },
          organizationId: conv.organizationId,
          ...(actor.kind === ActorKind.CONTACT ? { familyId: actor.familyId } : { teacherId: actor.actorId }),
        },
        select: { id: true, name: true, teacherId: true, familyId: true },
        orderBy: { name: 'asc' },
      });
      for (const learner of learners) {
        if (!learner.teacherId) continue;
        const scope = { organizationId: conv.organizationId, teacherId: learner.teacherId, familyId: learner.familyId };
        const standing = this.authz.lessonStanding(actor, scope, { teachersDepartment: false, supervisesLearner: false });
        if (!standing || !this.authz.canRecordLessonAct(actor, standing, 'move_lesson').allowed) continue;
        tickets.push({
          ticket: 'change_lesson_time',
          lessonId: null,
          learner: { id: learner.id, name: learner.name },
          startsAt: null,
          endsAt: null,
        });
      }
    }
    return { tickets };
  }

  // ------------------------------------------------------------------
  // Tickets
  // ------------------------------------------------------------------

  /**
   * Case 1: the learner attended. The report closes the lesson as held and is
   * posted once. PD-15: mostly taps -- the lesson number, topic and
   * next-lesson choices and a performance level -- plus optional short text.
   * The teacher's note is staff-only and never reaches the card.
   */
  async report(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const fields = reportFields(body);
    // PD-29: optional "practice this week" and surah statuses for the map.
    const materials = parseReportMaterials(body);
    return this.close(actorId, lessonId, 'report', LessonOutcome.HELD, null, async (tx, lesson, actor, lang) => {
      const practice = await this.prepareMaterials(tx, lesson, actor, materials);
      // PD-30: the M of "Lesson N of M" -- the lessons of the subscription this
      // lesson falls in, kept with the report so the card never changes later.
      const lessonTotal = (await lessonPosition(this.prisma, lesson.learnerId, lesson.subjectId))?.m ?? null;
      await tx.lessonReport.create({
        data: {
          lessonId: lesson.id, organizationId: lesson.organizationId, teacherId: lesson.teacherId,
          ...fields, lessonTotal, enteredByKind: 'teacher', enteredBy: actor.actorId,
        },
      });
      await this.reportMaterials?.writeNew(tx, lesson, actor, materials);
      const messageId = await this.postCard(
        tx, lesson, actor, CardKind.LESSON_REPORT, this.reportPayload(lesson, fields, practice, lessonTotal), lang,
      );
      if (messageId) await tx.lessonReport.update({ where: { lessonId: lesson.id }, data: { messageId } });
    });
  }

  /**
   * PD-29: check a report's Materials before anything is written -- a trial
   * has no child to practise, staff do not mark the map from a report, and a
   * library item must be a published item of this organization. The practice
   * as the card shows it, or undefined when the body names none.
   */
  async prepareMaterials(tx: Tx, lesson: LessonWithRelations, actor: Actor, materials: ReportMaterialsInput): Promise<CardPractice[] | undefined> {
    if (!hasMaterials(materials)) return undefined;
    if (!this.reportMaterials) throw invalid('practice and memorization are not available on this server');
    this.reportMaterials.assertApplies(lesson, materials, actor);
    return this.reportMaterials.resolve(tx, lesson.organizationId, materials);
  }

  /**
   * What a report card carries: everything but the private note (PD-29: and its
   * practice, when it has any). PD-30: the M of "Lesson N of M" -- given when
   * the report is first written, else the one the report kept.
   */
  reportPayload(lesson: LessonWithRelations, f: ReportFields, practice?: CardPractice[], lessonTotal?: number | null) {
    const total = lessonTotal === undefined ? lesson.report?.lessonTotal ?? null : lessonTotal;
    return {
      ...this.cardBase(lesson),
      lessonNumber: f.lessonNumber,
      ...(total !== null && f.lessonNumber !== null ? { lessonTotal: total } : {}),
      // PD-79: "حصة مدموجة: الحصة 5 و6 من 20" / "مدة الحصة: 60 دقيقة بدل 30" -- only a changed lesson has one.
      ...this.markerPart(lesson, { n: f.lessonNumber, m: total }),
      coveredTopics: f.coveredTopics,
      covered: f.covered,
      rating: f.rating,
      nextTasks: f.nextTasks,
      homework: f.homework,
      ...(practice && practice.length > 0 ? { practice } : {}),
    };
  }

  /**
   * PD-30 (9): what the report form starts from. With a subscription, the next
   * lesson's place in it ("Lesson 2 of 24"); without one, PD-15's running
   * number alone.
   */
  async suggestedNumbering(learnerId: string, subjectId?: string | null): Promise<{ suggestedLessonNumber: number; suggestedLessonTotal?: number }> {
    const position = await lessonPosition(this.prisma, learnerId, subjectId);
    if (position) return { suggestedLessonNumber: position.n, suggestedLessonTotal: position.m };
    return { suggestedLessonNumber: await this.nextLessonNumber(learnerId, subjectId) };
  }

  /** The number a new report starts from: the child's live reported lessons, plus one. */
  async nextLessonNumber(learnerId: string, subjectId: string | null = null): Promise<number> {
    // PD-97: each subject numbers its own lessons (null = the primary subject, which is every lesson of a student with one subject).
    const last = await this.prisma.lessonReport.findFirst({
      where: { deletedAt: null, lessonNumber: { not: null }, lesson: { learnerId, subjectId, outcome: LessonOutcome.HELD } },
      orderBy: { submittedAt: 'desc' },
      select: { lessonNumber: true },
    });
    if (last?.lessonNumber) return last.lessonNumber + 1;
    const held = await this.prisma.lesson.count({ where: { learnerId, subjectId, outcome: LessonOutcome.HELD, ...LEARNER_LESSON } });
    return held + 1;
  }

  /** Case 2b: no apology and the start has passed -- an absence, credited to the teacher. */
  async absence(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const note = textField(body, 'note', MAX_TEXT, false);
    // PD-63 stage 2: why the student was absent, from the student side of the reasons table.
    const reason = await this.reasons.pickOptional('absence', 'student', reasonCodeField(body), { field: 'reasonCategory', text: note });
    return this.close(actorId, lessonId, 'absence', LessonOutcome.STUDENT_NO_SHOW, note, async (tx, lesson, actor, lang) => {
      // An absence uses up the lesson's place in the package, so the card names it like a held lesson's report does
      // ("Lesson 5 of 20"). Read outside the transaction: the outcome is not yet counted, so n is this lesson's own place.
      const position = await lessonPosition(this.prisma, lesson.learnerId, lesson.subjectId);
      await this.postCard(
        tx, lesson, actor, CardKind.LESSON_ABSENCE,
        {
          ...this.cardBase(lesson), note, ...reasonOnCard(reason),
          ...(position ? { lessonNumber: position.n, lessonTotal: position.m } : {}),
        },
        lang,
      );
    }, null, reason?.code ?? null);
  }

  /**
   * Case 2a: the learner is excused before the start -- by the family (with
   * its reason, shown on the card) or, PD-15, by the child's supervisor from
   * the group, for whom no reason is asked. No report is needed; a make-up is
   * owed and is booked once the family and the teacher agree on a time.
   */
  async apology(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    // Owner, 2026-12-12: the apology is raised by supervision only. A parent or a teacher has no apology to raise: refused first.
    const first = await this.load(actor, lessonId);
    this.requireAct(actor, first.standing, 'apology');
    const code = reasonCodeField(body);
    const reason = textField(body, 'reason', MAX_TEXT, false);
    const category = await this.reasons.pickOptional('absence', 'student', code, { field: 'reasonCategory', text: reason });
    return this.closeAsStudentApology(actorId, lessonId, reason, category, null, null);
  }

  /**
   * Close a lesson as a student's apology before the start, by staff -- directly (a supervisor's own apology) or by approving
   * a family's request (`requestId`, whose words are the family's own: [familyWords]). One path, so the count, the make-up and
   * the card come out the same either way.
   */
  private async closeAsStudentApology(
    actorId: string,
    lessonId: string,
    reason: string | null,
    category: ReasonRef | null,
    familyWords: string | null,
    requestId: string | null,
    decisionNote: string | null = null,
  ) {
    return this.close(actorId, lessonId, 'apology', LessonOutcome.STUDENT_APOLOGY, reason, async (tx, lesson, recorder, lang, updated) => {
      const noticeMinutes = Math.max(0, Math.round((lesson.startsAt.getTime() - Date.now()) / 60_000));
      // PD-63 stage 3: made up, or consumed because the month's allowance was used -- the database decided with the outcome.
      const madeUp = !(await this.countsNow(tx, updated.id));
      await this.postCard(
        tx, lesson, recorder, CardKind.LESSON_APOLOGY,
        {
          ...this.cardBase(lesson), timing: 'before_start', noticeMinutes, makeupOwed: madeUp, madeUp,
          ...(requestId ? { requestId } : {}),
          ...excuseOnCard(category, familyWords),
        },
        lang,
      );
      await this.settleRequests(tx, lesson.id, recorder.actorId, requestId, decisionNote);
    }, reason === null ? 'student excused before the start' : null, category?.code ?? null);
  }

  /**
   * The teacher cannot teach, before the start -- recorded by the teacher or,
   * PD-15, by a supervisor. The reason stays with the lesson for staff; the
   * family's card says only that a make-up follows.
   */
  async teacherApology(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    if (await this.groups.isGroup(lessonId)) {
      const reason = textField(body, 'reason', MAX_TEXT, true) as string;
      const category = await this.reasons.pickOptional('absence', 'teacher', reasonCodeField(body), { field: 'reasonCategory', text: reason });
      return this.groups.teacherAbsence(actorId, lessonId, { act: 'teacher_apology', outcome: LessonOutcome.TEACHER_APOLOGY, note: reason, cause: null, excuseCategory: category?.code ?? null });
    }
    // Owner, 2026-12-12: the apology is raised by supervision only. A teacher has none to raise: refused first.
    const first = await this.load(actor, lessonId);
    this.requireAct(actor, first.standing, 'teacher_apology');
    const reason = textField(body, 'reason', MAX_TEXT, true) as string;
    const category = await this.reasons.pickOptional('absence', 'teacher', reasonCodeField(body), { field: 'reasonCategory', text: reason });
    return this.closeAsTeacherApology(actorId, lessonId, reason, category, null);
  }

  private async closeAsTeacherApology(actorId: string, lessonId: string, reason: string, category: ReasonRef | null, requestId: string | null, decisionNote: string | null = null) {
    return this.close(actorId, lessonId, 'teacher_apology', LessonOutcome.TEACHER_APOLOGY, reason, async (tx, lesson, actor, lang) => {
      await this.postCard(
        tx, lesson, actor, CardKind.LESSON_TEACHER_APOLOGY,
        // PD-50: a teacher's category is personal (health, family) -- kept on the
        // lesson for staff and the teacher, never on the family's card.
        { ...this.cardBase(lesson), makeupOwed: true, ...(requestId ? { requestId } : {}) },
        lang,
      );
      await this.settleRequests(tx, lesson.id, actor.actorId, requestId, decisionNote);
    }, null, category?.code ?? null);
  }

  // ------------------------------------------------------------------
  // PD-70: an apology from a parent or a teacher is a request supervision performs.
  // ------------------------------------------------------------------

  /**
   * Supervision answers a request. `approved` writes the apology exactly as a supervisor's own apology is written (so it is the
   * only thing that counts, owes a make-up and warns); `rejected` leaves the lesson as it was. Either way the requester is told.
   */
  async decideApologyRequest(actorId: string, requestId: string, body: Record<string, unknown>) {
    if (!isUuid(requestId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'request not found');
    const decision = body.decision;
    if (decision !== 'approved' && decision !== 'rejected') throw invalid('decision: one of approved, rejected');
    const note = textField(body, 'note', MAX_TEXT, false);
    const actor = await this.conversations.requireActor(actorId);
    const request = await this.prisma.apologyRequest.findUnique({ where: { id: requestId } });
    if (!request) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'request not found');
    const { lesson, standing } = await this.load(actor, request.lessonId);
    this.requireAct(actor, standing, 'decide_apology_request');
    if (request.status !== 'pending') throw stateError('this request was already decided');
    const lang = await this.languageOf(lesson);

    if (decision === 'rejected') {
      await this.write(() =>
        this.prisma.$transaction(async (tx) => {
          await tx.apologyRequest.update({
            where: { id: request.id },
            data: { status: 'rejected', decidedBy: actor.actorId, decidedAt: new Date(), decisionNote: note },
          });
          await this.postCard(
            tx, lesson, null, CardKind.LESSON_APOLOGY_REJECTED,
            { ...this.cardBase(lesson), requestId: request.id, side: request.side, status: 'rejected', note },
            lang,
          );
          await this.audit.audit(tx, {
            actorId: actor.actorId, action: 'lesson.apology_request_rejected', entity: 'lesson', entityId: lesson.id,
            after: { requestId: request.id, side: request.side }, reason: note ?? 'apology request rejected',
          });
        }),
      );
      return this.get(actorId, lesson.id);
    }

    if (lesson.outcome !== null) throw stateError('this lesson is already closed; reject the request');
    const started = new Date() >= lesson.startsAt;
    if (request.side === 'teacher') {
      if (started) throw stateError('the lesson has started: reject this request and record the missed lesson instead');
      const category = await this.reasons.find('absence', 'teacher', request.reasonCode);
      return this.closeAsTeacherApology(actorId, lesson.id, request.reasonNote as string, category, request.id, note);
    }
    const category = await this.reasons.find('absence', 'student', request.reasonCode);
    if (!started) {
      return this.closeAsStudentApology(actorId, lesson.id, request.reasonNote, category, category ? null : request.reasonNote, request.id, note);
    }
    // After the start there is no excuse (owner, 2026-12-17): the request is rejected, not approved.
    throw stateError('the lesson has started: an excuse after the start is not accepted; reject this request');
  }

  /**
   * A lesson was closed by supervision's apology. The request that asked for it (`requestId`) is approved; any other request still
   * waiting on the lesson is settled with it.
   */
  private async settleRequests(tx: Tx, lessonId: string, staffId: string, requestId: string | null, note: string | null) {
    const now = new Date();
    if (requestId) {
      await tx.apologyRequest.update({ where: { id: requestId }, data: { status: 'approved', decidedBy: staffId, decidedAt: now, decisionNote: note } });
    }
    await tx.apologyRequest.updateMany({
      where: { lessonId, status: 'pending' },
      data: { status: 'approved', decidedBy: staffId, decidedAt: now, decisionNote: note ?? 'recorded by supervision' },
    });
  }

  /** A lesson closed some other way: no request waits on it any more. Approved when the lesson did become that apology, else rejected. */
  private async settleRequestsOnClose(tx: Tx, lesson: Lesson) {
    const waiting = await tx.apologyRequest.findMany({ where: { lessonId: lesson.id, status: 'pending' } });
    for (const r of waiting) {
      const granted = (r.side === 'student' && lesson.outcome === LessonOutcome.STUDENT_APOLOGY)
        || (r.side === 'teacher' && lesson.outcome === LessonOutcome.TEACHER_APOLOGY);
      await tx.apologyRequest.update({
        where: { id: r.id },
        data: {
          status: granted ? 'approved' : 'rejected',
          decidedAt: new Date(),
          decisionNote: granted ? 'recorded by supervision' : 'the lesson was recorded another way',
        },
      });
    }
  }

  /** The request the lesson's readers may see: a family its own (student side), a teacher theirs, staff the latest of either. */
  async requestView(lessonId: string, standing: LessonStanding) {
    const latest = await this.prisma.apologyRequest.findFirst({
      where: {
        lessonId,
        ...(standing === 'family' ? { side: 'student' } : standing === 'teacher' ? { side: 'teacher' } : {}),
      },
      orderBy: { requestedAt: 'desc' },
    });
    if (!latest) return null;
    const staffView = standing === 'manager' || standing === 'supervisor';
    return {
      id: latest.id,
      side: latest.side,
      status: latest.status,
      requestedAt: latest.requestedAt.toISOString(),
      decidedAt: latest.decidedAt?.toISOString() ?? null,
      decisionNote: latest.decisionNote,
      // What the requester was shown when sending; a teacher's request has none, and staff read it with the family's words.
      ...(latest.side === 'student' && latest.warnedWillCount !== null
        ? { warning: { used: latest.warnedUsed, allowance: latest.warnedAllowance, willCount: latest.warnedWillCount } }
        : {}),
      ...(staffView ? { reason: latest.reasonNote, reasonCode: latest.reasonCode } : {}),
      canDecide: latest.status === 'pending' && staffView,
    };
  }

  /**
   * Owner, 2026-12-17: there is no excuse after the start any more -- only the excuse before the lesson (`apology`).
   * The route stays so an old app build gets a clear answer instead of a 404: a supervisor is told why, anyone else is
   * refused as they are for every apology. Nothing is written.
   */
  async lateExcuse(actorId: string, lessonId: string, _body: Record<string, unknown>, _alsoIn?: (tx: Tx) => Promise<void>) {
    const actor = await this.conversations.requireActor(actorId);
    const { standing } = await this.load(actor, lessonId);
    this.requireAct(actor, standing, 'apology');
    throw stateError('an excuse after the start of the lesson is not accepted; only an excuse before the lesson');
  }

  /** Jawwid cancels a lesson. The reason is mandatory and the family is told. */
  /**
   * The academy cancels. `cause` (TEACHER-008) is passed only by leave,
   * suspension and offboarding, never read from the body: such a lesson owes
   * the family a make-up, and the card says so. A manual cancellation has none
   * and owes nothing.
   */
  async cancel(actorId: string, lessonId: string, body: Record<string, unknown>, cause: TeacherCancelCause | null = null) {
    const reason = textField(body, 'reason', MAX_TEXT, true) as string;
    // PD-94: a teacher-caused cancellation (leave, suspension) POSTPONES the whole group's lesson; a plain one just cancels it.
    if (await this.groups.isGroup(lessonId)) {
      return this.groups.teacherAbsence(actorId, lessonId, { act: 'cancel', outcome: LessonOutcome.ADMIN_CANCELLED, note: reason, cause });
    }
    return this.close(actorId, lessonId, 'cancel', LessonOutcome.ADMIN_CANCELLED, reason, async (tx, lesson, _actor, lang) => {
      await this.postCard(
        tx, lesson, null, CardKind.LESSON_CANCELLED,
        { ...this.cardBase(lesson), outcome: LessonOutcome.ADMIN_CANCELLED, reason, ...(cause ? { makeupOwed: true } : {}) },
        lang,
      );
    }, null, null, cause);
  }

  /** The teacher did not come. Recorded by the Teachers department; a make-up is owed. */
  async teacherNoShow(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const note = textField(body, 'note', MAX_TEXT, true) as string;
    if (await this.groups.isGroup(lessonId)) {
      const category = await this.reasons.pickOptional('absence', 'teacher', reasonCodeField(body), { field: 'reasonCategory', text: note });
      return this.groups.teacherAbsence(actorId, lessonId, { act: 'teacher_no_show', outcome: LessonOutcome.TEACHER_NO_SHOW, note, cause: null, excuseCategory: category?.code ?? null });
    }
    // PD-63 stage 2: the teacher-side reason; staff data, never on the family's card (PD-50).
    const reason = await this.reasons.pickOptional('absence', 'teacher', reasonCodeField(body), { field: 'reasonCategory', text: note });
    return this.close(actorId, lessonId, 'teacher_no_show', LessonOutcome.TEACHER_NO_SHOW, note, async (tx, lesson, _actor, lang) => {
      await this.postCard(
        tx, lesson, null, CardKind.LESSON_CANCELLED,
        { ...this.cardBase(lesson), outcome: LessonOutcome.TEACHER_NO_SHOW, makeupOwed: true },
        lang,
      );
    }, null, reason?.code ?? null);
  }

  /**
   * Case 2c: the family apologises after the start (an emergency). It opens a
   * ruling and changes nothing else: the lesson stays credited to the teacher
   * until a supervisor excuses it.
   */
  async lateApology(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.load(actor, lessonId);
    // Owner, 2026-12-12: nobody has the late apology now (a parent never did again; supervision excuses through `late_excuse`).
    this.requireAct(actor, standing, 'late_apology');
    const reason = textField(body, 'reason', MAX_TEXT, true) as string;
    const category = await this.reasons.pickOptional('absence', 'student', reasonCodeField(body), { field: 'reasonCategory', text: reason });
    const now = new Date();
    if (now < lesson.startsAt) throw stateError('the lesson has not started: send an apology instead');
    if (now.getTime() > lesson.startsAt.getTime() + LATE_APOLOGY_HOURS * 3_600_000) {
      throw stateError(`a late apology is accepted for ${LATE_APOLOGY_HOURS} hours after the start`);
    }
    if (lesson.outcome !== null && lesson.outcome !== LessonOutcome.STUDENT_NO_SHOW) {
      throw stateError('a late apology applies only to an absence');
    }
    if (lesson.rulings.some((r) => r.kind === RulingKind.LATE_APOLOGY)) throw stateError('a late apology was already filed');

    const lang = await this.languageOf(lesson);
    await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const ruling = await tx.lessonRuling.create({
          data: {
            organizationId: lesson.organizationId,
            lessonId: lesson.id,
            kind: RulingKind.LATE_APOLOGY,
            openedByKind: ActorKind.CONTACT,
            openedBy: actor.actorId,
            reason,
            excuseCategory: category?.code ?? null,
          },
        });
        await this.postCard(
          tx, lesson, actor, CardKind.LESSON_LATE_APOLOGY,
          { ...this.cardBase(lesson), ...excuseOnCard(category, reason), rulingId: ruling.id },
          lang,
        );
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'lesson.late_apology',
          entity: 'lesson',
          entityId: lesson.id,
          after: { rulingId: ruling.id },
          reason,
        });
      }),
    );
    return this.get(actorId, lessonId);
  }

  /**
   * A supervisor decides a late apology. `excused` turns the lesson into a
   * student apology (the one change chat.guard_lesson allows, because this
   * ruling now says so); `teacher_credited` keeps -- or, if the teacher had not
   * closed it yet, records -- the absence. Either way the family is told.
   */
  async decideRuling(actorId: string, rulingId: string, body: Record<string, unknown>) {
    if (!isUuid(rulingId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'ruling not found');
    const decision = body.decision;
    if (decision !== RulingDecision.EXCUSED && decision !== RulingDecision.TEACHER_CREDITED) {
      throw invalid(`decision: one of ${RulingDecision.EXCUSED}, ${RulingDecision.TEACHER_CREDITED}`);
    }
    const note = textField(body, 'note', MAX_TEXT, false);
    const actor = await this.conversations.requireActor(actorId);
    const ruling = await this.prisma.lessonRuling.findUnique({ where: { id: rulingId } });
    if (!ruling) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'ruling not found');
    const { lesson, standing } = await this.load(actor, ruling.lessonId);
    this.requireAct(actor, standing, 'decide_ruling');
    if (ruling.decision !== null) throw stateError('this ruling is already decided');

    const lang = await this.languageOf(lesson);
    const rulingReason = await this.reasons.find('absence', 'student', ruling.excuseCategory);
    await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        await tx.lessonRuling.update({
          where: { id: ruling.id },
          data: { decision, decidedBy: actor.actorId, decidedAt: new Date(), decisionNote: note },
        });
        const outcome = decision === RulingDecision.EXCUSED ? LessonOutcome.STUDENT_APOLOGY : LessonOutcome.STUDENT_NO_SHOW;
        if (lesson.outcome !== outcome) {
          const updated = await this.writer.update(tx, changeOfOutcome(outcome), lesson.id, {
            outcome, outcomeNote: note ?? ruling.reason, outcomeByKind: ActorKind.STAFF, outcomeBy: actor.actorId, outcomeAt: new Date(),
            // PD-50: an excused late apology keeps the family's category.
            excuseCategory: outcome === LessonOutcome.STUDENT_APOLOGY ? ruling.excuseCategory : null,
          });
          await this.emitClosed(tx, updated, lesson.outcome !== null);
          await this.recordAttendance(tx, updated, actor, lesson.learner.familyId);
        }
        await this.postCard(
          tx, lesson, null, CardKind.LESSON_RULING,
          {
            ...this.cardBase(lesson), rulingId: ruling.id, decision, note,
            ...(decision === RulingDecision.EXCUSED
              ? { ...excuseOnCard(rulingReason, null), madeUp: !(await this.countsNow(tx, lesson.id)) }
              : {}),
          },
          lang,
        );
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'lesson.ruling_decided',
          entity: 'lesson',
          entityId: lesson.id,
          before: { outcome: lesson.outcome },
          after: { rulingId: ruling.id, decision, outcome },
          reason: note ?? `late apology ${decision}`,
        });
      }),
    );
    return this.get(actorId, lesson.id);
  }

  // ------------------------------------------------------------------
  // Internals. The non-private ones are shared with SchedulingService, which
  // posts its cards and loads its lessons exactly as the tickets above do.
  // ------------------------------------------------------------------

  /** Close an open lesson with `outcome`, run the ticket's own writes, and tell Core -- one transaction. */
  private async close(
    actorId: string,
    lessonId: string,
    act: LessonAct,
    outcome: string,
    outcomeNote: string | null,
    then: (tx: Tx, lesson: LessonWithRelations, actor: Actor, lang: CardLanguage, updated: Awaited<ReturnType<LessonWriter['update']>>) => Promise<void>,
    /** PD-15: audit a close that carries no note (a supervisor's excuse before the start) under this reason. */
    auditReason: string | null = null,
    /** PD-50: an excuse's reason category, written with the outcome. */
    excuseCategory: string | null = null,
    /** TEACHER-008: written in the SAME update as the outcome -- the make-up task trigger reads the row then. */
    cancelCause: TeacherCancelCause | null = null,
  ) {
    const actor = await this.conversations.requireActor(actorId);
    const { lesson, standing } = await this.load(actor, lessonId);
    this.requireAct(actor, standing, act);
    if (lesson.outcome !== null) throw stateError('this lesson is already closed');
    const now = new Date();
    const afterStart = outcome === LessonOutcome.HELD || outcome === LessonOutcome.STUDENT_NO_SHOW || outcome === LessonOutcome.TEACHER_NO_SHOW;
    const beforeStart = outcome === LessonOutcome.STUDENT_APOLOGY || outcome === LessonOutcome.TEACHER_APOLOGY;
    if (afterStart && now < lesson.startsAt) throw stateError('the lesson has not started yet');
    if (beforeStart && now >= lesson.startsAt) {
      throw stateError(
        outcome === LessonOutcome.STUDENT_APOLOGY
          ? 'the lesson has started: file a late apology instead'
          : 'the lesson has started: a missed lesson is recorded by the Teachers department',
      );
    }

    const lang = await this.languageOf(lesson);
    await this.write(() =>
      this.prisma.$transaction(async (tx) => {
        const updated = await this.writer.update(tx, changeOfOutcome(outcome), lesson.id, {
          outcome,
          outcomeNote,
          outcomeByKind: actor.kind,
          outcomeBy: actor.actorId,
          outcomeAt: now,
          ...(excuseCategory ? { excuseCategory } : {}),
          ...(cancelCause ? { cancelCause } : {}),
        });
        await then(tx, lesson, actor, lang, updated);
        // A lesson that will not happen reminds nobody -- in the same
        // transaction, so a reminder can never outlive the cancellation.
        if (beforeStart || outcome === LessonOutcome.ADMIN_CANCELLED) await cancelReminders(tx, lesson.id);
        await this.emitClosed(tx, updated, false);
        await this.recordAttendance(tx, updated, actor, lesson.learner.familyId);
        if ((outcomeNote !== null || auditReason !== null) && act !== 'report') {
          await this.audit.audit(tx, {
            actorId: actor.actorId,
            action: `lesson.${outcome}`,
            entity: 'lesson',
            entityId: lesson.id,
            after: { outcome, ...(updated.apologyTiming ? { apologyTiming: updated.apologyTiming } : {}) },
            reason: outcomeNote ?? (auditReason as string),
          });
        }
      }),
    );
    return this.get(actorId, lessonId);
  }

  async emitClosed(tx: Tx, lesson: Lesson, correction: boolean) {
    // PD-70: whatever closed the lesson, an apology request still waiting on it has its answer.
    await this.settleRequestsOnClose(tx, lesson);
    // A make-up cancelled, voided, excused or corrected: the card that owed it re-reads it.
    if (lesson.kind === LessonKind.MAKEUP && lesson.makeupFor) await this.announceOwedCard(tx, lesson.makeupFor);
    await this.outbox.enqueue(tx, CommEvent.LESSON_CLOSED, {
      lessonId: lesson.id,
      learnerId: lesson.learnerId,
      teacherId: lesson.teacherId,
      kind: lesson.kind,
      outcome: lesson.outcome as string,
      startsAt: lesson.startsAt.toISOString(),
      endsAt: lesson.endsAt.toISOString(),
      correction,
    });
  }

  /** PD-9 keeps the class_attended / class_missed vocabulary and emits it from outcomes. */
  async recordAttendance(tx: Tx, lesson: Lesson, actor: Actor, familyId: string) {
    if (lesson.groupId) return; // PD-94: a group lesson's attendance is its lesson_attendance lines, written with the report
    const type =
      lesson.outcome === LessonOutcome.HELD ? 'class_attended'
        : lesson.outcome === LessonOutcome.STUDENT_NO_SHOW ? 'class_missed'
          : null;
    if (!type) return;
    await this.audit.event(tx, {
      familyId,
      actorKind: actor.kind,
      actorId: actor.actorId,
      type,
      payload: { lessonId: lesson.id, learnerId: lesson.learnerId, teacherId: lesson.teacherId },
    });
  }

  /**
   * Post one card into the learner's live student group, in the caller's
   * transaction. It bypasses moderation (PD-9 default 1): it carries a record,
   * not free speech, and a held report would leave the parent blind while the
   * statistics already counted it. The author is the person who recorded it
   * when they are a live member of the group, and Jawwid otherwise. Returns
   * null when the learner has no live student group: the record stands, and
   * the parent's child page still shows it.
   */
  async postCard(
    tx: Tx,
    lesson: CardSubject,
    recorder: Actor | null,
    kind: string,
    payload: Record<string, unknown>,
    lang: CardLanguage,
    opts: CardOptions = {},
  ): Promise<string | null> {
    // PD-94: a group lesson's card goes to the group's chat (once, to every parent), never to one student's.
    const groupId = (lesson as { groupId?: string | null }).groupId;
    if (groupId && lesson.id) {
      const ref = { id: lesson.id, groupId, organizationId: lesson.organizationId, teacherId: lesson.teacherId };
      return kind === CardKind.LESSON_REPORT
        ? this.groupChat.postReport(tx, ref, recorder, payload, lang)
        : this.groupChat.postCard(tx, ref, recorder, kind, payload, lang, opts.idempotencyKey);
    }
    const conv = await this.groupFor(tx, lesson);
    if (!conv) return null;
    return this.postCardInto(tx, conv, lesson.id, recorder, kind, payload, lang, opts);
  }

  /**
   * Post one card into a given conversation (a learner's group, or -- T3 -- a
   * teacher's supervision chat), in the caller's transaction. Same rules as
   * postCard: published, authored by the recorder when they are a live member,
   * by Jawwid otherwise.
   */
  async postCardInto(
    tx: Tx,
    conv: Conversation,
    lessonId: string | null,
    recorder: Actor | null,
    kind: string,
    payload: Record<string, unknown>,
    lang: CardLanguage,
    opts: CardOptions = {},
  ): Promise<string> {
    // PD-46 §3.4: one card per lesson change -- the key is (lesson, revision,
    // change), so the same change posted twice answers the card already there.
    // (A retried REQUEST is a new transaction: it re-reads the lesson, whose
    // revision has moved on, and refuses or posts on its own merits.) The key is
    // locked first, so two transactions posting the same change queue here
    // instead of racing to the unique index -- a P2002 inside a transaction
    // would abort it, so it cannot be caught and turned into "the card exists".
    if (opts.idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${'card:' + opts.idempotencyKey}, 0))`;
      const existing = await tx.messageCard.findUnique({ where: { idempotencyKey: opts.idempotencyKey }, select: { messageId: true } });
      if (existing) return existing.messageId;
    }
    const locked = await tx.$queryRaw<Array<{ last_seq: bigint }>>`
      SELECT last_seq FROM chat.conversation WHERE id = ${conv.id}::uuid FOR UPDATE`;
    const seq = locked[0].last_seq + BigInt(1);
    const members = await tx.conversationMember.findMany({ where: { conversationId: conv.id, leftAt: null } });
    const asMember = recorder !== null && members.some((m) => m.actorId === recorder.actorId);
    const author = asMember ? recorder : null;
    if (author) await this.conversations.assertActorLive(tx, author);

    const now = new Date();
    const body = renderCardBody(kind, payload, lang);
    const message = await tx.message.create({
      data: {
        organizationId: conv.organizationId,
        conversationId: conv.id,
        authorType: author ? author.kind : ActorKind.SYSTEM,
        authorId: author ? author.actorId : null,
        // A staff member recording a card in a chat they belong to speaks as
        // themselves (chat.message requires staff to declare a mode).
        onBehalfMode: author?.kind === ActorKind.STAFF ? OnBehalfMode.OWNER : null,
        type: MessageType.CARD,
        body,
        visibility: Visibility.CUSTOMER,
        moderation: Moderation.PUBLISHED,
        origin: author ? Origin.USER : Origin.AUTOMATION,
        seq,
        attachmentsJson: [],
      },
    });
    await tx.messageCard.create({
      data: {
        messageId: message.id, organizationId: conv.organizationId, kind, lessonId,
        payload: payload as Prisma.InputJsonValue, idempotencyKey: opts.idempotencyKey ?? null,
      },
    });
    const recipients = members.filter((m) => m.actorId !== author?.actorId);
    if (recipients.length > 0) {
      await tx.messageReceipt.createMany({
        data: recipients.map((r) => ({ messageId: message.id, actorId: r.actorId, state: ReceiptState.SENT })),
        skipDuplicates: true,
      });
    }
    const updated = await tx.conversation.update({ where: { id: conv.id }, data: { lastSeq: seq, lastActivityAt: now } });
    await this.outbox.enqueue(tx, CommEvent.MESSAGE_CREATED, {
      conversationId: conv.id,
      messageId: message.id,
      seq: seq.toString(),
      authorKind: message.authorType,
      authorId: message.authorId,
      type: message.type,
      visibility: message.visibility,
      moderation: message.moderation,
      createdAt: message.createdAt.toISOString(),
    });
    await this.outbox.enqueue(tx, CommEvent.CONVERSATION_UPDATED, {
      conversationId: updated.id,
      familyId: updated.familyId,
      state: conversationState(updated),
      needsReply: needsReply(updated),
      lastActivityAt: updated.lastActivityAt.toISOString(),
      handlerId: await this.conversations.responsibleSupervisor(conv),
    });
    await this.audit.event(tx, {
      familyId: conv.familyId,
      actorKind: author ? author.kind : ActorKind.SYSTEM,
      actorId: author ? author.actorId : null,
      type: 'message_sent',
      payload: { conversationId: conv.id, messageId: message.id, type: MessageType.CARD, card: kind, lessonId },
    });
    return message.id;
  }

  /**
   * Where a lesson's card is posted: the learner's live student group, or else a
   * live PD-8 family group that is about the learner AND that this lesson's
   * teacher is in -- or WAS in. Both belong to ONE family
   * (chat.conversation_learner holds a single family's children), so a card
   * never reaches another family.
   *
   * CHATSCHED-012: after a change of teacher the old one has LEFT the group but
   * still closes their remaining lessons, and the family must still read those
   * records (and may contest them), so a group the teacher was ever a member of
   * qualifies, the current one first.
   *
   * Never a group this teacher was never in (#420 review): a family group can
   * hold several children with different teachers, and child A's attendance,
   * apology or ruling (with its notes and excuse category) does not belong in a
   * group that only sibling B's teacher was let into.
   */
  async groupFor(tx: Tx, lesson: CardSubject) {
    // PD-97: a lesson of an ADDED subject speaks in that subject's chat (its own, or the student's when it shares it).
    if (lesson.subjectId) {
      const subject = await tx.learnerSubject.findUnique({ where: { id: lesson.subjectId }, select: { conversationId: true } });
      const chat = subject?.conversationId
        ? await tx.conversation.findFirst({ where: { id: subject.conversationId, archivedAt: null } })
        : null;
      if (chat) return chat;
    }
    const own = await tx.conversation.findFirst({
      where: { type: ConversationType.STUDENT_GROUP, learnerId: lesson.learnerId, subjectId: null, archivedAt: null, organizationId: lesson.organizationId },
      orderBy: { createdAt: 'desc' },
    });
    if (own) return own;
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT c.id::text AS id
        FROM chat.conversation c
        JOIN chat.conversation_learner cl ON cl.conversation_id = c.id
       WHERE cl.learner_id = ${lesson.learnerId}::uuid
         AND c.type = 'family_group'
         AND c.archived_at IS NULL
         AND c.organization_id = ${lesson.organizationId}::uuid
         AND EXISTS (SELECT 1 FROM chat.conversation_member m
                      WHERE m.conversation_id = c.id AND m.actor_id = ${lesson.teacherId}::uuid)
       ORDER BY EXISTS (SELECT 1 FROM chat.conversation_member m
                         WHERE m.conversation_id = c.id AND m.actor_id = ${lesson.teacherId}::uuid AND m.left_at IS NULL) DESC,
                c.created_at DESC
       LIMIT 1`;
    return rows.length ? tx.conversation.findUnique({ where: { id: rows[0].id } }) : null;
  }

  /** The learners a group is about: a student group's one, or a family group's chat.conversation_learner rows. */
  async learnersOf(conv: { id: string; type: string; learnerId: string | null }): Promise<string[]> {
    if (conv.type === ConversationType.STUDENT_GROUP) return conv.learnerId ? [conv.learnerId] : [];
    if (conv.type === ConversationType.FAMILY_GROUP) {
      const rows = await this.prisma.conversationLearner.findMany({ where: { conversationId: conv.id }, select: { learnerId: true } });
      return rows.map((r) => r.learnerId);
    }
    return [];
  }

  /**
   * A make-up was booked for `missedLessonId`, or that make-up was moved. The
   * card that said a make-up is owed is written once (chat.guard_message_card);
   * every read joins its live make-up (owed-makeup.ts). This tells open threads
   * to re-read it, so "excused -- make-up on ..." appears without a reload.
   */
  async announceOwedCard(tx: Tx, missedLessonId: string) {
    const cards = await tx.messageCard.findMany({
      where: { lessonId: missedLessonId, kind: { in: [...MAKEUP_OWED_CARD_KINDS] }, message: { deletedForAll: false } },
      include: { message: { select: { conversationId: true, visibility: true, seq: true } } },
    });
    const now = new Date().toISOString();
    for (const c of cards) {
      if (!c.message.conversationId || !owesMakeup(c.kind, (c.payload ?? {}) as Record<string, unknown>)) continue;
      await this.outbox.enqueue(tx, CommEvent.MESSAGE_UPDATED, {
        conversationId: c.message.conversationId,
        messageId: c.messageId,
        visibility: c.message.visibility,
        editedAt: now,
        // The card may be far up the thread: clients re-read this one message.
        ...(c.message.seq != null ? { seq: c.message.seq.toString() } : {}),
      });
    }
  }

  /** PD-79: `{ weight, lengthMarker }` for a lesson whose length was changed; nothing for a normal one. */
  markerPart(lesson: { weight: number; originalMinutes: number | null; startsAt: Date; endsAt: Date }, place?: { n: number | null; m: number | null } | null) {
    const marker = lengthMarker(lesson, place);
    return marker ? { weight: lesson.weight, lengthMarker: marker } : {};
  }

  cardBase(lesson: Pick<LessonWithRelations, 'id' | 'startsAt' | 'endsAt'> & { learner: { name: string }; teacher: { name: string } }) {
    return {
      lessonId: lesson.id,
      learnerName: lesson.learner.name,
      teacherName: lesson.teacher.name,
      startsAt: lesson.startsAt.toISOString(),
      endsAt: lesson.endsAt.toISOString(),
      durationMinutes: Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000),
    };
  }

  /** Load a lesson the actor may see. A lesson they may not see is answered exactly as an unknown one. */
  async load(actor: Actor, lessonId: string, forTimes = false, withGroups = false): Promise<{ lesson: LessonWithRelations; standing: LessonStanding }> {
    if (!isUuid(lessonId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    // PD-94: only the record flows (correction, report edit, history) accept a group lesson; everything else answers "unknown".
    if (withGroups) {
      const g = await this.groups.load(actor, lessonId);
      if (g) return { lesson: g.lesson, standing: g.standing };
    }
    const row = await this.prisma.lesson.findUnique({ where: { id: lessonId }, include: LESSON_INCLUDE });
    // A trial is TrialService's; here it is answered exactly as an unknown lesson.
    if (!row || row.kind === LessonKind.TRIAL) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const lesson = learnerLesson(row);
    const staff = actor.kind === ActorKind.STAFF;
    const standing = this.authz.lessonStanding(actor, this.scopeOf(lesson), {
      teachersDepartment: staff ? await this.supervisesTeacher(actor, lesson.teacherId) : false,
      supervisesLearner: staff
        ? (await this.supervisedLearnerIds(actor, new Date(), lesson.learnerId)).length > 0 || (forTimes && (await this.changesAnyChildsTimes(actor)))
        : false,
    });
    if (!standing) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    return { lesson, standing };
  }

  scopeOf(lesson: LessonWithRelations) {
    return { organizationId: lesson.organizationId, teacherId: lesson.teacherId, familyId: lesson.learner.familyId };
  }

  requireAct(actor: Actor, standing: LessonStanding, act: LessonAct) {
    const d = this.authz.canRecordLessonAct(actor, standing, act);
    if (!d.allowed) throw new CommError(d.code, d.reason);
  }

  /**
   * Owner, 2026-12-15: changing a child's lesson times (weekly times, one lesson) is the Teachers department's and the
   * super admin's, the child's own Operations supervisor's, and -- for any child -- the Operations Manager's and an
   * Operations backup supervisor's. This is the last two. It widens ONLY the times, never another lesson act.
   */
  async changesAnyChildsTimes(actor: Actor): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.isActive) return false;
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT (chat.is_operations_manager(${actor.actorId}::uuid, ${actor.organizationId}::uuid)
              OR EXISTS (SELECT 1 FROM chat.supervisor_backup b
                          WHERE b.backup_id = ${actor.actorId}::uuid AND b.organization_id = ${actor.organizationId}::uuid
                            AND b.ended_at IS NULL)) AS ok`;
    return rows[0]?.ok === true;
  }

  /**
   * Who may CHANGE a lesson, for a viewer who may SEE it (owner, 2026-12-15): the super admin, the Operations Manager and a
   * backup supervisor any child's lesson times; an Operations supervisor her own children's; the Teachers department the
   * children of the teachers in its scope. A trial is the trial desk's (Sales, Operations, the super admin) or the Teachers
   * department's for a teacher in its scope -- the standing TrialService decides with. Everyone else reads only.
   */
  async timesEditor(actor: Actor): Promise<(l: { kind?: string; teacherId: string | null; learnerId: string | null }) => boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return () => false;
    const superAdmin = actor.staffRole === StaffRole.SUPER_ADMIN;
    const [teachers, anyChild, own, sales, operations] = await Promise.all([
      this.teachersFacts(actor),
      this.changesAnyChildsTimes(actor),
      this.supervisedLearnerIds(actor, new Date()),
      this.inDepartment(actor, 'sales'),
      this.inDepartment(actor, 'operations'),
    ]);
    const ownSet = new Set(own);
    const trialDesk = superAdmin || sales || operations;
    return (l) => {
      const department = teachers.department && scopeCovers(teachers.scope, l.teacherId);
      if (l.kind === 'trial') return trialDesk || department;
      return superAdmin || anyChild || department || (l.learnerId !== null && ownSet.has(l.learnerId));
    };
  }

  async requireManager(actor: Actor) {
    const d = this.authz.canManageLessons(actor, actor.organizationId ?? '', { teachersDepartment: await this.isManager(actor) });
    if (!d.allowed) throw new CommError(CommErrorCode.LESSON_DENIED, d.reason);
  }

  /** The actor manages or belongs to the organization's Teachers department. */
  async isManager(actor: Actor): Promise<boolean> {
    return this.inDepartment(actor, 'teachers');
  }

  /**
   * PD-35: in the Teachers department AND this teacher is in the actor's scope
   * (always, with the switch off). What "the Teachers department" means for one
   * teacher's lessons, transfers and records.
   */
  async supervisesTeacher(actor: Actor, teacherId: string | null | undefined): Promise<boolean> {
    return (await this.isManager(actor)) && (await this.teacherScope.covers(actor, teacherId));
  }

  /** PD-35: in the Teachers department, and which teachers (all of them, with the switch off). */
  async teachersFacts(actor: Actor): Promise<{ department: boolean; scope: TeacherScope }> {
    const department = await this.isManager(actor);
    return { department, scope: department ? await this.teacherScope.scopeOf(actor) : NO_TEACHERS };
  }

  /** The actor manages or belongs to the organization's `kind` department (PD-8). */
  async inDepartment(actor: Actor, kind: 'teachers' | 'sales' | 'operations'): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId || !actor.isActive) return false;
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM chat.department d
         WHERE d.organization_id = ${actor.organizationId}::uuid
           AND d.kind = ${kind}
           AND (d.manager_id = ${actor.actorId}::uuid
                OR EXISTS (SELECT 1 FROM chat.department_member m
                            WHERE m.department_id = d.id AND m.staff_id = ${actor.actorId}::uuid))
      ) AS ok`;
    return rows[0]?.ok === true;
  }

  /** Learners whose PD-8 supervisor is one of the actor's principals (optionally just `only`). */
  async supervisedLearnerIds(actor: Actor, at: Date, only?: string): Promise<string[]> {
    const rows = await this.prisma.$queryRaw<Array<{ learner_id: string }>>`
      SELECT ls.learner_id::text AS learner_id
        FROM chat.learner_supervision ls
       WHERE ls.organization_id = ${actor.organizationId}::uuid
         AND ls.supervisor_id IN (SELECT chat.staff_principals(${actor.actorId}::uuid, ${at}::timestamptz))
         AND (${only ?? null}::uuid IS NULL OR ls.learner_id = ${only ?? null}::uuid)`;
    return rows.map((r) => r.learner_id);
  }

  /**
   * A lesson at a time a person chose (a one-off, a make-up, an agreed move) starts in the future. Nothing else about
   * the teacher's time is checked here: a day off or working hours never close a time (owner, 2026-12-12); only
   * another lesson of the teacher does, and the database's exclusion constraint refuses that.
   */
  async assertOpenTime(_teacherId: string, startsAt: Date, what: string, db: Pick<Prisma.TransactionClient, '$queryRaw'> = this.prisma) {
    const [r] = await db.$queryRaw<Array<{ future: boolean }>>`SELECT ${startsAt}::timestamptz > now() AS future`;
    if (!r.future) throw stateError(`${what} is scheduled in the future`);
  }

  async languageOf(lesson: { learner: { familyId: string } }): Promise<CardLanguage> {
    if (!lesson.learner.familyId) return 'ar'; // a group lesson has no single family
    const family = await this.prisma.family.findUnique({ where: { id: lesson.learner.familyId }, select: { language: true } });
    return family?.language === 'en' ? 'en' : 'ar';
  }

  async escalationMs(): Promise<number> {
    return Number(await this.config.get('lesson.escalation_after_minutes')) * 60_000;
  }

  /** Map the database's refusal to a stable code: the triggers have the last word. */
  async write<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (e instanceof CommError) throw e;
      const text = e instanceof Error ? e.message : String(e);
      if (/23P01|lesson_teacher_is_never_double_booked/.test(text)) {
        throw new CommError(CommErrorCode.LESSON_TEACHER_BUSY, 'the teacher already has a lesson at that time', 409);
      }
      // A unique index refusing a second live record (a second make-up, a second
      // pending request) is a state answer, not a server error.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new CommError(CommErrorCode.LESSON_STATE, 'this was already done', 409);
      }
      if (/23505|23514|check_violation|unique constraint/i.test(text)) {
        const reason = /message: "([^"]+)"/.exec(text)?.[1] ?? 'the lesson does not allow this';
        throw new CommError(CommErrorCode.LESSON_STATE, reason, 409);
      }
      throw e;
    }
  }

  toDto(lesson: LessonWithRelations, standing: LessonStanding, now: Date, escalationMs: number) {
    const ruling = lesson.rulings.find((r) => r.kind === RulingKind.LATE_APOLOGY) ?? null;
    const staffView = standing === 'manager' || standing === 'supervisor';
    return {
      id: lesson.id,
      learner: { id: lesson.learner.id, name: lesson.learner.name },
      teacher: { id: lesson.teacher.id, name: lesson.teacher.name },
      kind: lesson.kind,
      makeupFor: lesson.makeupFor,
      // PD-31: a lesson moved to another time continues as a new row.
      movedFrom: lesson.movedFrom,
      movedTo: lesson.movedToLesson?.startsAt.toISOString() ?? null,
      movedFromStartsAt: lesson.movedFromLesson?.startsAt.toISOString() ?? null,
      movedBy: lesson.movedFrom ? movedByOf(lesson.createdByKind) : null,
      startsAt: lesson.startsAt.toISOString(),
      endsAt: lesson.endsAt.toISOString(),
      durationMinutes: Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000),
      // PD-79: how many package lessons this is (2 once merged) and the minutes before an extension.
      weight: lesson.weight,
      originalMinutes: lesson.originalMinutes,
      ...this.markerPart(lesson, lesson.report ? { n: lesson.report.lessonNumber, m: lesson.report.lessonTotal } : null),
      phase: phaseOf(lesson, now, escalationMs),
      outcome: lesson.outcome,
      // PD-30: suspended by the system because the group is locked for payment
      // -- "Suspended — payment" for the family and staff. A teacher reads only
      // "suspended": nothing financial reaches a teacher.
      ...(isPaymentHold(lesson) && standing !== 'teacher' ? { suspendedFor: 'payment' } : {}),
      apologyTiming: lesson.apologyTiming,
      // PD-15: internal reasons (a teacher's apology, a supervisor's excuse, a
      // correction) are staff's. A family reads only its own apology's reason
      // and a cancellation's, which its card already told it.
      outcomeNote:
        (staffView || standing === 'teacher' || familyMayReadNote(lesson)) && !(standing === 'teacher' && isPaymentHold(lesson))
          ? lesson.outcomeNote
          : null,
      outcomeAt: lesson.outcomeAt?.toISOString() ?? null,
      // PD-63 stage 3: why an absence is the kind it is -- staff's.
      absenceBasis: staffView ? lesson.absenceBasis : undefined,
      // PD-50: the family reads its own excuse's category, never a teacher's.
      excuseCategory: excuseCategoryFor(standing, lesson),
      // Who recorded it is staff-facing; a family sees what happened, not whom to blame.
      outcomeBy: staffView
        ? (lesson.outcomeBy ? { kind: lesson.outcomeByKind, id: lesson.outcomeBy } : null)
        : undefined,
      report: lesson.report && (lesson.report.deletedAt === null || staffView)
        ? {
            lessonNumber: lesson.report.lessonNumber,
            lessonTotal: lesson.report.lessonTotal,
            coveredTopics: lesson.report.coveredTopics,
            covered: lesson.report.covered,
            rating: lesson.report.rating,
            nextTasks: lesson.report.nextTasks,
            homework: lesson.report.homework,
            // The private note: the teacher who wrote it and staff only.
            ...(staffView || standing === 'teacher' ? { note: lesson.report.note } : {}),
            submittedAt: lesson.report.submittedAt.toISOString(),
            updatedAt: lesson.report.updatedAt.toISOString(),
            version: lesson.report.version,
            enteredBy: staffView ? { kind: lesson.report.enteredByKind, id: lesson.report.enteredBy } : undefined,
            deletedAt: lesson.report.deletedAt?.toISOString() ?? null,
            messageId: lesson.report.messageId,
            ...this.markerPart(lesson, { n: lesson.report.lessonNumber, m: lesson.report.lessonTotal }),
          }
        : null,
      // A supervisor's excuse keeps its reason on the ruling: staff's only.
      ruling: ruling && (staffView || ruling.openedByKind === ActorKind.CONTACT) ? rulingDto(ruling) : null,
      corrections: staffView
        ? (lesson.corrections ?? []).map((c) => ({
            id: c.id,
            from: c.fromOutcome,
            to: c.toOutcome,
            apologyTiming: c.apologyTiming,
            reason: c.reason,
            by: c.correctedBy,
            at: c.correctedAt.toISOString(),
          }))
        : undefined,
    };
  }
}

function rulingDto(r: LessonRuling) {
  return {
    id: r.id,
    kind: r.kind,
    reason: r.reason,
    openedAt: r.openedAt.toISOString(),
    decision: r.decision,
    decisionNote: r.decisionNote,
    decidedAt: r.decidedAt?.toISOString() ?? null,
  };
}

export function phaseOf(lesson: Pick<Lesson, 'outcome' | 'startsAt' | 'endsAt'>, now: Date, escalationMs: number): LessonPhase {
  if (lesson.outcome !== null) return 'closed';
  if (now < lesson.startsAt) return 'upcoming';
  if (now < lesson.endsAt) return 'in_progress';
  return now.getTime() >= lesson.endsAt.getTime() + escalationMs ? 'overdue' : 'awaiting_close';
}

/** The tickets a lesson's state and the clock allow -- before asking who may open them. */
export function availableActs(lesson: Pick<Lesson, 'outcome' | 'startsAt'> & { rulings: Pick<LessonRuling, 'kind' | 'decision'>[] }, now: Date): LessonAct[] {
  const started = now >= lesson.startsAt;
  const acts: LessonAct[] = [];
  if (lesson.outcome === null) {
    if (started) acts.push('report', 'absence');
    else acts.push('apology', 'teacher_apology');
  }
  const withinLate = started && now.getTime() <= lesson.startsAt.getTime() + LATE_APOLOGY_HOURS * 3_600_000;
  const absentOrOpen = lesson.outcome === null || lesson.outcome === LessonOutcome.STUDENT_NO_SHOW;
  if (withinLate && absentOrOpen && !lesson.rulings.some((r) => r.kind === RulingKind.LATE_APOLOGY)) {
    acts.push('late_apology');
  }
  // Owner, 2026-12-17: no excuse after the start (`late_excuse` is no longer offered to anyone).
  return acts;
}

/**
 * What owes a make-up (PD-15): the teacher's misses and the student's
 * apologies -- and (TEACHER-008) 'teacher_cancelled', a token rather than an
 * outcome: an academy cancellation whose cancel_cause names the teacher
 * (chat.lesson_owes_makeup reads it).
 */
export const MAKEUP_CAUSES = ['teacher_apology', 'teacher_no_show', 'teacher_cancelled', 'student_apology'] as const;
/** The ones the follow-up queue escalates when no make-up is booked: the teacher's (PD-11 T2; TEACHER-008). */
export const TEACHER_MAKEUP_CAUSES = ['teacher_apology', 'teacher_no_show', 'teacher_cancelled'] as const;

/** TEACHER-008: why the academy cancelled a lesson, when the teacher is the reason. Never from a request body. */
export type TeacherCancelCause = 'teacher_leave' | 'teacher_suspended' | 'teacher_deactivated';

/** PD-30: suspended by the system for payment (SubscriptionEffects' hold). */
export function isPaymentHold(lesson: Pick<Lesson, 'outcome' | 'outcomeByKind'>): boolean {
  return lesson.outcome === LessonOutcome.SUSPENDED && lesson.outcomeByKind === 'system';
}

function familyMayReadNote(lesson: Pick<Lesson, 'outcome' | 'outcomeByKind'>): boolean {
  return lesson.outcome === LessonOutcome.ADMIN_CANCELLED
    || (lesson.outcome === LessonOutcome.STUDENT_APOLOGY && lesson.outcomeByKind === ActorKind.CONTACT);
}

export interface ReportFields {
  lessonNumber: number | null;
  coveredTopics: string[];
  covered: string | null;
  rating: number | null;
  nextTasks: string[];
  homework: string | null;
  note: string | null;
}

/**
 * The fields of a lesson report (PD-15). What was covered is required: at
 * least one topic choice or a short text. Everything else is optional.
 */
export function reportFields(body: Record<string, unknown>): ReportFields {
  const coveredTopics = codeList(body, 'coveredTopics', Object.keys(COVERED_TOPICS));
  const covered = textField(body, 'covered', MAX_TEXT, false);
  if (coveredTopics.length === 0 && covered === null) throw invalid('coveredTopics or covered: say what the lesson covered');
  return {
    lessonNumber: lessonNumberField(body),
    coveredTopics,
    covered,
    rating: ratingField(body),
    nextTasks: codeList(body, 'nextTasks', Object.keys(NEXT_TASKS)),
    homework: textField(body, 'homework', MAX_SHORT, false),
    note: textField(body, 'note', MAX_NOTE, false),
  };
}

function codeList(body: Record<string, unknown>, key: string, known: string[]): string[] {
  const v = body[key];
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.some((c) => typeof c !== 'string' || !known.includes(c))) {
    throw invalid(`${key}: a list of ${known.join(', ')}`);
  }
  return [...new Set(v as string[])];
}

function lessonNumberField(body: Record<string, unknown>): number | null {
  const v = body.lessonNumber;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 9999) throw invalid('lessonNumber: an integer from 1 to 9999');
  return v;
}

/** ReminderService.cancelForSubject, inside the caller's transaction. */
/** PD-31: who moved a lesson, by the kind that created its new row. */
export function movedByOf(createdByKind: string): 'family' | 'teacher' | 'staff' {
  return createdByKind === 'contact' ? 'family' : createdByKind === 'teacher' ? 'teacher' : 'staff';
}

export async function cancelReminders(tx: Tx, lessonId: string): Promise<void> {
  await tx.notification.updateMany({
    where: { status: 'scheduled', dedupeKey: { contains: `:${lessonId}:` } },
    data: { status: 'cancelled' },
  });
  // PD-34: a Notification Center entry not shown yet goes with it (one with a
  // delivery already went by trigger; this reaches one whose push was off).
  await tx.notificationItem.updateMany({
    where: { subjectId: lessonId, cancelledAt: null, visibleAt: { gt: new Date() } },
    data: { cancelledAt: new Date(), cancelReason: 'subject_gone' },
  });
}

/** The cards that announce a time to come: the ones an old time could mislead (CHATSCHED-002). */
const TIMED_CARD_KINDS: string[] = [CardKind.LESSON_SCHEDULED, CardKind.LESSON_MOVED, CardKind.LESSON_MAKEUP_BOOKED];
/** The newest lessons carded in one conversation that lessonNow answers for. */
const LESSON_NOW_LIMIT = 300;

/** What a family may read of where a lesson stands: never why, never who. */
export type LessonNowStatus = 'upcoming' | 'held' | 'missed' | 'cancelled' | 'merged';
function nowStatus(outcome: string | null): LessonNowStatus {
  if (outcome === null) return 'upcoming';
  if (outcome === LessonOutcome.HELD) return 'held';
  if (outcome === LessonOutcome.STUDENT_NO_SHOW || outcome === LessonOutcome.TEACHER_NO_SHOW) return 'missed';
  // An apology, a cancellation, a pause, a replaced weekly time, a voided report.
  return 'cancelled';
}

export function invalid(reason: string) {
  return new CommError(CommErrorCode.VALIDATION, reason, 400);
}
export function stateError(reason: string) {
  return new CommError(CommErrorCode.LESSON_STATE, reason, 409);
}
export function uuidField(body: Record<string, unknown>, key: string): string {
  const v = body[key];
  if (typeof v !== 'string' || !isUuid(v)) throw invalid(`${key}: must be a uuid`);
  return v;
}
export function optionalUuidField(body: Record<string, unknown>, key: string): string | null {
  if (body[key] === undefined || body[key] === null) return null;
  return uuidField(body, key);
}
export function parseDate(v: string, key: string): Date {
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || !/^\d{4}-\d{2}-\d{2}T/.test(v)) throw invalid(`${key}: must be an ISO-8601 timestamp`);
  return d;
}
export function dateField(body: Record<string, unknown>, key: string): Date {
  const v = body[key];
  if (typeof v !== 'string') throw invalid(`${key}: must be an ISO-8601 timestamp`);
  return parseDate(v, key);
}
/**
 * PD-50: who reads an excuse's category. The owner's decision is about the
 * family's own excuses: a family reads the category of a student excuse; a
 * teacher's apology's category is staff data (a teacher's health is not the
 * family's to read), for staff and the teacher only.
 */
export function excuseCategoryFor(
  standing: LessonStanding,
  lesson: Pick<Lesson, 'outcome' | 'excuseCategory'>,
): string | null {
  if (standing === 'family' && lesson.outcome === LessonOutcome.TEACHER_APOLOGY) return null;
  return lesson.excuseCategory;
}

/**
 * PD-50: a correction keeps the category only while the same party stays
 * excused (a student excuse re-timed); a change to the other party (teacher <->
 * student) or away from an excuse drops it -- one party's reason is never
 * passed off as the other's.
 */
export function categoryAfterCorrection(from: string | null, to: string, category: string | null): string | null {
  const excuse = to === LessonOutcome.STUDENT_APOLOGY || to === LessonOutcome.TEACHER_APOLOGY;
  return excuse && from === to ? category : null;
}

/** The reason code a request names: `reasonCategory` (PD-50's name) or `reasonCode`. Which codes exist is the table's. */
export function reasonCodeField(body: Record<string, unknown>): string | null {
  const v = body.reasonCategory ?? body.reasonCode;
  if (v === undefined || v === null || v === '') return null;
  if (typeof v !== 'string') throw invalid('reasonCategory: a reason code');
  return v;
}

/**
 * What an excuse card says about why (PD-50, PD-63 stage 2): the reason when there is one, with its words in both
 * languages -- the family's own words then stay off the card, with staff and the teacher; without one (a client that predates
 * PD-50), the family's words as before. A staff member's or a teacher's words are never on it (PD-15).
 */
export function excuseOnCard(category: ReasonRef | null, familyReason: string | null): Record<string, string> {
  if (category) return reasonOnCard(category);
  return familyReason ? { reason: familyReason } : {};
}

export function textField(body: Record<string, unknown>, key: string, max: number, required: boolean): string | null {
  const v = body[key];
  if (v === undefined || v === null || (typeof v === 'string' && v.trim() === '')) {
    if (required) throw invalid(`${key}: required`);
    return null;
  }
  if (typeof v !== 'string') throw invalid(`${key}: must be text`);
  const t = v.trim();
  if (t.length > max) throw invalid(`${key}: at most ${max} characters`);
  return t;
}
export function ratingField(body: Record<string, unknown>): number | null {
  const v = body.rating;
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1 || v > 5) throw invalid('rating: an integer from 1 to 5');
  return v;
}
