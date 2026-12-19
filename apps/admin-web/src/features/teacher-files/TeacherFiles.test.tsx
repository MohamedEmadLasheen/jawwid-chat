import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { isoToAcademyWallClock } from '@/core/time/academyTime'
import type { TeacherFile, TeacherSummary } from './api'
import { chooseOption } from '@/test/select'

/**
 * PD-10 Teacher Files, through the real routes and the real API client, with
 * `fetch` answered at the network boundary. These prove the page's side of
 * the contract: the navigation follows the server's answer, the controls
 * follow `access`, and requests carry what the server expects. Who may do
 * what is proven server-side (apps/api test/integration/teacher-file.spec.ts).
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
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[]) => JSON.parse(String((call[1] as RequestInit).body))

const TEACHERS: TeacherSummary[] = [
  { id: 't-1', name: 'Teacher One', isActive: true, studentCount: 2, openComplaints: 1 },
  { id: 't-2', name: 'Teacher Two', isActive: false, studentCount: 0, openComplaints: 0 },
]

const brief = (id: string, body: string) => ({ id, body, createdAt: '2026-10-18T09:00:00Z', author: { id: 's-1', name: 'Supervisor One' } })

function file(access: TeacherFile["access"] = { canEditPersonal: false, canWriteSupervision: true }): TeacherFile {
  return {
    access,
    teacher: { id: 't-1', name: 'Teacher One', isActive: true, leftAt: null },
    personal: {
      fullName: 'Teacher One',
      phone: '+20 100 555 0147',
      email: 'teacher.one@example.test',
      joinedOn: '2025-09-01',
      updatedAt: '2026-10-18T09:00:00Z',
      updatedBy: { id: 'm-1', name: 'Teachers Manager' },
    },
    assignedStudents: [
      { learnerId: 'l-1', name: 'Child Alpha', level: 'A2', family: { id: 'f-1', displayName: 'Family One' }, supervisor: { id: 's-9', name: 'Ops Supervisor' } },
    ],
    supervision: {
      complaints: [{ ...brief('c-1', 'Started late.'), source: null, resolution: null }],
      monthlyComments: [{ month: '2026-09', current: brief('m-2', 'Strong month.'), earlierVersions: [brief('m-1', 'Draft.')] }],
      daysOff: [{ ...brief('d-1', 'Family matter.'), date: '2026-10-21', cancellation: null }],
    },
    employment: { teachingMarket: 'Gulf', studentCount: 1 },
    history: {
      bonuses: [
        { id: 'b-1', reason: 'Two trial students stayed', createdAt: '2026-10-05T09:00:00Z', author: { id: 'm-1', name: 'Teachers Manager' } },
        { id: 'b-2', reason: 'Covered Saturdays', createdAt: '2026-10-12T09:00:00Z', author: { id: 'm-1', name: 'Teachers Manager' } },
      ],
      deductions: [
        { id: 'v-1', step: 'deduction_1', violation: 'late', month: '2026-10', note: 'Late twice', decidedAt: '2026-10-15T09:00:00Z', author: { id: 's-1', name: 'Supervisor One' } },
      ],
    },
  }
}

const teachersSupervisor = makeStaff({ id: 's-1', name: 'Supervisor One', role: 'admin' })
const teachersManager = makeStaff({ id: 'm-1', name: 'Teachers Manager', role: 'manager' })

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
  on('GET', /\/teacher-files$/, () => json({ access: { canEditPersonal: false, canWriteSupervision: true }, teachers: TEACHERS }))
  on('GET', /\/teacher-files\/t-1$/, () => json(file()))
  // RQA-F1: the lesson reports section reads its own route; empty unless a test says otherwise.
  on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () =>
    json({ teacherId: 't-1', month: '2026-10', zone: 'Africa/Cairo', counts: { reports: 0, onTime: 0, late: 0, pending: 0, missing: 0 }, lessons: [], nextCursor: null }),
  )
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

/** The file is a record with tabs (`?tab=`): open the one a section lives under. */
async function openTab(name: string) {
  // A tab with something in it carries its count in its name ("Students 1").
  const tabs = await screen.findByRole('group', { name: /^(Parts of the file|أقسام الملف)$/ })
  await userEvent.click(within(tabs).getByRole('button', { name: new RegExp(`^${name}`) }))
}

describe('PD-82 the advances tab', () => {
  it('is in the file only where the payroll engine says this person sees the teachers\' payroll', async () => {
    on('GET', /\/payroll-engine\/access$/, () => json({ enabled: true, isOwner: false, departments: [{ dept: 'teaching', canInput: true, canApprove: false }] }))
    on('GET', /\/payroll-engine\/advances\?/, () => json({ payee: { kind: 'teacher', id: 't-1', name: 'Teacher One', dept: 'teaching' }, currency: 'EGP', canInput: true, advances: [], remainingMinor: 0 }))
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: teachersManager, route: '/teachers/files/t-1' })
    await screen.findByRole('button', { name: /^Advances/ })
    await openTab('Advances')
    expect(await screen.findByRole('region', { name: 'Advances' })).toBeInTheDocument()
    unmount()
    on('GET', /\/payroll-engine\/access$/, () => json({ enabled: false, isOwner: false, departments: [] }))
    renderWithProviders(<AppRoutes />, { staff: teachersManager, route: '/teachers/files/t-1' })
    await screen.findByRole('heading', { level: 1, name: /^Teacher One/ })
    const tabs = await screen.findByRole('group', { name: /^(Parts of the file|أقسام الملف)$/ })
    await waitFor(() => expect(calls('GET', /\/payroll-engine\/access$/)).toHaveLength(2))
    expect(within(tabs).queryByRole('button', { name: /^Advances/ })).not.toBeInTheDocument()
  })
})

