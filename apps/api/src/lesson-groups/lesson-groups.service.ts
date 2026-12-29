import { Inject, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { LessonWriter } from '../lessons/lesson-writer';
import { PrismaService } from '../platform/prisma.service';
import { AUDIT_SERVICE, IDENTITY_SERVICE } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import type { IdentityService } from '../platform/identity.service';
import type { Actor } from '../platform/types';
import { ActorKind, LessonOutcome, StaffRole } from '../communication/contracts/vocab';
import { CommEvent } from '../communication/contracts/events';
import { OutboxService } from '../communication/outbox/outbox.service';
import { PaymentsService } from '../billing/payments.service';
import { LessonGroupChatService } from '../lessons/group-chat/lesson-group-chat.service';
import {
  GROUP_KINDS,
  MIN_GROUP_SIZE,
  MSG,
  TRIAL_MODES,
  conflict,
  denied,
  describeMove,
  firstOfNextMonth,
  groupAlerts,
  invalid,
  isDay,
  joinPreview,
  moveByValue,
  needsPayment,
  notFound,
  parseSlots,
  resolveMemberPrice,
  valuePerLesson,
  weeklyOverlap,
  type GroupKind,
  type JoinPreview,
  type LedgerLine,
  type SlotTime,
} from './lesson-group-rules';

type Tx = Prisma.TransactionClient;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const uuid = (v: unknown, name: string): string => {
  if (typeof v !== 'string' || !UUID.test(v)) throw invalid(`${name}: معرّف غير صحيح`);
  return v.toLowerCase();
};
const WINDOW_DAYS = 56;
/** Lessons that no longer count toward a course (they were moved, voided or cancelled and replaced). */
const REPLACED = `('rescheduled', 'suspended', 'voided', 'teacher_apology', 'admin_cancelled')`;

interface Who {
  actor: Actor;
  orgId: string;
  superAdmin: boolean;
  manager: boolean;
}

interface GroupRow {
  id: string;
  organization_id: string;
  kind: GroupKind;
  name: string;
  subject: string;
  teacher_id: string;
  supervisor_id: string;
  max_students: number | null;
  price_minor: string;
  currency: string;
  starts_on: string | null;
  ends_on: string | null;
  lessons_total: number | null;
  trial_mode: string;
  supervisor_responsibility: string | null;
  substitute_teacher_id: string | null;
  closed_at: Date | null;
}

interface MemberRow {
  id: string;
  learner_id: string;
  name: string;
  family_id: string;
  price_minor: string;
  price_kind: string;
  joined_on: string;
  renewal_on: string | null;
  lessons_left: number;
}

export interface MoveEnd {
  type: 'private' | 'group';
  groupId?: string;
}

/**
 * PD-94: lesson groups (monthly groups and courses): create, members, weekly times, prices, payments, moves.
 *
 * WHO: the super admin, and any member of the Operations or Sales department, manage groups. The responsible supervisor may read
 * their own group. Teachers and parents never reach these routes. NOTHING here reads or writes chat.lesson_group_pay (the teacher's
 * rate belongs to the teacher-file finance gate), so Operations and Sales can never see group pay through this module.
 */
@Injectable()
export class LessonGroupsService {
  private readonly log = new Logger(LessonGroupsService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(IDENTITY_SERVICE) private readonly identity: IdentityService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly payments: PaymentsService,
    private readonly groupChat: LessonGroupChatService,
  ) {}

  // ------------------------------------------------------------------
  // Who
  // ------------------------------------------------------------------

  /**
   * The group's chat follows the group (members, teacher, supervisor, closing). Run after the change committed. A chat that
   * cannot be reconciled now is reconciled by the next change; it never undoes the group change itself.
   */
  private async syncChat(groupId: string, actor?: Actor | null): Promise<void> {
    try {
      await this.groupChat.sync(groupId, { by: actor ?? null });
    } catch (e) {
      this.log.warn(`group chat sync failed for ${groupId}: ${(e as Error).message}`);
    }
  }

  private async who(actorId: string): Promise<Who> {
    const actor = await this.identity.resolveActor(actorId);
    if (!actor || !actor.isActive || actor.kind !== ActorKind.STAFF || !actor.organizationId) throw denied(MSG.notAllowed);
    const superAdmin = actor.staffRole === StaffRole.SUPER_ADMIN;
    let manager = superAdmin;
    if (!manager) {
      const [r] = await this.prisma.$queryRaw<Array<{ ops: string | null; sales: string | null }>>`
        SELECT chat.operations_department_role(${actor.actorId}::uuid) AS ops, chat.sales_department_role(${actor.actorId}::uuid) AS sales`;
      manager = r?.ops != null || r?.sales != null;
    }
    return { actor, orgId: actor.organizationId, superAdmin, manager };
  }

  private async requireManager(actorId: string): Promise<Who> {
    const w = await this.who(actorId);
    if (!w.manager) throw denied(MSG.notAllowed);
    return w;
  }

  private async loadGroup(orgId: string, id: string, db: Pick<Tx, '$queryRaw'> = this.prisma): Promise<GroupRow> {
    if (!UUID.test(id)) throw notFound(MSG.groupNotFound);
    const [g] = await db.$queryRaw<GroupRow[]>`
      SELECT id::text, organization_id::text, kind, name, subject, teacher_id::text, supervisor_id::text, max_students,
             price_minor::text, currency, to_char(starts_on, 'YYYY-MM-DD') AS starts_on, to_char(ends_on, 'YYYY-MM-DD') AS ends_on,
             lessons_total, trial_mode, supervisor_responsibility, substitute_teacher_id::text, closed_at
        FROM chat.lesson_group WHERE id = ${id.toLowerCase()}::uuid AND organization_id = ${orgId}::uuid`;
    if (!g) throw notFound(MSG.groupNotFound);
    return g;
  }

  /** Managers, and the group's own responsible supervisor (read only). */
  private async readableGroup(actorId: string, id: string): Promise<{ who: Who; group: GroupRow }> {
    const who = await this.who(actorId);
    const group = await this.loadGroup(who.orgId, id);
    if (!who.manager) {
      // Every supervisor of the group (the first and the extras) may read it; the responsibility note is a note, not a permission.
      const [r] = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
        SELECT (${who.actor.actorId}::uuid = ANY (chat.lesson_group_supervisor_ids(${group.id}::uuid))) AS ok`;
      if (r?.ok !== true) throw denied(MSG.notYourGroup);
    }
    return { who, group };
  }

  private today(): Promise<string> {
    return this.prisma
      .$queryRaw<Array<{ d: string }>>`SELECT to_char((now() AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') AS d`
      .then((r) => r[0]?.d as string);
  }

  // ------------------------------------------------------------------
  // Groups
  // ------------------------------------------------------------------

  async create(actorId: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const kind = body.kind;
    if (!(GROUP_KINDS as readonly unknown[]).includes(kind)) throw invalid(MSG.kindInvalid);
    const name = text(body.name, 120, MSG.nameRequired);
    const subject = text(body.subject, 120, MSG.subjectRequired);
    const teacherId = uuid(body.teacherId, 'teacherId');
    // Several supervisors: `supervisors: [{staffId, responsibility}]`, the first one is the group's own supervisor. The old
    // `supervisorId` still works alone.
    const sups = body.supervisors === undefined ? null : parseSupervisors(body.supervisors);
    const supervisorId = sups ? (sups[0] as SupervisorInput).staffId : uuid(body.supervisorId, 'supervisorId');
    const extraSubjects = body.subjects === undefined ? [] : parseSubjects(body.subjects);
    const substituteId = body.substituteTeacherId == null ? null : uuid(body.substituteTeacherId, 'substituteTeacherId');
    if (substituteId === teacherId) throw invalid(MSG.substituteIsTeacher);
    const price = money(body.priceMinor);
    const max = maxField(body.maxStudents);
    const currency = body.currency === undefined ? 'EGP' : typeof body.currency === 'string' && /^[A-Z]{3}$/.test(body.currency) ? body.currency : (() => { throw invalid('العملة غير صحيحة'); })();
    const trialMode = body.trialMode === undefined ? 'none' : body.trialMode;
    if (!(TRIAL_MODES as readonly unknown[]).includes(trialMode)) throw invalid('الحصة التجريبية: none أو private أو group.');
    let startsOn: string | null = null;
    let endsOn: string | null = null;
    let lessonsTotal: number | null = null;
    if (kind === 'course') {
      if (!isDay(body.startsOn) || !isDay(body.endsOn) || body.endsOn < body.startsOn) throw invalid(MSG.courseNeedsDates);
      if (!Number.isInteger(body.lessonsTotal) || (body.lessonsTotal as number) < 1) throw invalid(MSG.courseNeedsDates);
      startsOn = body.startsOn;
      endsOn = body.endsOn;
      lessonsTotal = body.lessonsTotal as number;
    } else if (body.endsOn || body.lessonsTotal) {
      throw invalid(MSG.monthlyNoDates);
    }
    const slots = body.slots === undefined ? [] : parseSlots(body.slots);

    const id = await this.prisma.$transaction(async (tx) => {
      const teacher = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM chat.teacher WHERE id = ${teacherId}::uuid AND organization_id = ${w.orgId}::uuid AND is_active AND left_at IS NULL`;
      if (!teacher[0]) throw invalid(MSG.teacherNotFound);
      const sup = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM chat.staff WHERE id = ${supervisorId}::uuid AND organization_id = ${w.orgId}::uuid AND is_active AND left_at IS NULL`;
      if (!sup[0]) throw invalid(MSG.supervisorNotFound);
      const [row] = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO chat.lesson_group (organization_id, kind, name, subject, teacher_id, supervisor_id, max_students, price_minor, currency,
                                       starts_on, ends_on, lessons_total, trial_mode, created_by)
        VALUES (${w.orgId}::uuid, ${kind as string}, ${name}, ${subject}, ${teacherId}::uuid, ${supervisorId}::uuid, ${max}::int,
                ${price}::bigint, ${currency}, ${startsOn}::date, ${endsOn}::date, ${lessonsTotal}::int, ${trialMode as string},
                ${w.actor.actorId}::uuid)
        RETURNING id::text`;
      const gid = (row as { id: string }).id;
      if (substituteId) {
        await this.activeTeacher(tx, w.orgId, substituteId);
        await tx.$executeRaw`UPDATE chat.lesson_group SET substitute_teacher_id = ${substituteId}::uuid WHERE id = ${gid}::uuid`;
      }
      if (sups?.[0]?.responsibility) await tx.$executeRaw`UPDATE chat.lesson_group SET supervisor_responsibility = ${sups[0].responsibility} WHERE id = ${gid}::uuid`;
      if (sups && sups.length > 1) await this.setExtraSupervisors(tx, w, gid, sups.slice(1));
      if (slots.length > 0) await this.replaceSlots(tx, w, gid, teacherId, slots, await this.dayOf(tx));
      for (const sj of extraSubjects) await this.addSubjectIn(tx, w, gid, sj);
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.created', entity: 'lesson_group', entityId: gid, after: { kind, name, subject, teacherId, supervisorId, priceMinor: price, maxStudents: max }, reason: 'lesson group created' });
      return gid;
    });
    await this.syncChat(id, w.actor);
    // The weekly times become lessons now, not at the next sweep: the block must be on the schedule when the group is created.
    if (slots.length > 0 || extraSubjects.some((x) => x.slots.length > 0)) await this.materializeBestEffort();
    return this.detailFor(w, await this.loadGroup(w.orgId, id));
  }

  async list(actorId: string, query: { status?: string; teacherId?: string }) {
    const w = await this.who(actorId);
    const status = query.status ?? 'open';
    if (!['open', 'closed', 'all'].includes(status)) throw invalid('الحالة: open أو closed أو all.');
    const teacherId = query.teacherId ? uuid(query.teacherId, 'teacherId') : null;
    const mine = w.manager ? null : w.actor.actorId;
    if (!w.manager && !mine) throw denied(MSG.notAllowed);
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; name: string; kind: string; subject: string; teacher_id: string; teacher_name: string; supervisor_id: string; supervisor_name: string; max_students: number | null; price_minor: string; currency: string; closed: boolean; students: number }>
    >`
      SELECT g.id::text, g.name, g.kind, g.subject, g.teacher_id::text, t.name AS teacher_name, g.supervisor_id::text, s.name AS supervisor_name,
             g.max_students, g.price_minor::text, g.currency, (g.closed_at IS NOT NULL) AS closed,
             (SELECT count(*) FROM chat.lesson_group_member m WHERE m.group_id = g.id AND m.left_on IS NULL)::int AS students
        FROM chat.lesson_group g
        JOIN chat.teacher t ON t.id = g.teacher_id
        JOIN chat.staff s ON s.id = g.supervisor_id
       WHERE g.organization_id = ${w.orgId}::uuid
         AND (${status} = 'all' OR (${status} = 'open' AND g.closed_at IS NULL) OR (${status} = 'closed' AND g.closed_at IS NOT NULL))
         AND (${teacherId}::uuid IS NULL OR g.teacher_id = ${teacherId}::uuid
              OR EXISTS (SELECT 1 FROM chat.lesson_group_subject x WHERE x.group_id = g.id AND x.removed_at IS NULL AND x.teacher_id = ${teacherId}::uuid))
         AND (${mine}::uuid IS NULL OR ${mine}::uuid = ANY (chat.lesson_group_supervisor_ids(g.id)))
       ORDER BY g.created_at DESC LIMIT 500`;
    return {
      groups: rows.map((r) => ({
        id: r.id, name: r.name, kind: r.kind, subject: r.subject,
        teacher: { id: r.teacher_id, name: r.teacher_name }, supervisor: { id: r.supervisor_id, name: r.supervisor_name },
        studentCount: r.students, maxStudents: r.max_students, priceMinor: Number(r.price_minor), currency: r.currency, closed: r.closed,
        alerts: groupAlerts(r.students, r.closed),
      })),
    };
  }

  async get(actorId: string, id: string) {
    const { who, group } = await this.readableGroup(actorId, id);
    return this.detailFor(who, group);
  }

  private async detailFor(who: Who, g: GroupRow) {
    const [teacher] = await this.prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM chat.teacher WHERE id = ${g.teacher_id}::uuid`;
    const [sup] = await this.prisma.$queryRaw<Array<{ name: string }>>`SELECT name FROM chat.staff WHERE id = ${g.supervisor_id}::uuid`;
    const members = await this.members(g.id);
    const slots = await this.slotsOf(g.id);
    const { subjects, supervisors } = await this.courseParts(g, teacher?.name ?? '', sup?.name ?? '');
    return {
      id: g.id, kind: g.kind, name: g.name, subject: g.subject,
      teacher: { id: g.teacher_id, name: teacher?.name ?? '' }, supervisor: { id: g.supervisor_id, name: sup?.name ?? '' },
      maxStudents: g.max_students, priceMinor: Number(g.price_minor), currency: g.currency,
      startsOn: g.starts_on, endsOn: g.ends_on, lessonsTotal: g.lessons_total, trialMode: g.trial_mode,
      closed: g.closed_at !== null, studentCount: members.length, canManage: who.manager,
      slots,
      subjects, supervisors,
      members: members.map((m) => ({
        memberId: m.id, learnerId: m.learner_id, name: m.name, priceMinor: Number(m.price_minor), priceKind: m.price_kind,
        joinedOn: m.joined_on, renewalOn: m.renewal_on, lessonsLeft: m.lessons_left,
      })),
      alerts: groupAlerts(members.length, g.closed_at !== null),
    };
  }

  private async members(groupId: string, db: Pick<Tx, '$queryRaw'> = this.prisma): Promise<MemberRow[]> {
    return db.$queryRaw<MemberRow[]>`
      SELECT m.id::text, m.learner_id::text, l.name, l.family_id::text, m.price_minor::text, m.price_kind,
             to_char(m.joined_on, 'YYYY-MM-DD') AS joined_on, to_char(m.renewal_on, 'YYYY-MM-DD') AS renewal_on,
             chat.lesson_group_lessons_left(m.id) AS lessons_left
        FROM chat.lesson_group_member m JOIN chat.learner l ON l.id = m.learner_id
       WHERE m.group_id = ${groupId}::uuid AND m.left_on IS NULL ORDER BY l.name, m.id`;
  }

  /** The weekly times of the group's FIRST subject by default (what old clients read); `all` adds every extra subject's times. */
  private async slotsOf(groupId: string, db: Pick<Tx, '$queryRaw'> = this.prisma, all = false) {
    const rows = await db.$queryRaw<Array<{ id: string; weekday: number; start_minute: number; duration_minutes: number; timezone: string; valid_from: string; subject_id: string | null }>>`
      SELECT id::text, weekday::int, start_minute, duration_minutes, timezone, to_char(valid_from, 'YYYY-MM-DD') AS valid_from, subject_id::text
        FROM chat.lesson_group_slot WHERE group_id = ${groupId}::uuid AND valid_to IS NULL AND (${all}::boolean OR subject_id IS NULL)
       ORDER BY weekday, start_minute`;
    return rows.map((r) => ({ id: r.id, weekday: r.weekday, startMinute: r.start_minute, durationMinutes: r.duration_minutes, timezone: r.timezone, validFrom: r.valid_from, subjectId: r.subject_id }));
  }

  /** The subjects (the first one is the group's own) and the supervisors (the first one is the group's own) with their notes. */
  private async courseParts(g: GroupRow, teacherName: string, supName: string, db: Pick<Tx, '$queryRaw'> = this.prisma) {
    const extra = await db.$queryRaw<Array<{ id: string; subject: string; teacher_id: string; teacher_name: string; sub_id: string | null; sub_name: string | null }>>`
      SELECT x.id::text, x.subject, x.teacher_id::text, t.name AS teacher_name, x.substitute_teacher_id::text AS sub_id, st.name AS sub_name
        FROM chat.lesson_group_subject x JOIN chat.teacher t ON t.id = x.teacher_id
        LEFT JOIN chat.teacher st ON st.id = x.substitute_teacher_id
       WHERE x.group_id = ${g.id}::uuid AND x.removed_at IS NULL ORDER BY x.position, x.created_at`;
    const slots = await this.slotsOf(g.id, db, true);
    const times = (sid: string | null) => slots.filter((x) => x.subjectId === sid).map((x) => ({ id: x.id, weekday: x.weekday, startMinute: x.startMinute, durationMinutes: x.durationMinutes, timezone: x.timezone, validFrom: x.validFrom }));
    const [first] = g.substitute_teacher_id
      ? await db.$queryRaw<Array<{ name: string }>>`SELECT name FROM chat.teacher WHERE id = ${g.substitute_teacher_id}::uuid`
      : [];
    const subjects = [
      { id: null as string | null, subject: g.subject, teacher: { id: g.teacher_id, name: teacherName }, substitute: g.substitute_teacher_id ? { id: g.substitute_teacher_id, name: first?.name ?? '' } : null, primary: true, slots: times(null) },
      ...extra.map((e) => ({ id: e.id as string | null, subject: e.subject, teacher: { id: e.teacher_id, name: e.teacher_name }, substitute: e.sub_id ? { id: e.sub_id, name: e.sub_name ?? '' } : null, primary: false, slots: times(e.id) })),
    ];
    const more = await db.$queryRaw<Array<{ staff_id: string; name: string; responsibility: string | null }>>`
      SELECT x.staff_id::text, s.name, x.responsibility
        FROM chat.lesson_group_supervisor x JOIN chat.staff s ON s.id = x.staff_id
       WHERE x.group_id = ${g.id}::uuid AND x.removed_at IS NULL ORDER BY x.position, x.created_at`;
    const supervisors = [
      { staffId: g.supervisor_id, name: supName, responsibility: g.supervisor_responsibility, primary: true },
      ...more.map((m) => ({ staffId: m.staff_id, name: m.name, responsibility: m.responsibility, primary: false })),
    ];
    return { subjects, supervisors };
  }

  private async dayOf(db: Pick<Tx, '$queryRaw'>): Promise<string> {
    const [r] = await db.$queryRaw<Array<{ d: string }>>`SELECT to_char((now() AT TIME ZONE 'Africa/Cairo')::date, 'YYYY-MM-DD') AS d`;
    return (r as { d: string }).d;
  }

  async update(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const sets: Array<[string, unknown]> = [];
    if ('name' in body) sets.push(['name', text(body.name, 120, MSG.nameRequired)]);
    if ('maxStudents' in body) sets.push(['max_students', maxField(body.maxStudents)]);
    if ('priceMinor' in body) sets.push(['price_minor', money(body.priceMinor)]);
    if ('trialMode' in body) {
      if (!(TRIAL_MODES as readonly unknown[]).includes(body.trialMode)) throw invalid('الحصة التجريبية: none أو private أو group.');
      sets.push(['trial_mode', body.trialMode]);
    }
    let supervisorId: string | null = null;
    if ('supervisorId' in body) supervisorId = uuid(body.supervisorId, 'supervisorId');
    // `supervisors: [{staffId, responsibility}]` replaces the whole list; the first one is the group's own supervisor.
    const sups = 'supervisors' in body ? parseSupervisors(body.supervisors) : null;
    if (sups) supervisorId = (sups[0] as SupervisorInput).staffId;
    const newSubject = 'subject' in body ? text(body.subject, 120, MSG.subjectRequired) : null;
    const hasSub = 'substituteTeacherId' in body;
    const newSub = hasSub && body.substituteTeacherId != null ? uuid(body.substituteTeacherId, 'substituteTeacherId') : null;
    let newTeacherId: string | null = null;
    if ('teacherId' in body) {
      const t = uuid(body.teacherId, 'teacherId');
      if (t !== g.teacher_id) newTeacherId = t;
    }
    const closed = 'closed' in body ? body.closed === true : null;
    await this.prisma.$transaction(async (tx) => {
      // The group row is locked so a size change and an add race cannot both pass the maximum.
      await tx.$queryRaw`SELECT id FROM chat.lesson_group WHERE id = ${g.id}::uuid FOR UPDATE`;
      if (newTeacherId && g.substitute_teacher_id === newTeacherId && !(hasSub && newSub !== newTeacherId)) throw invalid(MSG.substituteIsTeacher);
      if (newTeacherId && g.substitute_teacher_id === newTeacherId) await tx.$executeRaw`UPDATE chat.lesson_group SET substitute_teacher_id = NULL WHERE id = ${g.id}::uuid`;
      if (newTeacherId) await this.changeTeacher(tx, w, g, newTeacherId);
      if (supervisorId) {
        const sup = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM chat.staff WHERE id = ${supervisorId}::uuid AND organization_id = ${w.orgId}::uuid AND is_active AND left_at IS NULL`;
        if (!sup[0]) throw invalid(MSG.supervisorNotFound);
        await tx.$executeRaw`UPDATE chat.lesson_group SET supervisor_id = ${supervisorId}::uuid, updated_at = now() WHERE id = ${g.id}::uuid`;
      }
      if (sups) {
        await tx.$executeRaw`UPDATE chat.lesson_group SET supervisor_responsibility = ${sups[0]?.responsibility ?? null}, updated_at = now() WHERE id = ${g.id}::uuid`;
        await this.setExtraSupervisors(tx, w, g.id, sups.slice(1));
      }
      if (newSubject !== null) await tx.$executeRaw`UPDATE chat.lesson_group SET subject = ${newSubject}, updated_at = now() WHERE id = ${g.id}::uuid`;
      if (hasSub) {
        if (newSub === (newTeacherId ?? g.teacher_id)) throw invalid(MSG.substituteIsTeacher);
        if (newSub) await this.activeTeacher(tx, w.orgId, newSub);
        await tx.$executeRaw`UPDATE chat.lesson_group SET substitute_teacher_id = ${newSub}::uuid, updated_at = now() WHERE id = ${g.id}::uuid`;
      }
      for (const [col, val] of sets) {
        if (col === 'name') await tx.$executeRaw`UPDATE chat.lesson_group SET name = ${val as string}, updated_at = now() WHERE id = ${g.id}::uuid`;
        else if (col === 'max_students') {
          const live = (await this.members(g.id, tx)).length;
          if (val !== null && (val as number) < live) throw conflict('الحد الأقصى أقل من عدد الطلاب الحاليين.');
          await tx.$executeRaw`UPDATE chat.lesson_group SET max_students = ${val as number | null}::int, updated_at = now() WHERE id = ${g.id}::uuid`;
        } else if (col === 'price_minor') await tx.$executeRaw`UPDATE chat.lesson_group SET price_minor = ${val as number}::bigint, updated_at = now() WHERE id = ${g.id}::uuid`;
        else await tx.$executeRaw`UPDATE chat.lesson_group SET trial_mode = ${val as string}, updated_at = now() WHERE id = ${g.id}::uuid`;
      }
      if (closed === true) await tx.$executeRaw`UPDATE chat.lesson_group SET closed_at = coalesce(closed_at, now()), updated_at = now() WHERE id = ${g.id}::uuid`;
      if (closed === false) await tx.$executeRaw`UPDATE chat.lesson_group SET closed_at = NULL, updated_at = now() WHERE id = ${g.id}::uuid`;
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.updated', entity: 'lesson_group', entityId: g.id, after: JSON.parse(JSON.stringify(body)), reason: 'lesson group changed' });
    });
    await this.syncChat(g.id, w.actor);
    // A price change never rewrites what a student already bought; it applies to new payments only.
    return this.detailFor(w, await this.loadGroup(w.orgId, g.id));
  }

  /**
   * Hand the whole group to another teacher. Coming open lessons move to the new teacher (announced through
   * LessonWriter); lessons already held or cancelled stay with the teacher who taught them, so past pay is untouched.
   * The group's own hourly rate stays with the group; the new teacher's slip uses it from the next held lesson.
   */
  private async changeTeacher(tx: Tx, w: Who, g: GroupRow, teacherId: string) {
    const t = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id::text FROM chat.teacher WHERE id = ${teacherId}::uuid AND organization_id = ${w.orgId}::uuid AND is_active AND left_at IS NULL`;
    if (!t[0]) throw invalid('المعلم غير موجود أو غير نشط.');
    const slots = await tx.$queryRaw<Array<{ weekday: number; start_minute: number; duration_minutes: number }>>`
      SELECT weekday::int, start_minute::int, duration_minutes::int FROM chat.lesson_group_slot WHERE group_id = ${g.id}::uuid AND valid_to IS NULL AND subject_id IS NULL`;
    const [z] = await tx.$queryRaw<Array<{ tz: string | null }>>`SELECT chat.teacher_zone(${teacherId}::uuid) AS tz`;
    const learners = (await this.members(g.id, tx)).map((m) => m.learner_id);
    await this.assertFree(tx, g.id, teacherId, learners,
      slots.map((s) => ({ weekday: s.weekday, startMinute: s.start_minute, durationMinutes: s.duration_minutes })), z?.tz ?? 'Africa/Cairo');
    await tx.$executeRaw`UPDATE chat.lesson_group SET teacher_id = ${teacherId}::uuid, updated_at = now() WHERE id = ${g.id}::uuid`;
    // Only the lessons of the group's FIRST subject follow: an extra subject keeps its own teacher.
    const own = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM chat.lesson_group_slot WHERE group_id = ${g.id}::uuid AND subject_id IS NULL`;
    await new LessonWriter(this.prisma).updateMany(
      tx,
      'moved',
      { groupId: g.id, outcome: null, startsAt: { gt: new Date() }, groupSlotId: { in: own.map((o) => o.id) } },
      { teacherId },
    );
    await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.teacher_changed', entity: 'lesson_group', entityId: g.id, before: { teacherId: g.teacher_id }, after: { teacherId }, reason: 'lesson group handed to another teacher' });
  }

  // ------------------------------------------------------------------
  // Weekly times (clash checks cover the teacher AND every student)
  // ------------------------------------------------------------------

  async setSlots(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const slots = parseSlots(body.slots);
    const subjectId = body.subjectId === undefined || body.subjectId === null ? null : uuid(body.subjectId, 'subjectId');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat.lesson_group WHERE id = ${g.id}::uuid FOR UPDATE`;
      const teacher = subjectId ? await this.subjectOf(tx, g.id, subjectId) : { teacher_id: g.teacher_id };
      await this.replaceSlots(tx, w, g.id, teacher.teacher_id, slots, await this.dayOf(tx), subjectId);
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.slots_set', entity: 'lesson_group', entityId: g.id, after: { slots }, reason: 'group weekly times replaced' });
    });
    await this.materializeBestEffort();
    return { slots: (await this.slotsOf(g.id, this.prisma, true)).filter((x) => x.subjectId === subjectId), subjectId };
  }

  private async replaceSlots(tx: Tx, w: Who, groupId: string, teacherId: string, slots: SlotTime[], from: string, subjectId: string | null = null) {
    const [z] = await tx.$queryRaw<Array<{ tz: string | null }>>`SELECT chat.teacher_zone(${teacherId}::uuid) AS tz`;
    const tz = z?.tz ?? 'Africa/Cairo';
    const learners = (await this.members(groupId, tx)).map((m) => m.learner_id);
    await this.assertFree(tx, groupId, teacherId, learners, slots, tz);
    await this.assertNoClashInside(tx, groupId, subjectId, slots, tz);
    const ended = await tx.$queryRaw<Array<{ id: string }>>`
      UPDATE chat.lesson_group_slot SET valid_to = greatest(valid_from, ${from}::date) WHERE group_id = ${groupId}::uuid AND valid_to IS NULL AND subject_id IS NOT DISTINCT FROM ${subjectId}::uuid RETURNING id::text`;
    // Open future lessons of the times that ended are moved away (never deleted), exactly as private schedule changes do.
    if (ended.length > 0) {
      // PD-46: every write of chat.lesson goes through LessonWriter, which announces each moved lesson.
      await new LessonWriter(this.prisma).updateMany(
        tx,
        'moved',
        { groupId, outcome: null, startsAt: { gt: new Date() }, groupSlotId: { in: ended.map((e) => e.id) } },
        { outcome: LessonOutcome.RESCHEDULED, outcomeNote: 'group times changed', outcomeByKind: 'staff', outcomeBy: w.actor.actorId, outcomeAt: new Date() },
      );
    }
    for (const s of slots) {
      await tx.$executeRaw`
        INSERT INTO chat.lesson_group_slot (organization_id, group_id, weekday, start_minute, duration_minutes, timezone, valid_from, subject_id, created_by)
        VALUES (${w.orgId}::uuid, ${groupId}::uuid, ${s.weekday}::smallint, ${s.startMinute}::int, ${s.durationMinutes}::int, ${tz}, ${from}::date, ${subjectId}::uuid, ${w.actor.actorId}::uuid)`;
    }
  }

  /** The teacher and every student must be free at every weekly time (private weekly times, other groups, and real lessons ahead). */
  private async assertFree(tx: Tx, groupId: string, teacherId: string, learnerIds: string[], slots: SlotTime[], tz: string) {
    if (slots.length === 0) return;
    // 1. Weekly times: the teacher's private times and other groups' times; each student's private times and other groups' times.
    const weekly = await tx.$queryRaw<Array<{ who: string; weekday: number; start_minute: number; duration_minutes: number; timezone: string }>>`
      SELECT 'teacher' AS who, s.weekday::int, s.start_minute, s.duration_minutes, s.timezone
        FROM chat.learner_schedule_slot s WHERE s.teacher_id = ${teacherId}::uuid AND (s.valid_to IS NULL OR s.valid_to >= current_date)
      UNION ALL
      SELECT 'teacher', s.weekday::int, s.start_minute, s.duration_minutes, s.timezone
        FROM chat.lesson_group_slot s JOIN chat.lesson_group g ON g.id = s.group_id AND g.closed_at IS NULL
        LEFT JOIN chat.lesson_group_subject sb ON sb.id = s.subject_id
       WHERE coalesce(sb.teacher_id, g.teacher_id) = ${teacherId}::uuid AND g.id <> ${groupId}::uuid AND s.valid_to IS NULL
      UNION ALL
      SELECT 'student', s.weekday::int, s.start_minute, s.duration_minutes, s.timezone
        FROM chat.learner_schedule_slot s WHERE s.learner_id = ANY(${learnerIds}::uuid[]) AND (s.valid_to IS NULL OR s.valid_to >= current_date)
      UNION ALL
      SELECT 'student', s.weekday::int, s.start_minute, s.duration_minutes, s.timezone
        FROM chat.lesson_group_slot s
        JOIN chat.lesson_group g ON g.id = s.group_id AND g.closed_at IS NULL AND g.id <> ${groupId}::uuid
        JOIN chat.lesson_group_member m ON m.group_id = g.id AND m.left_on IS NULL AND m.learner_id = ANY(${learnerIds}::uuid[])
       WHERE s.valid_to IS NULL`;
    for (const s of slots) {
      for (const o of weekly) {
        if (o.timezone === tz && weeklyOverlap(s, { weekday: o.weekday, startMinute: o.start_minute, durationMinutes: o.duration_minutes })) {
          throw conflict(MSG.clash);
        }
      }
    }
    // 2. Real lessons in the coming weeks (one-offs and make-ups too), in the teacher's own zone.
    for (const s of slots) {
      const teacherBusy = await tx.$queryRaw<Array<{ n: number }>>`
        WITH occ AS (
          SELECT ((d::date + make_interval(mins => ${s.startMinute}::int)) AT TIME ZONE ${tz}) AS s,
                 ((d::date + make_interval(mins => ${s.startMinute + s.durationMinutes}::int)) AT TIME ZONE ${tz}) AS e
            FROM generate_series((now() AT TIME ZONE ${tz})::date, (now() AT TIME ZONE ${tz})::date + ${WINDOW_DAYS}::int, interval '1 day') d
           WHERE extract(isodow FROM d) = ${s.weekday}::int)
        SELECT count(*)::int AS n FROM occ JOIN chat.lesson l ON l.teacher_id = ${teacherId}::uuid AND l.group_id IS DISTINCT FROM ${groupId}::uuid
         AND (l.outcome IS NULL OR l.outcome IN ('held', 'student_no_show', 'teacher_no_show'))
         AND tstzrange(l.starts_at, l.ends_at) && tstzrange(occ.s, occ.e)`;
      if ((teacherBusy[0]?.n ?? 0) > 0) throw conflict(MSG.clash);
      if (learnerIds.length > 0) {
        const studentBusy = await tx.$queryRaw<Array<{ n: number }>>`
          WITH occ AS (
            SELECT ((d::date + make_interval(mins => ${s.startMinute}::int)) AT TIME ZONE ${tz}) AS s,
                   ((d::date + make_interval(mins => ${s.startMinute + s.durationMinutes}::int)) AT TIME ZONE ${tz}) AS e
              FROM generate_series((now() AT TIME ZONE ${tz})::date, (now() AT TIME ZONE ${tz})::date + ${WINDOW_DAYS}::int, interval '1 day') d
             WHERE extract(isodow FROM d) = ${s.weekday}::int)
          SELECT count(*)::int AS n FROM occ CROSS JOIN unnest(${learnerIds}::uuid[]) AS u(learner)
           CROSS JOIN LATERAL chat.learner_busy(u.learner, occ.s, occ.e, ${groupId}::uuid) b`;
        if ((studentBusy[0]?.n ?? 0) > 0) throw conflict(MSG.clash);
      }
    }
  }

  // ------------------------------------------------------------------
  // Members
  // ------------------------------------------------------------------

  private async requireLearner(tx: Pick<Tx, '$queryRaw'>, orgId: string, learnerId: string) {
    const [l] = await tx.$queryRaw<Array<{ id: string; name: string; family_id: string }>>`
      SELECT id::text, name, family_id::text FROM chat.learner WHERE id = ${learnerId}::uuid AND organization_id = ${orgId}::uuid`;
    if (!l) throw notFound(MSG.learnerNotFound);
    return l;
  }

  private async preview(db: Pick<Tx, '$queryRaw'>, g: GroupRow, memberPrice: number, joinOn: string, renewalOn: string | null): Promise<JoinPreview> {
    const slots = (await this.slotsOf(g.id, db, true)).map((s) => ({ weekday: s.weekday, startMinute: s.startMinute, durationMinutes: s.durationMinutes }));
    let done = 0;
    if (g.kind === 'course') {
      const [d] = await db.$queryRaw<Array<{ n: number }>>`
        SELECT count(*)::int AS n FROM chat.lesson
         WHERE group_id = ${g.id}::uuid AND starts_at < ${joinOn}::date::timestamptz AND (outcome IS NULL OR outcome NOT IN ${Prisma.raw(REPLACED)})`;
      done = d?.n ?? 0;
    }
    return joinPreview({ kind: g.kind, memberPriceMinor: memberPrice, slots, joinOn, renewalOn, lessonsTotal: g.lessons_total, lessonsDoneBeforeJoin: done });
  }

  async joinPreviewFor(actorId: string, id: string, query: { learnerId?: string; joinOn?: string; renewalOn?: string }) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    await this.requireLearner(this.prisma, w.orgId, uuid(query.learnerId, 'learnerId'));
    const joinOn = query.joinOn ?? (await this.today());
    if (!isDay(joinOn)) throw invalid('تاريخ الانضمام غير صحيح.');
    if (query.renewalOn !== undefined && !isDay(query.renewalOn)) throw invalid('يوم التجديد غير صحيح.');
    return this.preview(this.prisma, g, Number(g.price_minor), joinOn, g.kind === 'monthly' ? query.renewalOn ?? null : null);
  }

  async addMember(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const learnerId = uuid(body.learnerId, 'learnerId');
    const joinOn = body.joinOn === undefined ? await this.today() : body.joinOn;
    if (!isDay(joinOn)) throw invalid('تاريخ الانضمام غير صحيح.');
    if (body.renewalOn !== undefined && body.renewalOn !== null && !isDay(body.renewalOn)) throw invalid('يوم التجديد غير صحيح.');
    const result = await this.prisma.$transaction(async (tx) => {
      const [locked] = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM chat.lesson_group WHERE id = ${id.toLowerCase()}::uuid AND organization_id = ${w.orgId}::uuid FOR UPDATE`;
      if (!locked) throw notFound(MSG.groupNotFound);
      const g = await this.loadGroup(w.orgId, id, tx);
      if (g.closed_at) throw conflict(MSG.groupClosed);
      const learner = await this.requireLearner(tx, w.orgId, learnerId);
      const price = resolveMemberPrice(Number(g.price_minor), body.priceKind, body.priceMinor);
      const renewalOn = g.kind === 'monthly' ? (typeof body.renewalOn === 'string' ? body.renewalOn : firstOfNextMonth(joinOn)) : null;
      const pv = await this.preview(tx, g, price.priceMinor, joinOn, renewalOn);
      const existing = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM chat.lesson_group_member WHERE group_id = ${g.id}::uuid AND learner_id = ${learnerId}::uuid AND left_on IS NULL`;
      if (existing[0]) throw conflict(MSG.alreadyMember);
      const live = await this.members(g.id, tx);
      if (g.max_students !== null && live.length >= g.max_students) throw conflict(MSG.groupFull);
      // The new student must be free at the group's times.
      const slots = (await this.slotsOf(g.id, tx)).map((s) => ({ weekday: s.weekday, startMinute: s.startMinute, durationMinutes: s.durationMinutes }));
      const [z] = await tx.$queryRaw<Array<{ tz: string | null }>>`SELECT chat.teacher_zone(${g.teacher_id}::uuid) AS tz`;
      await this.assertFreeStudent(tx, g.id, learnerId, slots, z?.tz ?? 'Africa/Cairo');
      const [m] = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO chat.lesson_group_member (group_id, learner_id, price_minor, price_kind, joined_on, renewal_on, added_by)
        VALUES (${g.id}::uuid, ${learnerId}::uuid, ${price.priceMinor}::bigint, ${price.priceKind}, ${joinOn}::date, ${renewalOn}::date, ${w.actor.actorId}::uuid)
        RETURNING id::text`;
      const memberId = (m as { id: string }).id;
      // A zero price is a grant recorded by staff, never a payment: it never becomes "the first paid subscription".
      if (!needsPayment(price.priceMinor) && pv.lessonsLeft > 0) {
        await tx.$executeRaw`
          INSERT INTO chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source, created_by)
          VALUES (${w.orgId}::uuid, ${memberId}::uuid, ${pv.lessonsLeft}::int, 0, ${joinOn}::date, 'staff', ${w.actor.actorId}::uuid)`;
      }
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.member_added', entity: 'lesson_group', entityId: g.id, after: { learnerId, priceKind: price.priceKind, priceMinor: price.priceMinor, joinOn, lessonsLeft: pv.lessonsLeft }, reason: 'student added to a lesson group' });
      return { memberId, learnerName: learner.name, price, pv, groupId: g.id };
    });
    await this.syncChat(id, w.actor);
    return {
      memberId: result.memberId, learnerId, priceKind: result.price.priceKind, priceMinor: result.price.priceMinor, joinOn,
      lessonsLeft: result.pv.lessonsLeft, pricePerLessonMinor: result.pv.pricePerLessonMinor, amountDueMinor: result.pv.amountDueMinor,
      renewalOn: result.pv.renewalOn, needsPayment: needsPayment(result.price.priceMinor),
    };
  }

  private async assertFreeStudent(tx: Tx, groupId: string, learnerId: string, slots: SlotTime[], tz: string) {
    if (slots.length === 0) return;
    const weekly = await tx.$queryRaw<Array<{ weekday: number; start_minute: number; duration_minutes: number; timezone: string }>>`
      SELECT s.weekday::int, s.start_minute, s.duration_minutes, s.timezone FROM chat.learner_schedule_slot s
       WHERE s.learner_id = ${learnerId}::uuid AND (s.valid_to IS NULL OR s.valid_to >= current_date)
      UNION ALL
      SELECT s.weekday::int, s.start_minute, s.duration_minutes, s.timezone FROM chat.lesson_group_slot s
        JOIN chat.lesson_group g ON g.id = s.group_id AND g.closed_at IS NULL AND g.id <> ${groupId}::uuid
        JOIN chat.lesson_group_member m ON m.group_id = g.id AND m.left_on IS NULL AND m.learner_id = ${learnerId}::uuid
       WHERE s.valid_to IS NULL`;
    for (const s of slots) {
      for (const o of weekly) {
        if (o.timezone === tz && weeklyOverlap(s, { weekday: o.weekday, startMinute: o.start_minute, durationMinutes: o.duration_minutes })) throw conflict(MSG.clash);
      }
      const [b] = await tx.$queryRaw<Array<{ n: number }>>`
        WITH occ AS (
          SELECT ((d::date + make_interval(mins => ${s.startMinute}::int)) AT TIME ZONE ${tz}) AS s,
                 ((d::date + make_interval(mins => ${s.startMinute + s.durationMinutes}::int)) AT TIME ZONE ${tz}) AS e
            FROM generate_series((now() AT TIME ZONE ${tz})::date, (now() AT TIME ZONE ${tz})::date + ${WINDOW_DAYS}::int, interval '1 day') d
           WHERE extract(isodow FROM d) = ${s.weekday}::int)
        SELECT count(*)::int AS n FROM occ CROSS JOIN LATERAL chat.learner_busy(${learnerId}::uuid, occ.s, occ.e, ${groupId}::uuid) b`;
      if ((b?.n ?? 0) > 0) throw conflict(MSG.clash);
    }
  }

  async removeMember(actorId: string, id: string, learnerId: string) {
    const w = await this.requireManager(actorId);
    const lid = uuid(learnerId, 'learnerId');
    const g = await this.loadGroup(w.orgId, id);
    const today = await this.today();
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.$executeRaw`
        UPDATE chat.lesson_group_member SET left_on = greatest(joined_on, ${today}::date)
         WHERE group_id = ${g.id}::uuid AND learner_id = ${lid}::uuid AND left_on IS NULL`;
      if (n === 0) throw notFound(MSG.notMember);
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.member_removed', entity: 'lesson_group', entityId: g.id, after: { learnerId: lid }, reason: 'student left a lesson group' });
    });
    await this.syncChat(g.id, w.actor);
    await this.alertIfSmall(w.actor.actorId, g.id);
    return this.get(actorId, g.id);
  }

  /** Staff set a student's own renewal day (each student renews on their own date). */
  async setRenewal(actorId: string, id: string, learnerId: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    if (g.kind !== 'monthly') throw invalid('يوم التجديد للجروب الشهري فقط.');
    if (!isDay(body.renewalOn)) throw invalid('يوم التجديد غير صحيح.');
    const n = await this.prisma.$executeRaw`
      UPDATE chat.lesson_group_member SET renewal_on = ${body.renewalOn}::date WHERE group_id = ${g.id}::uuid AND learner_id = ${uuid(learnerId, 'learnerId')}::uuid AND left_on IS NULL`;
    if (n === 0) throw notFound(MSG.notMember);
    return this.get(actorId, g.id);
  }

  // ------------------------------------------------------------------
  // Courses with several subjects, and several supervisors (PD-94)
  // ------------------------------------------------------------------

  private async subjectOf(db: Pick<Tx, '$queryRaw'>, groupId: string, subjectId: string) {
    const [x] = await db.$queryRaw<Array<{ id: string; subject: string; teacher_id: string; substitute_teacher_id: string | null }>>`
      SELECT id::text, subject, teacher_id::text, substitute_teacher_id::text FROM chat.lesson_group_subject WHERE id = ${subjectId}::uuid AND group_id = ${groupId}::uuid AND removed_at IS NULL`;
    if (!x) throw notFound('المادة غير موجودة في هذا الجروب.');
    return x;
  }

  /** Two subjects of ONE group never meet at the same time: the students of the group attend all of them. */
  private async assertNoClashInside(tx: Tx, groupId: string, subjectId: string | null, slots: SlotTime[], tz: string) {
    const others = await tx.$queryRaw<Array<{ weekday: number; start_minute: number; duration_minutes: number; timezone: string }>>`
      SELECT weekday::int, start_minute, duration_minutes, timezone FROM chat.lesson_group_slot
       WHERE group_id = ${groupId}::uuid AND valid_to IS NULL AND subject_id IS DISTINCT FROM ${subjectId}::uuid`;
    for (const s of slots) {
      for (const o of others) {
        if (o.timezone === tz && weeklyOverlap(s, { weekday: o.weekday, startMinute: o.start_minute, durationMinutes: o.duration_minutes })) throw conflict(MSG.subjectsClash);
      }
    }
  }

  private async activeTeacher(tx: Tx, orgId: string, teacherId: string) {
    const [t] = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id::text FROM chat.teacher WHERE id = ${teacherId}::uuid AND organization_id = ${orgId}::uuid AND is_active AND left_at IS NULL`;
    if (!t) throw invalid(MSG.teacherNotFound);
  }

  /** Add an extra subject (its own teacher and weekly times) to a group, inside the caller's transaction. */
  private async addSubjectIn(tx: Tx, w: Who, groupId: string, input: SubjectInput): Promise<string> {
    await this.activeTeacher(tx, w.orgId, input.teacherId);
    if (input.substituteTeacherId) {
      if (input.substituteTeacherId === input.teacherId) throw invalid(MSG.substituteIsTeacher);
      await this.activeTeacher(tx, w.orgId, input.substituteTeacherId);
    }
    const [n] = await tx.$queryRaw<Array<{ n: number }>>`SELECT (count(*) + 1)::int AS n FROM chat.lesson_group_subject WHERE group_id = ${groupId}::uuid AND removed_at IS NULL`;
    const [row] = await tx.$queryRaw<Array<{ id: string }>>`
      INSERT INTO chat.lesson_group_subject (organization_id, group_id, subject, teacher_id, substitute_teacher_id, position, created_by)
      VALUES (${w.orgId}::uuid, ${groupId}::uuid, ${input.subject}, ${input.teacherId}::uuid, ${input.substituteTeacherId}::uuid, ${n?.n ?? 1}::int, ${w.actor.actorId}::uuid)
      RETURNING id::text`;
    const sid = (row as { id: string }).id;
    if (input.slots.length > 0) await this.replaceSlots(tx, w, groupId, input.teacherId, input.slots, await this.dayOf(tx), sid);
    await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.subject_added', entity: 'lesson_group', entityId: groupId, after: { subject: input.subject, teacherId: input.teacherId, subjectId: sid }, reason: 'a subject added to the course' });
    return sid;
  }

  async addSubject(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const input = parseSubject(body);
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat.lesson_group WHERE id = ${g.id}::uuid FOR UPDATE`;
      await this.addSubjectIn(tx, w, g.id, input);
    });
    await this.syncChat(g.id, w.actor);
    if (input.slots.length > 0) await this.materializeBestEffort();
    return this.detailFor(w, await this.loadGroup(w.orgId, g.id));
  }

  /** Rename an extra subject, give it to another teacher (its coming lessons follow; held ones stay), or replace its weekly times. */
  async updateSubject(actorId: string, id: string, subjectId: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const sid = uuid(subjectId, 'subjectId');
    const name = 'subject' in body ? text(body.subject, 120, MSG.subjectRequired) : null;
    const teacherId = 'teacherId' in body ? uuid(body.teacherId, 'teacherId') : null;
    const hasSub = 'substituteTeacherId' in body;
    const newSub = hasSub && body.substituteTeacherId != null ? uuid(body.substituteTeacherId, 'substituteTeacherId') : null;
    const slots = 'slots' in body ? parseSlots(body.slots) : null;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat.lesson_group WHERE id = ${g.id}::uuid FOR UPDATE`;
      const cur = await this.subjectOf(tx, g.id, sid);
      const teacherAfter = teacherId ?? cur.teacher_id;
      if ((hasSub ? newSub : cur.substitute_teacher_id) === teacherAfter) throw invalid(MSG.substituteIsTeacher);
      if (newSub) await this.activeTeacher(tx, w.orgId, newSub);
      if (hasSub) await tx.$executeRaw`UPDATE chat.lesson_group_subject SET substitute_teacher_id = ${newSub}::uuid WHERE id = ${sid}::uuid`;
      let teacher = cur.teacher_id;
      if (teacherId && teacherId !== cur.teacher_id) {
        await this.activeTeacher(tx, w.orgId, teacherId);
        const own = await tx.$queryRaw<Array<{ weekday: number; start_minute: number; duration_minutes: number }>>`
          SELECT weekday::int, start_minute::int, duration_minutes::int FROM chat.lesson_group_slot WHERE group_id = ${g.id}::uuid AND valid_to IS NULL AND subject_id = ${sid}::uuid`;
        const [z] = await tx.$queryRaw<Array<{ tz: string | null }>>`SELECT chat.teacher_zone(${teacherId}::uuid) AS tz`;
        const learners = (await this.members(g.id, tx)).map((m) => m.learner_id);
        await this.assertFree(tx, g.id, teacherId, learners, own.map((o) => ({ weekday: o.weekday, startMinute: o.start_minute, durationMinutes: o.duration_minutes })), z?.tz ?? 'Africa/Cairo');
        await tx.$executeRaw`UPDATE chat.lesson_group_subject SET teacher_id = ${teacherId}::uuid WHERE id = ${sid}::uuid`;
        const ids = await tx.$queryRaw<Array<{ id: string }>>`SELECT id::text FROM chat.lesson_group_slot WHERE group_id = ${g.id}::uuid AND subject_id = ${sid}::uuid`;
        await new LessonWriter(this.prisma).updateMany(tx, 'moved', { groupId: g.id, outcome: null, startsAt: { gt: new Date() }, groupSlotId: { in: ids.map((x) => x.id) } }, { teacherId });
        teacher = teacherId;
        await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.subject_teacher_changed', entity: 'lesson_group', entityId: g.id, before: { subjectId: sid, teacherId: cur.teacher_id }, after: { subjectId: sid, teacherId }, reason: 'a subject handed to another teacher' });
      }
      if (name !== null) await tx.$executeRaw`UPDATE chat.lesson_group_subject SET subject = ${name} WHERE id = ${sid}::uuid`;
      if (slots) {
        await this.replaceSlots(tx, w, g.id, teacher, slots, await this.dayOf(tx), sid);
        await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.slots_set', entity: 'lesson_group', entityId: g.id, after: { subjectId: sid, slots }, reason: 'subject weekly times replaced' });
      }
    });
    await this.syncChat(g.id, w.actor);
    if (slots || teacherId) await this.materializeBestEffort();
    return this.detailFor(w, await this.loadGroup(w.orgId, g.id));
  }

  /** Take an extra subject off the course: its coming open lessons are moved away (never deleted), held ones stay with their teacher. */
  async removeSubject(actorId: string, id: string, subjectId: string) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const sid = uuid(subjectId, 'subjectId');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM chat.lesson_group WHERE id = ${g.id}::uuid FOR UPDATE`;
      await this.subjectOf(tx, g.id, sid);
      const ended = await tx.$queryRaw<Array<{ id: string }>>`
        UPDATE chat.lesson_group_slot SET valid_to = greatest(valid_from, ${await this.dayOf(tx)}::date) WHERE group_id = ${g.id}::uuid AND subject_id = ${sid}::uuid AND valid_to IS NULL RETURNING id::text`;
      if (ended.length > 0) {
        await new LessonWriter(this.prisma).updateMany(
          tx, 'moved',
          { groupId: g.id, outcome: null, startsAt: { gt: new Date() }, groupSlotId: { in: ended.map((e) => e.id) } },
          { outcome: LessonOutcome.RESCHEDULED, outcomeNote: 'subject removed from the course', outcomeByKind: 'staff', outcomeBy: w.actor.actorId, outcomeAt: new Date() },
        );
      }
      await tx.$executeRaw`UPDATE chat.lesson_group_subject SET removed_at = now() WHERE id = ${sid}::uuid`;
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.subject_removed', entity: 'lesson_group', entityId: g.id, after: { subjectId: sid }, reason: 'a subject removed from the course' });
    });
    await this.syncChat(g.id, w.actor);
    return this.detailFor(w, await this.loadGroup(w.orgId, g.id));
  }

  /** The extra supervisors become exactly `list` (each with a written note). Everyone listed must be an active staff member. */
  private async setExtraSupervisors(tx: Tx, w: Who, groupId: string, list: SupervisorInput[]) {
    const [g] = await tx.$queryRaw<Array<{ supervisor_id: string }>>`SELECT supervisor_id::text FROM chat.lesson_group WHERE id = ${groupId}::uuid`;
    const ids = list.map((x) => x.staffId).filter((x) => x !== g?.supervisor_id);
    if (ids.length > 0) {
      const ok = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM chat.staff WHERE id = ANY (${ids}::uuid[]) AND organization_id = ${w.orgId}::uuid AND is_active AND left_at IS NULL`;
      if (ok.length !== new Set(ids).size) throw invalid(MSG.supervisorNotFound);
    }
    await tx.$executeRaw`UPDATE chat.lesson_group_supervisor SET removed_at = now() WHERE group_id = ${groupId}::uuid AND removed_at IS NULL AND NOT (staff_id = ANY (${ids}::uuid[]))`;
    let position = 1;
    for (const x of list) {
      if (x.staffId === g?.supervisor_id) continue;
      const upd = await tx.$executeRaw`UPDATE chat.lesson_group_supervisor SET responsibility = ${x.responsibility}, position = ${position}::int WHERE group_id = ${groupId}::uuid AND staff_id = ${x.staffId}::uuid AND removed_at IS NULL`;
      if (upd === 0) {
        await tx.$executeRaw`
          INSERT INTO chat.lesson_group_supervisor (organization_id, group_id, staff_id, responsibility, position, added_by)
          VALUES (${w.orgId}::uuid, ${groupId}::uuid, ${x.staffId}::uuid, ${x.responsibility}, ${position}::int, ${w.actor.actorId}::uuid)`;
      }
      position += 1;
    }
    await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.supervisors_set', entity: 'lesson_group', entityId: groupId, after: { supervisors: list.map((x) => x.staffId) }, reason: 'the group supervisors changed' });
  }

  // ------------------------------------------------------------------
  // The small group: alert the responsible supervisor, never move anyone
  // ------------------------------------------------------------------

  /** One live student left: a task for the responsible supervisor (once while it is open). Never raised for a closed group. */
  async alertIfSmall(actorId: string, groupId: string): Promise<void> {
    try {
      const [g] = await this.prisma.$queryRaw<Array<{ id: string; name: string; org: string; supervisor: string; closed: boolean; live: number }>>`
        SELECT g.id::text, g.name, g.organization_id::text AS org, g.supervisor_id::text AS supervisor, (g.closed_at IS NOT NULL) AS closed,
               (SELECT count(*) FROM chat.lesson_group_member m WHERE m.group_id = g.id AND m.left_on IS NULL)::int AS live
          FROM chat.lesson_group g WHERE g.id = ${groupId}::uuid`;
      if (!g || g.closed || g.live !== MIN_GROUP_SIZE - 1) return;
      const marker = `[lesson-group:${g.id}]`;
      await this.prisma.$transaction(async (tx) => {
        const open = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM chat.work_task WHERE assignee_staff_id = ${g.supervisor}::uuid AND body LIKE ${`%${marker}%`} AND closed_at IS NULL LIMIT 1`;
        if (open[0]) return;
        await tx.$executeRaw`SELECT set_config('chat.task_actor', ${actorId}, true), set_config('chat.task_note', '', true)`;
        const [row] = await tx.$queryRaw<Array<{ id: string; revision: number }>>`
          INSERT INTO chat.work_task (organization_id, kind, assignee_staff_id, title, body, created_by, priority, category)
          VALUES (${g.org}::uuid, 'manual', ${g.supervisor}::uuid, ${`بقي طالب واحد في جروب ${g.name}`},
                  ${`بقي طالب واحد فقط. أضف طلابًا أو انقله إلى جروب آخر أو إلى حصص خاصة. لن يُنقل أحد تلقائيًا. ${marker}`},
                  ${actorId}::uuid, 'medium', 'operational')
          RETURNING id::text AS id, revision`;
        await this.outbox.enqueue(tx, CommEvent.TASK_CHANGED, { taskId: (row as { id: string }).id, revision: (row as { revision: number }).revision, change: 'created', actorId, toAssignee: g.supervisor });
      });
    } catch (e) {
      // The alert is best effort: removing a student never fails because a task could not be written. The group page still shows it.
      this.log.error(`small-group alert for ${groupId}: ${String(e)}`);
    }
  }

  // ------------------------------------------------------------------
  // The worker: weekly times become group lessons
  // ------------------------------------------------------------------

  /** `chat.materialize_group_lessons` for the same window as `chat.materialize_lessons`. Called by SchedulingService.materialize. */
  async materialize(db: Pick<Tx, '$queryRaw'>, weeks: number): Promise<number> {
    const rows = await db.$queryRaw<Array<{ n: number }>>`SELECT chat.materialize_group_lessons(now(), now() + make_interval(weeks => ${weeks}::int)) AS n`;
    return Number(rows[0]?.n ?? 0);
  }

  private async materializeBestEffort() {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT set_config('statement_timeout', '120000ms', true)`;
        await this.materialize(tx, 8);
      });
    } catch (e) {
      this.log.error(`materialize after a group times change: ${String(e)}`);
    }
  }

  // ------------------------------------------------------------------
  // Payments (the existing payments service)
  // ------------------------------------------------------------------

  async requestPayment(actorId: string, id: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    const g = await this.loadGroup(w.orgId, id);
    const learnerId = uuid(body.learnerId, 'learnerId');
    const [m] = await this.prisma.$queryRaw<Array<{ id: string; price_minor: string; joined_on: string; renewal_on: string | null; family_id: string; credits: number }>>`
      SELECT m.id::text, m.price_minor::text, to_char(m.joined_on, 'YYYY-MM-DD') AS joined_on, to_char(m.renewal_on, 'YYYY-MM-DD') AS renewal_on,
             l.family_id::text, (SELECT count(*) FROM chat.lesson_group_credit c WHERE c.member_id = m.id AND c.voided_at IS NULL)::int AS credits
        FROM chat.lesson_group_member m JOIN chat.learner l ON l.id = m.learner_id
       WHERE m.group_id = ${g.id}::uuid AND m.learner_id = ${learnerId}::uuid AND m.left_on IS NULL`;
    if (!m) throw notFound(MSG.notMember);
    const price = Number(m.price_minor);
    if (!needsPayment(price)) throw conflict('هذا الطالب بسعر صفر (منحة) ولا يحتاج إلى دفع.');
    const today = await this.today();
    const first = m.credits === 0;
    const start = first ? m.joined_on : m.renewal_on ?? today;
    const pv = await this.preview(this.prisma, g, price, first ? m.joined_on : start, g.kind === 'monthly' ? (first ? m.renewal_on : firstOfNextMonth(start)) : null);
    // First payment: the lessons that remain (late joiner). A renewal: a whole cycle (a course is bought once, in full).
    const lessons = body.lessons === undefined ? (first ? pv.lessonsLeft : pv.lessonsInFull) : body.lessons;
    if (typeof lessons !== 'number' || !Number.isInteger(lessons) || lessons < 1 || lessons > 1000) throw invalid(MSG.noLessonsToPay);
    const amount = lessons >= pv.lessonsInFull ? price : Math.round((price * lessons) / pv.lessonsInFull);
    const label = `${g.kind === 'course' ? 'كورس' : 'جروب'} ${g.name}`.slice(0, 120);
    const requestBody: Record<string, unknown> = {
      purpose: first ? 'subscription' : 'renewal',
      label,
      amountMinor: amount,
      currency: g.currency,
      learnerId,
      periodStart: first ? m.joined_on : start,
      ...(body.expiresInDays !== undefined ? { expiresInDays: body.expiresInDays } : {}),
      // lessonsIncluded stays UNSET: the private package is never credited by a group payment.
    };
    return this.payments.createRequest(actorId, m.family_id, requestBody, { memberId: m.id, lessons });
  }

  // ------------------------------------------------------------------
  // Moving by value
  // ------------------------------------------------------------------

  private async privateSide(db: Pick<Tx, '$queryRaw'>, orgId: string, learnerId: string) {
    const lines = await db.$queryRaw<Array<{ id: string; lessons: number; price: string | null; currency: string | null }>>`
      SELECT s.id::text, s.lessons_included AS lessons, r.amount_minor::text AS price, r.currency
        FROM chat.learner_subscription s LEFT JOIN chat.payment_request r ON r.id = s.request_id
       WHERE s.learner_id = ${learnerId}::uuid AND s.organization_id = ${orgId}::uuid AND s.voided_at IS NULL`;
    if (lines.length === 0) throw invalid(MSG.moveNoPackage);
    const [a] = await db.$queryRaw<Array<{ balance: number | null }>>`SELECT balance FROM chat.learner_access WHERE learner_id = ${learnerId}::uuid`;
    const included = lines.reduce((n, l) => n + l.lessons, 0);
    const balance = a?.balance ?? included;
    const currencies = new Set(lines.map((l) => l.currency).filter(Boolean));
    return {
      lines: lines.map((l): LedgerLine => ({ lessons: l.lessons, priceMinor: Number(l.price ?? 0) })),
      remaining: Math.max(0, balance),
      used: Math.max(0, included - balance),
      currency: (currencies.size === 1 ? [...currencies][0] : null) as string | null,
    };
  }

  private async groupSide(db: Pick<Tx, '$queryRaw'>, orgId: string, learnerId: string, groupId: string) {
    const g = await this.loadGroup(orgId, groupId, db);
    const [m] = await db.$queryRaw<Array<{ id: string; left: number }>>`
      SELECT id::text, chat.lesson_group_lessons_left(id) AS left FROM chat.lesson_group_member
       WHERE group_id = ${g.id}::uuid AND learner_id = ${learnerId}::uuid AND left_on IS NULL`;
    if (!m) throw notFound(MSG.notMember);
    const lines = await db.$queryRaw<Array<{ lessons: number; price: string }>>`
      SELECT lessons_included AS lessons, price_minor::text AS price FROM chat.lesson_group_credit WHERE member_id = ${m.id}::uuid AND voided_at IS NULL`;
    return { group: g, memberId: m.id, lines: lines.map((l): LedgerLine => ({ lessons: l.lessons, priceMinor: Number(l.price) })), remaining: Math.max(0, m.left) };
  }

  /** Price per lesson of a target (a group: price over the lessons of a cycle or the course; private: what staff typed). */
  private async targetSide(db: Pick<Tx, '$queryRaw'>, orgId: string, to: Record<string, unknown>, today: string) {
    if (to.type === 'private') {
      const p = to.pricePerLessonMinor;
      if (typeof p !== 'number' || !Number.isInteger(p) || p < 0) throw invalid(MSG.moveNeedsPrivatePrice);
      return { type: 'private' as const, perLesson: p, currency: null as string | null, group: null as GroupRow | null, price: null as ReturnType<typeof resolveMemberPrice> | null };
    }
    if (to.type !== 'group') throw invalid('الوجهة: private أو group.');
    const g = await this.loadGroup(orgId, String(to.groupId ?? ''), db);
    if (g.closed_at) throw conflict(MSG.groupClosed);
    const price = resolveMemberPrice(Number(g.price_minor), to.priceKind, to.priceMinor);
    const pv = await this.preview(db, g, price.priceMinor, today, g.kind === 'monthly' ? null : null);
    return { type: 'group' as const, perLesson: price.priceMinor / pv.lessonsInFull, currency: g.currency, group: g, price };
  }

  async movePreview(actorId: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    return this.calculateMove(w, body);
  }

  private async calculateMove(w: Who, body: Record<string, unknown>, db: Pick<Tx, '$queryRaw'> = this.prisma) {
    const learnerId = uuid(body.learnerId, 'learnerId');
    await this.requireLearner(db, w.orgId, learnerId);
    const from = (body.from ?? {}) as Record<string, unknown>;
    const to = (body.to ?? {}) as Record<string, unknown>;
    const today = await this.dayOf(db);
    if (from.type === 'group' && to.type === 'group' && from.groupId === to.groupId) throw invalid(MSG.sameGroupOnly);
    let src: { remaining: number; lines: LedgerLine[]; currency: string | null; used?: number; memberId?: string; group?: GroupRow };
    if (from.type === 'private') src = await this.privateSide(db, w.orgId, learnerId);
    else if (from.type === 'group') {
      const s = await this.groupSide(db, w.orgId, learnerId, String(from.groupId ?? ''));
      src = { remaining: s.remaining, lines: s.lines, currency: s.group.currency, memberId: s.memberId, group: s.group };
    } else throw invalid('المصدر: private أو group.');
    if (from.type === 'private' && to.type === 'private') throw invalid(MSG.sameGroupOnly);
    const target = await this.targetSide(db, w.orgId, to, today);
    const currency = target.currency ?? src.currency ?? 'EGP';
    if (src.currency && target.currency && src.currency !== target.currency) throw invalid(MSG.moveCurrency);
    const extra = body.extraLessons === undefined ? 0 : body.extraLessons;
    if (typeof extra !== 'number' || !Number.isInteger(extra) || extra < 0 || extra > 1000) throw invalid('الحصص الإضافية رقم صحيح.');
    const calc = moveByValue({ remainingLessons: src.remaining, boughtPerLessonMinor: valuePerLesson(src.lines), targetPerLessonMinor: target.perLesson, extraLessons: extra });
    return { learnerId, from, to, today, currency, src, target, calc };
  }

  async previewMove(actorId: string, body: Record<string, unknown>) {
    const m = await this.movePreview(actorId, body);
    return { learnerId: m.learnerId, currency: m.currency, ...m.calc, lines: describeMove(m.calc, m.currency), canConfirm: true };
  }

  async confirmMove(actorId: string, body: Record<string, unknown>) {
    const w = await this.requireManager(actorId);
    if (body.confirm !== true) throw invalid(MSG.moveNeedsConfirm);
    const done = await this.prisma.$transaction(async (tx) => {
      const m = await this.calculateMove(w, body, tx);
      const { src, target, calc, today } = m;
      // 1. Leave the source.
      if (src.memberId) {
        await tx.$executeRaw`UPDATE chat.lesson_group_member SET left_on = greatest(joined_on, ${today}::date) WHERE id = ${src.memberId}::uuid`;
      } else {
        await this.retirePrivatePackage(tx, w, m.learnerId, (src as { used: number }).used);
      }
      // 2. Join the target and carry the value.
      let memberId: string | null = null;
      if (target.type === 'group' && target.group && target.price) {
        const g = target.group;
        if (g.max_students !== null && (await this.members(g.id, tx)).length >= g.max_students) throw conflict(MSG.groupFull);
        const renewalOn = g.kind === 'monthly' ? firstOfNextMonth(today) : null;
        const [row] = await tx.$queryRaw<Array<{ id: string }>>`
          INSERT INTO chat.lesson_group_member (group_id, learner_id, price_minor, price_kind, joined_on, renewal_on, added_by)
          VALUES (${g.id}::uuid, ${m.learnerId}::uuid, ${target.price.priceMinor}::bigint, ${target.price.priceKind}, ${today}::date, ${renewalOn}::date, ${w.actor.actorId}::uuid)
          RETURNING id::text`;
        memberId = (row as { id: string }).id;
        if (calc.carriedLessons > 0) {
          await tx.$executeRaw`
            INSERT INTO chat.lesson_group_credit (organization_id, member_id, lessons_included, price_minor, starts_on, source, carried_from, created_by)
            VALUES (${w.orgId}::uuid, ${memberId}::uuid, ${calc.carriedLessons}::int, ${Math.round(calc.carriedLessons * calc.targetPerLessonMinor)}::bigint, ${today}::date, 'carried',
                    ${m.from.type === 'private' ? 'private' : `group:${String(m.from.groupId)}`}, ${w.actor.actorId}::uuid)`;
        }
      } else if (calc.carriedLessons > 0) {
        const [l] = await tx.$queryRaw<Array<{ family_id: string }>>`SELECT family_id::text FROM chat.learner WHERE id = ${m.learnerId}::uuid`;
        await tx.$executeRaw`
          INSERT INTO chat.learner_subscription (organization_id, learner_id, family_id, lessons_included, starts_on, source, note, created_by)
          VALUES (${w.orgId}::uuid, ${m.learnerId}::uuid, ${(l as { family_id: string }).family_id}::uuid, ${calc.carriedLessons}::int, ${today}::date, 'staff',
                  ${'carried by value from a group'}, ${w.actor.actorId}::uuid)`;
      }
      await this.audit.audit(tx, { actorId: w.actor.actorId, action: 'lesson_group.moved', entity: 'learner', entityId: m.learnerId, after: { from: m.from, to: m.to, calc } as unknown as Record<string, unknown>, reason: 'moved by value' });
      return { m, memberId };
    });
    // 3. Extra lessons: a payment request through the existing payments service (never automatic money).
    let payment: unknown = null;
    const { calc, target } = done.m;
    if (calc.extraLessons > 0 && calc.extraToPayMinor > 0) {
      const [l] = await this.prisma.$queryRaw<Array<{ family_id: string }>>`SELECT family_id::text FROM chat.learner WHERE id = ${done.m.learnerId}::uuid`;
      const familyId = (l as { family_id: string }).family_id;
      payment = target.type === 'group' && done.memberId
        ? await this.payments.createRequest(actorId, familyId, { purpose: 'renewal', label: `حصص إضافية — ${target.group?.name ?? ''}`.slice(0, 120), amountMinor: calc.extraToPayMinor, currency: done.m.currency, learnerId: done.m.learnerId }, { memberId: done.memberId, lessons: calc.extraLessons })
        : await this.payments.createRequest(actorId, familyId, { purpose: 'renewal', label: 'حصص خاصة إضافية', amountMinor: calc.extraToPayMinor, currency: done.m.currency, learnerId: done.m.learnerId, lessonsIncluded: calc.extraLessons });
    }
    if (done.m.from.type === 'group') await this.syncChat(String(done.m.from.groupId), w.actor);
    if (done.m.to.type === 'group') await this.syncChat(String(done.m.to.groupId), w.actor);
    if (done.m.from.type === 'group') await this.alertIfSmall(w.actor.actorId, String(done.m.from.groupId));
    return { ...calc, lines: describeMove(calc, done.m.currency), memberId: done.memberId, paymentRequest: payment };
  }

  /**
   * The private package's remaining lessons moved away: its entries are voided and one entry for the lessons already used stays,
   * so the balance reads zero (a private ledger never goes down any other way).
   */
  private async retirePrivatePackage(tx: Tx, w: Who, learnerId: string, used: number) {
    const [l] = await tx.$queryRaw<Array<{ family_id: string }>>`SELECT family_id::text FROM chat.learner WHERE id = ${learnerId}::uuid`;
    const reason = 'moved to a lesson group by value';
    await tx.$executeRaw`
      UPDATE chat.learner_subscription SET voided_at = now(), voided_by = ${w.actor.actorId}::uuid, void_reason = ${reason}
       WHERE learner_id = ${learnerId}::uuid AND voided_at IS NULL`;
    if (used > 0) {
      await tx.$executeRaw`
        INSERT INTO chat.learner_subscription (organization_id, learner_id, family_id, lessons_included, starts_on, source, note, created_by)
        VALUES (${w.orgId}::uuid, ${learnerId}::uuid, ${(l as { family_id: string }).family_id}::uuid, ${used}::int, current_date, 'staff', ${'used before the move to a group'}, ${w.actor.actorId}::uuid)`;
    }
  }
}

function text(v: unknown, max: number, msg: string): string {
  if (typeof v !== 'string' || v.trim().length < 1 || v.trim().length > max) throw invalid(msg);
  return v.trim();
}
function money(v: unknown): number {
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0 || v > 1_000_000_000) throw invalid(MSG.priceInvalid);
  return v;
}
function maxField(v: unknown): number | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 2 || v > 100000) throw invalid(MSG.maxInvalid);
  return v;
}

