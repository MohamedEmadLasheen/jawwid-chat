import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { TeacherFile, TeacherSummary } from './api'

/**
 * Owner 2026-12-17: Operations and Sales see every teacher, open a teacher's file WITHOUT its pay, and add a teacher.
 * The page's side of the contract, per role: the Teachers area offers them one tab; the list offers Add teacher; the
 * file is the read-only record (no pay, statistics, evaluations or edit, and no request for them); the Teachers
 * department and the super admin are unchanged. The server enforces the same rules (apps/api unit and integration
 * specs); these prove the pages offer no more than it allows. Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
function on(method: string, pattern: RegExp, handler: Handler) {
  routes.unshift([pattern, method, handler])
}
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)

const TEACHERS: TeacherSummary[] = [
  { id: 't-1', name: 'Teacher One', isActive: true, studentCount: 2, openComplaints: 1 },
  { id: 't-2', name: 'Teacher Two', isActive: true, studentCount: 0, openComplaints: 0 },
]

const brief = (id: string, body: string) => ({ id, body, createdAt: '2026-10-18T09:00:00Z', author: { id: 's-1', name: 'Supervisor One' } })

/** What the server answers a clerk: pay left out (no bonus or deduction history, no set-up), `payHidden` set. */
const CLERK_FILE: TeacherFile = {
  access: { canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, payHidden: true },
  signIn: { status: 'active', canSendCode: false, canGive: false, canChange: false },
  onboarding: { canOffboard: false, canReactivate: false },
  setup: null,
  teacher: { id: 't-1', name: 'Teacher One', isActive: true, leftAt: null },
  personal: { fullName: 'Teacher One', phone: '+20 100 555 0147', email: 'teacher.one@example.test', joinedOn: '2025-09-01', updatedAt: null, updatedBy: null },
  assignedStudents: [{ learnerId: 'l-1', name: 'Child Alpha', level: 'A2', family: { id: 'f-1', displayName: 'Family One' }, supervisor: null }],
  supervision: { complaints: [{ ...brief('c-1', 'Started late.'), source: null, resolution: null }], monthlyComments: [], daysOff: [] },
  employment: { teachingMarket: 'Gulf', studentCount: 1 },
  history: { bonuses: [], deductions: [] },
}

const opsMember = makeStaff({ id: 'o-1', name: 'Ops One', role: 'admin' })
const salesManager = makeStaff({ id: 'sm-1', name: 'Sales Manager', role: 'manager' })
const teachersMember = makeStaff({ id: 't-s', name: 'Teachers One', role: 'admin' })

