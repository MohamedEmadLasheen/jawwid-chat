import { Inject, Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { AuthorizationService } from '../platform/authorization.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ALL_TEACHERS, scopeCovers } from '../platform/teacher-scope';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { LessonService, invalid, textField } from './lesson.service';
import { SchedulingService } from './scheduling.service';
import { signAvatar } from '../communication/profile/avatar-urls';
import { AvatarService } from '../communication/profile/avatar.service';
import { nextWeeklyStart } from '../platform/time-zone';
import { loadSubjectTags, subjectPart } from '../student-subjects/subject-tags';
import { familyZonesOf } from '../platform/time-zone.service';
import { estimatedZoneOf } from '../geo/zones';
import { academyToday, currentOf, standingInOrder } from '../billing/subscription-reads';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * PD-15: what a group's details page shows about each child -- name, age,
 * course, weekly lesson times and package -- and the records behind it: the
 * academy's course list and each child's enrolment details, entered by
 * Operations. Core still bills; nothing here is money.
 *
 * Who reads: whoever may read the conversation (its members, and staff whose
 * PD-8 scope reaches it). A date of birth is staff's; others see the age.
 * Who writes: a child's details, the child's supervisor (Operations), the
 * Teachers department or the super admin (LESSON_ACTS.manage_enrollment); the
 * course list, the super admin and the Operations manager.
 */
@Injectable()
export class EnrollmentService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    private readonly lessons: LessonService,
    private readonly scheduling: SchedulingService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    // PD-17: a child's photo on the Student Profile. Optional so the positional
    // construction in the unit harnesses does not change.
    @Optional() private readonly avatars?: AvatarService,
  ) {}

  onModuleInit(): void {
    this.avatars?.registerProfileReader('learner', (viewer, learnerId) => this.mayOpenProfile(viewer, learnerId));
  }

  /** Each child a student or family group is about, separately. */
  async groupLearners(actorId: string, conversationId: string) {
    const { conversation } = await this.conversations.readWithMembers(conversationId, actorId);
    const actor = await this.conversations.requireActor(actorId);
    const ids = await this.lessons.learnersOf(conversation);
    if (ids.length === 0) return { learners: [] };
    const staff = actor.kind === ActorKind.STAFF;
    const now = new Date();
    const [learners, enrollments, slots, teachers, supervised] = await Promise.all([
      this.prisma.learner.findMany({
        where: { id: { in: ids }, organizationId: conversation.organizationId },
        select: { id: true, name: true, familyId: true, teacherId: true, teacher: { select: { id: true, name: true } } },
        orderBy: { name: 'asc' },
      }),
      this.prisma.learnerEnrollment.findMany({
        where: { learnerId: { in: ids } },
        include: { course: { select: { id: true, name: true, isActive: true } } },
      }),
      this.prisma.learnerScheduleSlot.findMany({
        where: { learnerId: { in: ids }, validTo: null },
        orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
      }),
      staff ? this.lessons.teachersFacts(actor) : Promise.resolve({ department: false, scope: ALL_TEACHERS }),
      staff ? this.lessons.supervisedLearnerIds(actor, now) : Promise.resolve([] as string[]),
    ]);
    const enrollmentOf = new Map(enrollments.map((e) => [e.learnerId, e]));
    const supervisedSet = new Set(supervised);
    // PD-30: the package is the subscription running now, from the ledger;
    // PD-15's typed package size only for a child with no ledger yet.
    const [ledger, today, requested] = await Promise.all([
      this.prisma.learnerSubscription.findMany({ where: { learnerId: { in: ids } } }),
      academyToday(this.prisma),
      // The weekly times typed at registration that are still waiting for the teacher's hours: never shown as "no times".
      this.prisma.learnerRequestedTime.findMany({ where: { learnerId: { in: ids } }, orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }),
    ]);
    const currentSubscription = (learnerId: string) =>
      currentOf(standingInOrder(ledger.filter((r) => r.learnerId === learnerId)), today);
    return {
      learners: learners.map((l) => {
        const e = enrollmentOf.get(l.id);
        const standing = this.authz.lessonStanding(
          actor,
          { organizationId: conversation.organizationId, teacherId: l.teacherId ?? '', familyId: l.familyId },
          // PD-35: the Teachers department stands to its scope's teachers' children.
          { teachersDepartment: teachers.department && scopeCovers(teachers.scope, l.teacherId), supervisesLearner: supervisedSet.has(l.id) },
        );
        const staffView = standing === 'manager' || standing === 'supervisor';
        return {
          id: l.id,
          name: l.name,
          // A date of birth when there is one; else the age Sales recorded (PD-16), grown by the years since.
          age: e?.birthDate ? ageOn(e.birthDate, now) : e?.statedAge && e.statedAgeOn ? e.statedAge + ageOn(e.statedAgeOn, now) : null,
          ...(staffView ? { birthDate: e?.birthDate ? e.birthDate.toISOString().slice(0, 10) : null } : {}),
          course: e?.course ? { id: e.course.id, name: e.course.name } : null,
          packageLessons: currentSubscription(l.id)?.lessonsIncluded ?? e?.packageLessons ?? null,
          // PD-30: set from the Subscription section, not typed here.
          packageFromSubscription: currentSubscription(l.id) !== null,
          teacher: l.teacher ? { id: l.teacher.id, name: l.teacher.name } : null,
          schedule: slots
            .filter((s) => s.learnerId === l.id)
            .map((s) => slotDto(s, now)),
          requestedTimes: requested
            .filter((r) => r.learnerId === l.id)
            .map((r) => ({ weekday: r.weekday, start: hhmm(r.startMinute), durationMinutes: r.durationMinutes, reason: r.reason })),
          canEdit: this.authz.canRecordLessonAct(actor, standing, 'manage_enrollment').allowed,
        };
      }),
    };
  }

  /**
   * PD-17: the Student Profile. The child's photo, name, age, weekly lesson
   * days and times, teacher and course -- for the administration and the
   * child's own teacher (LESSON_ACTS.read_profile). A teacher of another child
   * gets the same 404 as an id that does not exist. Staff also get the date of
   * birth and the family's parents (to open their Parent Profile, whose own
   * rule then decides); a teacher never gets either, nor anything about money.
   */
  async profile(actorId: string, learnerId: string) {
    const actor = await this.conversations.requireActor(actorId);
    const { learner, standing } = await this.scheduling.learnerFor(actor, learnerId, 'read_profile');
    const staffView = standing === 'manager' || standing === 'supervisor';
    const now = new Date();
    const [enrollment, slots, teacher, family, requested] = await Promise.all([
      this.prisma.learnerEnrollment.findUnique({
        where: { learnerId: learner.id },
        include: { course: { select: { id: true, name: true } } },
      }),
      this.prisma.learnerScheduleSlot.findMany({
        where: { learnerId: learner.id, validTo: null },
        orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
      }),
      learner.teacherId
        ? this.prisma.teacher.findUnique({ where: { id: learner.teacherId }, select: { id: true, name: true, avatarObjectKey: true } })
        : Promise.resolve(null),
      staffView
        ? this.prisma.family.findUnique({
            where: { id: learner.familyId },
            select: { id: true, displayName: true, countryCode: true, contacts: { where: { isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } } },
          })
        : Promise.resolve(null),
      // Times a registration asked for that could not be set yet (kept, never lost): shown so they are not mistaken for "none".
      this.prisma.learnerRequestedTime.findMany({ where: { learnerId: learner.id }, orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }] }),
    ]);
    const e = enrollment;
    // PD-97: the subject of each weekly time, only for a student who has added subjects (nothing changes for anyone else).
    const tags = await loadSubjectTags(this.prisma, [learner.id]);
    // PD-74: the day the child joined Jawwid, entered by a person (never derived); staff only.
    const occasion = staffView ? await this.prisma.personOccasion.findUnique({ where: { learnerId: learner.id }, select: { joinedOn: true } }) : null;
    const familyTimeZone = staffView && family ? ((await familyZonesOf(this.prisma, [family.id])).get(family.id) ?? null) : null;
    return {
      id: learner.id,
      name: learner.name,
      avatarUrl: signAvatar('learner', learner.id, 'profile', actor.actorId, learner.avatarObjectKey),
      age: e?.birthDate ? ageOn(e.birthDate, now) : e?.statedAge && e.statedAgeOn ? e.statedAge + ageOn(e.statedAgeOn, now) : null,
      ...(staffView ? { birthDate: e?.birthDate ? e.birthDate.toISOString().slice(0, 10) : null } : {}),
      ...(staffView
        ? { joinedOn: day(occasion?.joinedOn ?? null), canEditDates: this.authz.canRecordLessonAct(actor, standing, 'manage_enrollment').allowed }
        : {}),
      course: e?.course ? { id: e.course.id, name: e.course.name } : null,
      teacher: teacher ? { id: teacher.id, name: teacher.name } : null,
      schedule: slots.map((s) => ({ ...slotDto(s, now), ...subjectPart(tags, learner.id, s.subjectId) })),
      requestedTimes: requested.map((r) => ({ weekday: r.weekday, start: hhmm(r.startMinute), durationMinutes: r.durationMinutes, reason: r.reason })),
      ...(staffView && family
        ? {
            family: { id: family.id, name: family.displayName, parents: family.contacts.map((c) => ({ id: c.id, name: c.name })) },
            // PD-22: Admin Web shows the family's local time beside the teacher's.
            familyTimeZone,
            // PD-45 §7: only where no parent has an app clock; read-only, never written (PD-22).
            familyTimeZoneEstimate: familyTimeZone ? null : estimatedZoneOf(family.countryCode),
          }
        : {}),
      viewer: standing === 'teacher' ? 'teacher' : 'staff',
    };
  }

  /** May `viewer` open this child's Student Profile? The rule behind its photo's `profile` link. */
  async mayOpenProfile(viewer: Actor, learnerId: string): Promise<boolean> {
    try {
      await this.scheduling.learnerFor(viewer, learnerId, 'read_profile');
      return true;
    } catch {
      return false;
    }
  }

  /** A child's details, set by the child's supervisor. Each field present is written; null clears it. */
  async setEnrollment(actorId: string, learnerId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    const { learner } = await this.scheduling.learnerFor(actor, learnerId, 'manage_enrollment');
    const current = await this.prisma.learnerEnrollment.findUnique({ where: { learnerId: learner.id } });
    const next = {
      birthDate: current?.birthDate ?? null,
      courseId: current?.courseId ?? null,
      packageLessons: current?.packageLessons ?? null,
    };
    if ('birthDate' in body) {
      const v = body.birthDate;
      if (v === null) next.birthDate = null;
      else if (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
        next.birthDate = new Date(`${v}T00:00:00Z`);
      } else throw invalid('birthDate: YYYY-MM-DD, or null');
    }
    // PD-74: the join day to Jawwid is entered here (the child's supervisor, managers, the super admin) and nowhere derived.
    let joinedOn: Date | null | undefined;
    if ('joinedOn' in body) {
      const v = body.joinedOn;
      if (v === null) joinedOn = null;
      else if (typeof v === 'string' && DATE_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && day(new Date(`${v}T00:00:00Z`)) === v) {
        if (v > day(new Date())!) throw invalid('joinedOn: not a day in the future');
        if (v < '1990-01-01') throw invalid('joinedOn: not before 1990');
        joinedOn = new Date(`${v}T00:00:00Z`);
      } else throw invalid('joinedOn: YYYY-MM-DD, or null');
    }
    if ('courseId' in body) {
      const v = body.courseId;
      if (v === null) next.courseId = null;
      else if (typeof v === 'string' && isUuid(v)) {
        const course = await this.prisma.course.findFirst({ where: { id: v, organizationId: learner.organizationId } });
        if (!course) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'course not found', 404);
        if (!course.isActive && course.id !== current?.courseId) throw invalid('courseId: this course is retired');
        next.courseId = v;
      } else throw invalid('courseId: a course id, or null');
    }
    // PD-30: once a child has a subscription the ledger is the package; a
    // package size sent by an older form is left as it was.
    const hasLedger = (await this.prisma.learnerSubscription.count({ where: { learnerId: learner.id, voidedAt: null } })) > 0;
    if ('packageLessons' in body && !hasLedger) {
      const v = body.packageLessons;
      if (v === null) next.packageLessons = null;
      else if (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 1000) next.packageLessons = v;
      else throw invalid('packageLessons: an integer from 1 to 1000, or null');
    }

    const occasionBefore = joinedOn === undefined ? null : await this.prisma.personOccasion.findUnique({ where: { learnerId: learner.id }, select: { joinedOn: true } });
    await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        if (joinedOn !== undefined) {
          await tx.personOccasion.upsert({
            where: { learnerId: learner.id },
            create: { organizationId: learner.organizationId, learnerId: learner.id, joinedOn, joinedSource: 'admin', updatedBy: actor.actorId },
            update: { joinedOn, joinedSource: 'admin', updatedBy: actor.actorId, updatedAt: new Date() },
          });
        }
        await tx.learnerEnrollment.upsert({
          where: { learnerId: learner.id },
          create: { learnerId: learner.id, organizationId: learner.organizationId, ...next, updatedBy: actor.actorId },
          update: { ...next, updatedBy: actor.actorId },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'learner.enrollment_set',
          entity: 'learner',
          entityId: learner.id,
          before: current
            ? { birthDate: day(current.birthDate), courseId: current.courseId, packageLessons: current.packageLessons, ...(joinedOn !== undefined ? { joinedOn: day(occasionBefore?.joinedOn ?? null) } : {}) }
            : joinedOn !== undefined ? { joinedOn: day(occasionBefore?.joinedOn ?? null) } : undefined,
          after: { birthDate: day(next.birthDate), courseId: next.courseId, packageLessons: next.packageLessons, ...(joinedOn !== undefined ? { joinedOn: day(joinedOn) } : {}) },
          reason: 'enrolment details set',
        });
      }),
    );
    return { learnerId: learner.id, birthDate: day(next.birthDate), courseId: next.courseId, packageLessons: next.packageLessons, ...(joinedOn !== undefined ? { joinedOn: day(joinedOn) } : {}) };
  }

  /** The course list: any active staff member of the organization reads it (to choose from). */
  async courses(actorId: string) {
    const actor = await this.conversations.requireActor(actorId);
    this.requireStaff(actor);
    const rows = await this.prisma.course.findMany({
      where: { organizationId: actor.organizationId as string },
      orderBy: [{ isActive: 'desc' }, { name: 'asc' }],
    });
    return {
      canManage: await this.mayManageCourses(actor),
      courses: rows.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive, category: c.category })),
    };
  }

  async createCourse(actorId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireCourseManager(actor);
    const name = textField(body, 'name', 80, true) as string;
    const category = 'category' in body ? parseCourseCategory(body.category) : null;
    const course = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const created = await tx.course.create({ data: { organizationId: actor.organizationId as string, name, category, createdBy: actor.actorId } });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'course.created', entity: 'course', entityId: created.id,
          after: { name, category }, reason: 'course added',
        });
        return created;
      }),
    );
    return { id: course.id, name: course.name, isActive: course.isActive, category: course.category };
  }

  /** Rename or retire / restore a course. A retired course stays on the children who have it. */
  async updateCourse(actorId: string, courseId: string, body: Record<string, unknown>) {
    const actor = await this.conversations.requireActor(actorId);
    await this.requireCourseManager(actor);
    if (!isUuid(courseId)) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'course not found', 404);
    const course = await this.prisma.course.findFirst({ where: { id: courseId, organizationId: actor.organizationId as string } });
    if (!course) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'course not found', 404);
    const name = 'name' in body ? (textField(body, 'name', 80, true) as string) : course.name;
    if ('isActive' in body && typeof body.isActive !== 'boolean') throw invalid('isActive: true or false');
    const isActive = typeof body.isActive === 'boolean' ? body.isActive : course.isActive;
    // PD-93: the course type (Quran / Arabic foundation / other Arabic / other); it decides which lessons the student-count tier can pay.
    const category = 'category' in body ? parseCourseCategory(body.category) : course.category;
    const updated = await this.lessons.write(() =>
      this.prisma.$transaction(async (tx) => {
        const row = await tx.course.update({ where: { id: course.id }, data: { name, isActive, category } });
        await this.audit.audit(tx, {
          actorId: actor.actorId, action: 'course.updated', entity: 'course', entityId: course.id,
          before: { name: course.name, isActive: course.isActive, category: course.category }, after: { name, isActive, category },
          reason: isActive !== course.isActive ? (isActive ? 'course restored' : 'course retired') : category !== course.category ? 'course type changed' : 'course renamed',
        });
        return row;
      }),
    );
    return { id: updated.id, name: updated.name, isActive: updated.isActive, category: updated.category };
  }

  // ------------------------------------------------------------------

  private requireStaff(actor: Actor) {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'the course list is staff\'s');
    }
  }

  /** The super admin, or the manager of the Operations department. */
  private async mayManageCourses(actor: Actor): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return false;
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return true;
    const rows = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM chat.department d
                      WHERE d.organization_id = ${actor.organizationId}::uuid AND d.kind = 'operations'
                        AND d.manager_id = ${actor.actorId}::uuid) AS ok`;
    return rows[0]?.ok === true;
  }

  private async requireCourseManager(actor: Actor) {
    this.requireStaff(actor);
    if (!(await this.mayManageCourses(actor))) {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'courses are managed by the Operations manager or the super admin');
    }
  }
}

/** PD-93: the type of a course; null clears it (read as "other"). */
export const COURSE_CATEGORIES = ['quran', 'arabic_foundation', 'arabic_other', 'other'] as const;
export function parseCourseCategory(v: unknown): string | null {
  if (v === null || v === '') return null;
  if (typeof v === 'string' && (COURSE_CATEGORIES as readonly string[]).includes(v)) return v;
  throw invalid('category: quran, arabic_foundation, arabic_other or other');
}

/** Whole years between a date of birth and `at` (UTC calendar dates). */
export function ageOn(birth: Date, at: Date): number {
  let age = at.getUTCFullYear() - birth.getUTCFullYear();
  const beforeBirthday =
    at.getUTCMonth() < birth.getUTCMonth()
    || (at.getUTCMonth() === birth.getUTCMonth() && at.getUTCDate() < birth.getUTCDate());
  if (beforeBirthday) age -= 1;
  return Math.max(0, age);
}

/**
 * A weekly slot as every reader gets it. `start` is the TEACHER's wall clock in
 * `timezone` (the anchor, PD-11 T2 kept by PD-22); `nextStartsAt` is the next
 * real lesson start, which each client words in its reader's own zone -- the
 * weekday can differ across zones, so a client never converts `start` alone.
 */
function slotDto(s: { weekday: number; startMinute: number; durationMinutes: number; timezone: string }, now: Date) {
  return {
    weekday: s.weekday,
    start: hhmm(s.startMinute),
    durationMinutes: s.durationMinutes,
    timezone: s.timezone,
    nextStartsAt: nextWeeklyStart(s.weekday, s.startMinute, s.timezone, now).toISOString(),
  };
}

function hhmm(minute: number): string {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}

function day(d: Date | null): string | null {
  return d ? d.toISOString().slice(0, 10) : null;
}
