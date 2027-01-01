/**
 * UX AFFORDANCES ONLY — NOT A SECURITY BOUNDARY.
 *
 * The backend is the sole authority (brief §12; docs/qa/rbac-matrix.md: "A
 * UI-only restriction is a defect, not a control"). Everything here exists so
 * that an operator sees a disabled control with an honest reason instead of
 * typing a reply and discovering a 403.
 *
 * Two consequences we hold ourselves to:
 *   1. Nothing here ever *grants* access. If the server says no, the answer is
 *      no, and the UI shows the server's message and refreshes.
 *   2. Per-family decisions are NOT made here. Only the server can evaluate
 *      on_duty(family, now), stickiness, assist eligibility and owner_locked,
 *      so each page takes them from the server's answer.
 *
 * This file therefore only answers coarse, role-level questions used for
 * navigation and page-level routing.
 */
import type { Staff, StaffRole } from '@/shared/types/domain'

export type NavArea =
  | 'chat'
  | 'tasks'
  | 'dashboard'
  | 'stories'
  | 'announcements'
  | 'organization'
  | 'teachers'
  | 'instalments'
  | 'parents'
  | 'payments'
  | 'sales-pipeline'
  | 'lesson-groups'
  | 'trials'
  | 'new-students'
  | 'needs-action'
  | 'teacher-schedules'
  | 'student-schedules'
  | 'students'
  | 'calls'
  | 'teacher-profiles'
  | 'accounts'
  | 'materials'
  | 'schedule'
  | 'cases'
  | 'certificates'
  | 'hiring'
  | 'moderation'
  | 'teacher-attendance'
  | 'teacher-grants'
  | 'money-in'
  | 'expenses'
  | 'month-result'
  | 'supervisor-month'
  | 'payroll'
  | 'settings'

/** Roles that operate the customer relationship. */
const OPERATOR_ROLES: readonly StaffRole[] = ['admin', 'coverage', 'manager']

/** Departments: see and complete only their own tasks. Never message families. */
const DEPARTMENT_ROLES: readonly StaffRole[] = ['finance', 'technical', 'academic']

export function isOperator(role: StaffRole): boolean {
  return OPERATOR_ROLES.includes(role)
}

export function isDepartment(role: StaffRole): boolean {
  return DEPARTMENT_ROLES.includes(role)
}

export function isManager(role: StaffRole): boolean {
  return role === 'manager'
}

/**
 * The organization owner (PD-5). Sees every Admin Portal section, including the
 * ones still in development, plus every legacy screen. Seeing a section is not
 * being allowed to act in it: the API answers each request on its own. The
 * /admin sections are read-only inspection; the Chat workspace is where the
 * super admin replies, because PD-8 gives it full read+write on every
 * conversation of its organization (chat.staff_conversation_access).
 */
export function isSuperAdmin(role: StaffRole): boolean {
  return role === 'super_admin'
}

