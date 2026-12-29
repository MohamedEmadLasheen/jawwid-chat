import { PrismaService } from '../../platform/prisma.service';
import { ConversationService } from '../../communication/conversations/conversation.service';
import { ActorKind, StaffRole } from '../../communication/contracts/vocab';
import type { Actor } from '../../platform/types';
import { denied } from './application-common';

/** 'holder' (PD-95): the staff member the owner assigned to hold this application's management meeting; opens that one application only. */
export type ApplicationRole = 'super_admin' | 'manager' | 'member' | 'holder';
export interface ApplicationAccess {
  actor: Actor;
  role: ApplicationRole;
  org: string;
  /** Accepts (the move into training or probation), confirms the contract, rejects. */
  isManager: boolean;
}

/**
 * PD-92: who sees and handles applicants. Decided here and nowhere else (the route only says "signed in").
 *   super admin           everything
 *   Teachers manager      everything (the tier is `manager` AND they run the Teachers department)
 *   Teachers member       review, schedule, move to the interviews and from training to probation, notes, the form
 *   anyone else           nothing (another department's manager included)
 */
export async function applicationGate(prisma: PrismaService, conversations: ConversationService, actorId: string): Promise<ApplicationAccess> {
  const actor = await conversations.requireActor(actorId);
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) throw denied();
  const org = actor.organizationId;
  if (actor.staffRole === StaffRole.SUPER_ADMIN) return { actor, role: 'super_admin', org, isManager: true };
  const dept = await prisma.department.findFirst({
    where: { organizationId: org, kind: 'teachers' },
    include: { members: { where: { staffId: actor.actorId }, select: { staffId: true } } },
  });
  if (dept && dept.managerId === actor.actorId && actor.staffRole === StaffRole.MANAGER) return { actor, role: 'manager', org, isManager: true };
  if (dept && dept.members.length > 0 && (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE)) {
    return { actor, role: 'member', org, isManager: false };
  }
  throw denied();
}
