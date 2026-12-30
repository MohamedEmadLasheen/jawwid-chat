import { Inject, Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ConversationService } from '../communication/conversations/conversation.service';
import { SchedulingService } from '../lessons/scheduling.service';
import { academyToday } from '../billing/subscription-reads';
import { dateOnly } from '../billing/validate';
import { ownSupervisorOf, sharesStudentChat, type RegistrationSubject } from './registration-subjects';

type Tx = Prisma.TransactionClient;

/** A subject of the registration with its course resolved (the caller finds or adds the course, as it does for the first subject). */
export interface ResolvedSubject extends RegistrationSubject {
  courseId: string;
  courseName: string;
}

export interface RegisteredSubject {
  subjectId: string;
  courseId: string;
  courseName: string;
  teacherId: string;
  conversationId: string | null;
  lessons: number | null;
  packagePrice: number;
}

export interface RegistrationContext {
  actor: Actor;
  learner: { id: string; name: string; organizationId: string; familyId: string; teacherId: string | null };
  /** The student's own supervisor, when already placed. */
  studentSupervisorId: string | null;
  /** The first subject's course, so an added subject is never the same course. */
  primaryCourseId: string | null;
  /** A lesson's length, for the weekly times. */
  durationMinutes: number;
  /** Open the subject's package at once (a family entered by hand: no payment will credit it). */
  openPackage: boolean;
  reason: string;
}

/**
 * PD-97: the extra subjects of a NEW private student, created INSIDE the registration's own transaction, so a failure anywhere
 * leaves no half-registered student. It reuses #877's building blocks and rules: `learner_subject`, `createSubjectGroupTx`
 * (a subject's own chat), `SchedulingService.applyScheduleTx` (the subject's own weekly times, with the clash check against
 * the student's other subjects), `subject_package` (no commission). Nothing here counts a second student or a renewal.
 */
