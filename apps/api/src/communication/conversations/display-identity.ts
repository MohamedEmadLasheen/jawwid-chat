import type { PrismaService } from '../../platform/prisma.service';

/**
 * WHO A FAMILY IS SHOWN, when a staff member is standing in for a supervisor (owner, 2026-12-09).
 *
 * A parent or a student never learns that a supervisor is covered: every surface names the ORIGINAL supervisor, exactly as
 * if no cover existed -- on a message (PD-61), on a call, in a call's history. Staff keep the truth.
 *
 * Two mechanisms can put one staff member in another's place in a conversation, and either one masks:
 *   - a shift handover (PD-61): `chat.active_substitution(substitute, conversation)` names the primary she holds;
 *   - a live supervisor cover (PD-33): `chat.live_covers` names the backup of a supervisor who is a principal of the
 *     conversation (a staff member of it, or the supervisor of its child).
 *
 * One query for a whole set of staff in one conversation. A staff member who stands in for nobody here is absent from the
 * result. The answer is only ever the supervisor's id; names, roles and flags are read from the supervisor's own row.
 */
export async function displayedAsPrimary(
  prisma: Pick<PrismaService, '$queryRaw'>,
  conversationId: string,
  staffIds: readonly string[],
): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const ids = [...new Set(staffIds)];
  if (ids.length === 0) return out;

  const handover = await prisma
    .$queryRaw<Array<{ staff_id: string; primary_id: string | null }>>`
      SELECT s AS staff_id, chat.active_substitution(s::uuid, ${conversationId}::uuid, now()) AS primary_id
        FROM unnest(${ids}::text[]) AS s`
    .catch(() => []);
  for (const r of handover) if (r.primary_id && r.primary_id !== r.staff_id) out.set(r.staff_id, r.primary_id);

  const left = ids.filter((id) => !out.has(id));
  if (left.length === 0) return out;
  const covers = await prisma
    .$queryRaw<Array<{ backup_id: string; primary_id: string }>>`
      WITH principals AS (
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
         WHERE cl.conversation_id = ${conversationId}::uuid)
      SELECT DISTINCT ON (lc.backup_id) lc.backup_id::text AS backup_id, lc.primary_id::text AS primary_id
        FROM principals p JOIN chat.live_covers(now()) lc ON lc.primary_id = p.staff_id
       WHERE lc.backup_id::text = ANY(${left}::text[])
       ORDER BY lc.backup_id, lc.ends_at`
    .catch(() => []);
  for (const r of covers) if (r.primary_id !== r.backup_id) out.set(r.backup_id, r.primary_id);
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