const ACCESS = {
  ops: { lessonManager: false, sales: false, operations: true, calendar: true, supervisionPage: true, teacherFiles: true },
  sales: { lessonManager: false, sales: true, operations: false, calendar: false, supervisionPage: false, teacherFiles: true },
  teachers: { lessonManager: true, sales: false, operations: false, calendar: true, supervisionPage: true, teacherFiles: true },
  none: { lessonManager: false, sales: false, operations: false, calendar: false, supervisionPage: false },
}

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) {
      if (m === method && pattern.test(url)) return handler(url, init)
    }
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/teacher-files$/, () =>
    json({
      access: { canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, payHidden: true },
      teachers: TEACHERS,
      supervisors: [],
      onboarding: { canAdd: true, selfId: 'x-1' },
    }),
  )
  on('GET', /\/teacher-files\/t-1$/, () => json(CLERK_FILE))
  on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () =>
    json({ teacherId: 't-1', month: '2026-12', zone: 'Africa/Cairo', counts: { reports: 0, onTime: 0, late: 0, pending: 0, missing: 0 }, lessons: [], nextCursor: null }),
  )
  on('GET', /\/teachers\/t-1\/history$/, () => json({ teacherId: 't-1', events: [] }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('navigation: who is offered the Teachers area, and where it opens', () => {
  const teachersEntry = (role: 'admin' | 'manager', access: object) => {
    const entries = destinationsFor(role as never, access).flatMap((d) => entriesOf(d))
    return entries.find((e) => e.key === 'teachers')
  }

  it('Operations and Sales (teacherFiles, not lessonManager) get the Teachers entry, opening on the Teacher files tab', () => {
    for (const role of ['admin', 'manager'] as const) {
      expect(teachersEntry(role, ACCESS.ops)?.path).toBe('/teachers/files')
      expect(teachersEntry(role, ACCESS.sales)?.path).toBe('/teachers/files')
    }
  })

  it('the Teachers department keeps the area as it was: it opens on Statistics', () => {
    expect(teachersEntry('admin', ACCESS.teachers)?.path).toBe('/teachers')
  })

  it('an account the server did not confirm gets no Teachers entry', () => {
    expect(teachersEntry('admin', ACCESS.none)).toBeUndefined()
  })

  it('the البلاغات (Reports) tab of Attendance & complaints stays moderation.view\'s: Operations and Sales members never get it, and no queue is asked for', async () => {
    for (const [staff, basis] of [[opsMember, 'operations'], [makeStaff({ id: 'sa-1', name: 'Sales One', role: 'admin' }), 'sales']] as const) {
      on('GET', /\/lessons\/access$/, () => json(basis === 'sales' ? ACCESS.sales : ACCESS.ops))
      on('GET', /\/teacher-records\/access$/, () =>
        json({ basis, attendance: { view: true, record: true, decide: basis === 'operations', excuse: true }, grants: { view: true, record: true }, leaveBalance: false, amounts: false, opensFile: true }),
      )
      on('GET', /\/discipline\/violations/, () => json({ violations: [] }))
      const { unmount } = renderWithProviders(<AppRoutes />, { staff, route: '/teacher-attendance?section=reports' })
      expect(await screen.findByRole('button', { name: /^Lateness/ })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Reports' })).not.toBeInTheDocument()
      expect(calls('GET', /\/moderation\/reports/)).toHaveLength(0)
      unmount()
    }
  })

  it('no teacher statistics entry is offered to Operations or Sales', () => {
    for (const access of [ACCESS.ops, ACCESS.sales]) {
      const keys = destinationsFor('admin' as never, access).flatMap((d) => entriesOf(d)).map((e) => e.key)
      expect(keys).not.toContain('teacher-stats')
      expect(keys).not.toContain('payroll')
    }
  })
})

describe('the Teachers area, per role', () => {
  it('Operations: one tab, Teacher files -- no statistics, no schedules, no supervision, no boards', async () => {
    on('GET', /\/lessons\/access$/, () => json(ACCESS.ops))
    renderWithProviders(<AppRoutes />, { staff: opsMember, route: '/teachers/files' })
    const tabs = await screen.findByRole('navigation', { name: 'Teachers' })
    expect(await within(tabs).findByRole('link', { name: 'Teacher files' })).toHaveAttribute('href', '/teachers/files')
    for (const name of ['Statistics', 'Needs action', 'Schedules', 'Students', 'Supervision', 'Boards']) {
      expect(within(tabs).queryByRole('link', { name })).not.toBeInTheDocument()
    }
  })

  it('Sales: the same one tab', async () => {
    on('GET', /\/lessons\/access$/, () => json(ACCESS.sales))
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/teachers/files' })
    const tabs = await screen.findByRole('navigation', { name: 'Teachers' })
    expect(await within(tabs).findByRole('link', { name: 'Teacher files' })).toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Statistics' })).not.toBeInTheDocument()
    expect(within(tabs).queryByRole('link', { name: 'Supervision' })).not.toBeInTheDocument()
  })

  it('the Teachers department: every tab it had (Statistics first)', async () => {
    on('GET', /\/lessons\/access$/, () => json(ACCESS.teachers))
    renderWithProviders(<AppRoutes />, { staff: teachersMember, route: '/teachers/files' })
    const tabs = await screen.findByRole('navigation', { name: 'Teachers' })
    expect(await within(tabs).findByRole('link', { name: 'Statistics' })).toHaveAttribute('href', '/teachers')
    expect(within(tabs).getByRole('link', { name: 'Teacher files' })).toBeInTheDocument()
    expect(within(tabs).getByRole('link', { name: 'Supervision' })).toBeInTheDocument()
  })
})

describe('the list and the file, for Operations and Sales', () => {
  it('lists every teacher and offers Add teacher (the server said canAdd)', async () => {
    on('GET', /\/lessons\/access$/, () => json(ACCESS.ops))
    renderWithProviders(<AppRoutes />, { staff: opsMember, route: '/teachers/files' })
    expect(await screen.findByText('Teacher One')).toBeInTheDocument()
    expect(screen.getByText('Teacher Two')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Add teacher/ })).toBeInTheDocument()
  })

  it('opens the file as the read-only record: who, students, complaints -- no pay, no statistics, no evaluations, no edit', async () => {
    on('GET', /\/lessons\/access$/, () => json(ACCESS.sales))
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/teachers/files/t-1' })
    expect(await screen.findByText('Teacher One', { selector: 'h1' })).toBeInTheDocument()
    expect(screen.getByText(/Pay, statistics and evaluations are not shown/)).toBeInTheDocument()
    // The tabs the read-only record has, and none of the others.
    const tabs = await screen.findByRole('group', { name: /^(Parts of the file|أقسام الملف)$/ })
    expect(within(tabs).getByRole('button', { name: /^Overview/ })).toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: /^Students/ })).toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: /^Records/ })).toBeInTheDocument()
    for (const name of ['Evaluations', 'Leave', 'Schedule', 'Qualifications', 'Follow-up', 'Pay']) {
      expect(within(tabs).queryByRole('button', { name: new RegExp(`^${name}`) })).not.toBeInTheDocument()
    }
    // Personal details are readable; nothing is editable.
    expect(screen.getByText('teacher.one@example.test')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Edit/ })).not.toBeInTheDocument()
    // The page never asked for what the server would refuse: pay, the month's statistics, evaluations, the supervision timeline.
    expect(calls('GET', /\/finance/)).toHaveLength(0)
    expect(calls('GET', /\/stats\//)).toHaveLength(0)
    expect(calls('GET', /\/evaluations/)).toHaveLength(0)
    expect(calls('GET', /\/teachers\/t-1\/supervision$/)).toHaveLength(0)
  })
})