/** Which nav areas this role may even attempt to open. */
export function visibleAreas(role: StaffRole): NavArea[] {
  if (isSuperAdmin(role)) {
    // `teachers` stays routable for the super admin; it is offered as the
    // Admin Portal's Reports section rather than as an operator area.
    // `instalments` likewise: offered as an Admin Portal section.
    // `trials` (PD-11 T4, PD-16) is offered under People beside the Admin Portal's sections.
    // `chat` is the real conversation workspace: offered beside the read-only
    // Conversations section, so the super admin can reply (PD-8).
    // `calls` stays routable too (a call link lands on /calls/join/:id); the
    // page itself is offered as the Admin Portal's Calls section.
    // `teacher-profiles` (the teacher certificate review queue) is offered
    // under People as Teacher credentials review: the server admits the super
    // admin as a reviewer.
    // `parents` (PD-17) likewise: offered as the Admin Portal's Parents section.
    // `accounts` (PD-21) is offered beside the read-only Users section.
    // `payments` (PD-27) likewise: offered as the Admin Portal's Payments section.
    // `materials` (PD-29) is offered under More beside the Admin Portal's sections.
    // `schedule` (PD-38) is offered under People beside the Admin Portal's sections.
    // `certificates` (PD-41) is offered under People: the page and its types.
    return ['chat', 'tasks', 'dashboard', 'stories', 'teachers', 'instalments', 'parents', 'payments', 'sales-pipeline', 'lesson-groups', 'trials', 'new-students', 'calls', 'accounts', 'materials', 'schedule', 'teacher-schedules', 'student-schedules', 'students', 'needs-action', 'cases', 'certificates', 'hiring', 'moderation', 'teacher-attendance', 'payroll', 'money-in', 'expenses', 'month-result', 'supervisor-month', 'settings']
  }
  if (isManager(role)) {
    // PD-8: the department's structure -- children's supervisors and backups.
    // PD-11 T5: teacher statistics -- offered only when the server confirms
    // the Teachers department (see TEACHERS_DEPARTMENT_AREAS).
    // PD-12 S3 instalments and PD-11 T4 trials / new students -- each offered
    // only when the server confirms the department (see SERVER_CONFIRMED_AREAS).
    // PD-13: the Calls page (voice calls, scheduled calls, call links).
    // PD-29: the Materials library -- offered only when the server confirms
    // the Teachers manager (see SERVER_CONFIRMED_AREAS).
    // PD-38: the scheduling calendar -- offered only when the server confirms it.
    // PD-41: the Certificates page -- offered when GET /certificates/access opens it.
    return ['chat', 'calls', 'organization', 'teachers', 'schedule', 'teacher-schedules', 'student-schedules', 'students', 'needs-action', 'instalments', 'parents', 'payments', 'sales-pipeline', 'lesson-groups', 'trials', 'new-students', 'tasks', 'dashboard', 'stories', 'announcements', 'accounts', 'materials', 'cases', 'certificates', 'hiring', 'moderation', 'teacher-attendance', 'payroll', 'money-in', 'expenses', 'month-result', 'supervisor-month', 'settings']
  }
  if (isOperator(role)) {
    // No coverage configuration, no manager dashboard, no config editing.
    // Stories IS here: admin and coverage hold the publisher role server-side
    // (AuthorizationService.canPublishStory), and a nav entry that hid a page
    // the server would happily serve is a worse lie than one that shows it.
    //
    // Chat is first: the conversation workspace on the real conversation API
    // (the same conversations parents and teachers are in). The server decides
    // which ones this admin may open -- staff scope -- not this list.
    //
    // Calls (PD-13): the account's calls, scheduled calls and call links. What
    // each call may do is decided by the server's call capability.
    // teacher-profiles: admin and coverage pass the reviewer role check, but
    // only the Teachers department reviews (ADMIN-006), so the entry waits for
    // the server's word (SERVER_CONFIRMED_AREAS).
    // PD-52: Attendance & Complaints -- on the server's word (GET /teacher-records/access).
    return ['chat', 'calls', 'teachers', 'schedule', 'teacher-schedules', 'student-schedules', 'students', 'needs-action', 'instalments', 'parents', 'payments', 'sales-pipeline', 'lesson-groups', 'trials', 'new-students', 'tasks', 'stories', 'announcements', 'accounts', 'materials', 'cases', 'certificates', 'hiring', 'teacher-attendance', 'payroll', 'money-in', 'expenses', 'month-result']
  }
  if (role === 'specialist') {
    // PD-40/PD-41: the Designer -- the Certificates page, and (PD-47) the
    // tasks given to them, as every staff member has.
    // Educational materials: a designated Content author is a specialist, on the server's word.
    // The Academy calendar is every staff member's to open (owner, 2026-12-15), read-only unless the server says otherwise.
    return ['certificates', 'tasks', 'materials', 'schedule']
  }
  if (isDepartment(role)) {
    // Departments get tasks — they may not open family records — and, PD-21
    // (owner decision: every staff role), account administration.
    return ['tasks', 'accounts', 'schedule', 'money-in', 'expenses', 'month-result']
  }
  return []
}

/**
 * PD-40: does GET /me report one of these permission keys? The page-level gate
 * for pages that are a permission's, not a role's (Staff accounts, Roles). It
 * fails closed: no keys reported (an API older than PD-40) is no page. The
 * super admin holds every key (chat.staff_access_profile). UX only.
 */
