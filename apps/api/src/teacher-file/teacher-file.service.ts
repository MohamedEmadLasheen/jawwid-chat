import { Inject, Injectable, Optional, Logger } from '@nestjs/common';
import { LessonNotices } from '../communication/notifications/lesson-notices.service';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../platform/prisma.service';
import { AuthorizationService } from '../platform/authorization.service';
import { DELETED_AUTHOR } from '../platform/deleted-account';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import { ALL_TEACHERS, TeacherScopeService, pageRowVisible, scopeCovers, type PageScope, type TeacherScope } from '../platform/teacher-scope';
import { complaintAbout, familiesOfComplaints, familyOfConversation } from './complaint-family';
import type { RecordsDepartmentRole, TeacherFileAccess, TeacherFilePageAccess, TeachersDepartmentRole } from '../platform/teacher-file-policy';
import { NO_TEACHER_FILE_ACCESS, OPERATIONS_ENTRY_KINDS, teacherFilePageAccess } from '../platform/teacher-file-policy';
import { NO_PD012_ACCESS, decidePd012StaffAccess } from '../platform/pd012-policy';
import { PermissionService } from '../platform/permissions/permission.service';
import { OutboxService } from '../communication/outbox/outbox.service';
import { tellParent } from './feedback-notice';
import { CommEvent } from '../communication/contracts/events';
import { entryKeyAllows, type RecordsBasis } from '../platform/teacher-records-policy';
import { decideTeacherOnboarding, type TeacherOnboardingAccess } from '../platform/teacher-onboarding-policy';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { ActorKind, ConversationType, StaffRole } from '../communication/contracts/vocab';
import { staffComplaintSource } from '../supervision/complaint-source';
import { TEACHER_SUBJECTS } from '../payroll-engine/payroll-rules';

/**
 * What the Teacher File writes. The first three are entries on PD-11's
 * timeline (chat.teacher_supervision_entry); a day off and its cancellation
 * are PD-11's chat.teacher_day_off -- the one record of days off, which the
 * scheduler reads -- added and removed.
 */
export const TeacherFileEntryKind = {
  COMPLAINT: 'complaint',
  COMPLAINT_RESOLUTION: 'complaint_resolution',
  /** PD-26: a follow-up note on a complaint; as many as it takes. */
  COMPLAINT_FOLLOWUP: 'complaint_followup',
  MONTHLY_COMMENT: 'monthly_comment',
  DAY_OFF: 'day_off',
  DAY_OFF_CANCELLATION: 'day_off_cancellation',
} as const;
export type TeacherFileEntryKind = (typeof TeacherFileEntryKind)[keyof typeof TeacherFileEntryKind];
const KINDS: ReadonlySet<string> = new Set(Object.values(TeacherFileEntryKind));
/** PD-52: the correction of a complaint or testimonial (TeacherRecordsService writes it, never addEntry). */
export const ENTRY_VOID = 'entry_void';
/** PD-26: where a complaint staff record came from. */
const COMPLAINT_SOURCES: ReadonlySet<string> = new Set(['management', 'parent']);
/** PD-32: and, to filter by, a complaint a parent filed in the app (never recorded by staff). */
const COMPLAINT_FILTER_SOURCES: ReadonlySet<string> = new Set([...COMPLAINT_SOURCES, 'parent_app']);

/** Same shapes the table's CHECK constraints accept; checked here first for a readable 400. */
const PHONE = /^\+?[0-9][0-9 ()-]{5,30}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH = /^\d{4}-\d{2}$/;
/** chat.teacher_supervision_entry's CHECK; a day off's reason is chat.teacher_day_off's 500. */
const BODY_MAX = 2000;
const DAY_OFF_REASON_MAX = 500;

type Entry = Prisma.TeacherSupervisionEntryGetPayload<object>;
type DayOff = Prisma.TeacherDayOffGetPayload<object>;

/**
 * PD-10: the administration-only Teacher File -- personal information,
 * assigned students and the supervision timeline -- and the ONLY reader or
 * writer of chat.teacher_file and its phone (teacher-file-confinement.spec
 * fails the build otherwise). The timeline and days off are PD-11's tables
 * (20261018160000, 20261018140000), shared with the lessons code.
 *
 * Who may do what is AuthorizationService.teacherFileAccess; the database
 * triggers of 20261018170000 and PD-11 decide only whether a row is lawful.
 * The gate runs BEFORE the teacher is looked up, so a refused actor learns
 * nothing about which teacher ids exist; a foreign or unknown id is the same 404.
 */
@Injectable()
export class TeacherFileService {
  readonly teacherScope: TeacherScopeService;
  private readonly permissions: PermissionService;

  private readonly dayOffLog = new Logger('TeacherFileDayOff');