describe('the Teachers area', () => {
  // Navigation to the area is gated by T5's GET /lessons/access (TeacherStatsPage.test);
  // here: the Teacher files are one of its tabs.
  it('offers Teacher files as a tab of the Teachers area', async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files' })
    const tabs = await screen.findByRole('navigation', { name: 'Teachers' })
    expect(within(tabs).getByRole('link', { name: 'Teacher files' })).toHaveAttribute('href', '/teachers/files')
    expect(within(tabs).getByRole('link', { name: 'Statistics' })).toHaveAttribute('href', '/teachers')
  })
})

describe('the list', () => {
  it('lists every teacher with counts and status, each linking to its file', async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files' })
    const table = await screen.findByRole('table')
    const one = within(table).getByRole('link', { name: /^Teacher One/ })
    expect(one).toHaveAttribute('href', '/teachers/files/t-1')
    const two = within(table).getByText('Teacher Two').closest('tr')!
    expect(within(two).getByText('Left')).toBeInTheDocument()
    expect(screen.queryByText(/example\.test|0147/)).not.toBeInTheDocument()
  })

  it("shows the server's refusal as it is", async () => {
    on('GET', /\/teacher-files$/, () => json({ error: { code: 'COMM.TEACHER_FILE_DENIED', message: 'Teacher Files are administration-only' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files' })
    expect(await screen.findByText('Teacher Files are for the Teachers department and the super admin.')).toBeInTheDocument()
  })
})

describe('a teacher file', () => {
  it('shows every section; the joining date is the same calendar day in any time zone', async () => {
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1' })
    expect(await screen.findByRole('heading', { level: 1, name: /^Teacher One/ })).toBeInTheDocument()
    const personal = screen.getByRole('region', { name: 'Personal information' })
    expect(within(personal).getByText('+20 100 555 0147')).toBeInTheDocument()
    expect(within(personal).getByText('1 Sept 2025')).toBeInTheDocument()
    const monthly = screen.getByRole('region', { name: 'Monthly performance' })
    expect(within(monthly).getByText('September 2026')).toBeInTheDocument()
    expect(within(monthly).getByText('1 earlier version(s)')).toBeInTheDocument()
    const employment = screen.getByRole('region', { name: 'Employment' })
    expect(within(employment).getByText('Gulf')).toBeInTheDocument()
    // A Teachers-department reader: no payroll at all, and the finance route is never asked.
    expect(within(employment).queryByText('Salary type')).not.toBeInTheDocument()
    await openTab('Students')
    expect(within(screen.getByRole('region', { name: 'Assigned students (1)' })).getByText('Child Alpha')).toBeInTheDocument()
    await openTab('Records')
    expect(within(screen.getByRole('region', { name: 'Complaints' })).getByText('Started late.')).toBeInTheDocument()
    await openTab('Leave')
    expect(within(screen.getByRole('region', { name: 'Days off' })).getByText('21 Oct 2026')).toBeInTheDocument()
    // The Pay tab moved to Accounts > Teacher pay: the file no longer has it.
    expect(within(await screen.findByRole('group', { name: 'Parts of the file' })).queryByRole('button', { name: /^Pay/ })).not.toBeInTheDocument()
    unmount()
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/payroll?teacher=t-1' })
    const bonuses = await screen.findByRole('region', { name: 'Bonus history' })
    expect(screen.queryByRole('region', { name: 'Financial summary' })).not.toBeInTheDocument()
    expect(calls('GET', /\/finance(?!\/deduction-defaults)/)).toHaveLength(0)
    expect(within(bonuses).getByText('Two trial students stayed')).toBeInTheDocument()
    expect(within(bonuses).queryByText('Amount')).not.toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Deduction history' })).getByText(/First deduction — Late twice/)).toBeInTheDocument()
    expect(screen.queryByText('Not here yet')).not.toBeInTheDocument()
  })

  it('offers only the controls the server grants: a supervisor writes notes but cannot edit personal information', async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1' })
    await screen.findByRole('heading', { level: 1, name: /^Teacher One/ })
    expect(screen.queryByRole('button', { name: 'Edit personal information' })).not.toBeInTheDocument()
    await openTab('Records')
    expect(screen.getByRole('button', { name: 'Record a complaint' })).toBeInTheDocument()
  })

  it('records a complaint resolution against the complaint it resolves', async () => {
    on('POST', /\/teacher-files\/t-1\/entries$/, () => json({ id: 'r-1', kind: 'complaint_resolution', createdAt: '2026-10-18T10:00:00Z' }, 201))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    // A complaint states its next step; Resolve is behind its menu.
    const complaints = await screen.findByRole('region', { name: 'Complaints' })
    await userEvent.click(await within(complaints).findByRole('button', { name: /^More actions/ }))
    await userEvent.click(await within(complaints).findByRole('menuitem', { name: 'Resolve' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(within(dialog).getByText('Required.')).toBeInTheDocument()
    expect(calls('POST', /\/entries$/)).toHaveLength(0)

    await userEvent.type(within(dialog).getByRole('textbox', { name: 'How it was resolved' }), 'Discussed with the teacher.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/entries$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/entries$/)[0]!)).toEqual({
      kind: 'complaint_resolution',
      body: 'Discussed with the teacher.',
      refersTo: 'c-1',
    })
  })

  it("keeps the dialog open with the server's conflict", async () => {
    on('POST', /\/teacher-files\/t-1\/entries$/, () =>
      json({ error: { code: 'COMM.TEACHER_FILE_CONFLICT', message: 'this day off is already recorded' } }, 409),
    )
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=leave' })
    await userEvent.click(await screen.findByRole('button', { name: 'Record a day off' }))
    const dialog = await screen.findByRole('dialog')
    const day = dialog.querySelector('input[type="date"]') as HTMLInputElement
    await userEvent.type(day, '2026-10-21')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Details' }), 'Again.')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/Already recorded/)
    expect(bodyOf(calls('POST', /\/entries$/)[0]!)).toEqual({ kind: 'day_off', body: 'Again.', dayOffOn: '2026-10-21' })
  })

  it('the Teachers manager edits personal information: only changed fields are sent, an emptied one as null, with a reason', async () => {
    on('GET', /\/teacher-files\/t-1$/, () => json(file({ canEditPersonal: true, canWriteSupervision: true })))
    on('POST', /\/teacher-files\/t-1\/personal$/, () => json(file({ canEditPersonal: true, canWriteSupervision: true }), 201))
    renderWithProviders(<AppRoutes />, { staff: teachersManager, route: '/teachers/files/t-1' })
    await userEvent.click(await screen.findByRole('button', { name: 'Edit personal information' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.clear(within(dialog).getByRole('textbox', { name: 'Email address' }))
    const phone = within(dialog).getByRole('textbox', { name: 'Phone number' })
    await userEvent.clear(phone)
    await userEvent.type(phone, '+20 111 222 3333')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(calls('POST', /\/personal$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Reason for the change' }), 'new SIM')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/personal$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/personal$/)[0]!)).toEqual({ phone: '+20 111 222 3333', email: null, reason: 'new SIM' })
  })

  it('PD-85: the subject is shown in the file (unset reads غير محددة) and the editor sends a changed subject, null to clear it', async () => {
    const withSubject = (subject: string | null) => ({ ...file({ canEditPersonal: true, canWriteSupervision: true }), employment: { teachingMarket: 'Gulf', subject, studentCount: 1 } })
    on('GET', /\/teacher-files\/t-1$/, () => json(withSubject('math')))
    on('POST', /\/teacher-files\/t-1\/personal$/, () => json(withSubject('quran'), 201))
    renderWithProviders(<AppRoutes />, { staff: teachersManager, route: '/teachers/files/t-1', locale: 'ar' })
    expect(await screen.findByTestId('tf-subject')).toHaveTextContent('ماث')
    await userEvent.click(await screen.findByRole('button', { name: 'تعديل البيانات الشخصية' }))
    const dialog = await screen.findByRole('dialog')
    await chooseOption(userEvent, within(dialog).getByRole('combobox', { name: 'المادة' }), 'قرآن')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'سبب التغيير' }), 'file review')
    await userEvent.click(within(dialog).getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(calls('POST', /\/personal$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/personal$/)[0]!)).toEqual({ subject: 'quran', reason: 'file review' })
  })

  it('PD-85: a teacher with no subject reads غير محددة', async () => {
    on('GET', /\/teacher-files\/t-1$/, () => json({ ...file({ canEditPersonal: false, canWriteSupervision: true }), employment: { teachingMarket: null, subject: null, studentCount: 1 } }))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1', locale: 'ar' })
    expect(await screen.findByTestId('tf-subject')).toHaveTextContent('غير محددة')
  })

  it('reads in Arabic, right to left', async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1', locale: 'ar' })
    expect(await screen.findByRole('region', { name: 'البيانات الشخصية' })).toBeInTheDocument()
    await openTab('السجلات')
    expect(screen.getByRole('region', { name: 'الشكاوى' })).toBeInTheDocument()
    expect(document.documentElement.dir === 'rtl' || document.querySelector('[dir="rtl"]')).toBeTruthy()
  })
})

describe('the supervision timeline', () => {
  const timeline = {
    teacher: { id: 't-1', name: 'Teacher One' },
    items: [
      { id: 'b-1', type: 'bonus', at: '2026-10-18T10:00:00Z', body: 'Every report on time.', by: 's-1', byName: 'Supervisor One' },
      { id: 'l-9', type: 'teacher_no_show', at: '2026-10-15T08:00:00Z', body: null, lesson: { id: 'l-9', startsAt: '2026-10-15T08:00:00Z', learnerName: 'Child Alpha' } },
      { id: 'c-1', type: 'complaint', at: '2026-10-10T09:00:00Z', body: 'Started late.', by: 's-1', byName: 'Supervisor One' },
      { id: 'd-1', type: 'day_off', at: '2026-10-01T09:00:00Z', day: '2026-10-21', body: 'Leave: wedding', by: 's-1', byName: 'Supervisor One' },
    ],
  }

  it('shows every record in one line, with who recorded it, and filters by kind', async () => {
    on('GET', /\/teachers\/t-1\/supervision$/, () => json(timeline))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Supervision timeline' })
    expect(within(section).getByText('Every report on time.')).toBeInTheDocument()
    expect(within(section).getAllByText(/Supervisor One/).length).toBeGreaterThan(0)
    expect(within(section).getByText('Teacher absent')).toBeInTheDocument()
    expect(within(section).getByText(/Child Alpha/)).toBeInTheDocument()

    await userEvent.click(within(section).getByRole('button', { name: /Complaints/ }))
    expect(within(section).getByText('Started late.')).toBeInTheDocument()
    expect(within(section).queryByText('Every report on time.')).not.toBeInTheDocument()
  })

  it('records a bonus with its reason only -- the amount is payroll\'s -- and a note', async () => {
    on('GET', /\/teachers\/t-1\/supervision$/, () => json(timeline))
    on('POST', /\/teachers\/t-1\/bonus$/, () => json({ id: 'b-2', kind: 'bonus', conversationId: 'sv-1' }, 201))
    on('POST', /\/teachers\/t-1\/supervision$/, () => json({ id: 'n-1', kind: 'note' }, 201))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Supervision timeline' })

    await userEvent.click(within(section).getByRole('button', { name: 'Record a bonus' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/never here/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(calls('POST', /\/bonus$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Why the bonus' }), 'Two trial students stayed')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/bonus$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/bonus$/)[0]!)).toEqual({ reason: 'Two trial students stayed' })

    await userEvent.click(within(section).getByRole('button', { name: 'Add a note' }))
    dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByRole('textbox', { name: 'Note' }), 'Covering Saturdays in November')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/teachers\/t-1\/supervision$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/teachers\/t-1\/supervision$/)[0]!)).toEqual({ kind: 'note', body: 'Covering Saturdays in November' })
  })

  it('offers no actions to a reader who cannot write, and is absent when the server refuses', async () => {
    on('GET', /\/teachers\/t-1\/supervision$/, () => json(timeline))
    on('GET', /\/teacher-files\/t-1$/, () => json(file({ canEditPersonal: false, canWriteSupervision: false })))
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Supervision timeline' })
    expect(within(section).queryByRole('button', { name: 'Record a bonus' })).not.toBeInTheDocument()
    unmount()

    on('GET', /\/teachers\/t-1\/supervision$/, () => json({ error: { code: 'COMM.LESSON_DENIED', message: 'no' } }, 403))
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    await screen.findByRole('region', { name: 'Complaints' })
    await waitFor(() => expect(calls('GET', /\/teachers\/t-1\/supervision$/).length).toBeGreaterThan(1))
    expect(screen.queryByRole('region', { name: 'Supervision timeline' })).not.toBeInTheDocument()
  })
})

describe('schedule and monthly performance', () => {
  const availability = {
    teacherId: 't-1',
    timezone: 'Africa/Cairo',
    windows: [
      { weekday: 3, start: '18:00', end: '21:00' },
      { weekday: 1, start: '16:00', end: '20:00' },
    ],
    daysOff: [],
  }
  const lesson = {
    id: 'ls-1',
    learner: { id: 'l-1', name: 'Child Alpha' },
    teacher: { id: 't-1', name: 'Teacher One' },
    kind: 'makeup',
    makeupFor: 'ls-0',
    startsAt: '2026-10-22T16:00:00Z',
    endsAt: '2026-10-22T16:30:00Z',
    durationMinutes: 30,
    phase: 'overdue',
    outcome: null,
    outcomeNote: null,
  }
  const stats = (attendance: number | null) => ({
    teacher: { id: 't-1', name: 'Teacher One' },
    month: '2026-10',
    zone: 'Africa/Cairo',
    categories: [{ key: 'held', counted: true, lessons: 12, minutes: 360, byDuration: [] }],
    totals: { counted: { lessons: 12, minutes: 360 }, scheduledMinutes: 600 },
    makeups: { lessons: 0, held: 0 },
    trials: { total: 0, conducted: 0, subscribed: 0, notSubscribed: 0, noShow: 0, awaiting: 0, upcoming: 0, cancelled: 0, conversionRate: null },
    rates: { attendance, completion: null, teacherReliability: null },
    reports: { reports: 12, onTime: 9, onTimeRate: 0.75, medianDelayMinutes: 40 },
    replies: { familyMessages: 4, answeredWithin: 4, rate: 1, medianReplyMinutes: 12 },
    workload: { availableMinutes: 1200, scheduledMinutes: 600, freeMinutes: 600 },
    previous: { month: '2026-09', held: { lessons: 10, minutes: 300 } },
  })

  beforeEach(() => {
    on('GET', /\/teachers\/t-1\/availability$/, () => json(availability))
    on('GET', /\/lessons\?/, () => json({ lessons: [lesson] }))
    on('GET', /\/stats\/teachers\/t-1\?month=/, (url) => json(stats(url.includes('2026-09') ? 0.5 : 0.9)))
  })

  it("shows the teacher's working hours and next lessons, read from the Schedules routes", async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=schedule' })
    const section = await screen.findByRole('region', { name: 'Schedule' })
    expect(await within(section).findByText('16:00–20:00')).toBeInTheDocument()
    const days = within(section).getAllByRole('term').map((d) => d.textContent)
    expect(days).toEqual(['Monday', 'Wednesday'])
    expect(within(section).getByText('Times in Africa/Cairo')).toBeInTheDocument()
    const row = (await within(section).findByText('Child Alpha')).closest('tr')!
    expect(within(row).getByText('Make-up')).toBeInTheDocument()
    expect(within(row).getByText('Report overdue')).toBeInTheDocument()
    expect(within(section).getByRole('link', { name: 'Edit in Schedules' })).toHaveAttribute('href', '/schedule?students=1&teacher=t-1')
    const query = new URL(String(calls('GET', /\/lessons\?/)[0]![0]), 'http://admin.test').searchParams
    expect(query.get('teacherId')).toBe('t-1')
    // Fourteen whole ACADEMY days from Cairo's midnight (PD-22): both ends are
    // 00:00 Cairo time, which is 14 x 24 h only when no clock change falls between.
    const from = isoToAcademyWallClock(query.get('from')!)
    const to = isoToAcademyWallClock(query.get('to')!)
    expect([from.time, to.time]).toEqual(['00:00', '00:00'])
    expect((Date.parse(to.date) - Date.parse(from.date)) / 86_400_000).toBe(14)
  })

  it("shows the month's KPIs, a rate the server could not compute as a dash, and follows the month picked", async () => {
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1' })
    const section = await screen.findByRole('region', { name: 'Monthly performance' })
    await within(section).findByLabelText('Key indicators')
    // Re-found each time: a new month replaces the list.
    const value = (label: string) => within(within(section).getByLabelText('Key indicators')).getByText(label).closest('div')!.querySelector('strong')!.textContent
    // This month, lessons and attendance are the record's highlights (a rate with no lessons is left out there);
    // the card holds the rest, and the full set for any other month.
    const glance = screen.getByRole('region', { name: 'At a glance, this month' })
    const highlight = (label: string) => within(glance).getByText(label).closest('.figure')!.querySelector('.figure__n')!.textContent
    expect(highlight('Lessons this month')).toBe('12')
    expect(highlight('Student attendance')).toBe('90%')
    expect(within(glance).queryByText('Teacher reliability')).not.toBeInTheDocument()
    expect(value('Reports on time')).toBe('75%')
    expect(within(section).getByText('Strong month.')).toBeInTheDocument()

    const picker = within(section).getByLabelText('Month')
    fireEvent.change(picker, { target: { value: '2026-09' } })
    await waitFor(() => expect(value('Student attendance')).toBe('50%'))
    expect(value('Lessons held')).toBe('12')
    expect(value('Teacher reliability')).toBe('—')
    expect(within(section).getByRole('link', { name: 'Full statistics for this month' })).toHaveAttribute('href', '/teachers?teacher=t-1&month=2026-09')
  })

  it("the super admin's copy of the file shows the same sections without links into the Teachers area", async () => {
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ role: 'super_admin' }), route: '/admin/teachers/t-1?tab=schedule' })
    const schedule = await screen.findByRole('region', { name: 'Schedule' })
    expect(await within(schedule).findByText('Child Alpha')).toBeInTheDocument()
    expect(within(schedule).queryByRole('link')).not.toBeInTheDocument()
    await openTab('Overview')
    const monthly = screen.getByRole('region', { name: 'Monthly performance' })
    await within(monthly).findByLabelText('Key indicators')
    expect(within(monthly).queryByRole('link')).not.toBeInTheDocument()
  })
})

describe('payroll (PD-18), the super admin only', () => {
  const owner = makeStaff({ id: 'o-1', name: 'QA Owner', role: 'super_admin' })
  const person = { id: 'o-1', name: 'QA Owner' }
  const finance = (over: Record<string, unknown> = {}) => ({
    month: '2026-10',
    keyConfigured: true,
    terms: [],
    currentTerms: { effectiveMonth: '2026-09', salaryType: 'shift', currency: 'EGP', monthlyAmount: '6000.00', hourlyRate: null, reason: 'contract' },
    payoutAccount: { method: 'bank_transfer', last4: '0002', updatedAt: '2026-10-01T09:00:00Z', updatedBy: person },
    adjustments: [
      { id: 'a-1', kind: 'bonus', month: '2026-10', amount: '500.00', currency: 'EGP', reason: 'trial bonus', bonusEntryId: 'b-1', violationId: null, replaces: null, live: true, createdBy: person, createdAt: '2026-10-06T09:00:00Z' },
      { id: 'a-2', kind: 'deduction', month: '2026-10', amount: '0.00', currency: 'EGP', reason: 'cancelled', bonusEntryId: null, violationId: 'v-1', replaces: 'a-0', live: true, createdBy: person, createdAt: '2026-10-16T09:00:00Z' },
      { id: 'a-3', kind: 'deduction', month: '2026-10', amount: '75.00', currency: 'EGP', reason: 'Equipment loss', bonusEntryId: null, violationId: null, replaces: null, live: true, createdBy: person, createdAt: '2026-10-17T09:00:00Z' },
    ],
    unpriced: { bonusEntryIds: ['b-2'], violationIds: [] },
    summary: [
      { month: '2026-10', currency: 'EGP', salaryType: 'shift', paidMinutes: 0, unpaidLeaveDays: 2, base: '6000.00', bonuses: '500.00', deductions: '75.00', net: '6425.00' },
      { month: '2026-09', currency: null, salaryType: null, paidMinutes: 0, base: null, bonuses: '0.00', deductions: '0.00', net: null },
    ],
    ...over,
  })

  beforeEach(() => {
    on('GET', /\/teacher-files\/t-1$/, () => json(file({ canEditPersonal: true, canWriteSupervision: true, canViewFinance: true })))
    on('GET', /\/teacher-files\/t-1\/finance/, () => json(finance()))
  })

  it('shows the salary, the payment method masked, the month as the server computed it, and every amount', async () => {
    const { unmount } = renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    const employment = await screen.findByRole('region', { name: 'Employment' })
    expect(await within(employment).findByText('Shift-based')).toBeInTheDocument()
    expect(within(employment).getByText('EGP')).toBeInTheDocument()
    expect(within(employment).getByText(/6,000\.00/)).toBeInTheDocument()
    expect(within(employment).getByText('ending in 0002')).toBeInTheDocument()

    // Pay lives under Accounts > Teacher pay now; the same sections, the same data.
    unmount()
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll?teacher=t-1' })
    const summary = await screen.findByRole('region', { name: 'Financial summary' })
    const october = within(summary).getByText('October 2026').closest('tr')!
    expect(within(october).getByText(/6,425\.00/)).toBeInTheDocument()
    // TEACHER-005: unpaid leave is shown beside the pay, never priced.
    expect(within(october).getByText('Unpaid leave: 2 days')).toBeInTheDocument()
    // A month with no terms has no salary and no net -- a dash, never 0.
    const september = within(summary).getByText('September 2026').closest('tr')!
    expect(within(september).getAllByText('—')).toHaveLength(4)

    const bonuses = screen.getByRole('region', { name: 'Bonus history' })
    expect(within(within(bonuses).getByText('Two trial students stayed').closest('tr')!).getByText(/500\.00/)).toBeInTheDocument()
    expect(within(within(bonuses).getByText('Covered Saturdays').closest('tr')!).getByText('Amount not set')).toBeInTheDocument()
    const deductions = screen.getByRole('region', { name: 'Deduction history' })
    expect(within(within(deductions).getByText(/First deduction/).closest('tr')!).getByText('Cancelled')).toBeInTheDocument()
    expect(within(within(deductions).getByText('Equipment loss').closest('tr')!).getByText(/75\.00/)).toBeInTheDocument()
  })

  it('prices a recorded bonus and corrects an amount, sending what the server expects', async () => {
    on('POST', /\/finance\/adjustments$/, () => json({ id: 'a-9', kind: 'bonus', month: '2026-10', amount: '250.00', currency: 'EGP' }, 201))
    // The old Pay link of the file lands on the same teacher's pay in Accounts.
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1?tab=pay' })
    const bonuses = await screen.findByRole('region', { name: 'Bonus history' })
    const unpriced = (await within(bonuses).findByText('Covered Saturdays')).closest('tr')!
    await userEvent.click(within(unpriced).getByRole('button', { name: 'Set amount' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByLabelText('Month')).not.toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Amount'), '250')
    await userEvent.type(within(dialog).getByLabelText('Reason for this amount'), 'Saturday cover')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/adjustments$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/adjustments$/)[0]!)).toEqual({ kind: 'bonus', amount: '250', reason: 'Saturday cover', bonusEntryId: 'b-2' })

    const priced = within(bonuses).getByText('Two trial students stayed').closest('tr')!
    await userEvent.click(within(priced).getByRole('button', { name: 'Correct' }))
    dialog = await screen.findByRole('dialog')
    const amount = within(dialog).getByLabelText('Amount')
    expect(amount).toHaveValue(500)
    await userEvent.clear(amount)
    await userEvent.type(amount, '450.5')
    await userEvent.type(within(dialog).getByLabelText('Reason for this amount'), 'typo')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/adjustments$/)).toHaveLength(2))
    expect(bodyOf(calls('POST', /\/adjustments$/)[1]!)).toEqual({ replaces: 'a-1', amount: '450.5', reason: 'typo' })
  })

  it('reveals the account details only with a reason, and only inside the dialog', async () => {
    on('POST', /\/payout-account\/reveal$/, () => json({ method: 'bank_transfer', details: { bankName: 'QA Bank', accountNumber: '100200300400' } }, 201))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    const employment = await screen.findByRole('region', { name: 'Employment' })
    await userEvent.click(await within(employment).findByRole('button', { name: 'Show account details' }))
    let dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Show' }))
    expect(calls('POST', /\/reveal$/)).toHaveLength(0)
    await userEvent.type(within(dialog).getByLabelText('Why you need them'), 'paying October')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Show' }))
    expect(await within(dialog).findByText('100200300400')).toBeInTheDocument()
    expect(bodyOf(calls('POST', /\/reveal$/)[0]!)).toEqual({ reason: 'paying October' })
    await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
    expect(screen.queryByText('100200300400')).not.toBeInTheDocument()

    await userEvent.click(within(employment).getByRole('button', { name: 'Show account details' }))
    dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText('100200300400')).not.toBeInTheDocument()
    expect(within(dialog).getByLabelText('Why you need them')).toBeInTheDocument()
  })

  it('sets a payment method with only that method\'s fields, and new hourly terms with a rate', async () => {
    on('POST', /\/finance\/payout-account$/, () => json({ method: 'e_wallet', last4: '4567' }, 201))
    on('POST', /\/finance\/terms$/, () => json({ id: 'p-1' }, 201))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    const employment = await screen.findByRole('region', { name: 'Employment' })
    await userEvent.click(await within(employment).findByRole('button', { name: 'Set payment method' }))
    let dialog = await screen.findByRole('dialog')
    await chooseOption(userEvent, within(dialog).getByLabelText('Method'), 'bank_transfer')
    expect(within(dialog).getByLabelText('IBAN (optional)')).toBeInTheDocument()
    await chooseOption(userEvent, within(dialog).getByLabelText('Method'), 'e_wallet')
    expect(within(dialog).queryByLabelText('IBAN (optional)')).not.toBeInTheDocument()
    await userEvent.type(within(dialog).getByLabelText('Wallet provider'), 'QA Wallet')
    await userEvent.type(within(dialog).getByLabelText('Wallet number'), '01001234567')
    await userEvent.type(within(dialog).getByLabelText('Reason for the change'), 'new wallet')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/payout-account$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payout-account$/)[0]!)).toEqual({
      method: 'e_wallet', details: { provider: 'QA Wallet', walletNumber: '01001234567' }, reason: 'new wallet',
    })

    await userEvent.click(within(employment).getByRole('button', { name: 'Change salary terms' }))
    dialog = await screen.findByRole('dialog')
    await chooseOption(userEvent, within(dialog).getByLabelText('Salary type'), 'hourly')
    const rate = within(dialog).getByLabelText('Hourly rate')
    await userEvent.clear(rate)
    await userEvent.type(rate, '120')
    await userEvent.type(within(dialog).getByLabelText('Reason for the change'), 'moved to hourly')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/terms$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/terms$/)[0]!)).toEqual({
      effectiveMonth: '2026-10', salaryType: 'hourly', currency: 'EGP', hourlyRate: '120', reason: 'moved to hourly',
    })
  })

  it('without an encryption key on the server, says so and offers no account controls', async () => {
    on('GET', /\/teacher-files\/t-1\/finance/, () => json(finance({ keyConfigured: false })))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/admin/teachers/t-1' })
    const employment = await screen.findByRole('region', { name: 'Employment' })
    expect(await within(employment).findByText(/switched off on this server/)).toBeInTheDocument()
    expect(within(employment).queryByRole('button', { name: 'Set payment method' })).not.toBeInTheDocument()
    expect(within(employment).queryByRole('button', { name: 'Show account details' })).not.toBeInTheDocument()
  })
})

