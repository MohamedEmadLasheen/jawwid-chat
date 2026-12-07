import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import type { TeachersDepartmentRole } from './teacher-file-policy';
import type { Actor } from './types';

/**
 * PD-43 (plan merged as #180): who adds a teacher, which supervisor they may
 * name, and who offboards one.
 *
 *   act                          super admin   Teachers manager   teacher supervisor        anyone else
 *   add a teacher                yes           yes                yes (owner Q1)            never
 *   name the supervisor          any or none   any or none        themselves or none (N1)   --
 *   offboard a teacher           yes           yes (Q6)           never                     never
 *   reactivate a former teacher  yes           never              never                     never
 *
 * "Teacher supervisor" is a member of the Teachers department (admin /
 * coverage), the role re-checked as in decideTeacherFileAccess so a stale
 * department row is harmless. A teacher has no single supervisor, so
 * any member of the Teachers department may add one; this
 * DB-free matrix is what PD-40's bundles are checked against
 * (pd040-legacy-bundles.spec.ts: teachers.create, teachers.offboard).
 */
export interface TeacherOnboardingAccess {
  canCreate: boolean;
  /** Sees the first sign-in code of a teacher they add or reissue: the manager and the super admin, never a plain member. */
  seesFirstLoginCode: boolean;
  canOffboard: boolean;
  canReactivate: boolean;
}

export const NO_TEACHER_ONBOARDING: TeacherOnboardingAccess = Object.freeze({
  canCreate: false,
  seesFirstLoginCode: false,
  canOffboard: false,
  canReactivate: false,
});

export function decideTeacherOnboarding(actor: Actor, teachersDepartmentRole: TeachersDepartmentRole): TeacherOnboardingAccess {
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return NO_TEACHER_ONBOARDING;
  if (actor.staffRole === StaffRole.SUPER_ADMIN) {
    return { canCreate: true, seesFirstLoginCode: true, canOffboard: true, canReactivate: true };
  }
  if (teachersDepartmentRole === 'manager' && actor.staffRole === StaffRole.MANAGER) {
    return { canCreate: true, seesFirstLoginCode: true, canOffboard: true, canReactivate: false };
  }
  if (teachersDepartmentRole === 'member' && (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE)) {
    return { canCreate: true, seesFirstLoginCode: false, canOffboard: false, canReactivate: false };
  }
  return NO_TEACHER_ONBOARDING;
}