interface SupervisorInput { staffId: string; responsibility: string | null }
interface SubjectInput { subject: string; teacherId: string; substituteTeacherId: string | null; slots: SlotTime[] }

/** `[{staffId, responsibility?}]`: at least one, no repeats, at most 8; the first is the group's own supervisor. */
function parseSupervisors(raw: unknown): SupervisorInput[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) throw invalid(MSG.supervisorsInvalid);
  const out = raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const note = o.responsibility;
    if (note !== undefined && note !== null && (typeof note !== 'string' || note.length > 300)) throw invalid(MSG.responsibilityInvalid);
    return { staffId: uuid(o.staffId, 'staffId'), responsibility: typeof note === 'string' && note.trim() !== '' ? note.trim() : null };
  });
  if (new Set(out.map((x) => x.staffId)).size !== out.length) throw invalid(MSG.supervisorsInvalid);
  return out;
}
function parseSubject(raw: unknown): SubjectInput {
  const o = (raw ?? {}) as Record<string, unknown>;
  return { subject: text(o.subject, 120, MSG.subjectRequired), teacherId: uuid(o.teacherId, 'teacherId'), substituteTeacherId: o.substituteTeacherId == null ? null : uuid(o.substituteTeacherId, 'substituteTeacherId'), slots: o.slots === undefined ? [] : parseSlots(o.slots) };
}
function parseSubjects(raw: unknown): SubjectInput[] {
  if (!Array.isArray(raw) || raw.length > 8) throw invalid(MSG.subjectsInvalid);
  return raw.map(parseSubject);
}
