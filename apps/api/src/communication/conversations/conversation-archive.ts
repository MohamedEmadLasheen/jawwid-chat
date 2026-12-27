import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../platform/prisma.service';

/**
 * The chat archive (owner, 2026-12-21). A conversation is archived by RULE, not by a stored flag, so it cannot drift from the
 * facts and a new message brings an idle one back by itself:
 *
 *   dead  nobody is left to answer: fewer than two LIVE members (a member left, or the account was removed, purged or
 *         deactivated), or the conversation was closed (`archived_at`, e.g. a student who left).
 *         A GROUP whose seated parents are all gone (login stopped, account purged) is dead too, even if the teacher and the
 *         supervisor are still live. A package lock does not archive anything; a stopped student does not close the group.
 *   idle  two or more live members, but no message for IDLE_DAYS days (a conversation with no message counts from its creation).
 *
 * A member is live when they have not left AND their own account is still usable: a parent is active and neither they nor their
 * family is purged; a teacher or staff member is active and has not left. Messages are never touched by this rule.
 */
export type ArchiveKind = 'dead' | 'idle';

export const IDLE_DAYS = 30;

/** The pure rule, kept apart from the query so it can be tested on its own. */
export function archiveKindOf(f: {
  liveMembers: number;
  closed: boolean;
  lastActivityAt: Date;
  now: Date;
  /** A group (not a private chat): parents seated in it, and how many of them are live. A group whose parents are all gone is dead. */
  group?: boolean;
  seatedParents?: number;
  liveParents?: number;
}): ArchiveKind | null {
  if (f.closed || f.liveMembers < 2) return 'dead';
  if (f.group && (f.seatedParents ?? 0) > 0 && (f.liveParents ?? 0) === 0) return 'dead';
  if (f.now.getTime() - f.lastActivityAt.getTime() > IDLE_DAYS * 86_400_000) return 'idle';
  return null;
}

/** The staff who may delete an archived conversation for good: the owner and the department managers. */
export function mayDeleteArchived(staffRole: string | null | undefined): boolean {
  return staffRole === 'super_admin' || staffRole === 'manager';
}

interface Row {
  id: string;
  live_members: number;
  seated_parents: number;
  live_parents: number;
  is_group: boolean;
  closed: boolean;
  last_activity_at: Date;
}

/** The two facts the rule reads, as SQL over a `chat.conversation` row aliased `c`. ONE definition, used by the list and by the dashboard tile. */
const liveCountSql = (only: Prisma.Sql): Prisma.Sql => Prisma.sql`(SELECT count(*)::int FROM chat.conversation_member cm
             WHERE cm.conversation_id = c.id AND cm.left_at IS NULL AND ${only}
               -- Visitors never count: someone who stepped in through an open seat, or a manager / the super admin who put
               -- themselves in (added_by = themselves). Only the original members decide whether a chat is still alive.
               AND NOT EXISTS (SELECT 1 FROM chat.conversation_seat st WHERE st.member_id = cm.id AND st.left_at IS NULL)
               -- A staff group is the exception: its creator adds themselves, and is a real member, not a visitor.
               AND (c.type = 'staff_group'
                    OR NOT (cm.actor_kind = 'staff' AND cm.added_by IS NOT NULL AND cm.added_by = cm.actor_id
                            AND EXISTS (SELECT 1 FROM chat.staff v WHERE v.id = cm.actor_id AND v.role IN ('manager', 'super_admin'))))
               AND CASE cm.actor_kind
                     WHEN 'contact' THEN EXISTS (SELECT 1 FROM chat.contact k JOIN chat.family f ON f.id = k.family_id
                                                  WHERE k.id = cm.actor_id AND k.is_active AND k.purged_at IS NULL AND f.purged_at IS NULL
                                                    AND NOT EXISTS (SELECT 1 FROM chat.account a WHERE a.id = k.account_id AND a.status IN ('suspended', 'deactivated')))
                     WHEN 'teacher' THEN EXISTS (SELECT 1 FROM chat.teacher t WHERE t.id = cm.actor_id AND t.is_active AND t.left_at IS NULL
                                                    AND NOT EXISTS (SELECT 1 FROM chat.account a WHERE a.id = t.account_id AND a.status IN ('suspended', 'deactivated')))
                     WHEN 'staff'   THEN EXISTS (SELECT 1 FROM chat.staff s WHERE s.id = cm.actor_id AND s.is_active AND s.left_at IS NULL
                                                    AND NOT EXISTS (SELECT 1 FROM chat.account a WHERE a.id = s.account_id AND a.status IN ('suspended', 'deactivated')))
                     ELSE false
                   END)`;
export const LIVE_MEMBERS_SQL = liveCountSql(Prisma.sql`TRUE`);
/** Parents (contacts) seated in the conversation, live or not, and the live ones among them. */
export const LIVE_PARENTS_SQL = liveCountSql(Prisma.sql`cm.actor_kind = 'contact'`);
export const SEATED_PARENTS_SQL = Prisma.sql`(SELECT count(*)::int FROM chat.conversation_member pm WHERE pm.conversation_id = c.id AND pm.left_at IS NULL AND pm.actor_kind = 'contact')`;
export const LAST_ACTIVITY_SQL = Prisma.sql`COALESCE((SELECT max(m.created_at) FROM chat.message m WHERE m.conversation_id = c.id), c.created_at)`;

/** `c` is NOT in the archive: usable inside another query (the Dashboard tile counts exactly what the main list shows). */
export const notArchivedSql = (now: Date): Prisma.Sql => Prisma.sql`(c.archived_at IS NULL AND ${LIVE_MEMBERS_SQL} >= 2
  AND NOT (c.type <> 'direct' AND ${SEATED_PARENTS_SQL} > 0 AND ${LIVE_PARENTS_SQL} = 0)
  AND ${LAST_ACTIVITY_SQL} >= ${now}::timestamptz - make_interval(days => ${IDLE_DAYS}::int))`;

/** One statement for any number of conversations. Only ids the caller was already authorized for are passed in. */
export async function archiveKinds(
  db: Pick<PrismaService, '$queryRaw'>,
  ids: readonly string[],
  now: Date = new Date(),
): Promise<Map<string, ArchiveKind>> {
  const out = new Map<string, ArchiveKind>();
  if (ids.length === 0) return out;
  const rows = await db.$queryRaw<Row[]>(Prisma.sql`
    SELECT c.id::text AS id, ${LIVE_MEMBERS_SQL} AS live_members, ${SEATED_PARENTS_SQL} AS seated_parents, ${LIVE_PARENTS_SQL} AS live_parents,
           (c.type <> 'direct') AS is_group, (c.archived_at IS NOT NULL) AS closed,
           ${LAST_ACTIVITY_SQL} AS last_activity_at
      FROM chat.conversation c
     WHERE c.id = ANY(${ids as string[]}::uuid[])`);
  for (const r of rows) {
    const kind = archiveKindOf({ liveMembers: r.live_members, closed: r.closed, lastActivityAt: r.last_activity_at, now, group: r.is_group, seatedParents: r.seated_parents, liveParents: r.live_parents });
    if (kind) out.set(r.id, kind);
  }
  return out;
}
