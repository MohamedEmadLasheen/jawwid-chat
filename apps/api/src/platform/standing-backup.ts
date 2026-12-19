import type { PrismaService } from './prisma.service';

/**
 * Standing backup (owner decisions 2026-12-17 and 2026-12-19, PD-83).
 *
 * A backup supervisor's link to her main supervisor (chat.supervisor_backup) lets her act for the main
 * supervisor's families at any time, for EVERYTHING the main supervisor does -- family groups, announcements, stories,
 * reading and replying, adding children and renewals -- not only while a cover is live. Since PD-83 this is exactly
 * chat.staff_acts_for(): chat.backup_is_active() answers the same "standing" question in the database.
 *
 * "Standing" means: the link is not retired (ended_at is null) and both people still sit in the same department
 * with the backup an active staff member. The activation window (activated_at / active_until / deactivated_at) no
 * longer gates access; it is the cover's event record.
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

/**
 * PD-83: the staff members whose caseload `staffId` works: herself and, for a backup supervisor, every main supervisor
 * she stands in for. THE answer to "whose families are mine", for every supervisor-scoped list (announcements, stories,
 * feedback, "my" instalments). A main supervisor's list is [herself].
 */
export async function caseloadPrincipalIds(prisma: PrismaService, staffId: string): Promise<string[]> {
  return [...new Set([staffId, ...(await standingPrincipalIds(prisma, staffId))])];
}