describe('lesson reports (RQA-F1)', () => {
  const row = (id: string, status: string, report: Record<string, unknown> | null, startsAt = '2026-10-20T16:00:00Z') => ({
    id,
    kind: 'regular',
    startsAt,
    endsAt: '2026-10-20T16:30:00Z',
    day: startsAt.slice(0, 10),
    status,
    anotherFamily: false,
    learner: { id: 'l-1', name: 'Child Alpha', familyId: 'f-1' },
    prospectName: null,
    report,
  })
  const report = {
    lessonNumber: 7, lessonTotal: 12, covered: 'Surat al-Fil', coveredTopics: ['madd', 'ghunna'], nextTasks: ['revise'], homework: 'ayat 1-3',
    rating: 4, note: 'Needs more listening.', submittedAt: '2026-10-22T10:00:00Z', updatedAt: '2026-10-22T10:00:00Z', version: 1,
    enteredBy: { kind: 'teacher', id: 't-1', name: 'Teacher One' }, delayMinutes: 1050 + 24 * 60, graceHours: 24,
  }
  const page = (lessons: unknown[], nextCursor: string | null, counts = { reports: 9, onTime: 8, late: 1, pending: 2, missing: 3 }) => ({
    teacherId: 't-1', month: '2026-10', zone: 'Africa/Cairo', counts, lessons, nextCursor,
  })

  beforeEach(() => {
    on('GET', /\/teachers\/t-1\/availability$/, () => json({ teacherId: 't-1', timezone: 'Africa/Cairo', windows: [], daysOff: [] }))
    on('GET', /\/lessons\?/, () => json({ lessons: [] }))
    // The monthly figures are not what these tests read: refused, so that section shows its own error.
    on('GET', /\/stats\/teachers\/t-1\?month=/, () => json({ error: { code: 'COMM.LESSON_DENIED', message: 'not here' } }, 403))
  })

  it('shows the month\'s counts, each lesson\'s status and report, and links to the child and the lesson', async () => {
    on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () =>
      json(page([row('ls-1', 'late', report), row('ls-2', 'missing', null, '2026-10-19T16:00:00Z')], null)),
    )
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Lesson reports' })
    const filters = await within(section).findByRole('group')
    expect(within(filters).getByRole('button', { name: /All reports 9/ })).toHaveAttribute('aria-pressed', 'true')
    for (const [label, n] of [['On time', 8], ['Late', 1], ['Awaiting report', 2], ['Missing', 3]] as const) {
      expect(within(filters).getByRole('button', { name: new RegExp(`${label} ${n}`) })).toBeInTheDocument()
    }
    const items = await within(section).findAllByRole('listitem')
    expect(items).toHaveLength(2)
    expect(within(items[0]!).getByText('Surat al-Fil')).toBeInTheDocument()
    expect(within(items[0]!).getByText('Needs more listening.')).toBeInTheDocument()
    expect(within(items[0]!).getByText('Lesson 7 of 12')).toBeInTheDocument()
    expect(within(items[0]!).getByText('madd, ghunna')).toBeInTheDocument()
    expect(within(items[0]!).getByText('41 h 30 min after the end')).toBeInTheDocument()
    expect(within(items[0]!).getByRole('link', { name: 'Child Alpha' })).toHaveAttribute('href', '/students/l-1')
    expect(within(items[0]!).getByRole('link', { name: 'Open the lesson' })).toHaveAttribute(
      'href', '/schedule?view=day&date=2026-10-20&teacherIds=t-1&learnerIds=l-1',
    )
    expect(within(items[1]!).getByText('Missing')).toBeInTheDocument()
    expect(within(items[1]!).queryByText('Surat al-Fil')).toBeNull()
  })

  it('asks for the same month as the monthly figures, a status when filtered, and the next page by its cursor', async () => {
    on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, (url) =>
      json(url.includes('cursor=c2') ? page([row('ls-3', 'late', report, '2026-10-02T16:00:00Z')], null) : page([row('ls-1', 'late', report)], 'c2')),
    )
    const user = userEvent.setup()
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1' })
    await waitFor(() => expect(calls('GET', /\/stats\/teachers\/t-1\?month=/).length).toBeGreaterThan(0))
    await openTab('Records')
    const section = await screen.findByRole('region', { name: 'Lesson reports' })
    await within(section).findByText('Surat al-Fil')
    const statsMonth = new URL(String(calls('GET', /\/stats\/teachers\/t-1\?month=/)[0]![0]), 'http://x').searchParams.get('month')
    const first = new URL(String(calls('GET', /lesson-reports\?/)[0]![0]), 'http://x')
    expect(first.searchParams.get('month')).toBe(statsMonth)
    expect(first.searchParams.has('status')).toBe(false)

    await user.click(within(section).getByRole('button', { name: 'Show more' }))
    await waitFor(() => expect(within(section).getAllByRole('listitem')).toHaveLength(2))
    expect(new URL(String(calls('GET', /lesson-reports\?/).at(-1)![0]), 'http://x').searchParams.get('cursor')).toBe('c2')

    await user.click(within(section).getByRole('button', { name: /^Late/ }))
    await waitFor(() =>
      expect(new URL(String(calls('GET', /lesson-reports\?/).at(-1)![0]), 'http://x').searchParams.get('status')).toBe('late'),
    )
    expect(within(section).getByRole('button', { name: /^Late/ })).toHaveAttribute('aria-pressed', 'true')
  })

  it('a lesson of another family shows its status and delay, never a name, content or link', async () => {
    on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () =>
      json(page([{ ...row('ls-9', 'late', { submittedAt: '2026-10-22T10:00:00Z', delayMinutes: 2 * 24 * 60, graceHours: 24 }), anotherFamily: true, learner: null }], null)),
    )
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Lesson reports' })
    const [item] = await within(section).findAllByRole('listitem')
    expect(within(item!).getByText('Another family')).toBeInTheDocument()
    expect(within(item!).getByText('Late')).toBeInTheDocument()
    expect(within(item!).getByText('48 h 0 min after the end')).toBeInTheDocument()
    expect(within(item!).queryByRole('link')).toBeNull()
    expect(within(item!).queryByText(/Written by/)).toBeNull()
  })

  it('a trial names its prospect and has no lesson or child link', async () => {
    on('GET', /\/teacher-files\/t-1\/lesson-reports\?/, () =>
      json(page([{ ...row('tr-1', 'on_time', { ...report, delayMinutes: 30 }), kind: 'trial', learner: null, prospectName: 'Prospect P' }], null)),
    )
    renderWithProviders(<AppRoutes />, { staff: teachersSupervisor, route: '/teachers/files/t-1?tab=records' })
    const section = await screen.findByRole('region', { name: 'Lesson reports' })
    const [item] = await within(section).findAllByRole('listitem')
    expect(within(item!).getByText('Trial: Prospect P')).toBeInTheDocument()
    expect(within(item!).queryByRole('link')).toBeNull()
  })
})