  constructor(
    private readonly prisma: PrismaService,
    private readonly authz: AuthorizationService,
    private readonly conversations: ConversationService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    // PD-35: which teachers a Teachers-department member works on. Never a
    // department-wide default: a construction without it reads the real switch.
    @Optional() teacherScope?: TeacherScopeService,
    // PD-52: the caller's keys, for the per-write checks (review of #369).
    @Optional() permissions?: PermissionService,
    // PD-52 (plan §7): a complaint that names a family tells who follows it up.
    @Optional() private readonly outbox: OutboxService = new OutboxService(),
    // PD-72 phase 5: a day off recorded here tells the parents of the children with a lesson that day.
    @Optional() private readonly notices?: LessonNotices,
  ) {
    this.teacherScope = teacherScope ?? new TeacherScopeService(prisma);
    this.permissions = permissions ?? new PermissionService(prisma);
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  /** Every teacher of the organization, with what the list needs and nothing personal. */
  async list(actorId: string) {
    const { actor, access } = await this.gate(actorId, readsFile);
    const org = actor.organizationId as string;

    // PD-35: the teachers in the caller's scope (every one, with the switch off).
    const scope = await this.teacherScope.scopeOf(actor);
    const teachers = await this.prisma.teacher.findMany({
      where: { organizationId: org, ...(scope.all ? {} : { id: { in: [...scope.teacherIds] } }) },
      select: { id: true, name: true, isActive: true, leftAt: true, account: { select: { status: true } } },
      orderBy: { name: 'asc' },
    });
    const ids = teachers.map((t) => t.id);
    const students = await this.prisma.learner.groupBy({
      by: ['teacherId'],
      where: { organizationId: org, teacherId: { in: ids } },
      _count: { _all: true },
    });
    const studentCount = new Map(students.map((r) => [r.teacherId, r._count._all]));
    const open = await this.openComplaintCounts(ids);
    const away = await this.awayToday(ids);
    // Owner 2026-12-17: Operations and Sales see no pay set-up (rate, payout account), so no set-up count either.
    const noPay = !access.canView;
    const setup = noPay ? new Map<string, { missing: number }>() : await this.setupOf(ids);

    return {
      access: publicAccess(access),
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        isActive: t.isActive && t.leftAt === null,
        studentCount: studentCount.get(t.id) ?? 0,
        openComplaints: open.get(t.id) ?? 0,
        away: away.get(t.id) ?? null,
        // PD-43: `none` marks a teacher Give sign-in is for (the migration intake's work list).
        signIn: t.account?.status ?? 'none',
        // PD-43: how many set-up steps are still open (the file says which).
        setupMissing: setup.get(t.id)?.missing ?? 0,
      })),
      // PD-26: who may be named as a complaint's handler.
      supervisors: await this.supervisors(org),
      // PD-43: whether the page offers "Add teacher".
      onboarding: await this.onboardingOffer(actor),
    };
  }

  async detail(actorId: string, teacherId: string) {
    const { actor, access } = await this.gate(actorId, readsFile);
    // Operations and Sales read the file without its pay: no bonus or deduction history, no pay set-up, no reward entries.
    const noPay = !access.canView;
    const teacher = await this.requireTeacher(actor, teacherId);

    const [file, learners, entries, daysOff, deductions, upheld] = await Promise.all([
      this.prisma.teacherFile.findUnique({ where: { teacherId: teacher.id } }),
      this.prisma.learner.findMany({
        where: { organizationId: teacher.organizationId, teacherId: teacher.id },
        include: { family: { select: { id: true, displayName: true } } },
        orderBy: [{ name: 'asc' }],
      }),
      this.prisma.teacherSupervisionEntry.findMany({
        where: { teacherId: teacher.id },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      }),
      this.prisma.teacherDayOff.findMany({ where: { teacherId: teacher.id }, orderBy: { day: 'desc' } }),
      this.prisma.teacherViolation.findMany({
        where: { teacherId: teacher.id, decision: { in: ['deduction_1', 'deduction_2'] } },
        orderBy: { decidedAt: 'desc' },
      }),
      this.prisma.teacherViolation.findMany({
        where: { teacherId: teacher.id, kind: 'complaint' },
        select: { id: true, complaintEntryId: true, decision: true, decidedAt: true },
      }),
    ]);

    const supervision = await this.prisma.learnerSupervision.findMany({
      where: { learnerId: { in: learners.map((l) => l.id) } },
    });
    const supervisorOf = new Map(supervision.map((r) => [r.learnerId, r.supervisorId]));
    const staffIds = new Set<string>([
      ...supervision.map((r) => r.supervisorId),
      ...entries.map((e) => e.createdBy).filter((x): x is string => !!x),
      ...entries.map((e) => e.handledBy).filter((x): x is string => !!x),
      ...daysOff.map((d) => d.createdBy),
      ...deductions.map((v) => v.decidedBy as string),
    ]);
    if (file?.updatedBy) staffIds.add(file.updatedBy);
    const staff = await this.prisma.staff.findMany({
      where: { id: { in: [...staffIds] } },
      select: { id: true, name: true },
    });
    const nameOf = new Map(staff.map((s) => [s.id, s.name]));
    const person = (id: string) => ({ id, name: nameOf.get(id) ?? '' });

    return {
      access: publicAccess(access),
      // PD-43: the sign-in's state, and whether this reader may send a new first sign-in code.
      signIn: await this.signInOf(actor, teacher),
      // PD-43 PR-1b: which of Offboard / Reactivate the page offers (decideTeacherOnboarding; the routes re-check).
      onboarding: await this.offboardingOffer(actor),
      // PD-43: what is set up for this teacher, read from the real rows. Done / not done: never an amount.
      setup: noPay ? null : ((await this.setupOf([teacher.id])).get(teacher.id) ?? null),
      teacher: {
        id: teacher.id,
        name: teacher.name,
        isActive: teacher.isActive && teacher.leftAt === null,
        leftAt: teacher.leftAt,
        away: (await this.awayToday([teacher.id])).get(teacher.id) ?? null,
      },
      personal: {
        fullName: teacher.name,
        phone: file?.adminOnlyPhone ?? null,
        email: file?.email ?? null,
        joinedOn: file?.joinedOn ? isoDate(file.joinedOn) : null,
        updatedAt: file?.updatedAt ?? null,
        updatedBy: file?.updatedBy ? person(file.updatedBy) : null,
      },
      assignedStudents: learners.map((l) => {
        const supervisorId = supervisorOf.get(l.id);
        return {
          learnerId: l.id,
          name: l.name,
          level: l.level,
          family: { id: l.family.id, displayName: l.family.displayName },
          supervisor: supervisorId ? person(supervisorId) : null,
        };
      }),
      employment: { teachingMarket: file?.teachingMarket ?? null, subject: file?.subject ?? null, studentScope: file?.studentScope ?? null, studentCount: learners.length },
      supervision: shapeTimeline(noPay ? entries.filter((e) => e.kind !== 'bonus') : entries, daysOff, person, upheldByComplaint(upheld), await this.parentFeedbackOf(entries)),
      // PD-18: what was recorded, for everyone who reads the file. The AMOUNTS are
      // payroll's and come only from GET /teacher-files/:id/finance (super admin).
      history: {
        bonuses: (noPay ? [] : entries)
          .filter((e) => e.kind === 'bonus')
          // A bonus always has a staff author; only an app complaint has none.
          .map((e) => ({ id: e.id, reason: e.body, createdAt: e.createdAt, author: e.createdBy ? person(e.createdBy) : { ...DELETED_AUTHOR } })),
        deductions: (noPay ? [] : deductions).map((v) => ({
          id: v.id,
          step: v.decision as 'deduction_1' | 'deduction_2',
          violation: v.kind,
          month: isoDate(v.month).slice(0, 7),
          note: v.decisionNote,
          decidedAt: v.decidedAt,
          author: person(v.decidedBy as string),
        })),
      },
    };
  }

  /**
   * PD-26: every complaint of the organization, newest first, shaped as on a
   * Teacher File (source, handler, follow-ups, the action taken, the status)
   * with the teacher's name -- the Supervision page's Complaints section.
   */
  async complaints(actorId: string, query: { from?: string; status?: string; voided?: string }) {
    // PD-26 amendment: the page's list -- an Operations supervisor reads their families' teachers'.
    const { actor, access, page } = await this.recordsGate(actorId, (a) => a.onPage);
    if (query.from !== undefined && !COMPLAINT_FILTER_SOURCES.has(query.from)) {
      throw invalid('from', 'must be management, parent or parent_app');
    }
    if (query.voided !== undefined && query.voided !== 'include') throw invalid('voided', 'must be include');
    const org = actor.organizationId as string;
    const scope = page.teachers;
    const found = await this.prisma.teacherSupervisionEntry.findMany({
      where: {
        organizationId: org,
        kind: TeacherFileEntryKind.COMPLAINT,
        ...(query.from ? { complaintSource: query.from } : {}),
        // PD-35: the complaints about the teachers in the caller's scope.
        ...(scope.all ? {} : { teacherId: { in: [...scope.teacherIds] } }),
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 500,
    });
    // P2-4: of an Operations-only teacher, another family's complaints do not show.
    const familyOf = await familiesOfComplaints(this.prisma, found.filter((r) => !scopeCovers(page.whole, r.teacherId)));
    const roots = found.filter((r) => pageRowVisible(page, r.teacherId, complaintAbout(r, familyOf)));
    const ids = roots.map((r) => r.id);
    const [followUps, upheld, teachers] = await Promise.all([
      ids.length ? this.prisma.teacherSupervisionEntry.findMany({ where: { refersTo: { in: ids } }, orderBy: [{ createdAt: 'desc' }] }) : [],
      ids.length
        ? this.prisma.teacherViolation.findMany({
            where: { complaintEntryId: { in: ids } },
            select: { id: true, complaintEntryId: true, decision: true, decidedAt: true },
          })
        : [],
      this.prisma.teacher.findMany({ where: { id: { in: [...new Set(roots.map((r) => r.teacherId))] } }, select: { id: true, name: true } }),
    ]);
    const entries = [...roots, ...followUps];
    const staff = await this.prisma.staff.findMany({
      where: {
        id: {
          in: [
            ...new Set([...entries.map((e) => e.createdBy), ...entries.map((e) => e.handledBy)].filter((x): x is string => !!x)),
          ],
        },
      },
      select: { id: true, name: true },
    });
    const nameOf = new Map(staff.map((x) => [x.id, x.name]));
    const teacherOf = new Map(roots.map((r) => [r.id, r.teacherId]));
    const teacherName = new Map(teachers.map((t) => [t.id, t.name]));
    const feedback = await this.parentFeedbackOf(roots);
    const shaped = shapeTimeline(entries, [], (id) => ({ id, name: nameOf.get(id) ?? '' }), upheldByComplaint(upheld), feedback).complaints
      .map((c) => {
        const teacherId = teacherOf.get(c.id) as string;
        return { ...c, teacher: { id: teacherId, name: teacherName.get(teacherId) ?? '' } };
      })
      .filter((c) => !query.status || c.status === query.status)
      // PD-52: a voided complaint shows only when asked for (`voided=include`).
      .filter((c) => query.voided === 'include' || c.voided === null);
    return { access: publicAccess(access), complaints: shaped };
  }

  // ------------------------------------------------------------------
  // Writing
  // ------------------------------------------------------------------

  /**
   * Phone, email and joining date. A field left out is unchanged; null clears
   * it. The audit row names WHICH fields changed and never their values: the
   * audit trail is read more widely than the Teacher File is.
   */
  async updatePersonal(
    actorId: string,
    teacherId: string,
    body: { phone?: unknown; email?: unknown; joinedOn?: unknown; teachingMarket?: unknown; subject?: unknown; studentScope?: unknown; reason?: unknown },
  ) {
    const { actor } = await this.gate(actorId, (a) => a.canEditPersonal);
    const teacher = await this.requireTeacher(actor, teacherId);

    const patch: { adminOnlyPhone?: string | null; email?: string | null; joinedOn?: Date | null; teachingMarket?: string | null; subject?: string | null; studentScope?: string | null } = {};
    if (body.phone !== undefined) patch.adminOnlyPhone = optionalMatching('phone', body.phone, PHONE, 'is not a phone number');
    if (body.email !== undefined) {
      const email = optionalMatching('email', body.email, EMAIL, 'is not an email address');
      if (email && email.length > 254) throw invalid('email', 'must be at most 254 characters');
      patch.email = email ? email.toLowerCase() : null;
    }
    if (body.teachingMarket !== undefined) {
      const market = optionalMatching('teachingMarket', body.teachingMarket, /^.{1,80}$/u, 'must be at most 80 characters');
      patch.teachingMarket = market;
    }
    if (body.subject !== undefined) {
      if (body.subject !== null && !(typeof body.subject === 'string' && (TEACHER_SUBJECTS as readonly string[]).includes(body.subject))) {
        throw invalid('subject', `must be one of ${TEACHER_SUBJECTS.join(', ')}`);
      }
      patch.subject = body.subject;
    }
    // PD-93: which students the teacher teaches decides whether the student-count tier can pay them (null = not set: no tier).
    if (body.studentScope !== undefined) {
      if (body.studentScope !== null && !(typeof body.studentScope === 'string' && ['arab', 'non_arab', 'both'].includes(body.studentScope))) {
        throw invalid('studentScope', 'must be arab, non_arab or both');
      }
      patch.studentScope = body.studentScope;
    }
    if (body.joinedOn !== undefined) patch.joinedOn = body.joinedOn === null ? null : requireDate('joinedOn', body.joinedOn);
    if (Object.keys(patch).length === 0) throw invalid('body', 'nothing to change');
    const reason = requireText('reason', body.reason, 500);

    await this.write(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      const before = await tx.teacherFile.findUnique({ where: { teacherId: teacher.id } });
      await tx.teacherFile.upsert({
        where: { teacherId: teacher.id },
        create: { teacherId: teacher.id, organizationId: teacher.organizationId, ...patch, updatedBy: actor.actorId },
        update: { ...patch, updatedBy: actor.actorId },
      });
      // PD-74: the day a teacher joined is also what their join anniversary counts from. One day, two places: the Teacher File
      // is where it is recorded, chat.person_occasion is what the greeting reads, so an edit here moves both.
      if (patch.joinedOn !== undefined) {
        await tx.personOccasion.upsert({
          where: { teacherId: teacher.id },
          create: { organizationId: teacher.organizationId, teacherId: teacher.id, joinedOn: patch.joinedOn, joinedSource: 'admin', updatedBy: actor.actorId },
          update: { joinedOn: patch.joinedOn, joinedSource: 'admin', updatedBy: actor.actorId, updatedAt: new Date() },
        });
      }
      const changed = (Object.keys(patch) as Array<keyof typeof patch>).filter(
        (k) => String(before?.[k] ?? null) !== String(patch[k] ?? null),
      );
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'teacher_file.personal_updated',
        entity: 'teacher',
        entityId: teacher.id,
        after: { changed: changed.map((k) => (k === 'adminOnlyPhone' ? 'phone' : k)) },
        reason,
      });
    });
    return this.detail(actorId, teacher.id);
  }

  /** One timeline entry. Entries are never edited: a correction is another entry. */
  async addEntry(
    actorId: string,
    teacherId: string,
    body: {
      kind?: unknown;
      body?: unknown;
      month?: unknown;
      dayOffOn?: unknown;
      refersTo?: unknown;
      sourceConversationId?: unknown;
      sourceMessageId?: unknown;
      source?: unknown;
      handledBy?: unknown;
      learnerId?: unknown;
      familyId?: unknown;
      prospectId?: unknown;
    },
  ) {
    // PD-26 amendment: on the page an Operations supervisor writes complaints,
    // follow-ups and resolutions for the teachers of their families -- not the
    // Teacher File's monthly comments or days off. Decided per teacher (re-review
    // of #175, NIT-B): the Teachers department's rights only for a teacher in its
    // own scope, whatever else the caller holds.
    const { actor, basis, page } = await this.recordsGate(actorId, (a) => a.canWriteSupervision);
    const teacher = await this.requireTeacherIn(actor, teacherId, page.teachers);
    const whole = scopeCovers(page.whole, teacher.id);
    if (!whole && !(typeof body.kind === 'string' && OPERATIONS_ENTRY_KINDS.has(body.kind))) {
      throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'this change to a Teacher File is not yours to make');
    }
    // PD-52 PR-5: Sales files a complaint and follows one up; it never resolves one.
    const sales = basis === 'sales';
    if (sales && body.kind !== TeacherFileEntryKind.COMPLAINT && body.kind !== TeacherFileEntryKind.COMPLAINT_FOLLOWUP) {
      throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'this change to a Teacher File is not yours to make');
    }

    if (typeof body.kind !== 'string' || !KINDS.has(body.kind)) {
      throw invalid('kind', `must be one of ${[...KINDS].join(', ')}`);
    }
    const kind = body.kind as TeacherFileEntryKind;
    // PD-52 (review of #369): the route admits any of the page's keys; each kind needs its own.
    if (!entryKeyAllows(kind, await this.keysOf(actor))) {
      throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'this change to a Teacher File is not yours to make');
    }
    if (kind === TeacherFileEntryKind.DAY_OFF || kind === TeacherFileEntryKind.DAY_OFF_CANCELLATION) {
      return this.dayOff(actor, teacher, kind, body);
    }
    const text = requireText('body', body.body, BODY_MAX);
    const data: Prisma.TeacherSupervisionEntryUncheckedCreateInput = {
      organizationId: teacher.organizationId,
      teacherId: teacher.id,
      kind,
      body: text,
      createdBy: actor.actorId,
    };

    switch (kind) {
      case TeacherFileEntryKind.MONTHLY_COMMENT:
        if (typeof body.month !== 'string' || !MONTH.test(body.month)) throw invalid('month', 'must be YYYY-MM');
        data.period = requireDate('month', `${body.month}-01`);
        break;
      case TeacherFileEntryKind.COMPLAINT_RESOLUTION:
      case TeacherFileEntryKind.COMPLAINT_FOLLOWUP:
        data.refersTo = requireUuid('refersTo', body.refersTo);
        // P2-4: another family's complaint is not the caller's to follow up.
        if (!(await this.complaintVisible(page, teacher.id, data.refersTo))) {
          throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'complaint not found');
        }
        break;
      case TeacherFileEntryKind.COMPLAINT:
        // PD-26: every new complaint says where it came from and who handles it
        // (the writer, unless another Teachers department supervisor is named;
        // the database refuses anyone else).
        data.complaintSource = staffComplaintSource(body);
        // PD-52 PR-5: Sales never handles a complaint; the Teachers department takes it.
        if (sales && body.handledBy !== undefined && body.handledBy !== null) throw invalid('handledBy', 'a complaint Sales files is handled by the Teachers department');
        data.handledBy = sales ? null : body.handledBy === undefined || body.handledBy === null ? actor.actorId : requireUuid('handledBy', body.handledBy);
        if (body.sourceConversationId !== undefined && body.sourceConversationId !== null) {
          data.conversationId = await this.readableSource(actor, body.sourceConversationId);
          if (body.sourceMessageId !== undefined && body.sourceMessageId !== null) {
            data.sourceMessageId = requireUuid('sourceMessageId', body.sourceMessageId);
          }
        } else if (body.sourceMessageId !== undefined && body.sourceMessageId !== null) {
          throw invalid('sourceMessageId', 'needs sourceConversationId');
        }
        // PD-52: the student and family (or trial family) it is about, when known.
        Object.assign(data, await this.aboutOf(actor, body, whole, page));
        // PD-52 PR-5: Sales records nothing about the teacher alone.
        if (sales && !data.learnerId && !data.trialProspectId) throw invalid('learnerId', 'name the student or the trial family the complaint is about');
        // P2-4 / P2-A: on an Operations-only teacher, a parent's complaint names the
        // conversation with one of the caller's own families it came from -- so the
        // family it is about is known, and is theirs. Management's needs none, and
        // neither does one that names one of the caller's own students (PD-52).
        if (!whole && data.complaintSource !== 'management' && !data.familyId && !data.trialProspectId) {
          const family = data.conversationId ? await familyOfConversation(this.prisma, data.conversationId) : null;
          if (!family || !page.familyIds.has(family)) {
            throw invalid('sourceConversationId', "a parent's complaint names the conversation with one of your families it came from");
          }
        }
        break;
    }

    const entry = await this.write(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      const row = await tx.teacherSupervisionEntry.create({ data });
      // PD-52 (plan §7): a staff complaint about a family's child is announced to
      // the teacher's supervisor and the child's supervisors (never its author).
      if (kind === TeacherFileEntryKind.COMPLAINT && data.familyId) {
        await this.outbox.enqueue(tx, CommEvent.TEACHER_COMPLAINT_RECEIVED, {
          organizationId: teacher.organizationId,
          teacherId: teacher.id,
          entryId: row.id,
          feedbackId: null,
          learnerId: data.learnerId ?? null,
          familyId: data.familyId,
          recordedBy: actor.actorId,
        });
      }
      // PD-32: a follow-up or a resolution on a parent's app complaint is what the
      // parent reads as "in review" / "resolved" -- never its text.
      if (data.refersTo && (kind === TeacherFileEntryKind.COMPLAINT_FOLLOWUP || kind === TeacherFileEntryKind.COMPLAINT_RESOLUTION)) {
        await advanceParentFeedback(tx, data.refersTo, kind === TeacherFileEntryKind.COMPLAINT_RESOLUTION ? 'resolved' : 'in_review', this.outbox);
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'teacher_file.entry_added',
        entity: 'teacher',
        entityId: teacher.id,
        after: { entryId: row.id, kind },
        // The entry's text is the reason, and it stays in the timeline: the
        // audit trail is read more widely than the Teacher File is.
        reason: `supervision entry: ${kind}`,
      });
      return row;
    });
    return { id: entry.id, kind: entry.kind, createdAt: entry.createdAt };
  }

  /**
   * A day off is PD-11's chat.teacher_day_off: adding one makes the day
   * unavailable for make-ups; cancelling removes the row (the audit row keeps
   * who, when and why). `refersTo` of a cancellation is the day off's id.
   */
  private async dayOff(
    actor: Actor,
    teacher: { id: string; organizationId: string },
    kind: TeacherFileEntryKind,
    body: { body?: unknown; dayOffOn?: unknown; refersTo?: unknown },
  ) {
    const text = requireText('body', body.body, DAY_OFF_REASON_MAX);
    if (kind === TeacherFileEntryKind.DAY_OFF) {
      const day = requireDate('dayOffOn', body.dayOffOn);
      const row = await this.write(async (tx) => {
        await this.conversations.assertActorLive(tx, actor);
        const created = await tx.teacherDayOff.create({
          data: { organizationId: teacher.organizationId, teacherId: teacher.id, day, reason: text, createdBy: actor.actorId },
        });
        await this.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'teacher.day_off_added',
          entity: 'teacher',
          entityId: teacher.id,
          after: { date: isoDate(day), dayOffId: created.id },
          reason: 'day off recorded on the Teacher File',
        });
        return created;
      });
      await this.notices?.onTeacherDaysOff({ teacherId: teacher.id, days: [isoDate(day)], eventId: `dayoff:${row.id}` })
        .catch((e: unknown) => this.dayOffLog.warn(`day-off notice not sent for ${row.id}: ${e instanceof Error ? e.message : String(e)}`));
      return { id: row.id, kind, createdAt: row.createdAt };
    }
    const id = requireUuid('refersTo', body.refersTo);
    const removedAt = new Date();
    await this.write(async (tx) => {
      await this.conversations.assertActorLive(tx, actor);
      const target = await tx.teacherDayOff.findFirst({ where: { id, teacherId: teacher.id } });
      if (!target) {
        throw new CommError(CommErrorCode.TEACHER_FILE_CONFLICT, 'that day off does not exist (already cancelled?)', 409);
      }
      await tx.teacherDayOff.delete({ where: { id } });
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: 'teacher.day_off_removed',
        entity: 'teacher',
        entityId: teacher.id,
        before: { date: isoDate(target.day), dayOffId: id },
        reason: text,
      });
    });
    return { id, kind, createdAt: removedAt };
  }

  // ------------------------------------------------------------------

  /** Shared with TeacherPayrollService: the access decision runs before any teacher lookup. */
  async gate(actorId: string, needs: (a: TeacherFileAccess) => boolean) {
    const actor = await this.conversations.requireActor(actorId);
    // No organization: refused before any query (review of #374).
    if (!actor.organizationId) throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'the Teacher File is for staff of an organization');
    const access = this.authz.teacherFileAccess(actor, {
      organizationId: actor.organizationId,
      teachersDepartmentRole: await this.teachersDepartmentRole(actor),
      recordsDepartmentRole: await this.recordsDepartmentRole(actor),
    });
    if (!needs(access)) {
      throw new CommError(
        CommErrorCode.TEACHER_FILE_DENIED,
        access.canView ? 'this change to a Teacher File is not yours to make' : 'Teacher Files are administration-only',
      );
    }
    return { actor, access };
  }

  /**
   * PD-43: the add-a-teacher decision (decideTeacherOnboarding) for this actor.
   * Refuses with TEACHER_ONBOARDING_DENIED before anything is looked up.
   */
  async onboardingGate(
    actorId: string,
    needs: (o: TeacherOnboardingAccess) => boolean = (o) => o.canCreate,
    refusal = 'only the Teachers department or the super admin adds a teacher',
  ) {
    const actor = await this.conversations.requireActor(actorId);
    const onboarding = decideTeacherOnboarding(actor, await this.teachersDepartmentRole(actor), await this.recordsDepartmentRole(actor));
    if (!needs(onboarding)) throw new CommError(CommErrorCode.TEACHER_ONBOARDING_DENIED, refusal);
    return { actor, onboarding };
  }

  /**
   * PD-43: `none` (no login yet) or the login's status. A new first sign-in code
   * is offered only while the login waits, and only to whom the database would
   * let issue it (chat.may_issue_teacher_first_login: the super admin, the
   * Teachers manager, a member of the Teachers department).
   */
  private async signInOf(actor: Actor, teacher: { id: string; accountId: string | null; isActive: boolean; leftAt: Date | null }) {
    const live = teacher.isActive && teacher.leftAt === null;
    if (!teacher.accountId) {
      // Give sign-in (chat.may_give_teacher_sign_in), for an active teacher only.
      const [row] = live
        ? await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
            SELECT chat.may_give_teacher_sign_in(${actor.actorId}::uuid, ${teacher.id}::uuid) AS ok`
        : [];
      return { status: 'none', canSendCode: false, canGive: row?.ok === true, canChange: false };
    }
    const account = await this.prisma.account.findUnique({ where: { id: teacher.accountId }, select: { status: true } });
    const status = account?.status ?? 'none';
    // Change sign-in e-mail (chat.change_teacher_sign_in): once used, the super admin only.
    if (status === 'active') {
      return { status, canSendCode: false, canGive: false, canChange: live && actor.staffRole === StaffRole.SUPER_ADMIN };
    }
    if (status !== 'provisioned') return { status, canSendCode: false, canGive: false, canChange: false };
    // While it waits: the reissue rule, for sending a code and for changing the address alike.
    const [row] = await this.prisma.$queryRaw<Array<{ ok: boolean; change: boolean }>>`
      SELECT chat.may_issue_teacher_first_login(${actor.actorId}::uuid, ${teacher.id}::uuid) AS ok,
             chat.may_give_teacher_sign_in(${actor.actorId}::uuid, ${teacher.id}::uuid) AS change`;
    return { status, canSendCode: row?.ok === true, canGive: false, canChange: live && row?.change === true };
  }


  /** chat.teacher_setup_state for each teacher, with `missing`: how many of its steps are not done. */
  private async setupOf(teacherIds: string[]): Promise<Map<string, TeacherSetup>> {
    if (teacherIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ id: string; state: Omit<TeacherSetup, 'missing'> }>>`
      SELECT t.id::text AS id, chat.teacher_setup_state(t.id) AS state
        FROM unnest(${teacherIds}::uuid[]) AS t(id)`;
    return new Map(
      rows.map((r) => [r.id, { ...r.state, missing: Object.values(r.state).filter((done) => done === false).length }]),
    );
  }

  /** What GET /teacher-files/:id tells the page about offboarding and reactivating. */
  private async offboardingOffer(actor: Actor) {
    const o = decideTeacherOnboarding(actor, await this.teachersDepartmentRole(actor), await this.recordsDepartmentRole(actor));
    return { canOffboard: o.canOffboard, canReactivate: o.canReactivate };
  }

  /** What GET /teacher-files tells the page about adding a teacher. */
  private async onboardingOffer(actor: Actor) {
    const o = decideTeacherOnboarding(actor, await this.teachersDepartmentRole(actor), await this.recordsDepartmentRole(actor));
    return {
      canAdd: o.canCreate,
      selfId: actor.actorId,
    };
  }

  /**
   * PD-52: what the teacher-records pages' access answer is decided from -- the
   * caller's basis and their department rights BEFORE the basis adjusts them
   * (decideTeacherRecordsAccess applies it, as pageGate does). Never throws.
   */
  async recordsInputs(actor: Actor) {
    // No organization: no basis and no rights, and no query (review of #374).
    if (!actor.organizationId) {
      return { basis: null as RecordsBasis | null, pd012: NO_PD012_ACCESS, file: NO_TEACHER_FILE_ACCESS };
    }
    const teachersRole = await this.teachersDepartmentRole(actor);
    return {
      basis: ((await this.teacherScope.pageBasis(actor)) ?? ((await this.teacherScope.salesBasis(actor)) ? 'sales' : null)) as RecordsBasis | null,
      clerk: await this.teacherScope.recordsClerk(actor),
      pd012: decidePd012StaffAccess(actor, teachersRole),
      file: this.authz.teacherFileAccess(actor, {
        organizationId: actor.organizationId,
        teachersDepartmentRole: teachersRole,
        recordsDepartmentRole: await this.recordsDepartmentRole(actor),
      }),
    };
  }

  /** PD-52: the caller's PD-40 keys (chat.staff_access_profile), for the pages' per-write checks. */
  async keysOf(actor: Actor): Promise<ReadonlySet<string>> {
    return (await this.permissions.profileOf(actor)).permissions;
  }

  /**
   * Owner 2026-12-17: is this actor a manager or a member of an Operations or a Sales department of their
   * organization? The role is re-checked by decideTeacherFileAccess / decideTeacherOnboarding, as for the Teachers
   * department. A manager of one and member of the other is a manager.
   */
  async recordsDepartmentRole(actor: Actor): Promise<RecordsDepartmentRole> {
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) return null;
    const depts = await this.prisma.department.findMany({
      where: { organizationId: actor.organizationId, kind: { in: ['operations', 'sales'] } },
      include: { members: { where: { staffId: actor.actorId }, select: { staffId: true } } },
    });
    if (depts.some((d) => d.managerId === actor.actorId)) return 'manager';
    return depts.some((d) => d.members.length > 0) ? 'member' : null;
  }

  private async teachersDepartmentRole(actor: Actor): Promise<TeachersDepartmentRole> {
    if (actor.kind !== ActorKind.STAFF || !actor.organizationId) return null;
    const dept = await this.prisma.department.findFirst({
      where: { organizationId: actor.organizationId, kind: 'teachers' },
      include: { members: { where: { staffId: actor.actorId }, select: { staffId: true } } },
    });
    if (!dept) return null;
    if (dept.managerId === actor.actorId) return 'manager';
    return dept.members.length > 0 ? 'member' : null;
  }

  /**
   * PD-26 amendment (owner 2026-10-27): the Teacher Supervision page's gate. The
   * Teachers department and the super admin pass with their Teacher File access
   * as it is; an Operations supervisor passes with the page's writes only
   * (teacherFilePageAccess). Callers narrow by teacherScope.pageScopeOf.
   */
  /**
   * PD-52 PR-5: the gate of the routes the teacher-records pages share with
   * PD-26 -- pageGate for its bases, and Sales (plan §5.4), which reads and
   * writes the page's rows about the children and trials in its reach and
   * nothing of the Teacher File. `page` is the caller's rows either way.
   */
  async recordsGate(actorId: string, needs: (a: TeacherFilePageAccess) => boolean) {
    const actor = await this.conversations.requireActor(actorId);
    if ((await this.teacherScope.pageBasis(actor)) !== null) {
      const gate = await this.pageGate(actorId, needs);
      return { ...gate, basis: gate.basis as RecordsBasis | null, page: await this.teacherScope.pageRowsOf(actor) };
    }
    if (await this.teacherScope.salesBasis(actor)) {
      const access: TeacherFilePageAccess = { canView: false, canEditPersonal: false, canWriteSupervision: true, canViewFinance: false, recordsReader: false, onPage: true };
      if (!needs(access)) throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'this change to a Teacher File is not yours to make');
      return { actor, access, basis: 'sales' as RecordsBasis | null, page: await this.teacherScope.salesRowsOf(actor) };
    }
    throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'the teacher-records pages are for the Teachers department, Operations and Sales');
  }

  async pageGate(actorId: string, needs: (a: TeacherFilePageAccess) => boolean) {
    const actor = await this.conversations.requireActor(actorId);
    // No organization: refused before any query (review of #374).
    if (!actor.organizationId) {
      throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'the Teacher Supervision page is for the Teachers department and Operations');
    }
    const basis = await this.teacherScope.pageBasis(actor);
    const access = teacherFilePageAccess(
      this.authz.teacherFileAccess(actor, {
        organizationId: actor.organizationId,
        teachersDepartmentRole: await this.teachersDepartmentRole(actor),
      }),
      basis,
    );
    if (!access.onPage || !needs(access)) {
      throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, access.onPage ? 'this change to a Teacher File is not yours to make' : 'the Teacher Supervision page is for the Teachers department and Operations');
    }
    return { actor, access, basis };
  }

  /**
   * PD-26 amendment: what the page's pickers need -- the teachers the caller
   * works on (with whether they are away today) and who may handle a complaint
   * (the Teachers department, and an Operations caller themself). Nothing of the
   * Teacher File; the same for every basis, so the page asks one route.
   */
  async directory(actorId: string) {
    const { actor, access, basis, page } = await this.recordsGate(actorId, (a) => a.onPage);
    const org = actor.organizationId as string;
    // Owner 2026-12-17: Operations and Sales pick any teacher of the organization (clerkPage); their rows stay their own.
    const scope = (await this.teacherScope.recordsClerk(actor)) ? ALL_TEACHERS : page.teachers;
    const teachers = await this.prisma.teacher.findMany({
      where: { organizationId: org, ...(scope.all ? {} : { id: { in: [...scope.teacherIds] } }) },
      select: { id: true, name: true, isActive: true, leftAt: true },
      orderBy: { name: 'asc' },
    });
    const away = await this.awayToday(teachers.map((t) => t.id));
    // PD-52 PR-5: Sales hands every complaint to the Teachers department; it names no handler.
    const handlers = basis === 'sales' ? [] : await this.supervisors(org);
    if (basis === 'operations' && !handlers.some((h) => h.id === actor.actorId)) {
      handlers.push({ id: actor.actorId, name: actor.displayName });
    }
    return {
      basis,
      access: { canWriteSupervision: access.canWriteSupervision, canViewFinance: access.canViewFinance },
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        isActive: t.isActive && t.leftAt === null,
        away: away.get(t.id) ?? null,
        // Reached only through Operations: a parent's complaint about them names its family chat.
        operationsOnly: !scopeCovers(page.whole, t.id),
      })),
      supervisors: handlers,
      // The caller's own families' student groups, to name where a parent's complaint came from.
      familyChats: basis === 'sales' ? [] : await this.familyChats(page),
    };
  }

  /**
   * PD-26 amendment: the held lessons of one teacher in the last two weeks, for
   * the page's "record lateness" -- regular (and make-ups) or trials. Only the
   * fields a picker shows; the caller's page scope decides which teachers.
   */
  async heldLessons(actorId: string, teacherId: string, kind: unknown) {
    const { actor, basis, page } = await this.recordsGate(actorId, (a) => a.onPage);
    if (kind !== 'trial' && kind !== 'regular') throw invalid('kind', 'must be trial or regular');
    // Owner 2026-12-17: Operations and Sales record lateness on any teacher's held lesson, trial or regular (the clerks' rule).
    const clerk = await this.teacherScope.recordsClerk(actor);
    // PD-52 PR-5: otherwise Sales would record on trials only.
    if (!clerk && basis === 'sales' && kind !== 'trial') return { lessons: [] };
    const teacher = await this.requireTeacherIn(actor, teacherId, clerk ? ALL_TEACHERS : page.teachers);
    const now = Date.now();
    const held = await this.prisma.lesson.findMany({
      where: {
        teacherId: teacher.id,
        outcome: 'held',
        startsAt: { gte: new Date(now - 14 * 86_400_000), lte: new Date(now) },
        ...(kind === 'trial' ? { kind: 'trial' } : { kind: { not: 'trial' } }),
      },
      select: { id: true, startsAt: true, learnerId: true, prospectId: true, learner: { select: { name: true } }, prospect: { select: { displayName: true } } },
      orderBy: { startsAt: 'desc' },
      take: 200,
    });
    // P2-4: an Operations supervisor sees their own families' lessons only (a trial is nobody's family yet).
    // PD-52 PR-5: Sales, the trials it reads.
    const rows = clerk ? held : held.filter((l) => pageRowVisible(page, teacher.id, { learnerId: l.learnerId, prospectId: l.prospectId }));
    return {
      lessons: rows.map((l) => ({
        id: l.id,
        kind,
        startsAt: l.startsAt.toISOString(),
        label: (kind === 'trial' ? l.prospect?.displayName : l.learner?.name) ?? '',
      })),
    };
  }

  /** The student groups of the caller's Operations learners -- empty for anyone else. */
  private async familyChats(page: PageScope): Promise<Array<{ conversationId: string; learnerName: string }>> {
    if (page.learnerIds.size === 0) return [];
    const rows = await this.prisma.conversation.findMany({
      where: { type: ConversationType.STUDENT_GROUP, archivedAt: null, learnerId: { in: [...page.learnerIds] } },
      select: { id: true, learner: { select: { name: true } } },
    });
    return rows
      .map((r) => ({ conversationId: r.id, learnerName: r.learner?.name ?? '' }))
      .sort((a, b) => a.learnerName.localeCompare(b.learnerName));
  }

  /**
   * PD-52: who a complaint, testimonial or grant is about -- `learnerId` (its
   * family follows), `familyId`, or a trial family `prospectId`. Each optional.
   * Of an Operations-only teacher, only the caller's own students and families,
   * refused exactly like an unknown id; the database re-checks all of it, and
   * that the teacher teaches or taught that child
   * (chat.guard_teacher_supervision_entry_about).
   */
  async aboutOf(
    actor: Actor,
    body: { learnerId?: unknown; familyId?: unknown; prospectId?: unknown },
    whole: boolean,
    page: PageScope,
  ): Promise<{ learnerId?: string; familyId?: string; trialProspectId?: string }> {
    const given = (v: unknown) => v !== undefined && v !== null;
    const out: { learnerId?: string; familyId?: string; trialProspectId?: string } = {};
    if (given(body.learnerId)) {
      const id = requireUuid('learnerId', body.learnerId);
      const learner = await this.prisma.learner.findUnique({ where: { id }, select: { id: true, familyId: true, organizationId: true } });
      if (!learner || learner.organizationId !== actor.organizationId || (!whole && !page.learnerIds.has(learner.id))) {
        throw invalid('learnerId', 'is not a student you can record about');
      }
      if (given(body.familyId) && requireUuid('familyId', body.familyId) !== learner.familyId) {
        throw invalid('familyId', "is not the student's family");
      }
      out.learnerId = learner.id;
      out.familyId = learner.familyId;
    } else if (given(body.familyId)) {
      const id = requireUuid('familyId', body.familyId);
      const family = await this.prisma.family.findUnique({ where: { id }, select: { id: true, organizationId: true } });
      if (!family || family.organizationId !== actor.organizationId || (!whole && !page.familyIds.has(family.id))) {
        throw invalid('familyId', 'is not a family you can record about');
      }
      out.familyId = family.id;
    }
    if (given(body.prospectId)) {
      if (out.familyId) throw invalid('prospectId', 'a record is about a family or a trial family, not both');
      // A trial family is named by the Teachers department and the super admin
      // (chat.is_lesson_manager, the database's rule), or -- PD-52 PR-5 -- by
      // Sales, for a trial it reads (its rows carry `prospectIds`; checked
      // below). Anyone else is refused here first so the caller reads why
      // (review of #374). No organization: not allowed, and no query (an empty
      // id would fail the uuid cast).
      const ok =
        !!actor.organizationId &&
        (
          await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
            SELECT chat.is_lesson_manager(${actor.actorId}::uuid, ${actor.organizationId}::uuid) AS ok`
        )[0]?.ok === true;
      if (!(whole && ok) && !page.prospectIds) {
        throw new CommError(CommErrorCode.TEACHER_FILE_DENIED, 'a trial family is named only by the Teachers department, the super admin and Sales');
      }
      const id = requireUuid('prospectId', body.prospectId);
      const prospect = await this.prisma.trialProspect.findUnique({ where: { id }, select: { id: true, organizationId: true } });
      if (!prospect || prospect.organizationId !== actor.organizationId || (!whole && !page.prospectIds?.has(prospect.id))) {
        throw invalid('prospectId', 'is not a trial family you can record about');
      }
      out.trialProspectId = prospect.id;
    }
    return out;
  }

  /** Is this complaint (by id) about `teacherId`, and may the caller see it (P2-4)? */
  private async complaintVisible(page: PageScope, teacherId: string, complaintId: string): Promise<boolean> {
    if (scopeCovers(page.whole, teacherId)) return true;
    const root = await this.prisma.teacherSupervisionEntry.findFirst({
      where: { id: complaintId, teacherId, kind: TeacherFileEntryKind.COMPLAINT },
      select: { id: true, parentFeedbackId: true, conversationId: true, complaintSource: true, learnerId: true, familyId: true, trialProspectId: true },
    });
    if (!root) return false;
    return pageRowVisible(page, teacherId, complaintAbout(root, await familiesOfComplaints(this.prisma, [root])));
  }

  /**
   * The teacher, in the caller's scope; otherwise not found (PD-35). `file`, the
   * default: the Teacher File's own routes -- the Teachers department's scope
   * only, so an Operations teacher never opens a file, even for someone in both
   * departments (re-review of #175, NIT-B). `page`: the Teacher Supervision
   * page's routes -- that scope and, for Operations, the teachers of their
   * families (PD-26 amendment).
   */
  /**
   * PD-43 (plan §4): the teacher's lifecycle and their login's, newest first --
   * who did what and why. Read as the Teacher File is (gate + scope). Only the
   * actions below, and never a raw before/after: an audit row may hold an
   * e-mail, a phone flag or a code id; this answer holds names only.
   */
  async history(actorId: string, teacherId: string) {
    const { actor } = await this.gate(actorId, readsFile);
    const teacher = await this.requireTeacher(actor, teacherId);
    const rows = await this.prisma.auditLog.findMany({
      where: {
        OR: [
          { entity: 'teacher', entityId: teacher.id, action: { in: [...HISTORY_TEACHER_ACTIONS] } },
          ...(teacher.accountId ? [{ entity: 'account', entityId: teacher.accountId, action: { in: [...HISTORY_ACCOUNT_ACTIONS] } }] : []),
        ],
      },
      orderBy: [{ at: 'desc' }, { id: 'desc' }],
      take: HISTORY_LIMIT,
    });
    const supervisorOf = (json: unknown) => {
      const v = (json as { supervisorId?: unknown } | null)?.supervisorId;
      return typeof v === 'string' ? v : null;
    };
    const staffIds = new Set<string>();
    for (const r of rows) {
      if (r.actorId) staffIds.add(r.actorId);
      if (r.action.startsWith('teacher_supervisor.')) {
        for (const id of [supervisorOf(r.before), supervisorOf(r.after)]) if (id) staffIds.add(id);
      }
    }
    const staff = staffIds.size
      ? await this.prisma.staff.findMany({ where: { id: { in: [...staffIds] } }, select: { id: true, name: true } })
      : [];
    const nameOf = new Map(staff.map((x) => [x.id, x.name]));
    const person = (id: string | null) => (id ? { id, name: nameOf.get(id) ?? '' } : null);
    return {
      teacherId: teacher.id,
      // TEACHER-002: spending a first sign-in code writes the reset's own row and
      // account.activated in one transaction -- one event, shown once, as the activation.
      events: rows.filter((r) => !(r.action === 'account.password_reset_completed' && firstLoginReset(r.after))).map((r) => ({
        at: r.at.toISOString(),
        action: r.action,
        actor: person(r.actorId),
        reason: r.reason || null,
        detail: r.action.startsWith('teacher_supervisor.')
          ? { from: person(supervisorOf(r.before)), to: person(supervisorOf(r.after)) }
          : {},
      })),
    };
  }

  /** The teacher, if in `scope` (PD-52: the teacher-records rows, Sales' included); otherwise not found. */
  async requireTeacherIn(actor: Actor, teacherId: string, scope: TeacherScope) {
    const notFound = new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    if (!isUuid(teacherId)) throw notFound;
    const teacher = await this.prisma.teacher.findUnique({ where: { id: teacherId } });
    if (!teacher || teacher.organizationId !== actor.organizationId || !scopeCovers(scope, teacher.id)) throw notFound;
    return teacher;
  }

  async requireTeacher(actor: Actor, teacherId: string, scope: 'file' | 'page' = 'file') {
    const notFound = new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    if (!isUuid(teacherId)) throw notFound;
    const teacher = await this.prisma.teacher.findUnique({ where: { id: teacherId } });
    if (!teacher || teacher.organizationId !== actor.organizationId) throw notFound;
    const covered = scope === 'page' ? await this.teacherScope.pageScopeOf(actor) : await this.teacherScope.scopeOf(actor);
    if (!scopeCovers(covered, teacher.id)) throw notFound;
    return teacher;
  }

  /**
   * A complaint may point at the conversation it came from only if the writer
   * can read that conversation: the link must never become a way to learn that
   * a conversation exists. Refused exactly like an unknown id.
   */
  async readableSource(actor: Actor, value: unknown): Promise<string> {
    const id = requireUuid('sourceConversationId', value);
    const refused = invalid('sourceConversationId', 'is not a conversation you can read');
    const conversation = await this.conversations.requireConversation(id).catch(() => null);
    if (!conversation) throw refused;
    const membership = await this.conversations.membershipOf(conversation.id, actor.actorId);
    const decision = await this.conversations.canReadResolved(actor, conversation, membership);
    if (!decision.allowed) throw refused;
    return conversation.id;
  }

  /**
   * PD-26: whether each teacher is away today (the academy's), and until when.
   * Computed from chat.teacher_day_off on every read; never stored.
   */
  async awayToday(teacherIds: string[]): Promise<Map<string, Away>> {
    if (teacherIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ teacher_id: string; kind: Away['kind']; until: Date }>>`
      SELECT t.id::text AS teacher_id, a.kind, a.until
        FROM unnest(${teacherIds}::uuid[]) AS t(id)
        CROSS JOIN LATERAL chat.teacher_away(t.id, chat.academy_today()) a`;
    return new Map(rows.map((r) => [r.teacher_id, { kind: r.kind, until: isoDate(r.until) }]));
  }

  /** PD-26: the Teachers department (manager and members) and the super admin -- who may handle a complaint. */
  /** PD-32: entry id -> the parent feedback each app complaint among `entries` was filed as. */
  private async parentFeedbackOf(entries: Entry[]): Promise<Map<string, ParentFeedbackBrief>> {
    const linked = entries.filter((e) => e.parentFeedbackId);
    if (!linked.length) return new Map();
    const rows = await this.prisma.parentFeedback.findMany({
      where: { id: { in: linked.map((e) => e.parentFeedbackId as string) } },
    });
    const [contacts, learners] = await Promise.all([
      this.prisma.contact.findMany({ where: { id: { in: rows.map((r) => r.contactId) } }, select: { id: true, name: true } }),
      this.prisma.learner.findMany({ where: { id: { in: rows.map((r) => r.learnerId) } }, select: { id: true, name: true } }),
    ]);
    const contactName = new Map(contacts.map((c) => [c.id, c.name]));
    const learnerName = new Map(learners.map((l) => [l.id, l.name]));
    const byId = new Map(rows.map((r) => [r.id, r]));
    const out = new Map<string, ParentFeedbackBrief>();
    for (const e of linked) {
      const f = byId.get(e.parentFeedbackId as string);
      if (!f) continue;
      out.set(e.id, {
        id: f.id,
        familyId: f.familyId,
        parent: { id: f.contactId, name: contactName.get(f.contactId) ?? '' },
        child: { id: f.learnerId, name: learnerName.get(f.learnerId) ?? '' },
        status: f.status as ParentFeedbackBrief['status'],
        response: f.parentResponse,
        respondedAt: f.respondedAt,
      });
    }
    return out;
  }

  private async supervisors(organizationId: string) {
    return this.prisma.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT s.id::text AS id, s.name
        FROM chat.staff s
       WHERE s.organization_id = ${organizationId}::uuid
         AND chat.is_lesson_manager(s.id, ${organizationId}::uuid)
       ORDER BY s.name`;
  }

  private async openComplaintCounts(teacherIds: string[]): Promise<Map<string, number>> {
    if (teacherIds.length === 0) return new Map();
    const rows = await this.prisma.$queryRaw<Array<{ teacher_id: string; open: number }>>`
      SELECT c.teacher_id::text AS teacher_id, count(*)::int AS open
        FROM chat.teacher_supervision_entry c
       WHERE c.kind = 'complaint'
         AND c.teacher_id = ANY(${teacherIds}::uuid[])
         AND NOT EXISTS (SELECT 1 FROM chat.teacher_supervision_entry r
                          WHERE r.refers_to = c.id AND r.kind = 'complaint_resolution')
       GROUP BY c.teacher_id`;
    return new Map(rows.map((r) => [r.teacher_id, r.open]));
  }

  private async write<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    try {
      return await this.prisma.$transaction(fn);
    } catch (e) {
      throw mapTimelineRefusal(e);
    }
  }
}

/** The list and the file: the Teachers department and the super admin in full; Operations and Sales without pay. */
const readsFile = (a: TeacherFileAccess) => a.canView || a.recordsReader;

/** The access flags a client may see. `canViewFinance` offers PD-18's payroll sections, which re-check it. */
function publicAccess(a: TeacherFileAccess) {
  // payHidden: Operations and Sales read the file without its pay -- the page leaves every pay part out.
  return { canEditPersonal: a.canEditPersonal, canWriteSupervision: a.canWriteSupervision, canViewFinance: a.canViewFinance, payHidden: !a.canView && a.recordsReader };
}

/**
 * The flat, newest-first entries become what a supervisor reads: complaints
 * with their resolution, monthly comments with their earlier versions, and the
 * days off (PD-11's rows; a cancelled day off no longer exists, so
 * `cancellation` is always null -- the audit trail has it).
 */
export function shapeTimeline(
  entries: Entry[],
  daysOff: DayOff[],
  person: (id: string) => { id: string; name: string },
  upheld: Map<string, UpheldComplaint> = new Map(),
  parentFeedback: Map<string, ParentFeedbackBrief> = new Map(),
) {
  const resolutionOf = new Map<string, Entry>();
  const followUpsOf = new Map<string, Entry[]>();
  const voidOf = new Map<string, Entry>();
  for (const e of entries) {
    if (!e.refersTo) continue;
    if (e.kind === TeacherFileEntryKind.COMPLAINT_RESOLUTION) resolutionOf.set(e.refersTo, e);
    // PD-52: a void is the correction of the complaint, not one of its follow-ups.
    else if (e.kind === ENTRY_VOID) voidOf.set(e.refersTo, e);
    else followUpsOf.set(e.refersTo, [...(followUpsOf.get(e.refersTo) ?? []), e]);
  }
  // An app complaint (PD-32) has no staff author: its parent is in `parentFeedback`.
  const brief = (e: Entry) => ({ id: e.id, body: e.body, createdAt: e.createdAt, author: e.createdBy ? person(e.createdBy) : e.authorErased ? { ...DELETED_AUTHOR } : null });

  const complaints = entries
    .filter((e) => e.kind === TeacherFileEntryKind.COMPLAINT)
    .map((e) => {
      const r = resolutionOf.get(e.id);
      const action = upheld.get(e.id) ?? null;
      return {
        ...brief(e),
        source: e.conversationId ? { conversationId: e.conversationId, messageId: e.sourceMessageId } : null,
        // PD-26. Null on complaints recorded before it.
        from: (e.complaintSource as 'management' | 'parent' | 'parent_app' | null) ?? null,
        // PD-32: who filed it in the app, about which child, and what the parent reads back.
        parentFeedback: parentFeedback.get(e.id) ?? null,
        handledBy: e.handledBy ? person(e.handledBy) : null,
        // Oldest first: they read as the complaint's story.
        followUps: (followUpsOf.get(e.id) ?? []).slice().reverse().map(brief),
        action,
        status: complaintStatus(!!r, action),
        resolution: r ? brief(r) : null,
        // PD-52: the student and family it is about, when it names them.
        learnerId: e.learnerId,
        familyId: e.familyId,
        // PD-52: entered by mistake -- the reason, who and when. Hidden from lists by default.
        voided: voidOf.has(e.id) ? brief(voidOf.get(e.id) as Entry) : null,
      };
    });

  const byMonth = new Map<string, Entry[]>();
  for (const e of entries.filter((x) => x.kind === TeacherFileEntryKind.MONTHLY_COMMENT)) {
    const key = isoDate(e.period as Date).slice(0, 7);
    byMonth.set(key, [...(byMonth.get(key) ?? []), e]);
  }
  const monthlyComments = [...byMonth.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([month, versions]) => ({ month, current: brief(versions[0]), earlierVersions: versions.slice(1).map(brief) }));

  const days = [...daysOff]
    .sort((a, b) => b.day.getTime() - a.day.getTime())
    .map((d) => ({
      id: d.id,
      body: d.reason ?? '',
      createdAt: d.createdAt,
      author: person(d.createdBy),
      date: isoDate(d.day),
      cancellation: null,
    }));

  return { complaints, monthlyComments, daysOff: days };
}

export interface Away {
  kind: 'leave' | 'suspended' | 'day_off';
  /** The last day of the unbroken run of days off, YYYY-MM-DD. */
  until: string;
}

/**
 * PD-32: move the parent feedback behind an app complaint forward (never back:
 * a follow-up after the resolution leaves it resolved). PD-32 amendment: when
 * it did move, the parent who filed it is told (in review / resolved).
 */
export async function advanceParentFeedback(
  tx: Prisma.TransactionClient,
  complaintEntryId: string,
  to: 'in_review' | 'resolved',
  outbox: OutboxService = new OutboxService(),
): Promise<void> {
  const complaint = await tx.teacherSupervisionEntry.findUnique({ where: { id: complaintEntryId }, select: { parentFeedbackId: true } });
  if (!complaint?.parentFeedbackId) return;
  const moved = await tx.parentFeedback.updateMany({
    where: { id: complaint.parentFeedbackId, status: { in: to === 'resolved' ? ['received', 'in_review'] : ['received'] } },
    data: { status: to },
  });
  if (moved.count !== 1) return;
  // Read after the update, so under its row lock: a reply racing this resolution
  // has either committed (and is counted) or waits behind it.
  const feedback = await tx.parentFeedback.findUniqueOrThrow({
    where: { id: complaint.parentFeedbackId },
    select: { id: true, contactId: true, organizationId: true, parentResponse: true },
  });
  // Owner, 2026-11-03: "resolved -- view the reply" only when there is a reply to view.
  const notice = to === 'in_review' ? 'complaint_in_review' : feedback.parentResponse !== null ? 'complaint_resolved' : 'complaint_closed';
  await tellParent(tx, outbox, feedback, notice);
}

/** PD-32: the parent feedback an app complaint was filed as, for the staff who handle it. */
export interface ParentFeedbackBrief {
  id: string;
  familyId: string;
  parent: { id: string; name: string };
  child: { id: string; name: string };
  status: 'received' | 'in_review' | 'resolved';
  response: string | null;
  respondedAt: Date | null;
}

/** PD-26: an upheld complaint is a violation on the ladder; its decision is the action taken. */
export interface UpheldComplaint {
  violationId: string;
  decision: string | null;
  decidedAt: Date | null;
}

function upheldByComplaint(rows: Array<{ id: string; complaintEntryId: string | null; decision: string | null; decidedAt: Date | null }>) {
  return new Map(
    rows
      .filter((r) => r.complaintEntryId)
      .map((r) => [r.complaintEntryId as string, { violationId: r.id, decision: r.decision, decidedAt: r.decidedAt }]),
  );
}

/**
 * open      nothing done yet
 * upheld    on the ladder, waiting for the Teachers department's decision
 * actioned  upheld and decided (the decision is the action taken)
 * resolved  closed with a resolution, whatever else happened
 */
export function complaintStatus(resolved: boolean, action: UpheldComplaint | null): 'open' | 'upheld' | 'actioned' | 'resolved' {
  if (resolved) return 'resolved';
  if (!action) return 'open';
  return action.decision ? 'actioned' : 'upheld';
}

/** A database refusal of an unlawful entry becomes 409, never a 500. */
export function mapTimelineRefusal(e: unknown): unknown {
  if (e instanceof CommError) return e;
  const text = e instanceof Error ? e.message : String(e);
  const code = (e as { meta?: { code?: string } })?.meta?.code ?? (e as { code?: string })?.code ?? '';
  if (
    ['23514', '42501', '23503', '23505', 'P2002', 'P2003'].includes(code) ||
    /check_violation|insufficient_privilege|foreign_key_violation|unique_violation|violates|23514|42501|23503|23505/.test(text)
  ) {
    if (/teacher_day_off_once_per_day|teacherId_day|\(teacher_id, day\)/.test(text)) {
      return new CommError(CommErrorCode.TEACHER_FILE_CONFLICT, 'that day off is already recorded', 409);
    }
    if (/teacher_supervision_entry_one_void/.test(text)) {
      return new CommError(CommErrorCode.TEACHER_FILE_CONFLICT, 'that record is already voided', 409);
    }
    if (/teacher_supervision_entry_one_resolution/.test(text) || (code === 'P2002' && !/complaint_entry_id/.test(text))) {
      return new CommError(CommErrorCode.TEACHER_FILE_CONFLICT, 'that complaint already has a resolution', 409);
    }
    const why = /ERROR:\s*([^\n]+)/.exec(text)?.[1] ?? /Message: `([^`]+)`/.exec(text)?.[1] ?? 'the timeline refused this entry';
    return new CommError(CommErrorCode.TEACHER_FILE_CONFLICT, why.replace(/^.*?ERROR:\s*/, ''), 409);
  }
  return e;
}

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const invalid = (field: string, why: string) => new CommError(CommErrorCode.VALIDATION, `${field}: ${why}`, 400);

function requireUuid(field: string, value: unknown): string {
  if (!isUuid(value)) throw invalid(field, 'must be a uuid');
  return value.toLowerCase();
}

function requireText(field: string, value: unknown, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw invalid(field, 'is required');
  if (value.trim().length > max) throw invalid(field, `must be at most ${max} characters`);
  return value.trim();
}

function optionalMatching(field: string, value: unknown, shape: RegExp, why: string): string | null {
  if (value === null) return null;
  if (typeof value !== 'string') throw invalid(field, 'must be a string or null');
  const v = value.trim();
  if (v.length === 0) return null;
  if (!shape.test(v)) throw invalid(field, why);
  return v;
}

/** A calendar date, YYYY-MM-DD, that really exists (no 2026-02-31). */
function requireDate(field: string, value: unknown): Date {
  if (typeof value !== 'string' || !DATE.test(value)) throw invalid(field, 'must be YYYY-MM-DD');
  const d = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(d.getTime()) || isoDate(d) !== value) throw invalid(field, 'is not a calendar date');
  return d;
}

