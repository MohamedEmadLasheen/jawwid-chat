import type { PrismaService } from '../../platform/prisma.service';
import { blockersAmong, hideableByBlock } from '../../platform/blocks';

type Db = Pick<PrismaService, '$queryRaw'>;

/**
 * WHO HEARS A PUBLISHED MESSAGE (a push and, with PD-34, a Notification Center
 * entry). The single source of that answer, used when the message is fanned
 * out (OutboxWorker.notifyNewMessage) AND again just before a deferred push is
 * sent (NotificationPipeline.guardDueMessages), so the two can never disagree.
 *
 *   - every live member, except member rows a seat opened (PD-35: a seat is
 *     presence, never charge);
 *   - plus each open seat's holder, but only while
 *     chat.staff_conversation_access still holds for them (PD-35 P2-3);
 *   - plus each live substitute of the group (PD-61);
 *   - never the author;
 *   - an away supervisor is replaced by the backup covering for them, once
 *     per person (PD-33);
 *   - in a department room (PD-35 B6), only those still in its department --
 *     chat.department_room_party, live: a member row the sweep has not yet
 *     ended reaches no one;
 *   - PD-57: for the author's text, image, video, voice or file message
 *     (`opts.messageType`), never anyone who blocked the author -- no push and
 *     no Notification Center entry. A system or card message (lesson cards,
 *     schedule, cancellations) reaches them all the same (D-6 exception 2).
 */
export async function messageAudience(
  db: Db,
  conversationId: string,
  authorId: string | null,
  opts: { messageType?: string | null } = {},
): Promise<string[]> {
  const live = await db.$queryRaw<Array<{ actor_id: string; seat_row: boolean }>>`
    SELECT cm.actor_id::text AS actor_id,
           EXISTS (SELECT 1 FROM chat.conversation_seat st WHERE st.member_id = cm.id AND st.left_at IS NULL) AS seat_row
      FROM chat.conversation_member cm
     WHERE cm.conversation_id = ${conversationId}::uuid AND cm.left_at IS NULL`;
  const seats = await db.$queryRaw<Array<{ staff_id: string }>>`
    SELECT st.staff_id::text AS staff_id
      FROM chat.conversation_seat st
     WHERE st.conversation_id = ${conversationId}::uuid AND st.left_at IS NULL
       AND chat.staff_conversation_access(st.staff_id, st.conversation_id, now()) IS NOT NULL`;
  // PD-61: a substitute hears the group while her window runs (a parent's reply reaches her as well as the
  // covered supervisor, who stays a member).
  const substitutes = await db.$queryRaw<Array<{ staff_id: string }>>`
    SELECT DISTINCT gs.substitute_staff_id::text AS staff_id
      FROM chat.group_substitution gs
     WHERE gs.ended_at IS NULL AND gs.starts_at <= now() AND now() < gs.ends_at
       AND (gs.conversation_id = ${conversationId}::uuid
            -- the covered supervisor's own private conversation with a parent
            OR EXISTS (SELECT 1 FROM chat.conversation c
                         JOIN chat.conversation_member cm ON cm.conversation_id = c.id AND cm.actor_id = gs.main_staff_id
                                                         AND cm.actor_kind = 'staff' AND cm.left_at IS NULL
                        WHERE c.id = ${conversationId}::uuid AND c.type = 'direct' AND c.family_id IS NOT NULL))
       AND chat.staff_conversation_access(gs.substitute_staff_id, ${conversationId}::uuid, now()) IS NOT NULL`;
  const reachable = [
    ...live.filter((m) => !m.seat_row).map((m) => m.actor_id),
    ...seats.map((s) => s.staff_id),
    ...substitutes.map((s) => s.staff_id),
  ];
  // The author first: their own seat is never pushed -- nor remapped, so an
  // away supervisor's own message does not push the backup covering for them.
  const recipients = [...new Set(reachable)].filter((id) => id !== authorId);
  if (recipients.length === 0) return [];
  const covers = await db.$queryRaw<Array<{ primary_id: string; backup_id: string }>>`
    SELECT primary_id::text AS primary_id, backup_id::text AS backup_id
      FROM chat.live_covers(now())
     WHERE primary_id = ANY(${recipients}::uuid[])`;
  const cover = new Map(covers.map((r) => [r.primary_id, r.backup_id]));
  const audience = [...new Set(recipients.map((id) => cover.get(id) ?? id))];
  const parties = await db.$queryRaw<Array<{ id: string }>>`
    SELECT r.id::text AS id
      FROM unnest(${audience}::uuid[]) AS r(id)
      JOIN chat.conversation c ON c.id = ${conversationId}::uuid
     WHERE c.type <> 'department_room' OR chat.department_room_party(r.id, c.department_id)`;
  const kept = new Set(parties.map((p) => p.id));
  const inRoom = audience.filter((id) => kept.has(id));
  if (!authorId || !hideableByBlock(opts.messageType)) return inRoom;
  const blockers = await blockersAmong(db, authorId, inRoom);
  return inRoom.filter((id) => !blockers.has(id));
}
