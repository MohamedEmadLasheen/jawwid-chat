import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit, Optional } from '@nestjs/common';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import { AUDIT_SERVICE, REALTIME_REVOCATION } from '../platform/tokens';
import type { AuditService } from '../platform/audit.service';
import { NO_REALTIME_REVOCATION, type RealtimeRevocation } from '../platform/realtime-revocation';
import { TeacherScopeService } from '../platform/teacher-scope';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { SeatPolicyRegistry } from '../communication/seats/seat-policy';
import { ActorKind, ConversationType, StaffRole } from '../communication/contracts/vocab';
import { dashboardTile, type DashboardTile } from '../dashboard/dashboard-tile';
import { SupervisionConversationService } from '../supervision/supervision-conversation.service';
import { TrialGroupService } from '../lessons/trial-group.service';

/** The reason a teacher supervisor sits in a group of their own teacher (chat.seat_reason). */
export const SUPERVISION_SEAT = 'supervision';

/** chat.config: the switch the last complete re-seat followed. */
const RESEATED_KEY = 'teacher_supervisor.reseated_strict';
/** A conversation whose re-seat failed is retried alone: 1 min, doubling, at most 1 h apart. */
const RETRY_BASE_MS = 60_000;
const RETRY_MAX_MS = 60 * 60_000;

const REASON_MAX = 500;
const CANDIDATE_LIMIT = 200;

const denied = (reason: string) => new CommError(CommErrorCode.TEACHER_FILE_DENIED, reason);

interface TeacherRow {
  id: string;
  name: string;
  active: boolean;
  supervisor_id: string | null;
  supervisor_name: string | null;
  supervisor_live: boolean | null;
  assigned_at: Date | null;
}

/** A live teacher with no supervisor, or one who no longer supervises (left, or left the department). */
const isUnsupervised = (t: TeacherRow) => t.active && !(t.supervisor_id && t.supervisor_live);
const invalid = (reason: string) => new CommError(CommErrorCode.VALIDATION, reason, 400);

/**
 * PD-35: teacher supervisors.
 *
 *   assignment   each teacher's ONE supervisor, a primary supervisor of the
 *                Teachers department, set by the Teachers Manager or the super
 *                admin (chat.teacher_supervisor_assignment). With the strict
 *                switch on it decides who works on the teacher; with it off it
 *                is recorded and shown, and the department works as before.
 *   'supervision' seat
 *                a teacher supervisor (or the Teachers Manager) joins, visibly,
 *                a Student Group or family group of a child their teacher
 *                teaches, or that teacher's supervision / trial group -- through
 *                the PD-35 seat primitive (ConversationSeatService). Anything
 *                else is refused: "ask the Teachers Manager".
 */