/** PD-43: the set-up checklist. Each step is done or not; `missing` counts the ones that are not. */
interface TeacherSetup {
  signedIn: boolean;
  contact: boolean;
  payTerms: boolean;
  payoutAccount: boolean;
  leaveAllowance: boolean;
  shift: boolean;
  availability: boolean;
  profile: boolean;
  /** PD-38's category and PD-18's salary type agree (hourly with hourly). */
  payMatchesShift: boolean;
  missing: number;
}

/** PD-43 teacher history: the teacher's lifecycle (entity 'teacher')... */
const HISTORY_TEACHER_ACTIONS = [
  'teacher.created',
  'teacher.sign_in_given',
  'teacher.sign_in_changed',
  'teacher_supervisor.assigned',
  'teacher_supervisor.unassigned',
  'teacher.offboarded',
  'teacher.reactivated',
] as const;

/** A reset row written by spending a first sign-in code (its activation is the history line). */
function firstLoginReset(after: unknown): boolean {
  return (after as { purpose?: unknown } | null)?.purpose === 'first_login';
}

/** ...and their login's (entity 'account'). Session bookkeeping is not history. */
const HISTORY_ACCOUNT_ACTIONS = [
  'account.first_login_code_issued',
  'account.activated',
  'account.password_reset_issued',
  'account.password_reset_completed',
  'account.suspended',
  'account.reactivated',
] as const;

const HISTORY_LIMIT = 200;
