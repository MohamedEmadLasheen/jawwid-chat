import { describe, expect, it } from 'vitest'
import {
  canOpenArea,
  holdsAny,
  isDepartment,
  isManager,
  isSuperAdmin,
  isOperator,
  managerOnly,
  navAreas,
  visibleAreas,
} from './capabilities'
import { ROLES } from '@/test/utils'

/**
 * These assert the NAVIGATION contract only. They are not security tests —
 * AI #5's matrix requires every DENY to be proven against the API, because a
 * hidden button is not a control.
 */
describe('role → navigation', () => {
  // PD-5 (closed 2026-09-07) replaced the old "has no super_admin role"
  // assertion, which the product boundary recorded as known wrong.
  it('has a super_admin role, and it is nobody else', () => {
    expect(ROLES).toContain('super_admin')
    for (const role of ROLES) expect(isSuperAdmin(role)).toBe(role === 'super_admin')
  })

  it('gives the super admin every area, so no existing screen is hidden from it', () => {
    expect(visibleAreas('super_admin')).toEqual(
      expect.arrayContaining(['tasks', 'dashboard', 'stories', 'settings']),
    )
  })

  it('gives only the manager and the super admin dashboard and settings', () => {
    for (const role of ROLES) {
      const areas = visibleAreas(role)
      // The Coverage page is retired (PD-8 backups and PD-33 covers replaced it).
      expect(areas).not.toContain('coverage')
      if (role === 'manager' || role === 'super_admin') {
        expect(areas).toEqual(
          expect.arrayContaining(['dashboard', 'settings']),
        )
      } else {
        expect(areas).not.toContain('dashboard')
        expect(areas).not.toContain('settings')
      }
    }
  })

  it('gives departments tasks, PD-21 account administration, the Academy calendar (every staff member opens it) and Money in (on the server word) -- nothing else', () => {
    for (const role of ['finance', 'technical', 'academic'] as const) {
      expect(isDepartment(role)).toBe(true)
      expect(visibleAreas(role)).toEqual(['tasks', 'accounts', 'schedule', 'money-in', 'expenses', 'month-result'])
      // Departments must never reach a family record (AI #5 matrix §1).
      expect(canOpenArea(role, 'chat')).toBe(false)
    }
  })

  it('gives admin and coverage the same areas — coverage is a label, not a lesser role', () => {
    expect(visibleAreas('admin')).toEqual(visibleAreas('coverage'))
    expect(isOperator('admin')).toBe(true)
    expect(isOperator('coverage')).toBe(true)
  })

  // super_admin is not a manager in the API either (it is read-only there), so
  // the UI must not offer it a manager's buttons.
  it('restricts every manager-only action to the manager', () => {
    for (const role of ROLES) {
      const expected = role === 'manager'
      expect(isManager(role)).toBe(expected)
      for (const [, check] of Object.entries(managerOnly)) {
        expect(check(role)).toBe(expected)
      }
    }
  })
})

