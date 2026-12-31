import { Inject, Injectable, Optional } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, REALTIME_REVOCATION, SUBSCRIPTION_LOCK } from '../platform/tokens';
import { NO_REALTIME_REVOCATION, type RealtimeRevocation } from '../platform/realtime-revocation';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import type { BillingAccess, OperationsDepartmentRole, SalesDepartmentRole } from '../platform/pd012-policy';
import { canGrantSubscriptionException } from '../platform/subscription-policy';
import type { SubscriptionLockReader } from '../platform/subscription-lock';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { BillingService } from '../billing/billing.service';
import { SchedulingService } from '../lessons/scheduling.service';
import { childSubscriptions, academyToday } from '../billing/subscription-reads';
import { dateOnly, day, invalid } from '../billing/validate';
import { parseExtraLessons, parseNewSubject, parseSubjectPackage, parseSubjectPatch, parseSubjectTimes, subjectSupervisorSwap, supervisorOfSubject, type NewSubjectPackage, type SubjectTimes } from './subject-rules';
import { minuteOf } from './registration-subjects';
import { standingOf, subjectStandings, type SubjectPackageStanding } from './subject-packages';

export interface SubjectView {
  /** null = the primary subject (the student's own teacher and course). */
  id: string | null;
  isPrimary: boolean;
  course: { id: string; name: string } | null;
  teacher: { id: string; name: string } | null;
  supervisor: { id: string; name: string } | null;
  conversationId: string | null;
  package: { included: number | null; used: number | null; left: number | null; state: 'open' | 'closed' | 'none' };
  extrasLeft: number;
  /** The subject's current weekly times (none = no lessons will be made for it) and the length of a lesson. */
  times: Array<{ weekday: number; time: string }>;
  durationMinutes: number | null;
}

/**
 * PD-97: several subjects per private student (docs/product/student-multi-subjects.md).
 *
 *   read    the billing readers in scope (as GET /learners/:id/subscription)
 *   write   adding a subject, changing its teacher / supervisor, adding its package: the super admin, the Operations Manager and the
 *           Sales Manager (as adding a package today: canGrantSubscriptionException)
 *   extras  chat.can_grant_subject_extra_lessons (the subject's supervisor, her backup, the manager, the super admin)
 *
 * An added subject has its own packages (chat.subject_package, no commission) and lock; the primary subject is untouched.
 */
