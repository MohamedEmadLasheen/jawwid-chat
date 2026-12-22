/**
 * Who "the supervisor" of a conversation is, for PD-61's per-message choice of the name a message is shown under.
 *
 *   - a family / student group: the learner's responsible supervisor (chat.conversation_responsible_supervisor);
 *   - a parent-facing private chat (a direct that has a family): the ONE live staff member who holds it -- the person
 *     the parent is talking to. A direct with no family (staff-to-staff, teacher-to-staff) has none: nobody speaks as
 *     anybody there.
 *
 * One query for any number of conversations, usable inside a transaction (the same helper stamps a message and
 * decides whether the composer offers the choice, so the two cannot disagree).
 */
export interface RawQuery {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): Promise<T>;
}

export async function responsibleSupervisors(db: RawQuery, conversationIds: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (conversationIds.length === 0) return out;
  const rows = await db.$queryRaw<Array<{ id: string; sup: string | null }>>`
    SELECT c.id::text AS id,
           COALESCE(
             chat.conversation_responsible_supervisor(c.id)::text,
             (SELECT CASE WHEN count(*) = 1 THEN min(cm.actor_id::text) END
                FROM chat.conversation_member cm
                JOIN chat.staff s ON s.id = cm.actor_id AND s.is_active AND s.left_at IS NULL
               WHERE c.type = 'direct' AND c.family_id IS NOT NULL
                 AND cm.conversation_id = c.id AND cm.actor_kind = 'staff' AND cm.left_at IS NULL)
           ) AS sup
      FROM chat.conversation c
     WHERE c.id = ANY(${[...conversationIds]}::uuid[])`;
  for (const r of rows) if (r.sup) out.set(r.id, r.sup);
  return out;
}

/**
 * Who HOLDS each conversation for the purpose of the shared read state (a handover substitute and a standing backup read
 * the chats of the person they stand in for as one reader with her): everyone `responsibleSupervisors` names, plus the one
 * live staff member of a supervisor's private chat with a TEACHER (a direct with no family and a teacher in it) -- the chat
 * a substitute or backup also holds (DEC-25; chat.handover_primary agrees). `responsibleSupervisors` itself stays as it is:
 * nobody speaks as anybody in a teacher chat, so the name a message is shown under is never decided from this.
 */
export async function holdingSupervisors(db: RawQuery, conversationIds: readonly string[]): Promise<Map<string, string>> {
  const out = await responsibleSupervisors(db, conversationIds);
  const rest = conversationIds.filter((id) => !out.has(id));
  if (rest.length === 0) return out;
  const rows = await db.$queryRaw<Array<{ id: string; sup: string }>>`
    SELECT c.id::text AS id, min(cm.actor_id::text) AS sup
      FROM chat.conversation c
      JOIN chat.conversation_member cm ON cm.conversation_id = c.id AND cm.actor_kind = 'staff' AND cm.left_at IS NULL
      JOIN chat.staff s ON s.id = cm.actor_id AND s.is_active AND s.left_at IS NULL
     WHERE c.id = ANY(${[...rest]}::uuid[]) AND c.type = 'direct' AND c.family_id IS NULL
       AND EXISTS (SELECT 1 FROM chat.conversation_member t
                    WHERE t.conversation_id = c.id AND t.actor_kind = 'teacher' AND t.left_at IS NULL)
     GROUP BY c.id
    HAVING count(*) = 1`;
  for (const r of rows) out.set(r.id, r.sup);
  // Owner, 2026-12-22: a staff-to-staff private chat is held too, by whichever of its two members is being covered right now
  // (a live shift handover or a live backup link). If both are covered, the lower id holds it (one primary per chat).
  const still = rest.filter((id) => !out.has(id));
  if (still.length === 0) return out;
  const staffRows = await db.$queryRaw<Array<{ id: string; sup: string }>>`
    SELECT c.id::text AS id, min(cm.actor_id::text) AS sup
      FROM chat.conversation c
      JOIN chat.conversation_member cm ON cm.conversation_id = c.id AND cm.actor_kind = 'staff' AND cm.left_at IS NULL
      JOIN chat.staff s ON s.id = cm.actor_id AND s.is_active AND s.left_at IS NULL
     WHERE c.id = ANY(${[...still]}::uuid[]) AND c.type = 'direct' AND c.family_id IS NULL
       AND (EXISTS (SELECT 1 FROM chat.shift_handover h WHERE h.primary_staff_id = cm.actor_id AND h.ended_at IS NULL)
            OR EXISTS (SELECT 1 FROM chat.supervisor_backup b
                        WHERE b.primary_id = cm.actor_id AND b.ended_at IS NULL
                          AND chat.backup_is_active(b.primary_id, b.backup_id, now())))
     GROUP BY c.id`;
  for (const r of staffRows) out.set(r.id, r.sup);
  return out;
}
