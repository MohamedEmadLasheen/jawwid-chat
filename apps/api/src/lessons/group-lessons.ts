import type { Prisma, Lesson } from '@prisma/client';
import type { PrismaService } from '../platform/prisma.service';
import type { AuthorizationService, LessonAct, LessonStanding } from '../platform/authorization.service';
import { CommError, CommErrorCode } from '../platform/errors';
import type { AuditService } from '../platform/audit.service';
import type { Actor } from '../platform/types';
import type { ConversationService } from '../communication/conversations/conversation.service';
import { isUuid } from '../communication/conversations/conversation.service';
import { ActorKind, CardKind, LessonOutcome, StaffRole } from '../communication/contracts/vocab';
import type { CardLanguage } from './lesson-card';
import type { LessonWriter } from './lesson-writer';
import { changeOfOutcome } from './lesson-writer';
import type { GroupLessonChat, GroupLessonRef } from './group-lesson-chat';
import { groupTitle } from './group-title';
import {
  LESSON_INCLUDE,
  cancelReminders,
  invalid,
  reportFields,
  stateError,
  textField,
  type LessonService,
  type LessonWithRelations,
  type Tx,
} from './lesson.service';

const MAX_NOTE = 2000;
/** How many weeks ahead a postponed group lesson looks for the first free time (same weekday and hour). */
const POSTPONE_WEEKS = 26;

// Built on use: lesson.service imports this file, so LESSON_INCLUDE does not exist yet while this module loads.
const groupInclude = () =>
  ({
    ...LESSON_INCLUDE,
    group: { select: { id: true, name: true, kind: true, subject: true, supervisorId: true, teacherId: true } },
  }) as const;
type GroupRow = Prisma.LessonGetPayload<{
  include: typeof LESSON_INCLUDE & { group: { select: { id: true; name: true; kind: true; subject: true; supervisorId: true; teacherId: true } } };
}>;

export interface GroupMember {
  memberId: string;
  learnerId: string;
  name: string;
  familyId: string;
}

/** Everything the rules need to know about one actor and one group lesson. */
export interface GroupContext {
  members: GroupMember[];
  /** This family's children among the members (a parent), else empty. */
  ownChildren: GroupMember[];
  /** The members this staff member supervises (their private notes are theirs to read). */
  supervised: ReadonlySet<string>;
  /** The group's one responsible supervisor stands for this actor (themselves, their backup, the Operations manager). */
  responsible: boolean;
  title: string;
}

export interface GroupDeps {
  prisma: PrismaService;
  authz: AuthorizationService;
  conversations: ConversationService;
  writer: LessonWriter;
  audit: AuditService;
  lessons: LessonService;
  chat: () => GroupLessonChat;
}

/**
 * PD-94: everything the lesson side does for a GROUP lesson -- one `chat.lesson` row (group_id set, no learner) for many
 * students. A private lesson never reaches this class: LessonService hands over only a row with a group_id.
 */
export class GroupLessons {
  constructor(private readonly d: GroupDeps) {}

  async isGroup(lessonId: string): Promise<boolean> {
    if (!isUuid(lessonId)) return false;
    const r = await this.d.prisma.lesson.findUnique({ where: { id: lessonId }, select: { groupId: true } });
    return r?.groupId != null;
  }

  // ------------------------------------------------------------------
  // Loading and standing
  // ------------------------------------------------------------------

  async membersAt(db: Pick<Tx, '$queryRaw'>, groupId: string, at: Date): Promise<GroupMember[]> {
    const rows = await db.$queryRaw<Array<{ member_id: string; learner_id: string; name: string; family_id: string }>>`
      SELECT m.id::text AS member_id, m.learner_id::text AS learner_id, n.name, n.family_id::text AS family_id
        FROM chat.lesson_group_members_at(${groupId}::uuid, ${at}::timestamptz) m
        JOIN chat.learner n ON n.id = m.learner_id
       ORDER BY n.name`;
    return rows.map((r) => ({ memberId: r.member_id, learnerId: r.learner_id, name: r.name, familyId: r.family_id }));
  }