export function holdsAny(staff: Pick<Staff, 'role' | 'permissions'> | null | undefined, keys: readonly string[]): boolean {
  if (!staff) return false
  if (isSuperAdmin(staff.role)) return true
  return keys.some((key) => staff.permissions?.includes(key) === true)
}

export function canOpenArea(role: StaffRole, area: NavArea): boolean {
  return visibleAreas(role).includes(area)
}

/**
 * Areas offered only when the server confirms a fact the role alone does not
 * carry. The Teachers area (statistics, and -- PD-12 -- teacher files,
 * certificates, leave) belongs to the Teachers department (PD-10), and the
 * client cannot tell a Teachers supervisor from an Operations one by role, so
 * ONE probe, `GET /lessons/access`, decides whether the entry is shown.
 */
export const TEACHERS_DEPARTMENT_AREAS: ReadonlySet<NavArea> = new Set<NavArea>(['teachers'])

/** The server's answers to GET /lessons/access: the departments a role alone cannot tell apart. */
export interface DepartmentAccess {
  lessonManager?: boolean
  /** PD-11 T4: Sales books trials and records the decision. */
  sales?: boolean
  /** PD-11 T4: Operations sets up new students. */
  operations?: boolean
  /** PD-12 S3: GET /instalments/access -- Operations reads instalments (and, PD-17, Parent Profiles). */
  billingReader?: boolean
  /** The Settings page has at least one section this account may change (Payment settings for the Operations manager; the super admin always has all). */
  settings?: boolean
  /** GET /materials/admin/access -- the library's managers, authors and reviewers (any one opens the workspace). */
  materialsWorkspace?: boolean
  /** PD-38: GET /lessons/access -- the Teachers department, Operations and the super admin open the schedule. */
  calendar?: boolean
  /**
   * PD-26 amendment (owner 2026-10-27): GET /lessons/access -- the Teacher
   * Supervision page, for the Teachers department, the super admin and an
   * Operations supervisor (the teachers of their families).
   */
  supervisionPage?: boolean
  /**
   * Owner 2026-12-17: GET /lessons/access -- the Teachers area's Teacher files tab, for the Teachers department and, without
   * pay, for Operations and Sales.
   */
  teacherFiles?: boolean
  /** PD-96: GET /hiring-applications/access -- canView: the super admin, a department's manager, or the meeting's holder. */
  hiring?: boolean
  /** PD-41: GET /certificates/access -- the account holds a certificates key. */
  certificates?: boolean
  /** PD-52: GET /teacher-records/access -- attendance.view, the Attendance & Complaints page. */
  teacherAttendance?: boolean
  /** PD-52: GET /teacher-records/access -- grants.view, the Grants & Testimonials page. */
  teacherGrants?: boolean
  /** PD-57: GET /me reports `moderation.view` -- the moderation queue. */
  moderation?: boolean
  /**
   * GET /announcements/log/senders answers 200: the account is a supervisor (sends to her own students'
   * families) or a department manager (reads his department's sent log). Supervisor is data, not a role.
   */
  announcements?: boolean
  /** Phase 3: GET /money-in/access answers enabled -- the Money in page. */
  moneyIn?: boolean
  /** Phase 4: GET /money-out/access answers enabled -- the Expenses page. */
  moneyOut?: boolean
  /** Phase 5: GET /month-result/access answers enabled -- the Month result page. */
  monthResult?: boolean
  /** PD-103: GET /supervisor-month/access answers enabled -- the supervisor month page (حصيلة المشرفات). */
  supervisorMonth?: boolean
  /** Payroll tabs: GET /payroll-tabs/access answers enabled -- the department tabs of Payroll (المرتبات). */
  payrollTabs?: boolean
}

/**
 * Every area offered only on the server's word, and the word it needs. The
 * Trials area serves three departments: Sales (trials), the Teachers
 * department (the teachers' trials) and Operations (new students).
 */