@Injectable()
export class TeacherSupervisorService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger(TeacherSupervisorService.name);
  /** The conversations a re-seat for `strict` still owes, each with its backoff. */
  private retry: { strict: boolean; due: Map<string, { attempts: number; at: number }>; logged: string } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly seats: SeatPolicyRegistry,
    private readonly scope: TeacherScopeService,
    private readonly supervisionChats: SupervisionConversationService,
    private readonly trialGroups: TrialGroupService,
    @Inject(AUDIT_SERVICE) private readonly audit: AuditService,
    @Optional()
    @Inject(REALTIME_REVOCATION)
    private readonly revocation: RealtimeRevocation = NO_REALTIME_REVOCATION,
  ) {}

  onModuleInit(): void {
    if (this.seats.get(SUPERVISION_SEAT)) return;
    this.seats.register({
      reason: SUPERVISION_SEAT,
      canJoin: async (actor, conv, ctx) => {
        const [row] = await this.prisma.$queryRaw<Array<{ ok: boolean }>>`
          SELECT chat.seat_eligible_supervision(${actor.actorId}::uuid, ${conv.id}::uuid, ${ctx.now}::timestamptz) AS ok`;
        if (row?.ok) return { allowed: true, onBehalfMode: null, moderation: 'published' };
        // A conversation the caller cannot otherwise see is not theirs to learn about.
        if (ctx.standing === null && !(await this.inTeachersDepartment(actor))) {
          return { allowed: false, code: CommErrorCode.CONVERSATION_NOT_FOUND, reason: 'conversation not found' };
        }
        return {
          allowed: false,
          code: CommErrorCode.SEAT_NOT_ELIGIBLE,
          reason: 'only the groups of your own teachers; ask the Teachers Manager',
        };
      },
      roleLabel: (actor) =>
        actor.staffRole === StaffRole.SUPER_ADMIN ? 'super_admin' : actor.staffRole === StaffRole.MANAGER ? 'manager' : 'teacher_supervisor',
    });
  }

  // ------------------------------------------------------------------
  // Assignment
  // ------------------------------------------------------------------

  /** Every teacher with their supervisor, the supervisors to choose from, and how many are unassigned. */
  async assignments(actorId: string) {
    const actor = await this.requireAssigner(actorId);
    const org = actor.organizationId as string;
    const [teachers, supervisors, strict] = await Promise.all([this.teacherRows(org), this.eligibleSupervisors(org), this.scope.strict()]);
    return {
      strictScope: strict,
      unassigned: teachers.filter(isUnsupervised).length,
      teachers: teachers.map((t) => ({
        id: t.id,
        name: t.name,
        isActive: t.active,
        supervisor: t.supervisor_id ? { id: t.supervisor_id, name: t.supervisor_name ?? '', isActive: t.supervisor_live === true } : null,
        assignedAt: t.assigned_at?.toISOString() ?? null,
      })),
      supervisors,
    };
  }

  /** { supervisorId: uuid | null, reason? } -- null takes the teacher's supervisor away. */
  async assign(actorId: string, teacherId: string, body: Record<string, unknown>) {
    const actor = await this.requireAssigner(actorId);
    const org = actor.organizationId as string;
    if (!isUuid(teacherId)) throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    const teacher = await this.prisma.teacher.findFirst({ where: { id: teacherId, organizationId: org }, select: { id: true } });
    if (!teacher) throw new CommError(CommErrorCode.TEACHER_FILE_NOT_FOUND, 'teacher not found');
    const supervisorId = body.supervisorId === null ? null : body.supervisorId;
    if (supervisorId !== null && (typeof supervisorId !== 'string' || !isUuid(supervisorId))) {
      throw invalid('supervisorId: a uuid, or null to take the supervisor away');
    }
    const reason = parseReason(body.reason);
    if (supervisorId !== null && !(await this.eligibleSupervisors(org)).some((s) => s.id === supervisorId)) {
      throw invalid('supervisorId: a primary supervisor of the Teachers department');
    }

    const strict = await this.scope.strict();
    const changed = await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${'teacher_supervisor:' + teacher.id}))`;
      const [before] = await tx.$queryRaw<Array<{ supervisor_id: string }>>`
        SELECT supervisor_id::text AS supervisor_id FROM chat.teacher_supervisor_assignment WHERE teacher_id = ${teacher.id}::uuid`;
      const previous = before?.supervisor_id ?? null;
      if (previous === supervisorId) return null;
      if (supervisorId === null) {
        await tx.$executeRaw`DELETE FROM chat.teacher_supervisor_assignment WHERE teacher_id = ${teacher.id}::uuid`;
      } else {
        await tx.$executeRaw`
          INSERT INTO chat.teacher_supervisor_assignment (teacher_id, organization_id, supervisor_id, assigned_by, reason)
          VALUES (${teacher.id}::uuid, ${org}::uuid, ${supervisorId}::uuid, ${actor.actorId}::uuid, ${reason})
          ON CONFLICT (teacher_id) DO UPDATE
             SET supervisor_id = EXCLUDED.supervisor_id, assigned_by = EXCLUDED.assigned_by, reason = EXCLUDED.reason`;
      }
      await this.audit.audit(tx, {
        actorId: actor.actorId,
        action: supervisorId === null ? 'teacher_supervisor.unassigned' : 'teacher_supervisor.assigned',
        entity: 'teacher',
        entityId: teacher.id,
        before: { supervisorId: previous },
        after: { supervisorId },
        reason: reason ?? (supervisorId === null ? 'teacher supervisor removed' : 'teacher supervisor assigned'),
      });
      // With the switch on, the teacher's supervision conversation and trial group
      // seat the new supervisor and let the old one go -- an inactive teacher's
      // too, or their supervisor could never be reassigned and leave the
      // department. Never created here.
      const reseated: string[] = [];
      if (strict) {
        for (const type of [ConversationType.TEACHER_SUPERVISION, ConversationType.TRIAL_GROUP]) {
          const conv = await tx.conversation.findFirst({
            where: {
              organizationId: org,
              archivedAt: null,
              type,
              ...(type === ConversationType.TEACHER_SUPERVISION ? { supervisedTeacherId: teacher.id } : { trialTeacherId: teacher.id }),
            },
            select: { id: true },
          });
          if (!conv) continue;
          if (type === ConversationType.TEACHER_SUPERVISION) await this.supervisionChats.resyncStaffInTx(tx, conv.id, actor.actorId);
          else await this.trialGroups.resyncStaffInTx(tx, conv.id, actor.actorId);
          reseated.push(conv.id);
        }
      }
      return { previous, reseated };
    });

    // RT-009: the previous supervisor's live rooms, once the change has committed.
    // Seats that no longer hold end at the next seat sweep; access already has.
    if (changed && strict && changed.previous && changed.reseated.length > 0) {
      for (const id of changed.reseated) this.revocation.leaveConversation([changed.previous], id);
      await this.revocation.confirmRevoked();
    }
    // The private chat between the teacher and her supervisor exists once she is assigned -- the
    // supervisor is a MEMBER of it, so replying never depends on who wrote first.
    if (supervisorId) await this.conversations.ensureDirects(supervisorId, [teacher.id]);
    return { teacherId: teacher.id, supervisorId };
  }

  /**
   * The live supervision conversations and trial groups re-seated by the
   * switch (or only `only`): on, each keeps its teacher's own supervisor and
   * the Teachers Manager -- an inactive teacher's too; off, the whole
   * department again, for active teachers only, exactly as main's sync keeps
   * them (an inactive teacher's conversation is left as it is). One
   * conversation's failure does not stop the rest; it is returned.
   */
  async reseatAll(only?: readonly string[]): Promise<{ reseated: number; failed: Array<{ id: string; error: string }> }> {
    const strict = await this.scope.strict();
    const rows = await this.prisma.$queryRaw<Array<{ id: string; type: string }>>`
      SELECT c.id::text AS id, c.type
        FROM chat.conversation c
        JOIN chat.teacher t ON t.id = coalesce(c.supervised_teacher_id, c.trial_teacher_id)
       WHERE c.archived_at IS NULL AND c.type IN ('teacher_supervision', 'trial_group')
         AND (${strict}::boolean OR (t.is_active AND t.left_at IS NULL))
         AND (${only ? [...only] : null}::uuid[] IS NULL OR c.id = ANY (${only ? [...only] : null}::uuid[]))
       ORDER BY c.id`;
    let reseated = 0;
    const failed: Array<{ id: string; error: string }> = [];
    for (const c of rows) {
      try {
        const { removed } = await this.prisma.$transaction((tx) =>
          c.type === ConversationType.TEACHER_SUPERVISION
            ? this.supervisionChats.resyncStaffInTx(tx, c.id)
            : this.trialGroups.resyncStaffInTx(tx, c.id),
        );
        // RT-009: the staff who lost their place leave the live room.
        if (removed.length > 0) {
          this.revocation.leaveConversation(removed, c.id);
          await this.revocation.confirmRevoked();
        }
        reseated += 1;
      } catch (e) {
        failed.push({ id: c.id, error: (e as Error).message });
      }
    }
    return { reseated, failed };
  }

  /**
   * reseatAll, when the switch differs from the one the last COMPLETE re-seat
   * followed (chat.config 'teacher_supervisor.reseated_strict': absent reads as
   * off, the state before PD-35; null while a re-seat is under way, so a
   * restart part-way runs it again). Called at boot when the boot changed the
   * switch, at worker start and on every seat sweep:
   *   a change   every conversation, once, said once;
   *   failures   only those conversations again, each with its own backoff
   *              (1 min doubling to 1 h); logged when the failing set changes.
   */
  async reseatIfChanged(): Promise<{ reseated: number; failed: Array<{ id: string; error: string }> } | null> {
    const [row] = await this.prisma.$queryRaw<Array<{ strict: boolean; reseated: string }>>`
      SELECT chat.teacher_scope_strict() AS strict,
             coalesce((SELECT value::text FROM chat.config WHERE key = ${RESEATED_KEY}), 'false') AS reseated`;
    if (!row) return null;
    const followed = row.reseated === 'true' ? true : row.reseated === 'false' ? false : null;
    if (followed === row.strict) {
      this.retry = null;
      return null;
    }
    const now = Date.now();
    if (this.retry?.strict === row.strict) {
      const due = [...this.retry.due].filter(([, d]) => d.at <= now).map(([id]) => id);
      if (due.length === 0) return null;
      return this.settle(row.strict, due, await this.reseatAll(due), now);
    }
    this.log.warn(`teacher supervisor scope is ${row.strict ? 'strict' : 'department-wide'}; re-seating supervision conversations and trial groups`);
    await this.writeReseated(null);
    this.retry = null;
    return this.settle(row.strict, null, await this.reseatAll(), now);
  }

  /** PD-35: a boot that turned the switch over re-seats before the first sweep. */
  async onApplicationBootstrap(): Promise<void> {
    if (!this.scope.changedAtBoot) return;
    await this.reseatIfChanged().catch((e: unknown) =>
      this.log.error(`teacher supervisor reseat at boot failed: ${(e as Error).message}; the worker retries`),
    );
  }

  private settle(
    strict: boolean,
    attempted: readonly string[] | null,
    result: { reseated: number; failed: Array<{ id: string; error: string }> },
    now: number,
  ) {
    const tried = attempted ? new Set(attempted) : null;
    const due = new Map<string, { attempts: number; at: number }>();
    // A retry pass keeps the conversations that were not due yet.
    for (const [id, d] of this.retry?.due ?? []) if (tried && !tried.has(id)) due.set(id, d);
    for (const f of result.failed) {
      const attempts = (this.retry?.due.get(f.id)?.attempts ?? 0) + 1;
      due.set(f.id, { attempts, at: now + Math.min(RETRY_BASE_MS * 2 ** (attempts - 1), RETRY_MAX_MS) });
    }
    if (due.size === 0) {
      this.retry = null;
      return this.writeReseated(strict).then(() => result);
    }
    const key = [...due.keys()].sort().join(',');
    if (key !== this.retry?.logged) {
      const detail = result.failed.map((f) => `${f.id}: ${f.error}`).join('; ');
      this.log.error(`teacher supervisor reseat: ${due.size} conversation(s) not re-seated; retried alone with backoff (${detail})`);
    }
    this.retry = { strict, due, logged: key };
    return Promise.resolve(result);
  }

  private async writeReseated(strict: boolean | null): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO chat.config (key, value, scope, description)
      VALUES (${RESEATED_KEY}, ${JSON.stringify(strict)}::jsonb, 'teachers',
              'PD-35: the strict switch the last complete re-seat followed (null while one is under way).')
      ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
  }

  // ------------------------------------------------------------------
  // Joining a group
  // ------------------------------------------------------------------

  /**
   * The groups the caller may join to support their teachers -- titles and who
   * they are about, never a message. `teacherId` narrows to one teacher; `q`
   * matches the group's title, a child's name or the teacher's name.
   */
  async joinCandidates(actorId: string, query: { teacherId?: string; q?: string }) {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied('staff only');
    if (query.teacherId !== undefined && !isUuid(query.teacherId)) throw invalid('teacherId: a uuid');
    const q = typeof query.q === 'string' && query.q.trim() ? `%${query.q.trim().replace(/[%_\\]/g, '\\$&')}%` : null;
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; type: string; title: string | null; teacher_id: string; teacher_name: string; learners: string[] | null; last_activity_at: Date | null; member: boolean; seated: boolean }>
    >`
      WITH mine AS (
        SELECT t AS teacher_id FROM chat.staff_supervised_teacher_ids(${actor.actorId}::uuid, now()) t
         WHERE ${query.teacherId ?? null}::uuid IS NULL OR t = ${query.teacherId ?? null}::uuid
      ), groups AS (
        SELECT c.id, c.type, c.title, l.teacher_id, c.last_activity_at
          FROM chat.conversation c JOIN chat.learner l ON l.id = c.learner_id
         WHERE c.type = 'student_group' AND c.archived_at IS NULL AND l.teacher_id IN (SELECT teacher_id FROM mine)
        UNION
        SELECT c.id, c.type, c.title, l.teacher_id, c.last_activity_at
          FROM chat.conversation c
          JOIN chat.conversation_learner cl ON cl.conversation_id = c.id
          JOIN chat.learner l ON l.id = cl.learner_id
         WHERE c.type = 'family_group' AND c.archived_at IS NULL AND l.teacher_id IN (SELECT teacher_id FROM mine)
        UNION
        SELECT c.id, c.type, c.title, coalesce(c.supervised_teacher_id, c.trial_teacher_id), c.last_activity_at
          FROM chat.conversation c
         WHERE c.type IN ('teacher_supervision', 'trial_group') AND c.archived_at IS NULL
           AND coalesce(c.supervised_teacher_id, c.trial_teacher_id) IN (SELECT teacher_id FROM mine)
      )
      SELECT g.id::text AS id, g.type, g.title, g.teacher_id::text AS teacher_id, t.name AS teacher_name,
             (SELECT array_agg(DISTINCT x.name ORDER BY x.name) FROM chat.learner x
               WHERE x.id = (SELECT c.learner_id FROM chat.conversation c WHERE c.id = g.id)
                  OR x.id IN (SELECT cl.learner_id FROM chat.conversation_learner cl WHERE cl.conversation_id = g.id)) AS learners,
             g.last_activity_at,
             EXISTS (SELECT 1 FROM chat.conversation_member m
                      WHERE m.conversation_id = g.id AND m.actor_id = ${actor.actorId}::uuid AND m.left_at IS NULL) AS member,
             EXISTS (SELECT 1 FROM chat.conversation_seat st
                      WHERE st.conversation_id = g.id AND st.staff_id = ${actor.actorId}::uuid AND st.left_at IS NULL) AS seated
        FROM groups g JOIN chat.teacher t ON t.id = g.teacher_id
       WHERE ${q}::text IS NULL OR g.title ILIKE ${q} OR t.name ILIKE ${q}
          OR EXISTS (SELECT 1 FROM chat.learner x
                      WHERE (x.id = (SELECT c.learner_id FROM chat.conversation c WHERE c.id = g.id)
                             OR x.id IN (SELECT cl.learner_id FROM chat.conversation_learner cl WHERE cl.conversation_id = g.id))
                        AND x.name ILIKE ${q})
       ORDER BY g.last_activity_at DESC NULLS LAST
       LIMIT ${CANDIDATE_LIMIT}`;
    return {
      groups: rows.map((r) => ({
        conversationId: r.id,
        type: r.type,
        title: r.title,
        teacher: { id: r.teacher_id, name: r.teacher_name },
        learners: r.learners ?? [],
        lastActivityAt: r.last_activity_at?.toISOString() ?? null,
        // A member in their own right has nothing to join; a seat holder may leave.
        membership: r.seated ? 'seated' : r.member ? 'member' : 'none',
      })),
    };
  }

  /**
   * PD-44: the Dashboard's teachers tile -- `assignments`' own `unassigned`
   * (the Teachers tab's banner), over the same rows (teacherRows) and the same
   * rule (isUnsupervised). It comes to whom the tab shows: the super admin and
   * the Teachers Manager. Other staff get no tile; non-staff are refused.
   */
  async dashboardCounts(actorId: string): Promise<DashboardTile[]> {
    const actor = await this.assignerOrNone(actorId);
    if (!actor) return [];
    const org = actor.organizationId as string;
    // The page shows the Teachers tab only with a Teachers department in view.
    if (!(await this.prisma.department.findFirst({ where: { organizationId: org, kind: 'teachers' }, select: { id: true } }))) return [];
    const teachers = await this.teacherRows(org);
    return [dashboardTile('teachers.unsupervised', teachers.filter(isUnsupervised).length)];
  }

  /** Every teacher of the organization with their supervisor, and whether that supervisor still supervises. */
  private teacherRows(org: string) {
    return this.prisma.$queryRaw<TeacherRow[]>`
        SELECT t.id::text AS id, t.name, (t.is_active AND t.left_at IS NULL) AS active,
               a.supervisor_id::text AS supervisor_id, s.name AS supervisor_name, a.assigned_at,
               -- A supervisor who left, or left the department, supervises no one.
               (s.is_active AND s.left_at IS NULL AND EXISTS (
                  SELECT 1 FROM chat.department_member m JOIN chat.department d ON d.id = m.department_id
                   WHERE m.staff_id = s.id AND m.position = 'supervisor' AND d.kind = 'teachers')) AS supervisor_live
          FROM chat.teacher t
          LEFT JOIN chat.teacher_supervisor_assignment a ON a.teacher_id = t.id
          LEFT JOIN chat.staff s ON s.id = a.supervisor_id
         WHERE t.organization_id = ${org}::uuid
         ORDER BY (t.is_active AND t.left_at IS NULL) DESC, t.name`;
  }

  // ------------------------------------------------------------------

  private async requireAssigner(actorId: string): Promise<Actor> {
    const actor = await this.assignerOrNone(actorId);
    if (!actor) throw denied('teachers are assigned to supervisors by the Teachers Manager');
    return actor;
  }

  /** The assigner, or null for other staff (PD-44: no tile); anyone not live staff is refused. */
  private async assignerOrNone(actorId: string): Promise<Actor | null> {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied('staff only');
    if (actor.staffRole === StaffRole.SUPER_ADMIN) return actor;
    const [{ manager }] = await this.prisma.$queryRaw<Array<{ manager: boolean }>>`
      SELECT EXISTS (SELECT 1 FROM chat.department d
                      WHERE d.kind = 'teachers' AND d.organization_id = ${actor.organizationId}::uuid
                        AND d.manager_id = ${actor.actorId}::uuid) AS manager`;
    return manager && actor.staffRole === StaffRole.MANAGER ? actor : null;
  }

  private async inTeachersDepartment(actor: Actor): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<Array<{ role: string | null }>>`
      SELECT chat.teachers_department_role(${actor.actorId}::uuid) AS role`;
    return !!row?.role;
  }

  /** The live primary supervisors of the organization's Teachers department. */
  private eligibleSupervisors(organizationId: string) {
    return this.prisma.$queryRaw<Array<{ id: string; name: string }>>`
      SELECT s.id::text AS id, s.name
        FROM chat.department_member m
        JOIN chat.department d ON d.id = m.department_id
        JOIN chat.staff s ON s.id = m.staff_id
       WHERE d.kind = 'teachers' AND d.organization_id = ${organizationId}::uuid
         AND m.position = 'supervisor' AND s.is_active AND s.left_at IS NULL
       ORDER BY s.name`;
  }
}

function parseReason(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  if (typeof v !== 'string') throw invalid('reason: text');
  const t = v.trim();
  if (!t) return null;
  if (t.length > REASON_MAX) throw invalid(`reason: at most ${REASON_MAX} characters`);
  return t;
}