  /** Is `actor` (or someone whose book they hold) ONE OF the group's supervisors? Several supervisors may follow one group. */
  private async responsibleFor(actor: Actor, groupId: string): Promise<boolean> {
    if (actor.kind !== ActorKind.STAFF || !actor.isActive) return false;
    const [r] = await this.d.prisma.$queryRaw<Array<{ ok: boolean }>>`
      SELECT (chat.lesson_group_supervisor_ids(${groupId}::uuid) && ARRAY(SELECT chat.staff_principals(${actor.actorId}::uuid, now()))) AS ok`;
    return r?.ok === true;
  }

  /** The lesson as the rest of the lesson code reads it (a synthetic "learner" named by the group), and how `actor` stands to it. */
  async load(actor: Actor, lessonId: string): Promise<{ lesson: LessonWithRelations; standing: LessonStanding; ctx: GroupContext } | null> {
    if (!isUuid(lessonId)) return null;
    const row = await this.d.prisma.lesson.findUnique({ where: { id: lessonId }, include: groupInclude() }) as GroupRow | null;
    if (!row || row.groupId === null || !row.group) return null;
    return this.standingFor(actor, row);
  }

  private async standingFor(actor: Actor, row: GroupRow): Promise<{ lesson: LessonWithRelations; standing: LessonStanding; ctx: GroupContext }> {
    const notFound = () => new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const group = row.group as NonNullable<GroupRow['group']>;
    if (!actor.isActive || !actor.organizationId || actor.organizationId !== row.organizationId) throw notFound();
    const members = await this.membersAt(this.d.prisma, group.id, row.startsAt);
    const title = groupTitle(group.name, members.length);
    let standing: LessonStanding | null = null;
    let responsible = false;
    let supervised = new Set<string>();
    let ownChildren: GroupMember[] = [];
    if (actor.kind === ActorKind.TEACHER) {
      standing = actor.actorId === row.teacherId ? 'teacher' : null;
    } else if (actor.kind === ActorKind.CONTACT) {
      ownChildren = members.filter((m) => m.familyId === actor.familyId);
      standing = ownChildren.length > 0 ? 'family' : null;
    } else if (actor.kind === ActorKind.STAFF) {
      supervised = new Set(await this.d.lessons.supervisedLearnerIds(actor, new Date()));
      responsible = await this.responsibleFor(actor, group.id);
      if (actor.staffRole === StaffRole.SUPER_ADMIN || (await this.d.lessons.supervisesTeacher(actor, row.teacherId))) standing = 'manager';
      else if (responsible || members.some((m) => supervised.has(m.learnerId))) standing = 'supervisor';
    }
    if (!standing) throw notFound();
    const familyId = ownChildren[0]?.familyId ?? '';
    const lesson = {
      ...row,
      learnerId: group.id,
      learner: { id: ownChildren[0]?.learnerId ?? group.id, name: title, familyId },
    } as unknown as LessonWithRelations;
    return { lesson, standing, ctx: { members, ownChildren, supervised, responsible, title } };
  }

  // ------------------------------------------------------------------
  // Reading
  // ------------------------------------------------------------------

  acts(actor: Actor, standing: LessonStanding, lesson: Lesson, ctx: GroupContext, now: Date): Array<LessonAct | 'postpone' | 'substitute'> {
    const out: Array<LessonAct | 'postpone' | 'substitute'> = [];
    if (lesson.outcome !== null) return out;
    const started = now >= lesson.startsAt;
    if (standing === 'teacher' && started) out.push('report');
    const staff = standing === 'manager' || standing === 'supervisor';
    if (staff && !started && this.d.authz.canRecordLessonAct(actor, standing, 'teacher_apology').allowed) out.push('teacher_apology');
    if (staff && (standing === 'manager' || ctx.responsible)) {
      if (!started) out.push('postpone');
      out.push('substitute');
    }
    return out;
  }