@Injectable()
export class StudentSubjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly billing: BillingService,
    private readonly scheduling: SchedulingService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Inject(SUBSCRIPTION_LOCK) private readonly locks: SubscriptionLockReader,
    @Optional() @Inject(REALTIME_REVOCATION) private readonly revocation: RealtimeRevocation = NO_REALTIME_REVOCATION,
  ) {}

  async list(actorId: string, learnerId: string): Promise<SubjectView[]> {
    const { actor, access } = await this.billing.requireReader(actorId);
    const learner = await this.requireLearner(actor, access, learnerId);
    return this.present(learner.id);
  }

  async add(actorId: string, learnerId: string, body: Record<string, unknown>): Promise<SubjectView[]> {
    const { actor, access } = await this.requireGrantor(actorId);
    const learner = await this.requireLearner(actor, access, learnerId);
    const input = parseNewSubject(body ?? {}, learner.teacherId);
    const org = learner.organizationId;
    const [course, teacher, supervisor, enrolment, ownSupervision, existing] = await Promise.all([
      this.prisma.course.findFirst({ where: { id: input.courseId, organizationId: org, isActive: true }, select: { id: true, name: true } }),
      this.prisma.teacher.findFirst({ where: { id: input.teacherId, organizationId: org, isActive: true, leftAt: null }, select: { id: true } }),
      input.supervisorId
        ? this.prisma.staff.findFirst({ where: { id: input.supervisorId, organizationId: org, isActive: true, leftAt: null }, select: { id: true } })
        : Promise.resolve(null),
      this.prisma.learnerEnrollment.findUnique({ where: { learnerId: learner.id }, select: { courseId: true } }),
      this.prisma.learnerSupervision.findUnique({ where: { learnerId: learner.id }, select: { supervisorId: true } }),
      this.prisma.learnerSubject.findFirst({ where: { learnerId: learner.id, courseId: input.courseId, endedAt: null }, select: { id: true } }),
    ]);
    if (!course) throw invalid('courseId: an active course of the academy');
    if (!teacher) throw invalid('teacherId: an active teacher of the academy');
    if (input.supervisorId && !supervisor) throw invalid('supervisorId: an active staff member of the academy');
    if (existing || enrolment?.courseId === input.courseId) {
      throw new CommError(CommErrorCode.SUBSCRIPTION_STATE, 'the student already studies this subject', 409);
    }
    const startsOn = await this.packageStart(input.package);
    await this.refuseClash(learner.id, null, input.times, course.name);
    const supervisorId = supervisorOfSubject(input.supervisorId, ownSupervision?.supervisorId ?? null);
    if (!supervisorId) throw new CommError(CommErrorCode.LEARNER_UNSUPERVISED, 'the student has no supervisor yet; choose one for this subject', 409);
    let sharedChatId: string | null = null;
    if (input.sameChat) {
      const chat = await this.prisma.conversation.findFirst({
        where: { learnerId: learner.id, subjectId: null, type: 'student_group', archivedAt: null },
        select: { id: true },
      });
      if (!chat) throw new CommError(CommErrorCode.SUBSCRIPTION_STATE, 'the student has no chat yet to share', 409);
      sharedChatId = chat.id;
    }
    const subjectId = await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      const subject = await tx.learnerSubject.create({
        data: {
          organizationId: org,
          learnerId: learner.id,
          courseId: course.id,
          teacherId: teacher.id,
          supervisorId: input.supervisorId,
          conversationId: sharedChatId,
          createdBy: actor.actorId,
        },
      });
      let conversationId = sharedChatId;
      if (!input.sameChat) {
        const conv = await this.conversations.createSubjectGroupTx(
          tx,
          learner,
          { id: subject.id, teacherId: teacher.id, courseName: course.name },
          supervisorId,
          actor.actorId,
        );
        await tx.learnerSubject.update({ where: { id: subject.id }, data: { conversationId: conv.id } });
        conversationId = conv.id;
      }
      // The weekly times and the first package are saved with the subject, in this same transaction (PD-102).
      await this.applyTimesTx(tx, actor, learner, subject.id, teacher.id, input.times, startsOn);
      await this.createPackageTx(tx, actor, { organizationId: org, id: subject.id, learnerId: learner.id }, input.package, startsOn);
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'student_subject.added',
        entity: 'learner',
        entityId: learner.id,
        after: { subjectId: subject.id, courseId: course.id, teacherId: teacher.id, supervisorId: input.supervisorId, conversationId, sameChat: input.sameChat, lessons: input.package.lessons, schedule: input.times.schedule, durationMinutes: input.times.durationMinutes },
        reason: 'subject added',
      });
      return subject.id;
    });
    void subjectId;
    await this.materializeNow();
    return this.present(learner.id);
  }

  async patch(actorId: string, subjectId: string, body: Record<string, unknown>): Promise<SubjectView[]> {
    const { actor, access } = await this.requireGrantor(actorId);
    const subject = await this.requireSubject(actor, access, subjectId);
    const learner = await this.requireLearner(actor, access, subject.learnerId);
    const patch = parseSubjectPatch(body ?? {});
    if (patch.supervisorId) {
      const sup = await this.prisma.staff.findFirst({ where: { id: patch.supervisorId, organizationId: subject.organizationId, isActive: true, leftAt: null }, select: { id: true } });
      if (!sup) throw invalid('supervisorId: an active staff member of the academy');
    }
    const teacherChange = patch.teacherId !== undefined && patch.teacherId !== subject.teacherId ? patch.teacherId : null;
    if (teacherChange) {
      const t = await this.prisma.teacher.findFirst({ where: { id: teacherChange, organizationId: subject.organizationId, isActive: true, leftAt: null }, select: { id: true } });
      if (!t) throw invalid('teacherId: an active teacher of the academy');
    }
    const evictions: Array<{ conversationId: string; removed: string[] }> = [];
    await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      let removed: Array<{ conversation_id: string; removed_teacher_id: string }> = [];
      if (teacherChange) {
        const oldSlots = await tx.learnerScheduleSlot.findMany({ where: { subjectId: subject.id, validTo: null } });
        // The same times with the new teacher must be free for her and must not clash with the student's other subjects.
        await this.scheduling.assertFree(
          teacherChange, subject.learnerId,
          oldSlots.map((x) => ({ weekday: x.weekday, startMinute: x.startMinute, durationMinutes: x.durationMinutes })),
          tx, subject.id,
        );
        try {
          removed = await tx.$queryRaw<Array<{ conversation_id: string; removed_teacher_id: string }>>`
            SELECT conversation_id::text, removed_teacher_id::text FROM chat.change_subject_teacher(${subject.id}::uuid, ${teacherChange}::uuid, ${actor.actorId}::uuid)`;
        } catch (e) {
          if (String((e as Error).message).includes('shares the student')) {
            throw new CommError(CommErrorCode.SUBSCRIPTION_STATE, 'this subject shares the student\'s chat: end it and add it again with its own chat to give it another teacher', 409);
          }
          throw e;
        }
        // The weekly times begin again with the new teacher (a time is ended, never edited); the materializer creates the lessons.
        if (oldSlots.length > 0) {
          await tx.learnerScheduleSlot.createMany({
            data: oldSlots.map((s) => ({
              organizationId: s.organizationId, learnerId: s.learnerId, teacherId: teacherChange, weekday: s.weekday, startMinute: s.startMinute,
              durationMinutes: s.durationMinutes, timezone: s.timezone, validFrom: dateOnly(todayIn(s.timezone)), createdBy: actor.actorId, subjectId: subject.id,
            })),
          });
        }
      }
      if (patch.supervisorId !== undefined) {
        await tx.learnerSubject.update({ where: { id: subject.id }, data: { supervisorId: patch.supervisorId } });
        // Rule 2: the admin seat of the subject's OWN chat (case A) follows its supervisor; a shared chat is the student's.
        const chat = await tx.conversation.findFirst({ where: { subjectId: subject.id, type: 'student_group', archivedAt: null }, select: { id: true } });
        if (chat) {
          const students = (await tx.learnerSupervision.findUnique({ where: { learnerId: subject.learnerId }, select: { supervisorId: true } }))?.supervisorId ?? null;
          const swap = subjectSupervisorSwap(subject.supervisorId, patch.supervisorId, students);
          if (swap) {
            const moved = await this.conversations.swapSubjectChatSupervisor(tx, chat.id, swap.from, swap.to, actor.actorId);
            if (moved) evictions.push(moved);
          }
        }
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'student_subject.updated',
        entity: 'learner',
        entityId: learner.id,
        before: { subjectId: subject.id, teacherId: subject.teacherId, supervisorId: subject.supervisorId },
        after: { subjectId: subject.id, teacherId: teacherChange ?? subject.teacherId, supervisorId: patch.supervisorId === undefined ? subject.supervisorId : patch.supervisorId },
        reason: 'subject teacher / supervisor changed',
      });
      void removed;
    });
    for (const e of evictions) if (e.removed.length) this.revocation.leaveConversation(e.removed, e.conversationId);
    if (evictions.some((e) => e.removed.length)) await this.revocation.confirmRevoked();
    return this.present(learner.id);
  }

  /**
   * { lessons, planMonths?, startsOn?, note?, schedule?, durationMinutes? } -- the three roles; earns no commission (it is not a
   * learner_subscription). A package is never saved without weekly times (PD-102): `schedule` replaces the subject's times from the
   * package's start; without it the subject must already have times, which stay as they are.
   */
  async addPackage(actorId: string, subjectId: string, body: Record<string, unknown>): Promise<SubjectView[]> {
    const { actor, access } = await this.requireGrantor(actorId);
    const subject = await this.requireSubject(actor, access, subjectId);
    const input = parseSubjectPackage(body ?? {});
    const times = parseSubjectTimes(body ?? {}, false);
    const startsOn = await this.packageStart(input);
    const current = await this.prisma.learnerScheduleSlot.count({ where: { subjectId: subject.id, validTo: null } });
    if (!times && current === 0) {
      throw invalid('schedule: this subject has no weekly times yet; choose at least one weekly lesson time (a day and an hour) with the package');
    }
    if (times) await this.refuseClash(subject.learnerId, subject.id, times, null);
    const learner = await this.requireLearner(actor, access, subject.learnerId);
    await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      if (times) await this.applyTimesTx(tx, actor, learner, subject.id, subject.teacherId, times, startsOn);
      await this.createPackageTx(tx, actor, subject, input, startsOn);
    });
    if (times) await this.materializeNow();
    return this.present(subject.learnerId);
  }

  /** { lessons, reason } -- exceptional lessons of ONE subject; who may is the database's chat.can_grant_subject_extra_lessons. */
  async grantExtraLessons(actorId: string, subjectId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== 'staff' || !actor.isActive || !actor.organizationId) {
      throw new CommError(CommErrorCode.SUBSCRIPTION_DENIED, 'exceptional lessons are granted by staff only', 403);
    }
    if (!isUuid(subjectId)) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'subject not found');
    const subject = await this.prisma.learnerSubject.findUnique({ where: { id: subjectId.toLowerCase() } });
    if (!subject || subject.organizationId !== actor.organizationId || subject.endedAt) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'subject not found');
    if (!(await this.locks.canGrantSubjectExtraLessons(actor.actorId, subject.id))) {
      throw new CommError(
        CommErrorCode.SUBSCRIPTION_DENIED,
        'exceptional lessons are granted by the subject\'s supervisor, her backup, the department manager or the super admin',
        403,
      );
    }
    const { lessons, reason } = parseExtraLessons(body ?? {});
    const left = await this.prisma.$transaction(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      let rows: Array<{ left: number }>;
      try {
        rows = await tx.$queryRaw<Array<{ left: number }>>`
          SELECT chat.grant_subject_extra_lessons(${subject.id}::uuid, ${actor.actorId}::uuid, ${lessons}::int, ${reason}) AS "left"`;
      } catch (e) {
        if (String((e as Error).message).includes('no standing package')) throw invalid('this subject has no standing package');
        throw e;
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'subject_package.extra_lessons_granted',
        entity: 'learner',
        entityId: subject.learnerId,
        after: { subjectId: subject.id, lessons, lessonsLeft: rows[0]?.left ?? lessons },
        reason,
      });
      return rows[0]?.left ?? lessons;
    });
    return { subjectId: subject.id, learnerId: subject.learnerId, lessons, lessonsLeft: left };
  }

  // ------------------------------------------------------------------
  // PD-102: a subject's package and its weekly times are one thing
  // ------------------------------------------------------------------

  /** The change is committed; the worker's sweep makes the lessons if this does not. */
  private async materializeNow() {
    await this.scheduling.materialize().catch(() => undefined);
  }

  /** The package's start: today by default, from a week back to a month ahead. */
  private async packageStart(input: NewSubjectPackage): Promise<string> {
    const today = await academyToday(this.prisma);
    const startsOn = input.startsOn ?? today;
    const earliest = day(new Date(dateOnly(today).getTime() - 7 * 86_400_000));
    const latest = day(new Date(dateOnly(today).getTime() + 30 * 86_400_000));
    if (startsOn < earliest || startsOn > latest) throw invalid(`startsOn: from ${earliest} to ${latest}`);
    return startsOn;
  }

  private async createPackageTx(
    tx: Prisma.TransactionClient,
    actor: Actor,
    subject: { id: string; organizationId: string; learnerId: string },
    input: NewSubjectPackage,
    startsOn: string,
  ) {
    const row = await tx.subjectPackage.create({
      data: {
        organizationId: subject.organizationId,
        subjectId: subject.id,
        learnerId: subject.learnerId,
        lessonsIncluded: input.lessons,
        planMonths: input.planMonths,
        startsOn: dateOnly(startsOn),
        source: 'manual',
        note: input.note,
        createdBy: actor.actorId,
      },
    });
    await this.audit.audit(tx, {
      actorId: actor.actorId,
      action: 'subject_package.added',
      entity: 'learner',
      entityId: subject.learnerId,
      after: { subjectId: subject.id, packageId: row.id, lessonsIncluded: input.lessons, planMonths: input.planMonths, startsOn },
      reason: input.note ?? 'package added to a subject',
    });
  }

  /** Replace ONE subject's weekly times, from the package's start (never in the past) -- the lessons are made by the materializer. */
  private async applyTimesTx(
    tx: Prisma.TransactionClient,
    actor: Actor,
    learner: { id: string; organizationId: string },
    subjectId: string,
    teacherId: string,
    times: SubjectTimes,
    startsOn: string,
  ) {
    const timezone = await this.scheduling.teacherZone(teacherId);
    const today = await this.scheduling.teacherToday(teacherId);
    const from = startsOn > today ? startsOn : today;
    await this.scheduling.applyScheduleTx(
      tx, actor, learner, teacherId, timezone,
      times.schedule.map((x) => ({ weekday: x.weekday, startMinute: minuteOf(x.time), durationMinutes: times.durationMinutes })),
      from, [], subjectId,
    );
  }

  /**
   * One student cannot be in two lessons at once: the new times of a subject must not overlap a current weekly time of any OTHER
   * subject of the student. The sentence names both subjects. (The database says the same, less kindly, at save time.)
   */
  private async refuseClash(learnerId: string, subjectId: string | null, times: SubjectTimes, newName: string | null) {
    const others = await this.prisma.learnerScheduleSlot.findMany({
      where: { learnerId, validTo: null, ...(subjectId ? { OR: [{ subjectId: null }, { subjectId: { not: subjectId } }] } : {}) },
      select: { weekday: true, startMinute: true, durationMinutes: true, subjectId: true },
    });
    if (others.length === 0) return;
    const [enrolment, added, own] = await Promise.all([
      this.prisma.learnerEnrollment.findUnique({ where: { learnerId }, select: { course: { select: { name: true } } } }),
      this.prisma.learnerSubject.findMany({ where: { learnerId }, select: { id: true, courseId: true } }),
      subjectId ? this.prisma.learnerSubject.findUnique({ where: { id: subjectId }, select: { courseId: true } }) : Promise.resolve(null),
    ]);
    const courses = await this.prisma.course.findMany({ where: { id: { in: [...added.map((a) => a.courseId), ...(own ? [own.courseId] : [])] } }, select: { id: true, name: true } });
    const courseName = new Map(courses.map((c) => [c.id, c.name]));
    const nameOf = (sid: string | null) => (sid === null ? enrolment?.course?.name ?? 'the first subject' : courseName.get(added.find((a) => a.id === sid)?.courseId ?? '') ?? 'another subject');
    const mine = newName ?? courseName.get(own?.courseId ?? '') ?? 'this subject';
    for (const t of times.schedule) {
      const a = minuteOf(t.time);
      for (const o of others) {
        if (o.weekday === t.weekday && a < o.startMinute + o.durationMinutes && o.startMinute < a + times.durationMinutes) {
          const hhmm = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
          throw invalid(
            `schedule: ${mine} at ${t.time} (weekday ${t.weekday}) clashes with ${nameOf(o.subjectId)} at ${hhmm(o.startMinute)}: a student cannot have two lessons at once`,
          );
        }
      }
    }
  }

  // ------------------------------------------------------------------

  /** The primary subject first, then each live added subject. */
  private async present(learnerId: string): Promise<SubjectView[]> {
    const learner = await this.prisma.learner.findUniqueOrThrow({ where: { id: learnerId }, select: { id: true, familyId: true, teacherId: true } });
    const [enrolment, supervision, primaryChat, subjects, [primarySub]] = await Promise.all([
      this.prisma.learnerEnrollment.findUnique({ where: { learnerId }, select: { course: { select: { id: true, name: true } } } }),
      this.prisma.learnerSupervision.findUnique({ where: { learnerId }, select: { supervisorId: true } }),
      this.prisma.conversation.findFirst({ where: { learnerId, subjectId: null, type: 'student_group', archivedAt: null }, select: { id: true }, orderBy: { createdAt: 'desc' } }),
      this.prisma.learnerSubject.findMany({ where: { learnerId, endedAt: null }, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] }),
      childSubscriptions(this.prisma, learner.familyId, [learnerId]),
    ]);
    const standings = await subjectStandings(this.prisma, subjects.map((s) => s.id));
    const slots = await this.prisma.learnerScheduleSlot.findMany({
      where: { learnerId, validTo: null },
      select: { subjectId: true, weekday: true, startMinute: true, durationMinutes: true },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
    const timesOf = (subjectId: string | null) => {
      const mine = slots.filter((x) => x.subjectId === subjectId);
      return {
        times: mine.map((x) => ({ weekday: x.weekday, time: `${String(Math.floor(x.startMinute / 60)).padStart(2, '0')}:${String(x.startMinute % 60).padStart(2, '0')}` })),
        durationMinutes: mine[0]?.durationMinutes ?? null,
      };
    };
    const staffIds = [supervision?.supervisorId, ...subjects.flatMap((s) => [s.supervisorId, supervision?.supervisorId ?? null])].filter((x): x is string => !!x);
    const teacherIds = [learner.teacherId, ...subjects.map((s) => s.teacherId)].filter((x): x is string => !!x);
    const courseIds = subjects.map((s) => s.courseId);
    const [staff, teachers, courses] = await Promise.all([
      this.prisma.staff.findMany({ where: { id: { in: [...new Set(staffIds)] } }, select: { id: true, name: true } }),
      this.prisma.teacher.findMany({ where: { id: { in: [...new Set(teacherIds)] } }, select: { id: true, name: true } }),
      this.prisma.course.findMany({ where: { id: { in: courseIds } }, select: { id: true, name: true } }),
    ]);
    const staffName = new Map(staff.map((s) => [s.id, s.name]));
    const teacherName = new Map(teachers.map((t) => [t.id, t.name]));
    const courseName = new Map(courses.map((c) => [c.id, c.name]));
    const person = (map: Map<string, string>, id: string | null) => (id ? { id, name: map.get(id) ?? '' } : null);

    const primaryClosed = await this.locks.packageClosedFor(learnerId);
    const primaryStanding: SubjectPackageStanding = standingOf(
      primarySub?.lessonsIncluded ?? null,
      primarySub?.lessonsIncluded == null ? null : (primarySub.balance ?? primarySub.lessonsLeft ?? 0),
      primaryClosed,
      await this.locks.extrasLeft(learnerId),
    );
    const view = (st: SubjectPackageStanding) => ({ package: { included: st.included, used: st.used, left: st.left, state: st.state }, extrasLeft: st.extrasLeft });
    return [
      {
        id: null,
        isPrimary: true,
        course: enrolment?.course ? { id: enrolment.course.id, name: enrolment.course.name } : null,
        teacher: person(teacherName, learner.teacherId),
        supervisor: person(staffName, supervision?.supervisorId ?? null),
        conversationId: primaryChat?.id ?? null,
        ...view(primaryStanding),
        ...timesOf(null),
      },
      ...subjects.map((s) => ({
        id: s.id,
        isPrimary: false,
        course: { id: s.courseId, name: courseName.get(s.courseId) ?? '' },
        teacher: person(teacherName, s.teacherId),
        supervisor: person(staffName, supervisorOfSubject(s.supervisorId, supervision?.supervisorId ?? null)),
        conversationId: s.conversationId,
        ...view(standings.get(s.id) ?? standingOf(null, null, false, 0)),
        ...timesOf(s.id),
      })),
    ];
  }

  private async requireSubject(actor: Actor, access: BillingAccess, subjectId: string) {
    if (!isUuid(subjectId)) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'subject not found');
    const subject = await this.prisma.learnerSubject.findUnique({ where: { id: subjectId.toLowerCase() } });
    if (!subject || subject.organizationId !== actor.organizationId || subject.endedAt) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'subject not found');
    await this.requireLearner(actor, access, subject.learnerId);
    return subject;
  }

  private async requireLearner(actor: Actor, access: BillingAccess, learnerId: string) {
    if (!isUuid(learnerId)) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    const learner = await this.prisma.learner.findFirst({
      where: { id: learnerId.toLowerCase(), organizationId: actor.organizationId as string },
      select: { id: true, familyId: true, organizationId: true, name: true, teacherId: true },
    });
    if (!learner) throw new CommError(CommErrorCode.BILLING_NOT_FOUND, 'child not found');
    await this.billing.requireFamily(actor, access, learner.familyId);
    return learner;
  }

  /** Same people as adding a package today (SubscriptionLedger.requireGrantor). */
  private async requireGrantor(actorId: string) {
    const { actor, access } = await this.billing.requireReader(actorId);
    const rows = await this.prisma.$queryRaw<{ ops: OperationsDepartmentRole; sales: SalesDepartmentRole }[]>`
      SELECT chat.operations_department_role(${actor.actorId}::uuid) AS ops, chat.sales_department_role(${actor.actorId}::uuid) AS sales`;
    if (!canGrantSubscriptionException(actor, rows[0]?.ops ?? null, rows[0]?.sales ?? null)) {
      throw new CommError(
        CommErrorCode.SUBSCRIPTION_DENIED,
        'subjects and their packages are the super admin\'s, the Operations Manager\'s or the Sales Manager\'s',
      );
    }
    return { actor, access };
  }
}

/** Today's date (YYYY-MM-DD) on the wall clock of an IANA zone. */
export function todayIn(timezone: string, now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}
