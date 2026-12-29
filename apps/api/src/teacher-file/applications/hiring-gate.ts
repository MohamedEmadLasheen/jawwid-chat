import { PrismaService } from '../../platform/prisma.service';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { ActorKind, StaffRole } from '../../communication/contracts/vocab';
import type { Actor } from '../../platform/types';
import { denied } from './application-common';

export interface HiringAccess {
  actor: Actor;
  org: string;
  /** The super admin: sees every applicant, makes every final decision, opens and closes jobs. */
  isOwner: boolean;
  /** The hiring departments whose manager this is (never for the super admin: they see all). */
  departments: string[];
  /** Not the owner and not a department manager: only here because applications were assigned to hold the management meeting. */
  holderOnly: boolean;
}

/**
 * PD-95: who sees and handles staff applicants. Decided here and nowhere else (the routes only say "signed in").
 *   super admin           everything, and the only one who makes the final acceptance
 *   department manager    their department's applicants only (the manager of the Teachers department for إشراف المعلمين and
 *                         the teachers' manager form, and so on); a department with no manager is handled by the super admin
 *   meeting holder        only the application(s) the owner assigned them for لقاء الإدارة
 *   anyone else           403: another department, a supervisor, a teacher, a parent
 * A department is the manager of the `chat.department` the hiring department is mapped to (by its kind for المتابعة, المبيعات
 * and المعلمين; by the link the super admin sets for الماركتينج, الحسابات and البرمجة).
 */
export async function hiringGate(prisma: PrismaService, conversations: ConversationService, actorId: string): Promise<HiringAccess> {
  const actor = await conversations.requireActor(actorId);
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied('وظائف جَوِّد للمالك ولمديري الأقسام');
  const org = actor.organizationId;
  if (actor.staffRole === StaffRole.SUPER_ADMIN) return { actor, org, isOwner: true, departments: [], holderOnly: false };
  let departments: string[] = [];
  if (actor.staffRole === StaffRole.MANAGER) {
    const rows = await prisma.$queryRaw<Array<{ key: string }>>`
      SELECT hd.key
        FROM chat.hiring_department hd
        JOIN chat.department d ON d.organization_id = hd.organization_id
         AND ((hd.department_id IS NOT NULL AND d.id = hd.department_id) OR (hd.department_id IS NULL AND hd.department_kind IS NOT NULL AND d.kind = hd.department_kind))
       WHERE hd.organization_id = ${org}::uuid AND d.manager_id = ${actor.actorId}::uuid`;
    departments = rows.map((r) => r.key);
  }
  if (departments.length > 0) return { actor, org, isOwner: false, departments, holderOnly: false };
  const [held] = await prisma.$queryRaw<Array<{ n: number }>>`
    SELECT count(*)::int AS n FROM chat.teacher_application
     WHERE organization_id = ${org}::uuid AND stage = 'management_meeting' AND meeting_assignee_id = ${actor.actorId}::uuid`;
  if ((held?.n ?? 0) > 0) return { actor, org, isOwner: false, departments: [], holderOnly: true };
  throw denied('وظائف جَوِّد للمالك ولمديري الأقسام');
}