describe('navigation lists what a role may open', () => {
  it('operators and managers are offered Chat exactly once, and no navigation list repeats an entry', () => {
    for (const role of ROLES) {
      const areas = navAreas(role)
      expect(new Set(areas).size).toBe(areas.length)
      if (isManager(role) || isOperator(role)) expect(areas.filter((a) => a === 'chat')).toHaveLength(1)
    }
  })

  it('Announcements is offered to admin, coverage and manager only on the server word, never to the super admin (own section), teachers, specialists or departments', () => {
    for (const role of ROLES) {
      const offered = visibleAreas(role).includes('announcements')
      expect(offered, role).toBe(role === 'admin' || role === 'coverage' || role === 'manager')
      expect(navAreas(role).includes('announcements'), role).toBe(false)
      expect(navAreas(role, { announcements: true }).includes('announcements'), role).toBe(offered)
    }
  })

  /** PD-59: the Sales pipeline waits for `sales`, which none of the steps below confirm until the last. */
  /** Announcements waits for `announcements` (GET /announcements/log/senders: a supervisor is data, not a role), confirmed only in the last step. */
  /** PD-94: groups and courses wait for `sales` or `operations` (the steps from `operations: true` on confirm them). */
  const withoutPipeline = (role: Parameters<typeof visibleAreas>[0], groups = false) => visibleAreas(role).filter((a) => a !== 'sales-pipeline' && (groups || a !== 'lesson-groups') && a !== 'announcements' && a !== 'money-in' && a !== 'expenses' && a !== 'month-result' && a !== 'supervisor-month')

  it('nothing else is hidden: navigation is the openable areas minus Teacher statistics, Teacher credentials (ADMIN-006), Instalments, Parents, Payments, Materials, the Schedule and the Scheduling and Sales pages until the server confirms the department', () => {
    const money = (a: string) => a === 'instalments' || a === 'parents' || a === 'payments'
    for (const role of ROLES) {
      // PD-41: Certificates waits for GET /certificates/access.
      // PD-52: Attendance & complaints waits for GET /teacher-records/access.
      const certs = (a: string) => a === 'certificates' || a === 'teacher-attendance' || a === 'teacher-grants' || a === 'moderation' || a === 'hiring'
      expect(navAreas(role)).toEqual(
        withoutPipeline(role).filter(
          (a) => a !== 'hiring' && a !== 'teachers' && a !== 'trials' && a !== 'new-students' && a !== 'needs-action' && a !== 'teacher-schedules' && a !== 'student-schedules' && a !== 'students' && a !== 'teacher-profiles' && a !== 'payroll' && a !== 'materials' && a !== 'schedule' && !money(a) && !certs(a),
        ),
      )
      expect(navAreas(role, { lessonManager: true })).toEqual(withoutPipeline(role).filter((a) => a !== 'new-students' && a !== 'materials' && a !== 'schedule' && !money(a) && !certs(a)))
      expect(navAreas(role, { lessonManager: true, billingReader: true })).toEqual(withoutPipeline(role).filter((a) => a !== 'new-students' && a !== 'materials' && a !== 'schedule' && !certs(a)))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true })).toEqual(withoutPipeline(role).filter((a) => a !== 'new-students' && a !== 'schedule' && !certs(a)))
      // PD-38: the Schedule on GET /lessons/access's `calendar`.
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true })).toEqual(withoutPipeline(role).filter((a) => a !== 'new-students' && !certs(a)))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true, operations: true, certificates: true, hiring: true })).toEqual(withoutPipeline(role, true).filter((a) => a !== 'teacher-attendance' && a !== 'teacher-grants' && a !== 'moderation'))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true, operations: true, certificates: true, hiring: true })).toEqual(withoutPipeline(role, true).filter((a) => a !== 'teacher-attendance' && a !== 'teacher-grants' && a !== 'moderation'))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true, operations: true, certificates: true, hiring: true, teacherAttendance: true })).toEqual(withoutPipeline(role, true).filter((a) => a !== 'teacher-grants' && a !== 'moderation'))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true, operations: true, certificates: true, hiring: true, teacherAttendance: true, teacherGrants: true })).toEqual(withoutPipeline(role, true).filter((a) => a !== 'moderation'))
      expect(navAreas(role, { lessonManager: true, billingReader: true, materialsWorkspace: true, calendar: true, operations: true, certificates: true, hiring: true, teacherAttendance: true, teacherGrants: true, moderation: true, sales: true, announcements: true, moneyIn: true, moneyOut: true, monthResult: true, supervisorMonth: true })).toEqual(visibleAreas(role))
    }
  })

  it('Educational materials: offered to whoever the server says has one of the library\'s jobs (manage, author, review) -- never to a department account, never on the role alone', () => {
    expect(visibleAreas('super_admin')).toContain('materials')
    // Managers, Teachers supervisors (admin/coverage) and a designated Content author (a specialist): on the server's word only.
    for (const role of ['manager', 'admin', 'coverage', 'specialist'] as const) {
      expect(navAreas(role, { materialsWorkspace: true }), role).toContain('materials')
      expect(navAreas(role), role).not.toContain('materials')
    }
    for (const role of ['finance', 'technical', 'academic'] as const) {
      expect(navAreas(role, { materialsWorkspace: true }), role).not.toContain('materials')
    }
  })

  it('credential review and grants are tabs now: no role is offered a menu entry of their own for either', () => {
    for (const role of ['admin', 'coverage', 'manager', 'super_admin', 'finance', 'technical', 'academic'] as const) {
      const areas = navAreas(role, { lessonManager: true, teacherAttendance: true, teacherGrants: true, sales: true, operations: true })
      expect(areas, role).not.toContain('teacher-profiles')
      expect(areas, role).not.toContain('teacher-grants')
    }
  })

  it('PD-11 T4: Trials is offered to Sales, Operations or the Teachers department -- and Teachers to none but the last', () => {
    for (const role of ['admin', 'manager'] as const) {
      for (const opts of [{ sales: true }, { operations: true }]) {
        expect(navAreas(role, opts)).toContain('trials')
        expect(navAreas(role, opts)).not.toContain('teachers')
      }
    }
    expect(navAreas('finance', { sales: true })).not.toContain('trials')
  })

  it('PD-59: the Sales pipeline is offered only on the server\'s `sales` -- never on Operations or the Teachers department alone, never to a department role', () => {
    for (const role of ['super_admin', 'manager', 'admin', 'coverage'] as const) {
      expect(navAreas(role, { sales: true })).toContain('sales-pipeline')
      for (const opts of [{}, { operations: true }, { lessonManager: true }, { billingReader: true }]) {
        expect(navAreas(role, opts), role).not.toContain('sales-pipeline')
      }
    }
    for (const role of ['finance', 'technical', 'academic', 'specialist'] as const) {
      expect(navAreas(role, { sales: true }), role).not.toContain('sales-pipeline')
    }
    // It leads the Sales pages: a lead comes before its trial.
    expect(visibleAreas('admin').indexOf('sales-pipeline')).toBeLessThan(visibleAreas('admin').indexOf('trials'))
  })
})