@Injectable()
export class RegistrationSubjectsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly scheduling: SchedulingService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
  ) {}

  /** Read-only checks before the transaction: every teacher and supervisor named is an active member of the academy. */
  async requireActive(organizationId: string, subjects: readonly RegistrationSubject[], fail: (reason: string) => Error): Promise<void> {
    const teacherIds = [...new Set(subjects.map((s) => s.teacherId))];
    if (teacherIds.length > 0) {
      const live = await this.prisma.teacher.count({ where: { id: { in: teacherIds }, organizationId, isActive: true, leftAt: null } });
      if (live !== teacherIds.length) throw fail('subjects[].teacherId: an active teacher of this academy');
    }
    const supervisorIds = [...new Set(subjects.map((s) => s.supervisorId).filter((x): x is string => !!x))];
    if (supervisorIds.length > 0) {
      const live = await this.prisma.staff.count({ where: { id: { in: supervisorIds }, organizationId, isActive: true, leftAt: null } });
      if (live !== supervisorIds.length) throw fail('subjects[].supervisorId: an active staff member of this academy');
    }
  }

  async createTx(tx: Tx, ctx: RegistrationContext, subjects: readonly ResolvedSubject[]): Promise<RegisteredSubject[]> {
    const out: RegisteredSubject[] = [];
    if (subjects.length === 0) return out;
    const courseIds = new Set<string>(ctx.primaryCourseId ? [ctx.primaryCourseId] : []);
    const org = ctx.learner.organizationId;
    const today = await academyToday(this.prisma);
    for (const s of subjects) {
      if (courseIds.has(s.courseId)) {
        throw new CommError(CommErrorCode.SUBSCRIPTION_STATE, `the student is registered in "${s.courseName}" more than once`, 409);
      }
      courseIds.add(s.courseId);
      const own = ownSupervisorOf(s.supervisorId, ctx.studentSupervisorId);
      const subject = await tx.learnerSubject.create({
        data: {
          organizationId: org,
          learnerId: ctx.learner.id,
          courseId: s.courseId,
          teacherId: s.teacherId,
          supervisorId: own,
          conversationId: null,
          createdBy: ctx.actor.actorId,
        },
      });
      let conversationId: string | null = null;
      const supervisorId = own ?? ctx.studentSupervisorId;
      if (sharesStudentChat(s.teacherId, ctx.learner.teacherId)) {
        // Case B: the student's own chat -- joined now when it exists, else the moment it is opened (linkPendingSharedSubjects).
        const chat = await tx.conversation.findFirst({
          where: { learnerId: ctx.learner.id, subjectId: null, type: 'student_group', archivedAt: null },
          select: { id: true },
        }) ?? await this.familyChatOf(tx, ctx.learner.id);
        if (chat) {
          await tx.learnerSubject.update({ where: { id: subject.id }, data: { conversationId: chat.id } });
          conversationId = chat.id;
        }
      } else if (supervisorId) {
        const conv = await this.conversations.createSubjectGroupTx(
          tx,
          ctx.learner,
          { id: subject.id, teacherId: s.teacherId, courseName: s.courseName },
          supervisorId,
          ctx.actor.actorId,
        );
        await tx.learnerSubject.update({ where: { id: subject.id }, data: { conversationId: conv.id } });
        conversationId = conv.id;
      }
      // else: no supervisor is placed yet -- its own chat is opened with the supervisor (ensureSubjectChatsTx).

      if (s.schedule.length > 0) {
        const timezone = await this.scheduling.teacherZone(s.teacherId);
        const from = await this.scheduling.teacherToday(s.teacherId);
        await this.scheduling.applyScheduleTx(
          tx,
          ctx.actor,
          ctx.learner,
          s.teacherId,
          timezone,
          s.schedule.map((x) => ({ weekday: x.weekday, startMinute: minuteOf(x.time), durationMinutes: ctx.durationMinutes })),
          from,
          [],
          subject.id,
        );
      }
      if (ctx.openPackage && s.lessons) {
        await tx.subjectPackage.create({
          data: {
            organizationId: org,
            subjectId: subject.id,
            learnerId: ctx.learner.id,
            lessonsIncluded: s.lessons,
            planMonths: null,
            startsOn: dateOnly(today),
            source: 'manual',
            note: 'opened with the registration',
            createdBy: ctx.actor.actorId,
          },
        });
      }
      await this.audit.audit(tx, {
        actorId: ctx.actor.actorId,
        action: 'student_subject.added',
        entity: 'learner',
        entityId: ctx.learner.id,
        after: { subjectId: subject.id, courseId: s.courseId, teacherId: s.teacherId, supervisorId: own, conversationId, withRegistration: true, lessons: s.lessons },
        reason: ctx.reason,
      });
      out.push({ subjectId: subject.id, courseId: s.courseId, courseName: s.courseName, teacherId: s.teacherId, conversationId, lessons: s.lessons, packagePrice: s.packagePrice });
    }
    return out;
  }

  /**
   * The student has just been PLACED with a supervisor (a family entered with none waits for the Operations manager): open
   * the own chat of each subject that has none and does not share the student's chat.
   */
  async ensureSubjectChats(tx: Tx, actor: Actor, learnerId: string, supervisorId: string): Promise<string[]> {
    const learner = await tx.learner.findUnique({
      where: { id: learnerId },
      select: { id: true, name: true, organizationId: true, familyId: true, teacherId: true },
    });
    if (!learner) return [];
    const pending = await tx.learnerSubject.findMany({
      where: { learnerId, conversationId: null, endedAt: null, ...(learner.teacherId ? { teacherId: { not: learner.teacherId } } : {}) },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    const made: string[] = [];
    for (const j of pending) {
      const course = await tx.course.findUnique({ where: { id: j.courseId }, select: { name: true } });
      const conv = await this.conversations.createSubjectGroupTx(
        tx,
        learner,
        { id: j.id, teacherId: j.teacherId, courseName: course?.name ?? '' },
        j.supervisorId ?? supervisorId,
        actor.actorId,
      );
      await tx.learnerSubject.update({ where: { id: j.id }, data: { conversationId: conv.id } });
      made.push(conv.id);
    }
    return made;
  }

  /** The family group the student already sits in (the shared chat of case B when the student has no student group). */
  private async familyChatOf(tx: Tx, learnerId: string): Promise<{ id: string } | null> {
    const rows = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT c.id::text AS id FROM chat.conversation c JOIN chat.conversation_learner cl ON cl.conversation_id = c.id
       WHERE cl.learner_id = ${learnerId}::uuid AND c.type = 'family_group' AND c.archived_at IS NULL
       ORDER BY c.created_at LIMIT 1`;
    return rows[0] ?? null;
  }
}

function minuteOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}
