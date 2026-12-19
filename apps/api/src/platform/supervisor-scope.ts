import type { PrismaService } from './prisma.service';
import { caseloadPrincipalIds } from './standing-backup';

/**
 * Supervisor scope (owner decision 2026-12-14, PD-72).
 *
 * A SUPERVISOR is any active staff member with at least one learner assigned to them in
 * chat.learner_supervision (supervisor_id) -- or a backup supervisor standing in for one (PD-83: a backup does the
 * main supervisor's job, so her caseload is the main supervisor's). It is a fact about assignments, never a role check.
 *
 * The scope of a supervisor's own sends (announcements, stories) is the families having at least one learner
 * assigned to HER or, for a backup, to a supervisor she stands in for. It is deliberately NOT
 * chat.staff_reaches_family: that function also admits the department manager, who does not send for a
 * supervisor's families.
 *
 * Everything here is read from the database on the server; no client-supplied value enters.
 */

/** The families of the learners this staff member supervises -- as the primary supervisor, or as the backup of one (distinct, same organization). */
export async function supervisedFamilyIds(prisma: PrismaService, staffId: string): Promise<string[]> {
  const principals = await caseloadPrincipalIds(prisma, staffId);
  const rows = await prisma.$queryRaw<Array<{ id: string }>>`
    SELECT DISTINCT l.family_id::text AS id
      FROM chat.learner_supervision ls
      JOIN chat.staff s ON s.id = ls.supervisor_id AND s.is_active AND s.left_at IS NULL
      JOIN chat.learner l ON l.id = ls.learner_id
      JOIN chat.family f ON f.id = l.family_id AND f.organization_id = ls.organization_id
     WHERE ls.supervisor_id = ANY(${principals}::uuid[])`;
  return rows.map((r) => r.id);
}

/** True when this staff member supervises at least one learner right now, her own or a main supervisor's she stands in for. */
export async function isPrimarySupervisor(prisma: PrismaService, staffId: string): Promise<boolean> {
  const principals = await caseloadPrincipalIds(prisma, staffId);
  const rows = await prisma.$queryRaw<Array<{ ok: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM chat.learner_supervision ls
        JOIN chat.staff s ON s.id = ls.supervisor_id AND s.is_active AND s.left_at IS NULL
       WHERE ls.supervisor_id = ANY(${principals}::uuid[])) AS ok`;
  return rows[0]?.ok === true;
}

/**
 * The staff members of the department this person MANAGES (chat.department.manager_id), or null when they manage
 * none. Members only: the manager is never a member of the department he runs.
 */
export async function managedDepartmentMembers(prisma: PrismaService, managerId: string): Promise<string[] | null> {
  const dept = await prisma.department.findFirst({ where: { managerId }, select: { id: true } });
  if (!dept) return null;
  const members = await prisma.departmentMember.findMany({ where: { departmentId: dept.id }, select: { staffId: true } });
  return members.map((m) => m.staffId);
}

/**
 * The KIND of the department this person manages (chat.department.kind: 'operations' | 'teachers' | 'sales'), or null
 * when they manage none. The kind is the stable key (a CHECK-constrained column, unique per organization); the display
 * name is never read. The department's manager is guarded in SQL to be an active staff member with the manager role.
 */
export async function managedDepartmentKind(prisma: PrismaService, managerId: string): Promise<string | null> {
  const dept = await prisma.department.findFirst({ where: { managerId }, select: { kind: true } });
  return dept ? dept.kind : null;
}