  /** The DTO of a group lesson: LessonService.toDto's shape (so every client reads it), plus what is the group's. Never other students. */
  dto(lesson: LessonWithRelations, standing: LessonStanding, ctx: GroupContext, now: Date, escalationMs: number) {
    const base = this.d.lessons.toDto(lesson, standing, now, escalationMs);
    const g = (lesson as unknown as GroupRow).group;
    return {
      ...base,
      // A build that predates groups reads `learner.name` as the title ("فقه، 6 طلاب"); a parent's `learner.id` is their own child.
      learner: { id: lesson.learner.id, name: ctx.title },
      lessonKind: 'group' as const,
      group: g ? { id: g.id, name: g.name, kind: g.kind, subject: g.subject, studentCount: ctx.members.length } : null,
    };
  }

  async get(actor: Actor, lessonId: string, now = new Date()) {
    const loaded = await this.load(actor, lessonId);
    if (!loaded) return null;
    const { lesson, standing, ctx } = loaded;
    return {
      ...this.dto(lesson, standing, ctx, now, await this.d.lessons.escalationMs()),
      acts: this.acts(actor, standing, lesson, ctx, now),
      attendance: await this.attendanceView(lesson, standing, ctx),
      apologyRequest: null,
    };
  }

  /** The attendance lines this viewer may read. A parent: their own children's, nobody else's. Before the report: everyone present. */
  async attendanceView(lesson: Lesson, standing: LessonStanding, ctx: GroupContext) {
    const lines = await this.d.prisma.lessonAttendance.findMany({ where: { lessonId: lesson.id } });
    const byLearner = new Map(lines.map((l) => [l.learnerId, l]));
    // The students are the lines once written (history), else the group's students at the lesson's time.
    const students = lines.length > 0
      ? (await this.d.prisma.learner.findMany({ where: { id: { in: lines.map((l) => l.learnerId) } }, select: { id: true, name: true, familyId: true } }))
          .map((n) => ({ learnerId: n.id, name: n.name, familyId: n.familyId }))
      : ctx.members;
    const visible = standing === 'family' ? students.filter((s) => ctx.ownChildren.some((c) => c.learnerId === s.learnerId)) : students;
    const readsNote = (learnerId: string) =>
      standing === 'manager' || standing === 'teacher' || (standing === 'supervisor' && ctx.supervised.has(learnerId)) || standing === 'family';
    return visible
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((s) => {
        const line = byLearner.get(s.learnerId);
        return {
          learnerId: s.learnerId,
          name: s.name,
          recorded: line !== undefined,
          present: line ? line.present : true,
          counted: line ? line.counted : true,
          privateNote: line && readsNote(s.learnerId) ? line.privateNote : null,
        };
      });
  }

  /** GET /lessons/:id/group */
  async groupView(actor: Actor, lessonId: string) {
    const loaded = await this.load(actor, lessonId);
    if (!loaded) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const { lesson, standing, ctx } = loaded;
    const g = (lesson as unknown as GroupRow).group as NonNullable<GroupRow['group']>;
    // Staff who may put a substitute in see the subject's fixed substitute first (never put on a lesson by itself).
    const canManage = standing === 'manager' || (standing === 'supervisor' && ctx.responsible);
    let suggested: { id: string; name: string } | null = null;
    if (canManage && lesson.outcome === null) {
      const [r] = await this.d.prisma.$queryRaw<Array<{ id: string | null; name: string | null }>>`
        SELECT t.id::text AS id, t.name
          FROM chat.lesson l
          JOIN chat.lesson_group g ON g.id = l.group_id
          LEFT JOIN chat.lesson_group_slot s ON s.id = l.group_slot_id
          LEFT JOIN chat.lesson_group_subject sub ON sub.id = s.subject_id
          JOIN chat.teacher t ON t.id = CASE WHEN s.subject_id IS NULL THEN g.substitute_teacher_id ELSE sub.substitute_teacher_id END
                              AND t.is_active AND t.left_at IS NULL AND t.id <> l.teacher_id
         WHERE l.id = ${lesson.id}::uuid`;
      if (r?.id) suggested = { id: r.id, name: r.name ?? '' };
    }
    return {
      canManage,
      suggestedSubstitute: suggested,
      lessonId: lesson.id,
      group: { id: g.id, name: g.name, kind: g.kind, subject: g.subject, studentCount: ctx.members.length },
      title: ctx.title,
      startsAt: lesson.startsAt.toISOString(),
      endsAt: lesson.endsAt.toISOString(),
      outcome: lesson.outcome,
      students: await this.attendanceView(lesson, standing, ctx),
    };
  }

