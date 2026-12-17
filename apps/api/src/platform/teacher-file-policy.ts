import { ActorKind, StaffRole } from '../communication/contracts/vocab';
import type { Actor } from './types';

/**
 * PD-10 (closed 2026-10-18): who may see and change a Teacher File.
 *
 *   section                                    Teachers-dept staff   super admin   anyone else
 *   personal info, assigned students           read                  read          never
 *   personal info: edit                        manager only          yes           never
 *   supervision timeline                       read + write          read + write  never
 *   payroll (PD-18): read + write              manager only (PD-43)  yes           never
 *
 * "Teachers-dept staff" is the manager of the organization's Teachers
 * department and that department's members (PD-8 §1). Operations supervisors
 * are deliberately NOT included: that was a default adopted at closing, and
 * widening it is a new decision. Parents and teachers never reach a Teacher
 * File; a teacher's own schedule and workload arrive with PD-9 through their
 * own routes, never through this one.
 *
 * Decided from the actor and a relation the caller resolves from the database
 * (DB-free here, like PD-6's predicate), so the matrix is unit-testable whole.
 */
export type TeachersDepartmentRole = 'manager' | 'member' | null;

export interface TeacherFileAccess {
  canView: boolean;
  canEditPersonal: boolean;
  canWriteSupervision: boolean;
  /**
   * PD-18: payroll -- pay terms, payout account, amounts, financial summary. Read
   * and written in Chat by the super admin and, since PD-43 (owner N2, "Full
   * teacher finance"), the Teachers manager. The database names the same two
   * (chat.is_teacher_payroll_author).
   */
  canViewFinance: boolean;
  /**
   * Owner 2026-12-17: Operations and Sales read the list of every teacher and open a
   * teacher's file -- personal details, assigned students, the timeline and the
   * lesson reports -- and never its pay (no rates, bonuses, deductions, payslips, pay
   * set-up, payout account) or its evaluations. `canView` stays false for them, so
   * every route that is not deliberately open to them keeps refusing them.
   */
  recordsReader: boolean;
}

export const NO_TEACHER_FILE_ACCESS: TeacherFileAccess = Object.freeze({
  canView: false,
  canEditPersonal: false,
  canWriteSupervision: false,
  canViewFinance: false,
  recordsReader: false,
});

/** Operations or Sales: a manager (manager role) or a member (admin / coverage) of one of those departments. */
export type RecordsDepartmentRole = 'manager' | 'member' | null;

export function decideTeacherFileAccess(
  actor: Actor,
  target: { organizationId: string; teachersDepartmentRole: TeachersDepartmentRole; recordsDepartmentRole?: RecordsDepartmentRole },
): TeacherFileAccess {
  if (actor.kind !== ActorKind.STAFF || !actor.isActive || !actor.organizationId) return NO_TEACHER_FILE_ACCESS;
  if (actor.organizationId !== target.organizationId) return NO_TEACHER_FILE_ACCESS;

  if (actor.staffRole === StaffRole.SUPER_ADMIN) {
    return { canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false };
  }
  // The role is re-checked, not inferred from the relation: the department
  // tables' triggers guarantee it today, and this keeps a stale row harmless.
  if (target.teachersDepartmentRole === 'manager' && actor.staffRole === StaffRole.MANAGER) {
    return { canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false };
  }
  if (
    target.teachersDepartmentRole === 'member' &&
    (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE)
  ) {
    return { canView: true, canEditPersonal: false, canWriteSupervision: true, canViewFinance: false, recordsReader: false };
  }
  // Operations and Sales (role re-checked): they read; they never write or see pay.
  if (
    (target.recordsDepartmentRole === 'manager' && actor.staffRole === StaffRole.MANAGER) ||
    (target.recordsDepartmentRole === 'member' && (actor.staffRole === StaffRole.ADMIN || actor.staffRole === StaffRole.COVERAGE))
  ) {
    return { canView: false, canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, recordsReader: true };
  }
  return NO_TEACHER_FILE_ACCESS;
}

/** The Teacher File access on the Teacher Supervision page (PD-26), and whether the page is open at all. */
export interface TeacherFilePageAccess extends TeacherFileAccess {
  onPage: boolean;
}

/**
 * PD-26 amendment (owner 2026-10-27). The Teachers department and the super
 * admin keep their access as it is. An Operations supervisor writes on the page
 * -- complaints, follow-ups, resolutions -- for the teachers of their families,
 * and nothing else of the Teacher File: no file, no personal record, no money.
 */
export function teacherFilePageAccess(
  access: TeacherFileAccess,
  basis: 'super_admin' | 'teachers' | 'operations' | null,
): TeacherFilePageAccess {
  if (basis === 'operations') {
    return { ...access, canView: false, canEditPersonal: false, canWriteSupervision: true, canViewFinance: false, onPage: true };
  }
  return { ...access, onPage: basis !== null };
}

/** What an Operations supervisor may write on a teacher's timeline: the page's complaints. */
export const OPERATIONS_ENTRY_KINDS: ReadonlySet<string> = new Set(['complaint', 'complaint_followup', 'complaint_resolution']);
