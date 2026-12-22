import type { PrismaService } from '../../platform/prisma.service';

/**
 * WHO A FAMILY IS SHOWN, when a staff member is standing in for a supervisor (owner, 2026-12-09).
 *
 * A parent or a student never learns that a supervisor is covered: every surface names the ORIGINAL supervisor, exactly as
 * if no cover existed -- on a message (PD-61), on a call, in a call's history. Staff keep the truth.
 *
 * Two mechanisms can put one staff member in another's place in a conversation, and either one masks:
 *   - a shift handover (PD-61): `chat.shift_handover` names the primary she holds (a group's responsible supervisor, or the
 *     holder of a private chat with a parent);
 *   - a supervisor cover (PD-33): `chat.supervisor_cover` (its window and its end) names the backup of a supervisor who is a principal of the
 *     conversation (a staff member of it, or the supervisor of its child).
 *
 * One query for a whole set of staff in one conversation. A staff member who stands in for nobody here is absent from the
 * result. The answer is only ever the supervisor's id; names, roles and flags are read from the supervisor's own row.
 *
 * `at` is the moment asked about -- now for what is being written or delivered, a message's own time for one written
 * before covers were stamped (the row cannot be rewritten, so a family's read masks it). Always this one function.
 */
export async function displayedAsPrimary(
  prisma: Pick<PrismaService, '$queryRaw'>,
  conversationId: string,
  staffIds: readonly string[],
  at: Date = new Date(),
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return out;
  const rows = await prisma.$queryRaw<Array<{ staff_id: string; primary_id: string }>>`
    WITH conv AS (
      SELECT c.id, c.type, c.family_id,
             COALESCE(chat.conversation_responsible_supervisor(c.id), (
               SELECT CASE WHEN count(*) = 1 THEN min(cm.actor_id::text)::uuid END
                 FROM chat.conversation_member cm
                 JOIN chat.staff s ON s.id = cm.actor_id AND s.is_active AND s.left_at IS NULL
                WHERE c.type = 'direct' AND c.family_id IS NOT NULL
                  AND cm.conversation_id = c.id AND cm.actor_kind = 'staff' AND cm.left_at IS NULL)) AS holder_id
        FROM chat.conversation c WHERE c.id = ${conversationId}::uuid
    ), principals AS (
      SELECT cm.actor_id AS staff_id
        FROM chat.conversation_member cm
       WHERE cm.conversation_id = ${conversationId}::uuid AND cm.left_at IS NULL AND cm.actor_kind = 'staff'
      UNION
      SELECT ls.supervisor_id
        FROM chat.conversation c JOIN chat.learner_supervision ls ON ls.learner_id = c.learner_id
       WHERE c.id = ${conversationId}::uuid AND c.type = 'student_group'
      UNION
      SELECT ls.supervisor_id
        FROM chat.conversation_learner cl JOIN chat.learner_supervision ls ON ls.learner_id = cl.learner_id
       WHERE cl.conversation_id = ${conversationId}::uuid
    ), stands_in AS (
      -- a shift handover (PD-61): the substitute holds what the primary holds, from its start to its end
      SELECT h.substitute_staff_id AS staff_id, h.primary_staff_id AS primary_id, h.created_at AS since
        FROM chat.shift_handover h JOIN conv ON conv.holder_id = h.primary_staff_id
       WHERE h.substitute_staff_id::text = ANY(${ids}::text[])
         AND h.created_at <= ${at}::timestamptz AND (h.ended_at IS NULL OR h.ended_at > ${at}::timestamptz)
      UNION ALL
      -- a supervisor cover (PD-33): the backup of a supervisor who is a principal of the conversation, for the cover's window
      SELECT sc.backup_id, sc.primary_id, sc.starts_at
        FROM chat.supervisor_cover sc JOIN principals p ON p.staff_id = sc.primary_id
       WHERE sc.backup_id::text = ANY(${ids}::text[])
         AND sc.starts_at <= ${at}::timestamptz AND coalesce(sc.ended_at, sc.ends_at) > ${at}::timestamptz
      UNION ALL
      -- a standing backup link (owner, 2026-12-22): the backup of a supervisor who is a principal of the conversation answers
      -- as her, while the link is live and she is not herself a member of the chat
      SELECT b.backup_id, b.primary_id, b.created_at
        FROM chat.supervisor_backup b JOIN principals p ON p.staff_id = b.primary_id
       WHERE b.backup_id::text = ANY(${ids}::text[]) AND b.ended_at IS NULL
         AND chat.backup_is_active(b.primary_id, b.backup_id, ${at}::timestamptz)
         AND NOT EXISTS (SELECT 1 FROM chat.conversation_member bm
                          WHERE bm.conversation_id = ${conversationId}::uuid AND bm.actor_id = b.backup_id
                            AND bm.actor_kind = 'staff' AND bm.left_at IS NULL)
    )
    SELECT DISTINCT ON (staff_id) staff_id::text AS staff_id, primary_id::text AS primary_id
      FROM stands_in ORDER BY staff_id, since`;
  for (const r of rows) if (r.primary_id !== r.staff_id) out.set(r.staff_id, r.primary_id);
  return out;
}

/**
 * A system line whose body is `{"kind":"cover.started|extended|ended", ...}` -- "X is covering Y". The body is written as
 * `JSON.stringify({ kind, ...payload })`, so the kind is always its first key.
 */
export const COVER_LINE_PREFIX = '{"kind":"cover.';

export function isCoverLine(message: { type: string; body: string | null }): boolean {
  return message.type === 'system' && typeof message.body === 'string' && message.body.startsWith(COVER_LINE_PREFIX);
}
