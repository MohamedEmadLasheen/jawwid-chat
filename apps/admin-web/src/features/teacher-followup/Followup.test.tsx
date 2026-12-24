import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { TeacherFile } from '@/features/teacher-files/api'
import type { TeacherRecordsAccess } from '@/features/teacher-records/api'
import type { MonthSummary, OutcomeGroup, TeacherFollowup } from './types'

/**
 * Teacher follow-up UI, through the real routes with `fetch` answered at the
 * network boundary. The API is mocked to the contract in ./types.ts.
 * Synthetic people only.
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

const owner = makeStaff({ id: 'o-1', name: 'QA Owner', role: 'super_admin' })
const supervisor = makeStaff({ id: 's-1', name: 'Supervisor One', role: 'admin' })

const RECORDS: TeacherRecordsAccess = {
  basis: 'super_admin',
  attendance: { view: true, record: true, decide: true },
  grants: { view: true, record: true },
  leaveBalance: true,
  amounts: false,
  opensFile: true,
}

const row = (teacherId: string, name: string, n: number) => ({
  teacherId,
  name,
  completed: { count: 4 * n, minutes: 120 * n },
  upcoming: 1 + n,
  trials: 2 + n,
  trialsSubscribed: 1 + n,
  studentApology: 3 + n,
  studentApologyMadeUp: 2 + n,
  teacherApology: 4 + n,
  studentNoShow: 5 + n,
  teacherNoShow: 6 + n,
  noReport: 7 + n,
  lateness: 8 + n,
  leaves: 9 + n,
  complaints: 10 + n,
  praise: 11 + n,
})

const SUMMARY: MonthSummary = {
  month: '2026-11',
  timezone: 'Africa/Cairo',
  hoursBasis: 'scheduled',
  rows: [row('t-1', 'Teacher One', 1), row('t-2', 'Teacher Two', 2)],
  totals: { ...row('x', 'x', 0), completed: { count: 12, minutes: 360 }, upcoming: 5, trials: 7, trialsSubscribed: 5, studentApology: 9, studentApologyMadeUp: 6, teacherApology: 11, studentNoShow: 13, teacherNoShow: 15, noReport: 17, lateness: 19, leaves: 21, complaints: 23, praise: 25 },
}

const empty: OutcomeGroup = { byLength: [], total: { classes: 0, totalMinutes: 0 } }
const FOLLOWUP: TeacherFollowup = {
  month: '2026-11',
  groups: {
    completed: {
      byLength: [
        { minutes: 30, classes: 4, totalMinutes: 120 },
        { minutes: 60, classes: 1, totalMinutes: 60 },
      ],
      total: { classes: 5, totalMinutes: 180 },
    },
    upcoming: empty,
    trials: empty,
    studentApology: empty,
    teacherApology: empty,
    studentNoShow: empty,
    teacherNoShow: empty,
    noReport: { byLength: [{ minutes: 45, classes: 1, totalMinutes: 45 }], total: { classes: 1, totalMinutes: 45 } },
  },
  lateness: [{ id: 'l-1', date: '2026-11-05T09:00:00Z', label: 'Ten minutes late', status: 'open', authorName: 'Supervisor One' }],
  apologies: [],
  leaves: [{ id: 'v-1', date: '2026-11-09T09:00:00Z', label: 'Annual leave', authorName: null, authorDeleted: true }],
  complaints: [],
  praise: [],
  certificates: [],
  missing: ['praise'],
}

function teacherFile(access: TeacherFile['access']): TeacherFile {
  return {
    access,
    teacher: { id: 't-1', name: 'Teacher One', isActive: true, leftAt: null },
    personal: { fullName: 'Teacher One', phone: null, email: null, joinedOn: '2025-09-01', updatedAt: '2026-10-18T09:00:00Z', updatedBy: null },
    assignedStudents: [],
    supervision: { complaints: [], monthlyComments: [], daysOff: [] },
    employment: { teachingMarket: 'Gulf', studentCount: 0 },
    history: { bonuses: [], deductions: [] },
  } as unknown as TeacherFile
}

/** The same month in the shape the real API sends (lessons by bucket, `trial` not `trials`, authors as objects). */
function asServer(f: TeacherFollowup) {
  const item = (i: TeacherFollowup['lateness'][number]) => ({
    id: i.id, date: i.date, label: i.label, status: i.status ?? null, note: null,
    author: i.authorName ? { id: 'a', name: i.authorName } : null, authorDeleted: i.authorDeleted === true,
  })
  const lessons = Object.fromEntries(
    Object.entries(f.groups).map(([k, g]) => [k === 'trials' ? 'trial' : k, { groups: g.byLength, total: g.total }]),
  )
  return { month: f.month, lessons, lateness: f.lateness.map(item), apologies: f.apologies.map(item), leaves: f.leaves.map(item), complaints: f.complaints.map(item), praise: f.praise.map(item), certificates: f.certificates.map(item), missing: f.missing }
}

