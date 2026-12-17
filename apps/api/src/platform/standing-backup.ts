import type { PrismaService } from './prisma.service';

/**
 * Standing backup (owner decision 2026-12-17).
 *
 * A backup supervisor's link to her main supervisor (chat.supervisor_backup) lets her act for the main
 * supervisor's families in FAMILY GROUPS at any time -- create a group, pick its parents and teachers, add or
 * remove members -- not only while a cover is live. This is deliberately narrower than chat.staff_acts_for():
 * announcements, stories, conversation reading and everything else keep requiring an activated link.
 *
 * "Standing" means: the link is not retired (ended_at is null) and both people still sit in the same department
 * with the backup an active staff member -- the same two re-checks chat.backup_is_active() makes. The activation
 * window (activated_at / active_until / deactivated_at) is ignored on purpose.
 *
 * Read from the database on the server; no client-supplied value enters.
 */

/** True when `backupId` is the standing backup of `supervisorId`. */
export async function isStandingBackup(prisma: PrismaService, backupId: string, supervisorId: string): Promise<boolean> {
  return (await standingPrincipalIds(prisma, backupId)).includes(supervisorId);
}

/** The supervisors `backupId` stands in for (distinct). */
export async function standingPrincipalIds(prisma: PrismaService, backupId: string): Promise<string[]> {
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT DISTINCT b.primary_id::text AS id
      FROM chat.supervisor_backup b
      JOIN chat.department_member pm ON pm.staff_id = b.primary_id AND pm.position = 'supervisor'
      JOIN chat.department_member bm ON bm.staff_id = b.backup_id AND bm.department_id = pm.department_id
      JOIN chat.staff bs ON bs.id = b.backup_id AND bs.is_active AND bs.left_at IS NULL
     WHERE b.backup_id = ${backupId}::uuid AND b.ended_at IS NULL`;
  return rows.map((r) => r.id);
}
