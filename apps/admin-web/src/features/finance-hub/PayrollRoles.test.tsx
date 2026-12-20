import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { DeptList, DeptSubmission, PayDept, PayrollEngineAccess, SlipStatus, SlipView, TeacherMonthStats } from '@/features/payroll-engine/api'

/** PD-86: payroll by department -- the manager's one department and the hand-over to the owner, the owner's approval, the Teachers team's stats. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let calls: Array<{ method: string; url: string; body: unknown }>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const MONTH = '2026-11'

const staffSlip = (id: string, name: string, status: SlipStatus, canInput: boolean): SlipView => ({
  key: `staff:${id}`, month: MONTH, status,
  payee: { kind: 'staff', id, name, dept: 'operations', timeKind: 'full' },
  currency: 'EGP', lines: [], earningsMinor: 400000, deductionsMinor: 0, netMinor: 400000, blockers: [], warnings: [], kpiHit: false, usd: null, approvedAt: null, paidAt: null,
  canInput, canApprove: false, canUnapprove: false, canMarkPaid: false, unapprovals: [],
})
const STATS: TeacherMonthStats = { lessonsWithReport: 12, minutesWithReport: 630, trialsSubscribed: 2, trialsNotSubscribed: 1, absences: 1, lateness: 3, apologies: 0, disciplineDeductions: 1, disciplineDeductionMinor: 7500 }
const teacherSlip = (): SlipView => ({
  ...staffSlip('t-1', 'Teacher One', 'draft', true),
  key: 'teacher:t-1', payee: { kind: 'teacher', id: 't-1', name: 'Teacher One', dept: 'teaching', timeKind: null, teacherType: 'hourly', subject: 'quran' }, stats: STATS,
})
const sub = (over: Partial<DeptSubmission> = {}): DeptSubmission => ({ id: 'd-ops', name: 'operations', status: 'open', submittedAt: null, submittedByName: null, people: 1, canSubmit: true, canWithdraw: false, ...over })
const list = (dept: PayDept, slips: SlipView[], departments: DeptSubmission[], draft = 1, submitted = 0): DeptList => ({
  month: MONTH, dept, locked: false, slips, candidates: [], departments,
  totals: { approvedUsdMinor: 0, draftCount: draft, submittedCount: submitted, approvedCount: 0, paidCount: 0, sentCount: 0 },
})

const open = (staff: ReturnType<typeof makeStaff>, access: PayrollEngineAccess, query = '') => {
  on('GET', /\/payroll-engine\/access$/, () => json(access))
  return renderWithProviders(<AppRoutes />, { staff, route: `/finance?tab=payroll&month=${MONTH}${query}`, locale: 'ar' })
}

beforeEach(() => {
  routes = []
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-tabs\/access$/, () => json({ enabled: true, tabs: [] }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: false }))
  on('GET', /\/month-result\/access$/, () => json({ enabled: false }))
  on('GET', /\/money-in\/access$/, () => json({ enabled: false }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the manager: one department, then إرسال للمالك', () => {
  const manager = makeStaff({ id: 'm-1', name: 'Ops Manager', role: 'manager' })
  const access: PayrollEngineAccess = { enabled: true, isOwner: false, canSubmit: true, departments: [{ dept: 'operations', canInput: true, canApprove: false }] }

  it('sees only their department (no department switcher), its people, and a clear submit action', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list('operations', [staffSlip('p-1', 'Person One', 'draft', true)], [sub()])))
    open(manager, access)
    expect(await screen.findByRole('link', { name: 'فتح القسيمة: Person One' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'الأقسام' })).toBeNull()
    expect(screen.getByRole('button', { name: 'إرسال للمالك' })).toBeEnabled()
    expect(screen.getByText('قيد الإدخال')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'اعتماد القسم' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'شروط مرتب المعلمين' })).toBeNull()
  })

  it('submitting posts the month and the department, and a submitted department is locked with a take-back button', async () => {
    let submitted = false
    on('GET', /\/payroll-engine\/departments\/operations\?/, () =>
      json(submitted
        ? list('operations', [staffSlip('p-1', 'Person One', 'submitted', false)], [sub({ status: 'submitted', canSubmit: false, canWithdraw: true, submittedByName: 'Ops Manager' })], 0, 1)
        : list('operations', [staffSlip('p-1', 'Person One', 'draft', true)], [sub()])))
    on('POST', /\/payroll-engine\/submissions$/, () => { submitted = true; return json({ departmentId: 'd-ops', month: MONTH, status: 'submitted' }) })
    open(manager, access)
    await userEvent.click(await screen.findByRole('button', { name: 'إرسال للمالك' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/payroll-engine/submissions'))?.body).toEqual({ month: MONTH, departmentId: 'd-ops' }))
    expect(await screen.findByText('عند المالك', { selector: '.badge' })).toBeInTheDocument()
    expect(screen.getByText(/البنود مقفلة/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'إرسال للمالك' })).toBeNull()
    expect(screen.getByRole('button', { name: 'سحب الإرسال' })).toBeEnabled()
  })

  it('taking it back calls DELETE for that department and month', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () =>
      json(list('operations', [staffSlip('p-1', 'Person One', 'submitted', false)], [sub({ status: 'submitted', canSubmit: false, canWithdraw: true })], 0, 1)))
    on('DELETE', /\/payroll-engine\/submissions\/d-ops/, () => json({ departmentId: 'd-ops', month: MONTH, status: 'open' }))
    open(manager, access)
    await userEvent.click(await screen.findByRole('button', { name: 'سحب الإرسال' }))
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && /submissions\/d-ops\?month=2026-11$/.test(c.url))).toBe(true))
  })
})

describe('the owner approves a department in one action', () => {
  const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })
  const access: PayrollEngineAccess = {
    enabled: true, isOwner: true, canSubmit: false,
    departments: (['teaching', 'sales', 'operations', 'supervision', 'marketing'] as const).map((dept) => ({ dept, canInput: true, canApprove: true })),
  }
  it('a submitted department shows اعتماد القسم; the result names the slips left for the owner', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () =>
      json(list('operations', [staffSlip('p-1', 'Person One', 'submitted', true)], [sub({ status: 'submitted', canSubmit: false, canWithdraw: true, submittedByName: 'Ops Manager' })], 0, 1)))
    on('POST', /\/payroll-engine\/departments\/operations\/approve$/, () => json({ month: MONTH, dept: 'operations', approved: 3, skipped: [{ key: 'staff:p-9', name: 'No Salary', reason: 'x' }] }))
    open(owner, access, '&dept=operations')
    expect(await screen.findByText(/أرسلها Ops Manager/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'إرسال للمالك' })).toBeNull()
    expect(screen.getByRole('button', { name: 'إرجاع القسم للمدير' })).toBeEnabled()
    await userEvent.click(screen.getByRole('button', { name: 'اعتماد القسم' }))
    await waitFor(() => expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/operations/approve'))?.body).toEqual({ month: MONTH, departmentId: 'd-ops' }))
    expect(await screen.findByText(/تم اعتماد 3 قسيمة/)).toBeInTheDocument()
    expect(screen.getByText(/No Salary/)).toBeInTheDocument()
  })
  it('an open department has nothing to approve', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list('operations', [staffSlip('p-1', 'Person One', 'draft', true)], [sub({ canSubmit: false })])))
    open(owner, access, '&dept=operations')
    await screen.findByRole('link', { name: 'فتح القسيمة: Person One' })
    expect(screen.queryByRole('button', { name: 'اعتماد القسم' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'إرسال للمالك' })).toBeNull()
  })
})

describe('the Teachers Supervision team: every member sees the teachers\' pay with the lesson stats', () => {
  const member = makeStaff({ id: 'a-1', name: 'Supervisor', role: 'admin' })
  const access: PayrollEngineAccess = { enabled: true, isOwner: false, canSubmit: false, departments: [{ dept: 'teaching', canInput: true, canApprove: false }] }
  it('shows the stats on each teacher row, no submit button, no owner-only links', async () => {
    on('GET', /\/payroll-engine\/departments\/teaching\?/, () => json(list('teaching', [teacherSlip()], [sub({ id: 'd-t', name: 'teachers', canSubmit: false })])))
    open(member, access)
    const row = await screen.findByRole('link', { name: 'فتح القسيمة: Teacher One' })
    const stats = within(row).getByTestId('fh-stats')
    const expected: Array<[string, string]> = [['حصص بتقارير', '12'], ['الساعات', '10.5'], ['تجريبية اشترك', '2'], ['تجريبية لم يشترك', '1'], ['غياب', '1'], ['تأخير', '3'], ['اعتذارات', '0']]
    for (const [label, value] of expected) {
      expect(within(stats).getByText(label).parentElement).toHaveTextContent(value)
    }
    expect(within(stats).getByText('خصومات الانضباط').parentElement).toHaveTextContent('1')
    expect(screen.queryByRole('button', { name: 'إرسال للمالك' })).toBeNull()
    expect(screen.queryByRole('link', { name: 'شروط مرتب المعلمين' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'معدلات المكافآت' })).toBeNull()
  })
})