function followupOn(canViewAll = true) {
  on('GET', /\/teacher-followup\/access$/, () => json({ enabled: true, canViewAll }))
  on('GET', /\/teacher-followup\/month\?/, () => json(SUMMARY))
  on('GET', /\/teacher-followup\/teachers\/t-1\?/, () => json(asServer(FOLLOWUP)))
}

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/teacher-records\/access$/, () => json(RECORDS))
  on('GET', /\/teacher-files$/, () => json({ access: { canEditPersonal: false, canWriteSupervision: true }, teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, studentCount: 0, openComplaints: 0 }] }))
  on('GET', /\/teacher-files\/t-1$/, () => json(teacherFile({ canEditPersonal: true, canWriteSupervision: true, canViewFinance: true })))
  on('GET', /\/teacher-files\/t-1\/finance/, () => json({ month: '2026-11', keyConfigured: true, terms: [], currentTerms: null, payoutAccount: null, adjustments: [], unpriced: { bonusEntryIds: [], violationIds: [] }, summary: [] }))
  on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () => json({ teacherId: 't-1', month: '2026-11', zone: 'Africa/Cairo', counts: { reports: 0, onTime: 0, late: 0, pending: 0, missing: 0 }, lessons: [], nextCursor: null }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

async function fileTabs() {
  return within(await screen.findByRole('group', { name: /^(Parts of the file|أقسام الملف)$/ }))
}

describe('the Month summary tab', () => {
  it('is the first tab, with one row per teacher, a totals row, the columns in order, and no cancelled column', async () => {
    followupOn()
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    const table = await screen.findByRole('table', { name: 'Month summary for all teachers' })
    const tabs = screen.getByRole('group', { name: 'Sections' })
    expect(within(tabs).getAllByRole('button')[0]).toHaveTextContent('Month summary')
    expect(within(tabs).getAllByRole('button')[0]).toHaveAttribute('aria-pressed', 'true')

    const headers = within(table).getAllByRole('columnheader').map((h) => h.textContent)
    expect(headers).toEqual([
      'Teacher',
      'Completed (count · hours)',
      'Upcoming',
      'Past lessons with no report (not completed)',
      'Trials',
      'Trial lessons the student subscribed after',
      'Student apology',
      'Make-up lessons',
      'Teacher apology',
      'Student no-show',
      'Teacher no-show',
      'Lateness',
      'Leaves',
      'Complaints',
      'Praise',
    ])
    expect(screen.queryByText(/cancel/i)).not.toBeInTheDocument()

    const one = within(table).getByRole('link', { name: /Teacher One/ }).closest('[role="row"]') as HTMLElement
    // 4 completed lessons of 120 scheduled minutes = 2 hours; then upcoming, no report, trials, subscribed, excused, made up, ...
    expect(within(one).getAllByRole('cell').map((c) => c.textContent)).toEqual(['42 h', '2', '8', '3', '2', '4', '3', '5', '6', '7', '9', '10', '11', '12'])
    expect(within(table).getByText('Teacher Two')).toBeInTheDocument()
    const total = within(table).getByRole('rowheader', { name: /^Total/ }).closest('[role="row"]') as HTMLElement
    const totals = within(total).getAllByRole('cell').map((c) => c.textContent)
    expect(totals[0]).toBe('126 h')
    // the new figures: subscribed trials (5), made-up excuses (6), in the Total row
    expect(totals[4]).toBe('5')
    expect(totals[6]).toBe('6')
    expect(screen.getByText(/Hours = scheduled length \(end minus start\)/)).toBeInTheDocument()
  })

  it('keeps zeros quiet but readable by a screen reader, and shows the empty month', async () => {
    followupOn()
    on('GET', /\/teacher-followup\/month/, () =>
      json({ ...SUMMARY, rows: [{ ...row('t-9', 'Zero Teacher', 0), completed: { count: 0, minutes: 0 }, upcoming: 0, trials: 0, trialsSubscribed: 0, studentApology: 0, studentApologyMadeUp: 0, teacherApology: 0, studentNoShow: 0, teacherNoShow: 0, noReport: 0, lateness: 0, leaves: 0, complaints: 0, praise: 0 }] }),
    )
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    const table = await screen.findByRole('table', { name: 'Month summary for all teachers' })
    const zero = within(table).getByRole('link', { name: /Zero Teacher/ }).closest('[role="row"]') as HTMLElement
    const cells = within(zero).getAllByRole('cell')
    expect(cells[1]).toHaveTextContent('·0')
    expect(cells[1]!.querySelector('.sr-only')).toHaveTextContent('0')
    unmount()
    on('GET', /\/teacher-followup\/month/, () => json({ ...SUMMARY, rows: [], totals: { ...SUMMARY.totals, completed: { count: 0, minutes: 0 } } }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    expect(await screen.findByText('No teachers this month.')).toBeInTheDocument()
  })

  it('one teacher picked: that teacher alone, in their own page with a list behind each number; "All teachers" brings the table back', async () => {
    followupOn()
    const line = (id: string, date: string, student: string | null, extra: object = {}) => ({ id, date, time: '10:00', student, ...extra })
    const empty = { total: 0, hidden: 0, items: [] }
    on('GET', /\/teacher-followup\/teachers\/t-1\?/, () =>
      json({
        ...asServer(FOLLOWUP),
        teacher: { id: 't-1', name: 'Teacher One' },
        complaints: [{ id: 'c-1', date: '2026-11-08', label: 'complaint', status: 'open', note: null, author: null, authorDeleted: false }],
        lists: {
          noReport: { total: 1, hidden: 0, items: [line('n1', '2026-11-04', 'Child Three')] },
          studentApology: { total: 4, hidden: 1, items: [line('a1', '2026-11-03', 'Child One'), line('a2', '2026-11-09', 'Child Two'), line('a3', '2026-11-30', 'Child One')] },
          madeUp: { total: 2, hidden: 0, items: [line('a1', '2026-11-03', 'Child One', { madeUpDate: '2026-12-02' }), line('a2', '2026-11-09', 'Child Two', { madeUpDate: '2026-11-12' })] },
          subscribedTrials: { total: 1, hidden: 0, items: [line('t1', '2026-11-06', 'Prospect One')] },
          teacherApology: empty, studentNoShow: empty, teacherNoShow: empty,
        },
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance?teacher=t-1' })
    const excused = await screen.findByRole('region', { name: 'Student apology' })
    expect(screen.queryByRole('table')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => /teacher-followup\/teachers\/t-1\?month=/.test(String(u)))).toBe(true)
    // the number, the lines behind it, and the lines the caller may not see counted apart: 3 shown + 1 hidden = 4
    expect(within(excused).getByText('4')).toBeInTheDocument()
    expect(within(excused).getAllByRole('listitem')).toHaveLength(4)
    expect(within(excused).getByText(/1 you cannot see/)).toBeInTheDocument()
    expect(within(excused).getByText('2 of 4 made up')).toBeInTheDocument()
    // the make-up list: the excused lesson's day and the day it was held, with the student
    const makeUps = screen.getByRole('region', { name: 'Make-up lessons' })
    expect(within(makeUps).getByText('2')).toBeInTheDocument()
    expect(within(makeUps).getAllByRole('listitem')).toHaveLength(2)
    expect(within(makeUps).getByText('Child One')).toBeInTheDocument()
    expect(within(makeUps).getByText(/made up on 2 December/)).toBeInTheDocument()
    // subscribed trials: named, and the trial count beside it
    const subscribed = screen.getByRole('region', { name: 'Trial lessons the student subscribed after' })
    expect(within(subscribed).getByText('Prospect One')).toBeInTheDocument()
    // records keep their own sections; a subject with nothing says so quietly
    expect(within(screen.getByRole('region', { name: 'Complaints' })).getByText('Open')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Teacher no-show' })).getByText('Nothing this month')).toBeInTheDocument()
    expect(screen.queryByText('Teacher Two')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /All teachers/ }))
    expect(await screen.findByRole('table', { name: 'Month summary for all teachers' })).toBeInTheDocument()
    expect(screen.getByText('Teacher Two')).toBeInTheDocument()
  })

  it('on a phone: no table, one card per teacher, a tap opens the rest (make-ups and subscribed trials included)', async () => {
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue({ width: 390, height: 800, top: 0, left: 0, right: 390, bottom: 800, x: 0, y: 0, toJSON: () => ({}) })
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    try {
      followupOn()
      renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
      const list = await screen.findByRole('list', { name: 'Month summary for all teachers' })
      expect(screen.queryByRole('table')).not.toBeInTheDocument()
      const items = within(list).getAllByRole('listitem') as [HTMLElement, HTMLElement, HTMLElement]
      expect(items).toHaveLength(3) // the academy total, then two teachers
      expect(within(items[0]).getByText('Academy total')).toBeInTheDocument()
      // the one-line summary on the card: excused and made up, trials and subscribed
      expect(within(items[1]).getByText('Excused 4 · made up 3 · Trials 3 (2 subscribed)')).toBeInTheDocument()
      await userEvent.click(within(items[1]).getByRole('button', { name: 'Details of Teacher One' }))
      const sheet = await screen.findByRole('dialog')
      const make = within(sheet).getByText('Make-up lessons').closest('div') as HTMLElement
      expect(make).toHaveTextContent('3')
      expect(within(within(sheet).getByText('Trial lessons the student subscribed after').closest('div') as HTMLElement).getByText('2')).toBeInTheDocument()
      expect(within(sheet).getByRole('link', { name: 'Open the file of Teacher One' })).toHaveAttribute('href', '/admin/teachers/t-1?tab=followup&month=2026-11')
    } finally {
      rect.mockRestore()
      vi.unstubAllGlobals()
      vi.stubGlobal('fetch', fetchMock)
    }
  })

  it("opens the teacher's file on its follow-up tab, for the same month", async () => {
    followupOn()
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    const link = await screen.findByRole('link', { name: /Teacher One/ })
    expect(link).toHaveAttribute('href', '/admin/teachers/t-1?tab=followup&month=2026-11')
  })

  it('is in Arabic when the language is Arabic', async () => {
    followupOn()
    renderWithProviders(<AppRoutes />, { staff: owner, locale: 'ar', route: '/admin/teacher-attendance' })
    expect(await screen.findByRole('table', { name: 'ملخص الشهر لكل المعلمين' })).toBeInTheDocument()
    expect(screen.getByText(/الساعات = المدة المجدولة/)).toBeInTheDocument()
  })

  it('does not exist while the flag is off: the page is as it was', async () => {
    on('GET', /\/teacher-followup\/access$/, () => json({ enabled: false, canViewAll: true }))
    on('GET', /\/teacher-attendance|\/discipline|\/teacher-supervision|\/leave/, () => json([]))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    const tabs = await screen.findByRole('group', { name: 'Sections' })
    expect(within(tabs).queryByRole('button', { name: 'Month summary' })).not.toBeInTheDocument()
    expect(within(tabs).getAllByRole('button')[0]).toHaveTextContent('Leave')
    expect(fetchMock.mock.calls.some(([u]) => /teacher-followup\/month/.test(String(u)))).toBe(false)
  })

  it('is offered to an Operations supervisor too (the server narrows the rows to their own teachers)', async () => {
    followupOn(false)
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teacher-attendance' })
    const tabs = await screen.findByRole('group', { name: 'Sections' })
    expect(await within(tabs).findByRole('button', { name: 'Month summary' })).toBeInTheDocument()
  })
})

describe("the teacher file's Follow-up tab", () => {
  it('shows one card per outcome grouped by length with a total line, then the records', async () => {
    followupOn()
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1?tab=followup&month=2026-11' })
    const completed = await screen.findByRole('article', { name: 'Completed' })
    expect(within(completed).getByText('30 min: 4 classes, total 2 hours')).toBeInTheDocument()
    expect(within(completed).getByText('60 min: 1 class, total 1 hour')).toBeInTheDocument()
    expect(within(completed).getByText('Total: 5 classes, 3 hours')).toBeInTheDocument()
    const noReport = screen.getByRole('article', { name: 'Past, no report (not completed)' })
    expect(within(noReport).getByText('45 min: 1 class, total 0.8 hours')).toBeInTheDocument()
    expect(within(screen.getByRole('article', { name: 'Upcoming' })).getByText('Total: 0 classes, 0 hours')).toBeInTheDocument()
    expect(screen.queryByText(/cancel/i)).not.toBeInTheDocument()
    expect(screen.getByText(/Hours = scheduled length/)).toBeInTheDocument()

    const lateness = screen.getByRole('region', { name: 'Lateness' })
    expect(within(lateness).getByText('Ten minutes late')).toBeInTheDocument()
    expect(within(lateness).getByText('Supervisor One')).toBeInTheDocument()
    // A deleted author reads as "Deleted account", never blank.
    expect(within(screen.getByRole('region', { name: 'Leaves' })).getByText('Deleted account')).toBeInTheDocument()
    // A section with no source says so quietly.
    expect(within(screen.getByRole('region', { name: 'Praise' })).getByText('No record source yet.')).toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => /teacher-followup\/teachers\/t-1\?month=2026-11/.test(String(u)))).toBe(true)
  })

  it('is a tab only while the flag is on, and is deep-linkable', async () => {
    followupOn()
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    expect(await (await fileTabs()).findByRole('button', { name: 'Follow-up' })).toBeInTheDocument()
    unmount()

    on('GET', /\/teacher-followup\/access$/, () => json({ enabled: false, canViewAll: true }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1?tab=followup' })
    const tabs = await fileTabs()
    expect(tabs.queryByRole('button', { name: 'Follow-up' })).not.toBeInTheDocument()
    expect(screen.queryByRole('article', { name: 'Completed' })).not.toBeInTheDocument()
  })
})

describe('Teacher pay, in Finance > Payroll (المرتبات)', () => {
  it('is no longer a tab of the file', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    expect((await fileTabs()).queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument()
  })

  it('shows the pay of the chosen teacher with a searchable picker, under the Payroll tabs (Teacher pay first)', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll' })
    const nav = await screen.findByRole('navigation', { name: 'Payroll sections' })
    expect(within(nav).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/payroll', '/payroll/settings'])
    expect(within(nav).getByRole('link', { name: 'Teacher pay' })).toHaveAttribute('href', '/payroll')
    const picker = await screen.findByRole('combobox', { name: 'Teacher' })
    expect(picker.tagName).toBe('INPUT')
    expect(screen.queryByRole('region', { name: 'Financial summary' })).not.toBeInTheDocument()
  })

  it('carries the default deduction amounts in the Payroll settings tab (not under Accounts), set in place; hidden when the server refuses', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    on('GET', /\/teacher-files\/finance\/deduction-defaults$/, () => json({ currencies: ['EGP'], defaults: [] }))
    on('POST', /\/teacher-files\/finance\/deduction-defaults$/, () => json({ currencies: ['EGP'], defaults: [{ kind: 'deduction_1', currency: 'EGP', amount: '150.00', setAt: '2026-10-22T09:00:00Z', setBy: { id: 'a', name: 'Admin' } }] }))
    const first = renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll/settings' })
    const defaults = await screen.findByRole('region', { name: 'Default deduction amounts' })
    await userEvent.type(await within(defaults).findByRole('textbox', { name: 'First deduction EGP' }), '150')
    await userEvent.click(within(defaults).getAllByRole('button', { name: 'Set' })[0]!)
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u, i]) => /deduction-defaults$/.test(String(u)) && (i as RequestInit | undefined)?.method === 'POST')).toHaveLength(1))
    first.unmount()
    on('GET', /\/teacher-files\/finance\/deduction-defaults$/, () => json({ error: { code: 'COMM.TEACHER_FILE_DENIED', message: 'no' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/payroll/settings' })
    await waitFor(() => expect(fetchMock.mock.calls.filter(([u]) => /deduction-defaults$/.test(String(u))).length).toBeGreaterThan(1))
    expect(screen.queryByRole('region', { name: 'Default deduction amounts' })).not.toBeInTheDocument()
  })

  it('is hidden from a role that may not open Teacher Files', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/payroll' })
    expect(await screen.findByText(/Teacher pay is for the super admin and the Teachers manager only/)).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Teacher' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([u]) => /teacher-files\/t-1/.test(String(u)))).toBe(false)
  })

  it('shows the Teachers manager the tab, and the finance only when the file says canViewFinance', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    on('GET', /\/teacher-files\/t-1$/, () => json(teacherFile({ canEditPersonal: false, canWriteSupervision: true })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/payroll?teacher=t-1' })
    expect(await screen.findByRole('region', { name: 'Bonus history' })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Financial summary' })).not.toBeInTheDocument()
    // The default deduction amounts ask their own route (the server refuses it and the section stays hidden); no file finance is read.
    expect(fetchMock.mock.calls.some(([u]) => /\/finance(?!\/deduction-defaults)/.test(String(u)))).toBe(false)
  })

  it('sends the old Accounts address of Teacher pay to Payroll, keeping the chosen teacher', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    on('GET', /\/teacher-files\/t-1$/, () => json(teacherFile({ canEditPersonal: false, canWriteSupervision: true })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/accounts/teacher-pay?teacher=t-1' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Teacher' })).toHaveValue('Teacher One'))
    expect(await screen.findByRole('navigation', { name: 'Payroll sections' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Account pages' })).not.toBeInTheDocument()
  })

  it('sends the old Pay link of the file to the same teacher in Payroll', async () => {
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    on('GET', /\/teacher-files\/t-1$/, () => json(teacherFile({ canEditPersonal: false, canWriteSupervision: true })))
    renderWithProviders(<AppRoutes />, { staff: supervisor, route: '/teachers/files/t-1?tab=pay' })
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Teacher' })).toHaveValue('Teacher One'))
    expect(await screen.findByRole('region', { name: 'Bonus history' })).toBeInTheDocument()
  })
})