const SERVER_CONFIRMED_AREAS: Partial<Record<NavArea, (a: DepartmentAccess) => boolean>> = {
  // PD-96: new staff (الموظفين الجدد), on the server's answer (the same one the old Teachers tab used).
  hiring: (a) => a.hiring === true,
  // The Teachers department's area. Operations, offered its Supervision page here
  // until PD-52, has the two teacher-records pages instead.
  teachers: (a) => a.lessonManager === true || a.teacherFiles === true,
  trials: (a) => a.lessonManager === true || a.sales === true || a.operations === true,
  // PD-59: the Sales pipeline is Sales' and the super admin's -- exactly what GET /lessons/access calls `sales`.
  'sales-pipeline': (a) => a.sales === true,
  // PD-94: groups and courses are Sales' and Operations' to manage (and the super admin's, who the server calls both).
  'lesson-groups': (a) => a.sales === true || a.operations === true,
  // New students: the tab's own rule (Sales sets them up, Operations takes them over).
  'new-students': (a) => a.sales === true || a.operations === true,
  // Scheduling desks: the Teachers department's (the same gate as its area).
  'needs-action': (a) => a.lessonManager === true,
  'teacher-schedules': (a) => a.lessonManager === true,
  'student-schedules': (a) => a.lessonManager === true,
  // PD-60: the Students list shows the learners whose profiles the Teachers department opens (the server decides each row).
  students: (a) => a.lessonManager === true,
  instalments: (a) => a.billingReader === true,
  // PD-17: the Parent Profile follows the same rule as the money on it.
  parents: (a) => a.billingReader === true,
  // PD-27: receipts and settings, read by whoever reads a family's money (each action is the server's).
  payments: (a) => a.billingReader === true,
  // The library workspace: its managers, its authors (designated Content authors) and its reviewers (Teachers supervisors).
  materials: (a) => a.materialsWorkspace === true,
  // PD-38: the scheduling calendar.
  schedule: (a) => a.calendar === true,
  // PD-41: the Certificates page, for whoever holds a certificates key.
  certificates: (a) => a.certificates === true,
  // ADMIN-006: credential review is the Teachers department's and the super
  // admin's -- the same people GET /lessons/access calls lessonManager.
  'teacher-profiles': (a) => a.lessonManager === true,
  // PD-52: the Attendance & Complaints page, on the server's basis-and-key answer.
  'teacher-attendance': (a) => a.teacherAttendance === true,
  'teacher-grants': (a) => a.teacherGrants === true,
  // PD-57: the moderation queue, for whoever holds moderation.view (managers and the super admin by template).
  moderation: (a) => a.moderation === true,
  // Announcements: a supervisor is a fact in the database, not a role; the server's log/senders answer decides.
  announcements: (a) => a.announcements === true,
  // Phase 3: Money in, on GET /money-in/access (the feature flag and the viewer's right to see money).
  'money-in': (a) => a.moneyIn === true,
  // Phase 4: Expenses, on GET /money-out/access.
  expenses: (a) => a.moneyOut === true,
  // Phase 5: Month result, on GET /month-result/access.
  'month-result': (a) => a.monthResult === true,
  // PD-103: the supervisor month, on GET /supervisor-month/access (the super admin and a department manager).
  'supervisor-month': (a) => a.supervisorMonth === true,
  // Payroll (Finance): the teacher pay screens keep the teacher file's own gate -- the super admin and the Teachers department.
  // ...and the department tabs, on GET /payroll-tabs/access (a Sales or Operations manager has no teacher-file gate).
  payroll: (a) => a.lessonManager === true || a.payrollTabs === true,
}

/** What navigation shows: the areas this role may open, minus those the server has not confirmed. */
export function navAreas(role: StaffRole, opts: DepartmentAccess = {}): NavArea[] {
  return visibleAreas(role).filter((area) => SERVER_CONFIRMED_AREAS[area]?.(opts) ?? true)
}

/** Manager-only, per the brief's invariants and AI #5's matrix. */
export const managerOnly = {
  editConfigWeights: isManager,
  readAuditLog: isManager,
  activateBackup: isManager,
  viewTeamWorkload: isManager,
  viewUnattended: isManager,
} as const