  /** Group lessons in a window for `list`: the same rows, DTOs and acts a private lesson gets, for this viewer only. */
  async list(
    actor: Actor,
    q: { from: Date; to: Date; teacherId?: string; learnerId?: string },
    mode: { all: boolean; teacherIds?: string[]; supervisedLearners?: string[] },
    now: Date,
    escalationMs: number,
  ) {
    const org = actor.organizationId as string;
    const family = actor.kind === ActorKind.CONTACT ? actor.familyId ?? null : null;
    const teacher = actor.kind === ActorKind.TEACHER ? actor.actorId : null;
    const teachers = mode.teacherIds ?? null;
    const supervised = mode.supervisedLearners ?? [];
    const ids = await this.d.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT l.id::text AS id
        FROM chat.lesson l
        JOIN chat.lesson_group g ON g.id = l.group_id
       WHERE l.organization_id = ${org}::uuid AND l.group_id IS NOT NULL
         AND l.starts_at >= ${q.from} AND l.starts_at < ${q.to}
         AND (l.outcome IS NULL OR l.outcome <> 'rescheduled')
         AND (${q.teacherId ?? null}::uuid IS NULL OR l.teacher_id = ${q.teacherId ?? null}::uuid)
         AND (${q.learnerId ?? null}::uuid IS NULL OR EXISTS (
               SELECT 1 FROM chat.lesson_group_members_at(l.group_id, l.starts_at) x WHERE x.learner_id = ${q.learnerId ?? null}::uuid))
         AND (${mode.all}::boolean
              OR (${teacher}::uuid IS NOT NULL AND l.teacher_id = ${teacher}::uuid)
              OR (${family}::uuid IS NOT NULL AND EXISTS (
                    SELECT 1 FROM chat.lesson_group_members_at(l.group_id, l.starts_at) x
                      JOIN chat.learner n ON n.id = x.learner_id WHERE n.family_id = ${family}::uuid))
              OR (${teachers}::uuid[] IS NOT NULL AND l.teacher_id = ANY (${teachers}::uuid[]))
              OR (${actor.kind === ActorKind.STAFF}::boolean AND chat.lesson_group_supervisor_ids(g.id) && ARRAY(SELECT chat.staff_principals(${actor.actorId}::uuid, ${now}::timestamptz)))
              OR (${actor.kind === ActorKind.STAFF}::boolean AND EXISTS (
                    SELECT 1 FROM chat.lesson_group_members_at(l.group_id, l.starts_at) x WHERE x.learner_id = ANY (${supervised}::uuid[]))))
       ORDER BY l.starts_at
       LIMIT 1000`;
    const out = [];
    for (const { id } of ids) {
      const loaded = await this.load(actor, id).catch(() => null);
      if (!loaded) continue;
      out.push({
        ...this.dto(loaded.lesson, loaded.standing, loaded.ctx, now, escalationMs),
        acts: this.acts(actor, loaded.standing, loaded.lesson, loaded.ctx, now),
        ...(loaded.standing === 'family' ? { attendance: await this.attendanceView(loaded.lesson, loaded.standing, loaded.ctx) } : {}),
      });
    }
    return out;
  }

  // ------------------------------------------------------------------
  // ONE report, attendance
  // ------------------------------------------------------------------

  /** POST /lessons/:id/group-report {covered, homework, absentLearnerIds[], notes[{learnerId, note}]} -- the teacher's. */
  async report(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.d.conversations.requireActor(actorId);
    const loaded = await this.load(actor, lessonId);
    if (!loaded) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const { lesson, standing, ctx } = loaded;
    const denied = this.d.authz.canRecordLessonAct(actor, standing, 'report');
    if (!denied.allowed) throw new CommError(denied.code, denied.reason);
    if (lesson.outcome !== null) throw stateError('this lesson is already closed');
    const now = new Date();
    if (now < lesson.startsAt) throw stateError('the lesson has not started yet');
    const fields = reportFields(body);
    const memberIds = new Set(ctx.members.map((m) => m.learnerId));
    const absent = this.idList(body.absentLearnerIds, 'absentLearnerIds', memberIds);
    const notes = new Map<string, string>();
    if (body.notes !== undefined && body.notes !== null) {
      if (!Array.isArray(body.notes)) throw invalid('notes: a list of { learnerId, note }');
      for (const n of body.notes as unknown[]) {
        const o = (n ?? {}) as Record<string, unknown>;
        if (typeof o.learnerId !== 'string' || !memberIds.has(o.learnerId)) throw invalid('notes: each note is for a student of the group');
        const text = textField(o, 'note', MAX_NOTE, false);
        if (text !== null) notes.set(o.learnerId, text);
      }
    }
    const lang: CardLanguage = 'ar';
    await this.d.lessons.write(() =>
      this.d.prisma.$transaction(async (tx) => {
        const updated = await this.d.writer.update(tx, changeOfOutcome(LessonOutcome.HELD), lesson.id, {
          outcome: LessonOutcome.HELD,
          outcomeNote: null,
          outcomeByKind: actor.kind,
          outcomeBy: actor.actorId,
          outcomeAt: now,
        });
        await tx.lessonReport.create({
          data: {
            lessonId: lesson.id, organizationId: lesson.organizationId, teacherId: lesson.teacherId,
            ...fields, lessonTotal: null, enteredByKind: 'teacher', enteredBy: actor.actorId,
          },
        });
        // One line per student: present unless unticked; an absent student's lesson is counted (no make-up).
        await tx.lessonAttendance.createMany({
          data: ctx.members.map((m) => ({
            lessonId: lesson.id,
            learnerId: m.learnerId,
            organizationId: lesson.organizationId,
            present: !absent.has(m.learnerId),
            counted: true,
            privateNote: notes.get(m.learnerId) ?? null,
            notedBy: notes.has(m.learnerId) ? actor.actorId : null,
            recordedBy: actor.actorId,
          })),
        });
        // The card is the report only: no prices, no absences, no private notes.
        const payload = this.d.lessons.reportPayload(lesson, fields, undefined, null);
        const messageId = await this.d.chat().postReport(tx, this.ref(lesson), actor, payload, lang);
        if (messageId) await tx.lessonReport.update({ where: { lessonId: lesson.id }, data: { messageId } });
        await this.d.lessons.emitClosed(tx, updated, false);
        await this.d.audit.audit(tx, {
          actorId: actor.actorId,
          action: 'lesson.group_report',
          entity: 'lesson',
          entityId: lesson.id,
          after: { students: ctx.members.length, absent: absent.size },
          reason: 'group lesson report',
        });
      }),
    );
    return this.d.lessons.get(actor.actorId, lesson.id);
  }

  private idList(v: unknown, key: string, allowed: ReadonlySet<string>): Set<string> {
    if (v === undefined || v === null) return new Set();
    if (!Array.isArray(v) || v.some((x) => typeof x !== 'string' || !allowed.has(x))) throw invalid(`${key}: students of the group`);
    return new Set(v as string[]);
  }

  private ref(lesson: Lesson): GroupLessonRef {
    return { id: lesson.id, groupId: lesson.groupId as string, organizationId: lesson.organizationId, teacherId: lesson.teacherId };
  }

  // ------------------------------------------------------------------
  // Postponing, teacher absence, substitute
  // ------------------------------------------------------------------

  /** What stands in the way of a group lesson at `startsAt`: the teacher, a day off, or any student's other lesson. */
  async obstacles(db: Pick<Tx, '$queryRaw'>, lesson: Lesson, startsAt: Date): Promise<{ teacherBusy: boolean; dayOff: boolean; studentClashes: number }> {
    const minutes = Math.round((lesson.endsAt.getTime() - lesson.startsAt.getTime()) / 60_000);
    const [r] = await db.$queryRaw<Array<{ busy: boolean; off: boolean; clashes: number }>>`
      WITH w AS (SELECT ${startsAt}::timestamptz AS s, ${startsAt}::timestamptz + make_interval(mins => ${minutes}::int) AS e,
                        coalesce((SELECT timezone FROM chat.lesson_group_slot WHERE id = ${lesson.groupSlotId}::uuid), 'Africa/Cairo') AS z)
      SELECT EXISTS (SELECT 1 FROM chat.lesson x, w
                      WHERE x.teacher_id = ${lesson.teacherId}::uuid AND x.id <> ${lesson.id}::uuid
                        AND (x.outcome IS NULL OR x.outcome IN ('held', 'student_no_show', 'teacher_no_show'))
                        AND tstzrange(x.starts_at, x.ends_at) && tstzrange(w.s, w.e)) AS busy,
             EXISTS (SELECT 1 FROM chat.teacher_day_off o, w WHERE o.teacher_id = ${lesson.teacherId}::uuid AND o.day = (w.s AT TIME ZONE w.z)::date) AS off,
             (SELECT count(*) FROM chat.lesson_group_clashes(${lesson.groupId}::uuid, (SELECT s FROM w), (SELECT e FROM w)))::int AS clashes`;
    return { teacherBusy: r.busy, dayOff: r.off, studentClashes: Number(r.clashes) };
  }

  /** The first time, from next week on, at the same weekday and hour, where the teacher and every student are free. */
  async nextFreeTime(db: Tx, lesson: Lesson): Promise<Date | null> {
    const [slot] = await db.$queryRaw<Array<{ z: string }>>`
      SELECT coalesce((SELECT timezone FROM chat.lesson_group_slot WHERE id = ${lesson.groupSlotId}::uuid), 'Africa/Cairo') AS z`;
    const cand = await db.$queryRaw<Array<{ s: Date }>>`
      SELECT ((${lesson.startsAt}::timestamptz AT TIME ZONE ${slot.z}) + make_interval(days => 7 * k)) AT TIME ZONE ${slot.z} AS s
        FROM generate_series(1, ${POSTPONE_WEEKS}::int) k ORDER BY k`;
    for (const c of cand) {
      if (c.s.getTime() <= Date.now()) continue;
      const o = await this.obstacles(db, lesson, c.s);
      if (!o.teacherBusy && !o.dayOff && o.studentClashes === 0) return c.s;
    }
    return null;
  }

  private async chosenTime(tx: Tx, lesson: Lesson, given: Date | null): Promise<Date> {
    if (given) {
      if (given.getTime() <= Date.now()) throw stateError('a postponed lesson is scheduled in the future');
      const o = await this.obstacles(tx, lesson, given);
      if (o.teacherBusy) throw new CommError(CommErrorCode.LESSON_TEACHER_BUSY, 'the teacher already has a lesson at that time', 409);
      if (o.dayOff) throw stateError('the teacher is off on that day');
      if (o.studentClashes > 0) throw stateError('a student of the group has another lesson at that time');
      return given;
    }
    const next = await this.nextFreeTime(tx, lesson);
    if (!next) throw stateError(`no free time in the next ${POSTPONE_WEEKS} weeks for the teacher and every student; choose a time by hand`);
    return next;
  }

  private async replacement(tx: Tx, lesson: Lesson, actor: Actor, startsAt: Date) {
    return this.d.writer.create(tx, 'moved', {
      organizationId: lesson.organizationId,
      learnerId: null,
      teacherId: lesson.teacherId,
      kind: 'regular',
      startsAt,
      endsAt: new Date(startsAt.getTime() + (lesson.endsAt.getTime() - lesson.startsAt.getTime())),
      createdBy: actor.actorId,
      createdByKind: 'staff',
      groupId: lesson.groupId,
      groupSlotId: lesson.groupSlotId,
      movedFrom: lesson.id,
    });
  }

  private async movedCard(tx: Tx, lesson: Lesson, created: Lesson, actor: Actor, title: string, teacherName: string) {
    await this.d.chat().postCard(
      tx, this.ref(created), actor, CardKind.LESSON_MOVED,
      {
        lessonId: created.id, learnerName: title, teacherName,
        startsAt: created.startsAt.toISOString(), endsAt: created.endsAt.toISOString(),
        durationMinutes: Math.round((created.endsAt.getTime() - created.startsAt.getTime()) / 60_000),
        previousStartsAt: lesson.startsAt.toISOString(), movedBy: 'staff',
      },
      'ar', `lesson:${created.id}:${String(created.revision)}:moved`,
    );
  }

  /** POST /lessons/:id/postpone {startsAt?, reason?}: the whole group's lesson moves; nobody loses a lesson. */
  async postpone(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.d.conversations.requireActor(actorId);
    const loaded = await this.load(actor, lessonId);
    if (!loaded) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const { lesson, standing, ctx } = loaded;
    if (!(standing === 'manager' || (standing === 'supervisor' && ctx.responsible))) {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'only the group\'s supervisor or the managers postpone a group lesson');
    }
    if (lesson.outcome !== null) throw stateError('this lesson is already closed');
    if (new Date() >= lesson.startsAt) throw stateError('the lesson has started: record the teacher\'s absence instead');
    const reason = textField(body, 'reason', 1000, false);
    const given = body.startsAt === undefined || body.startsAt === null ? null : new Date(String(body.startsAt));
    if (given && Number.isNaN(given.getTime())) throw invalid('startsAt: a date and time');
    await this.d.lessons.write(() =>
      this.d.prisma.$transaction(async (tx) => {
        const startsAt = await this.chosenTime(tx, lesson, given);
        await this.d.writer.update(tx, 'moved', lesson.id, {
          outcome: LessonOutcome.RESCHEDULED, outcomeNote: reason, outcomeByKind: actor.kind, outcomeBy: actor.actorId, outcomeAt: new Date(),
        });
        const created = await this.replacement(tx, lesson, actor, startsAt);
        await cancelReminders(tx, lesson.id);
        await this.movedCard(tx, lesson, created, actor, ctx.title, lesson.teacher.name);
        await this.d.audit.audit(tx, {
          actorId: actor.actorId, action: 'lesson.group_postponed', entity: 'lesson', entityId: created.id,
          after: { from: lesson.startsAt.toISOString(), to: startsAt.toISOString() }, reason: reason ?? 'group lesson postponed',
        });
      }),
    );
    return this.d.lessons.get(actor.actorId, lessonId);
  }

  /**
   * The teacher cannot teach (apology, no-show, an approved leave): the lesson closes as the private flow closes it -- so every
   * existing teacher-absence rule still reads it -- and ONE new lesson, for the whole group, takes its place. A group lesson owes
   * no make-up to anyone, and no student loses a lesson. `cause` null on 'cancel' is a plain cancellation (no replacement).
   */
  async teacherAbsence(
    actorId: string,
    lessonId: string,
    how: { act: 'teacher_apology' | 'teacher_no_show' | 'cancel'; outcome: string; note: string | null; cause: string | null; excuseCategory?: string | null },
  ) {
    const actor = await this.d.conversations.requireActor(actorId);
    const loaded = await this.load(actor, lessonId);
    if (!loaded) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const { lesson, standing, ctx } = loaded;
    const d = this.d.authz.canRecordLessonAct(actor, standing, how.act);
    if (!d.allowed) throw new CommError(d.code, d.reason);
    if (lesson.outcome !== null) throw stateError('this lesson is already closed');
    const now = new Date();
    if (how.outcome === LessonOutcome.TEACHER_NO_SHOW && now < lesson.startsAt) throw stateError('the lesson has not started yet');
    if (how.outcome === LessonOutcome.TEACHER_APOLOGY && now >= lesson.startsAt) {
      throw stateError('the lesson has started: a missed lesson is recorded by the Teachers department');
    }
    const replace = how.outcome !== LessonOutcome.ADMIN_CANCELLED || how.cause !== null;
    await this.d.lessons.write(() =>
      this.d.prisma.$transaction(async (tx) => {
        const startsAt = replace ? await this.chosenTime(tx, lesson, null) : null;
        const updated = await this.d.writer.update(tx, changeOfOutcome(how.outcome), lesson.id, {
          outcome: how.outcome,
          outcomeNote: how.note,
          outcomeByKind: actor.kind,
          outcomeBy: actor.actorId,
          outcomeAt: now,
          ...(how.excuseCategory ? { excuseCategory: how.excuseCategory } : {}),
          ...(how.cause ? { cancelCause: how.cause } : {}),
        });
        if (startsAt) {
          const created = await this.replacement(tx, lesson, actor, startsAt);
          await this.movedCard(tx, lesson, created, actor, ctx.title, lesson.teacher.name);
        } else {
          await this.d.chat().postCard(
            tx, this.ref(lesson), actor, CardKind.LESSON_CANCELLED,
            { lessonId: lesson.id, learnerName: ctx.title, teacherName: lesson.teacher.name, startsAt: lesson.startsAt.toISOString(), endsAt: lesson.endsAt.toISOString(), outcome: LessonOutcome.ADMIN_CANCELLED, reason: how.note },
            'ar',
          );
        }
        await cancelReminders(tx, lesson.id);
        await this.d.lessons.emitClosed(tx, updated, false);
        await this.d.audit.audit(tx, {
          actorId: actor.actorId, action: `lesson.${how.outcome}`, entity: 'lesson', entityId: lesson.id,
          after: { outcome: how.outcome, groupLesson: true, postponedTo: startsAt?.toISOString() ?? null },
          reason: how.note ?? 'group lesson',
        });
      }),
    );
    return this.d.lessons.get(actor.actorId, lessonId);
  }

  /** POST /lessons/:id/substitute {teacherId, reason}: the responsible supervisor or a manager gives ONE lesson to another teacher. */
  async substitute(actorId: string, lessonId: string, body: Record<string, unknown>) {
    const actor = await this.d.conversations.requireActor(actorId);
    const loaded = await this.load(actor, lessonId);
    if (!loaded) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'lesson not found');
    const { lesson, standing, ctx } = loaded;
    if (!(standing === 'manager' || (standing === 'supervisor' && ctx.responsible))) {
      throw new CommError(CommErrorCode.LESSON_DENIED, 'only the group\'s supervisor or the managers choose a substitute teacher');
    }
    if (lesson.outcome !== null) throw stateError('this lesson is already closed');
    const teacherId = typeof body.teacherId === 'string' && isUuid(body.teacherId) ? body.teacherId : null;
    if (!teacherId) throw invalid('teacherId: required');
    if (teacherId === lesson.teacherId) throw stateError('this is already the lesson\'s teacher');
    const reason = textField(body, 'reason', 1000, false);
    const sub = await this.d.prisma.teacher.findFirst({
      where: { id: teacherId, organizationId: lesson.organizationId, isActive: true, leftAt: null },
      select: { id: true, name: true },
    });
    if (!sub) throw new CommError(CommErrorCode.LESSON_NOT_FOUND, 'teacher not found');
    await this.d.lessons.write(() =>
      this.d.prisma.$transaction(async (tx) => {
        const o = await this.obstacles(tx, { ...lesson, teacherId } as Lesson, lesson.startsAt);
        if (o.dayOff) throw stateError('the substitute teacher is off on that day');
        // Written first, in THIS transaction: chat.guard_lesson accepts a group lesson's new teacher only with this row.
        await tx.lessonSubstitute.create({
          data: { organizationId: lesson.organizationId, lessonId: lesson.id, originalTeacherId: lesson.teacherId, substituteTeacherId: teacherId, reason, setBy: actor.actorId },
        });
        await this.d.writer.update(tx, 'outcome', lesson.id, { teacherId });
        await this.d.audit.audit(tx, {
          actorId: actor.actorId, action: 'lesson.group_substitute', entity: 'lesson', entityId: lesson.id,
          before: { teacherId: lesson.teacherId }, after: { teacherId }, reason: reason ?? 'substitute teacher',
        });
      }),
    );
    return this.d.lessons.get(actor.actorId, lessonId);
  }
}