/** PD-40 PR-5: the smallest key gate -- the keys /me reports; UX only. */
describe('permission keys → pages', () => {
  const staff = (role: 'manager' | 'super_admin' | 'specialist', permissions?: string[]) => ({ role, ...(permissions ? { permissions } : {}) })

  it('opens a page only for a held key', () => {
    expect(holdsAny(staff('manager', ['staff_accounts.view']), ['staff_accounts.view'])).toBe(true)
    expect(holdsAny(staff('manager', ['org.view']), ['staff_accounts.view', 'access_roles.manage'])).toBe(false)
    expect(holdsAny(staff('manager', ['access_roles.manage']), ['staff_accounts.view', 'access_roles.manage'])).toBe(true)
  })

  it('fails closed when /me sent no keys, except for the super admin, who holds every key', () => {
    expect(holdsAny(staff('manager'), ['staff_accounts.view'])).toBe(false)
    expect(holdsAny(staff('super_admin'), ['access_roles.manage'])).toBe(true)
    expect(holdsAny(null, ['staff_accounts.view'])).toBe(false)
  })

  it("gives a specialist PD-41's Certificates area, their Tasks -- never Accounts, so no staff-account tabs", () => {
    // PD-47 plan §3.12: Tasks is in every staff role's navigation -- a Designer
    // may be given a task too. PD-48: Lesson audio, on the server's word. Still never Accounts.
    // Educational materials: a designated Content author is a specialist, on the server's word.
    expect(visibleAreas('specialist')).toEqual(['certificates', 'tasks', 'materials', 'schedule'])
  })
})
