/**
 * Shared read state for a supervisor's chats (owner, 2026-12-21).
 *
 * A primary supervisor and the people who hold her chats for her -- a substitute under a live shift handover, and her
 * standing backup supervisors (chat.supervisor_backup, no handover needed) -- are, for those chats, one reader: if any of
 * them reads a chat or replies in it, it is no longer unread for the others. They used to be separate readers with
 * separate positions (the primary a member counted from receipts, the others counted from their own cursor), so a chat
 * one had answered stayed unread for the rest until each opened it.
 *
 * Written at the moment of the read or the reply, in the same transaction, onto each side's own read position: the counts
 * stay what they were (receipts for a member, a cursor for the others) and nothing stale is left when a handover ends. A
 * message that arrives afterwards is above every position: unread for all, as normal. The operations manager and the super
 * admin are not part of the group and keep their own position.
 */
import { Prisma } from '@prisma/client';
import { responsibleSupervisors } from '../conversations/responsible-supervisor';

interface Tx {
  $queryRaw<T = unknown>(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<T>;
  $executeRaw(query: TemplateStringsArray | Prisma.Sql, ...values: unknown[]): Promise<number>;
}

/**
 * The other people who share `actorId`'s read state in this chat: the chat's responsible supervisor, every substitute
 * holding it under a LIVE handover and every standing backup of that supervisor -- when `actorId` is one of them -- minus
 * the actor. Empty for anyone else (managers, the super admin, staff with no part in it).
 */
export async function sharedReadPartners(db: Pick<Tx, '$queryRaw'>, conversationId: string, actorId: string): Promise<string[]> {
  const primary = (await responsibleSupervisors(db, [conversationId])).get(conversationId);
  if (!primary) return [];
  const rows = await db.$queryRaw<Array<{ id: string }>>`
    SELECT ${primary}::uuid::text AS id
    UNION
    SELECT h.substitute_staff_id::text
      FROM chat.shift_handover h
     WHERE h.primary_staff_id = ${primary}::uuid AND h.ended_at IS NULL
       AND chat.handover_primary(h.substitute_staff_id, ${conversationId}::uuid, now()) = ${primary}::uuid
    UNION
    SELECT b.backup_id::text
      FROM chat.supervisor_backup b
     WHERE b.primary_id = ${primary}::uuid AND b.ended_at IS NULL
       AND chat.backup_is_active(b.primary_id, b.backup_id, now())`;
  const group = rows.map((r) => r.id);
  return group.includes(actorId) ? group.filter((id) => id !== actorId) : [];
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
