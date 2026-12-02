import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import { PERMISSIONS } from './permissions/catalogue';
import type { Actor } from './types';

/**
 * PD-40 PR-3 (owner decision 2026-10-28, plan §13): who may create and manage
 * which staff account.
 *
 *   act                              super admin                department manager                      anyone else
 *   create a specialist              any department, or none    of the department they run only        never
 *   create a supervisor (admin /     yes; a department may be   of the department they run only,      never
 *   coverage), or a substitute       named: placed at once      placed in it at once (owner 2026-12-02,
 *                                                               S1 narrowed)
 *   create a manager                 yes (the seat is set in    never (S1)                             never
 *                                    the organization structure)
 *   create a super admin             never (bootstrap CLI only, PD-5)
 *   manage an account (roles, code,  any staff but the super    the specialists AND the supervisors    never
 *   suspend, reactivate, sign out)   admin and themselves       of the department they run, while
 *                                                               the account holds nothing the manager
 *                                                               may not grant
 *
 * THE LAST CONDITION (review of #212, P1): administering an account includes
 * resetting its password, so it is as good as holding what the account holds.
 * A specialist the super admin granted more than their manager may grant is
 * the super admin's alone -- otherwise the manager resets, signs in as them and
 * holds it too.
 *
 * "Department manager" is chat.department.manager_id = the actor, with staff
 * role manager, holding the staff_accounts.* key the act needs. The key is
 * necessary, never sufficient: the relation decides. Never oneself, never the
 * super admin, never another organization (S2).
 *
 * DB-free: the caller resolves the standing and the target from the database
 * (StaffAccountsService). The SQL twins -- chat.create_staff_account and
 * chat.may_administer_staff_account -- state the same rules, so the API never
 * offers what the database refuses.
 */
export type CreatableTier = 'specialist' | 'admin' | 'coverage' | 'manager';
export const CREATABLE_TIERS: readonly CreatableTier[] = ['specialist', 'admin', 'coverage', 'manager'];

export interface StaffAccountStanding {
  /** The department the actor runs (chat.department.manager_id), if any. */
  managedDepartmentId: string | null;
  /** The actor's effective permissions (chat.staff_access_profile). */
  permissions: ReadonlySet<string>;
}

export interface StaffAccountTarget {
  staffId: string;
  organizationId: string;
  role: string;
  /** Where the account belongs: a specialist's chat.department_account, a supervisor's chat.department_member. */
  departmentId: string | null;
  /** Every key the target holds through their roles (a specialist holds nothing else). */
  permissions: ReadonlySet<string>;
}

export type StaffAccountDecision = { allowed: true } | { allowed: false; reason: string };

const yes: StaffAccountDecision = { allowed: true };
const no = (reason: string): StaffAccountDecision => ({ allowed: false, reason });

const MAY_DELEGATE: ReadonlySet<string> = new Set(PERMISSIONS.filter((p) => p.delegable && p.inRoles).map((p) => p.key));

/** The keys of `held` a manager could not grant: not delegable, never in a role, or not their own. */
export function beyondDelegation(held: ReadonlySet<string>, standing: StaffAccountStanding): string[] {
  return [...held].filter((k) => !MAY_DELEGATE.has(k) || !standing.permissions.has(k)).sort();
}

/** The accounts a department manager may administer: their specialists and their supervisors. */
const MANAGED_ROLES: ReadonlySet<string> = new Set(['specialist', StaffRole.ADMIN, StaffRole.COVERAGE]);

const liveStaff = (actor: Actor) => actor.kind === ActorKind.STAFF && actor.isActive && !!actor.organizationId;

/** A department manager, by role and relation (a stale department row admits nobody). */
const departmentManager = (actor: Actor, standing: StaffAccountStanding) =>
  actor.staffRole === StaffRole.MANAGER && standing.managedDepartmentId !== null;

export function decideStaffAccountCreate(
  actor: Actor,
  standing: StaffAccountStanding,
  request: { tier: string; departmentId: string | null },
): StaffAccountDecision {
  if (!liveStaff(actor)) return no('only active staff of an organization create staff accounts');
  if (!(CREATABLE_TIERS as readonly string[]).includes(request.tier)) {
    return no('a staff account is a specialist, a supervisor or a manager; the super admin is never created here');
  }
  if (actor.staffRole === StaffRole.SUPER_ADMIN) {
    // A manager takes their department from the organization structure (they are named its
    // manager there). A supervisor may be placed at creation; a specialist belongs to one.
    if (request.tier === 'manager' && request.departmentId !== null) {
      return no("a manager's department is set by naming them its manager, in the organization structure");
    }
    return yes;
  }
  if (!departmentManager(actor, standing) || !standing.permissions.has('staff_accounts.create')) {
    return no('only the super admin and department managers create staff accounts');
  }
  if (request.tier === 'manager') return no('only the super admin creates managers (PD-40 S1)');
  if (request.departmentId !== standing.managedDepartmentId) {
    return no('a manager creates accounts in the department they run only (PD-40 S1)');
  }
  return yes;
}

export function decideStaffAccountManage(actor: Actor, standing: StaffAccountStanding, target: StaffAccountTarget): StaffAccountDecision {
  if (!liveStaff(actor)) return no('only active staff of an organization manage staff accounts');
  if (target.organizationId !== actor.organizationId) return no('no such staff account');
  if (target.staffId === actor.actorId) return no('nobody manages their own account (PD-40 H8)');
  if (target.role === StaffRole.SUPER_ADMIN) return no("the super admin's account is never managed here (PD-40 H1)");
  if (actor.staffRole === StaffRole.SUPER_ADMIN) return yes;
  if (!departmentManager(actor, standing) || !standing.permissions.has('staff_accounts.manage')) {
    return no('only the super admin and department managers manage staff accounts');
  }
  if (!MANAGED_ROLES.has(target.role) || target.departmentId === null || target.departmentId !== standing.managedDepartmentId) {
    return no('a manager manages the specialists and supervisors of the department they run only (PD-40 S1)');
  }
  const beyond = beyondDelegation(target.permissions, standing);
  if (beyond.length > 0) {
    return no(`this specialist holds what you may not grant (${beyond.join(', ')}); only the super admin manages them (PD-40 H5)`);
  }
  return yes;
}
