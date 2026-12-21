/**
 * Shared read state under a shift handover (owner, 2026-12-21).
 *
 * A primary supervisor and the substitute who holds her chats are, for those chats, one reader: if either reads a
 * chat or replies in it, it is no longer unread for the other. They used to be two readers with separate positions
 * (the primary a member counted from receipts, the substitute counted from her own cursor), so a chat the primary had
 * answered stayed unread for the backup and the other way round, until each opened it.
 *
 * Written at the moment of the read or the reply, in the same transaction, onto each side's own read position:
 * the counts stay what they were (receipts for a member, a cursor for a substitute) and need no change, and nothing
 * stale is left behind when the handover ends. A message that arrives afterwards is above both positions: unread for
 * both, as normal. The operations manager and the super admin are not part of the pair and keep their own position.
 */
import { Prisma } from '@prisma/client';

interface Tx {
  $queryRaw<T = unknown>(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<number>;
}

/**
 * The other people who share `actorId`'s read state in this chat: the primary and every substitute holding it under a
 * LIVE handover, minus the actor. Empty for anyone else, and for any chat not under a live handover.
 */
export async function handoverReadPartners(db: Pick<Tx, '$queryRaw'>, conversationId: string, actorId: string): Promise<string[]> {
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    WITH primary_of AS (
      SELECT p.id FROM (
        SELECT h.primary_staff_id AS id
          FROM chat.shift_handover h
         WHERE h.primary_staff_id = ${actorId}::uuid AND h.ended_at IS NULL
           AND EXISTS (SELECT 1 FROM chat.shift_handover x
                        WHERE x.primary_staff_id = h.primary_staff_id AND x.ended_at IS NULL
                          AND chat.handover_primary(x.substitute_staff_id, ${conversationId}::uuid, now()) = h.primary_staff_id)
        UNION
        SELECT chat.handover_primary(${actorId}::uuid, ${conversationId}::uuid, now()) AS id
      ) p WHERE p.id IS NOT NULL
    )
    SELECT id::text AS id FROM primary_of
    UNION
    SELECT h.substitute_staff_id::text
      FROM chat.shift_handover h
      JOIN primary_of po ON po.id = h.primary_staff_id
     WHERE h.ended_at IS NULL
       AND chat.handover_primary(h.substitute_staff_id, ${conversationId}::uuid, now()) = h.primary_staff_id`;
  return rows.map((r) => r.id).filter((id) => id !== actorId);
}

/**
 * Put `staffIds` at "read up to `seq`" in this chat: their cursor, and any receipt of theirs at or below it. Forward
 * only. Returns the ones whose cursor actually moved (the caller tells their devices).
 */
export async function readStaffUpTo(tx: Tx, conversationId: string, staffIds: readonly string[], seq: bigint): Promise<string[]> {
  if (staffIds.length === 0) return [];
  const ids = [...staffIds];
  await tx.$executeRaw`
    INSERT INTO chat.conversation_participant_state (conversation_id, actor_id)
    SELECT ${conversationId}::uuid, a FROM unnest(${ids}::uuid[]) AS a
    ON CONFLICT (conversation_id, actor_id) DO NOTHING`;
  const moved = await tx.$queryRaw<Array<{ id: string }>>`
    UPDATE chat.conversation_participant_state
       SET last_read_at = now(),
           last_read_seq = ${seq},
           last_delivered_seq = GREATEST(last_delivered_seq, ${seq})
     WHERE conversation_id = ${conversationId}::uuid AND actor_id = ANY(${ids}::uuid[]) AND last_read_seq < ${seq}
    RETURNING actor_id::text AS id`;
  await tx.$executeRaw`
    UPDATE chat.message_receipt r
       SET state = 'read', read_at = now(), delivered_at = coalesce(r.delivered_at, now())
      FROM chat.message m
     WHERE r.message_id = m.id AND r.actor_id = ANY(${ids}::uuid[])
       AND m.conversation_id = ${conversationId}::uuid AND m.seq <= ${seq}
       AND r.state <> 'read'`;
  return moved.map((r) => r.id);
}
