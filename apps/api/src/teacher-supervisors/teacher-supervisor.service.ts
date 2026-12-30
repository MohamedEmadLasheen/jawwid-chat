import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { anyMatch, nameMatch } from '../search/search-query';
import { PrismaService } from '../platform/prisma.service';
import { CommError, CommErrorCode } from '../platform/errors';
import type { Actor } from '../platform/types';
import { ConversationService, isUuid } from '../communication/conversations/conversation.service';
import { SeatPolicyRegistry } from '../communication/seats/seat-policy';
import { ActorKind, StaffRole } from '../communication/contracts/vocab';

/** The reason the Teachers manager sits in a group of a child their teacher teaches (chat.seat_reason). */
export const SUPERVISION_SEAT = 'supervision';

const CANDIDATE_LIMIT = 200;

const denied = (reason: string) => new CommError(CommErrorCode.TEACHER_FILE_DENIED, reason);
const invalid = (reason: string) => new CommError(CommErrorCode.VALIDATION, reason, 400);

/**
 * The 'supervision' seat. A teacher has no single supervisor: the whole Teachers
 * department reaches every teacher (chat.staff_teacher_scope = 'team'). A CHILD's
 * group is narrower: only the Teachers manager and the super admin may join,
 * visibly, a Student Group or family group of a child a teacher teaches, or a
 * teacher's supervision / trial group -- through the seat primitive
 * (ConversationSeatService). Anyone else is refused.
 */
@Injectable()
export class TeacherSupervisorService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly conversations: ConversationService,
    private readonly seats: SeatPolicyRegistry,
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
          reason: 'only the Teachers Manager joins a child\'s group; ask the Teachers Manager',
        };
      },
      roleLabel: (actor) => (actor.staffRole === StaffRole.SUPER_ADMIN ? 'super_admin' : 'manager'),
    });
  }

  /**
   * The groups of a child's teacher the caller may join: the Teachers manager and the super admin -- titles and who
   * they are about, never a message. `teacherId` narrows to one teacher; `q`
   * matches the group's title, a child's name or the teacher's name.
   */
  async joinCandidates(actorId: string, query: { teacherId?: string; q?: string }) {
    const actor = await this.conversations.requireActor(actorId);
    if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied('staff only');
    if (query.teacherId !== undefined && !isUuid(query.teacherId)) throw invalid('teacherId: a uuid');
    const text = typeof query.q === 'string' ? query.q.trim().slice(0, 80) : '';
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; type: string; title: string | null; teacher_id: string; teacher_name: string; learners: string[] | null; last_activity_at: Date | null; member: boolean; seated: boolean }>
    >`
      WITH mine AS (
        SELECT t.id AS teacher_id FROM chat.teacher t
         WHERE t.organization_id = ${actor.organizationId}::uuid
           AND chat.staff_teacher_scope(${actor.actorId}::uuid, t.id, now()) IN ('super_admin', 'manager')
           AND (${query.teacherId ?? null}::uuid IS NULL OR t.id = ${query.teacherId ?? null}::uuid)
      ), groups AS (
        SELECT c.id, c.type, c.title, coalesce(sj.teacher_id, l.teacher_id) AS teacher_id, c.last_activity_at
          FROM chat.conversation c JOIN chat.learner l ON l.id = c.learner_id
          LEFT JOIN chat.learner_subject sj ON sj.id = c.subject_id
         WHERE c.type = 'student_group' AND c.archived_at IS NULL AND coalesce(sj.teacher_id, l.teacher_id) IN (SELECT teacher_id FROM mine)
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
       WHERE ${anyMatch(text, (m) => [nameMatch(Prisma.sql`g.title`, m), nameMatch(Prisma.sql`t.name`, m)])}
          OR EXISTS (SELECT 1 FROM chat.learner x
                      WHERE (x.id = (SELECT c.learner_id FROM chat.conversation c WHERE c.id = g.id)
                             OR x.id IN (SELECT cl.learner_id FROM chat.conversation_learner cl WHERE cl.conversation_id = g.id))
                        AND ${anyMatch(text, (m) => [nameMatch(Prisma.sql`x.name`, m)])} AND ${text} <> '')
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

  private async inTeachersDepartment(actor: Actor): Promise<boolean> {
    const [row] = await this.prisma.$queryRaw<Array<{ role: string | null }>>`
      SELECT chat.teachers_department_role(${actor.actorId}::uuid) AS role`;
    return !!row?.role;
  }
}
