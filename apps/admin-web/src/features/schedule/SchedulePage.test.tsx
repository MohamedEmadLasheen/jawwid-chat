import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { CalendarOptions, CalendarStats, CalendarSummary, CalendarTeacher, CalendarWindow, Totals, WorkPatterns } from './api'
import { ShiftSection } from './ShiftSection'
import { SupervisorColors } from './SupervisorColors'
import { chooseOption, optionsOf } from '@/test/select'
import { academyToday } from './viewState'

/**
 * PD-38 Admin Web: the page's side of the contract, through the real routes and
 * API client, with `fetch` answered at the network boundary -- the right
 * request for each view and filter, the layers drawn from the server's
 * intervals, and nothing computed in the browser. What the server counts and
 * who may read it is proven server-side (pd038-schedule-calendar.spec.ts).
 * Synthetic people only (G-16).
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

type Handler = (url: string, init: RequestInit) => Response
let routes: Array<[string, RegExp, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([method, pattern, handler])
const urls = (pattern: RegExp) => fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => pattern.test(u))
const lastQuery = (pattern: RegExp) => new URL(urls(pattern).at(-1)!, 'http://x').searchParams

const totals = (over: Partial<Totals> = {}): Totals => ({
  shiftMinutes: 420, workMinutes: 0, leaveMinutes: 0, bookedMinutes: 90, pausedMinutes: 0,
  inShiftBookedMinutes: 90, inShiftPausedMinutes: 0, inShiftLeaveMinutes: 0, emptyMinutes: 330,
  freeMinutes: 0, outsideMinutes: 0, ...over,
})

const teacher = (id: string, name: string, over: Partial<CalendarTeacher> = {}): CalendarTeacher => ({
  id, name, isActive: true, category: 'full_shift', zone: 'Africa/Cairo', lessons: 2, matching: 2,
  totals: totals(), utilization: 0.214, ...over,
})

const OPTIONS: CalendarOptions = {
  zone: 'Africa/Cairo',
  viewer: { staffId: 'staff_a', scope: 'academy', canEditShifts: true, canEditColors: true },
  palette: [],
  teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, category: 'full_shift', timezone: 'Africa/Cairo' }],
  supervisors: [
    { id: 'sup-1', name: 'Supervisor One', role: 'supervisor', colorKey: 'sky' },
    { id: 'sup-2', name: 'Supervisor Two', role: 'supervisor', colorKey: null },
  ],
  learners: [{ id: 'k-1', name: 'Child Alpha', teacherId: 't-1' }],
}

// Monday 26 Oct 2026: Cairo is UTC+3, so the 12:00-19:00 shift is 09:00-16:00Z.
const WINDOW: CalendarWindow = {
  zone: 'Africa/Cairo',
  from: '2026-10-26',
  to: '2026-10-27',
  lessonFilter: false,
  teachers: [teacher('t-1', 'Teacher One'), teacher('t-2', 'Teacher Two', { category: 'hourly', utilization: null, totals: totals({ shiftMinutes: 0, workMinutes: 240 }) })],
  days: [
    {
      teacherId: 't-1', day: '2026-10-26',
      shift: [['2026-10-26T09:00:00+00:00', '2026-10-26T16:00:00+00:00']],
      work: [], leave: [],
      empty: [['2026-10-26T09:00:00+00:00', '2026-10-26T10:00:00+00:00'], ['2026-10-26T11:30:00+00:00', '2026-10-26T16:00:00+00:00']],
      free: [],
    },
    { teacherId: 't-2', day: '2026-10-26', shift: [], work: [['2026-10-26T13:00:00+00:00', '2026-10-26T17:00:00+00:00']], leave: [], empty: [], free: [] },
  ],
  lessons: [
    {
      id: 'l-1', teacherId: 't-1', startsAt: '2026-10-26T10:00:00Z', endsAt: '2026-10-26T11:00:00Z', kind: 'regular',
      status: 'active', colorKey: 'sky', matches: true, outsideShift: false,
      learner: { id: 'k-1', name: 'Child Alpha' }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null,
    },
    {
      id: 'l-2', teacherId: 't-1', startsAt: '2026-10-26T11:00:00Z', endsAt: '2026-10-26T11:30:00Z', kind: 'trial',
      status: 'trial', colorKey: null, matches: true, outsideShift: false,
      learner: null, prospect: { name: 'Prospect P' }, outcome: null, suspendedFor: null, movedFrom: null,
    },
    { id: 'l-3', teacherId: 't-2', startsAt: '2026-10-26T14:00:00Z', endsAt: '2026-10-26T15:00:00Z', kind: 'regular', status: 'paused', colorKey: 'purple', matches: true, outsideShift: false, anonymous: true },
  ],
}

const STATS: CalendarStats = {
  zone: 'Africa/Cairo', from: '2026-10-26', to: '2026-10-27', lessonFilter: false,
  teaching: { lessons: 2, bookedMinutes: 90, heldMinutes: 60 },
  students: { distinct: 1, trial: 1, paused: 1 },
  capacity: {
    shiftMinutes: 420, inShiftBookedMinutes: 90, inShiftPausedMinutes: 0, inShiftLeaveMinutes: 0,
    emptyMinutes: 330, outsideMinutes: 0, workMinutes: 240, freeMinutes: 180, utilization: 0.214,
  },
  teachers: WINDOW.teachers,
}

const SUMMARY: CalendarSummary = {
  zone: 'Africa/Cairo', from: '2026-10-01', to: '2026-11-01', lessonFilter: false,
  teachers: [teacher('t-1', 'Teacher One')],
  cells: [{ teacherId: 't-1', day: '2026-10-26', lessons: 2, matching: 2, ...totals(), utilization: 0.214 }],
}

/** The server's side of /me/schedule-views, kept in memory: list, create (idempotent on clientKey), import (idempotent), delete. */
interface FakeView { id: string; name: string; view: string; lists: Record<string, string[]>; scalars: Record<string, string>; clientKey: string | null }
let serverViews: FakeView[]
let savedViewsDown: boolean
function fakeSavedViews(initial: FakeView[] = [], opts: { down?: boolean; cap?: number } = {}) {
  serverViews = [...initial]
  savedViewsDown = opts.down ?? false
  const cap = opts.cap ?? 50
  const down = () => json({ error: { code: 'unavailable', message: 'down' } }, 503)
  const sameContent = (a: FakeView, b: FakeView) => a.name === b.name && a.view === b.view && JSON.stringify(a.lists) === JSON.stringify(b.lists) && JSON.stringify(a.scalars) === JSON.stringify(b.scalars)
  on('GET', /\/me\/schedule-views$/, () => (savedViewsDown ? down() : json({ views: serverViews, limits: { maxViews: cap, maxNameLength: 40 } })))
  on('POST', /\/me\/schedule-views$/, (_u, init) => {
    if (savedViewsDown) return down()
    const b = JSON.parse(String(init.body))
    const same = serverViews.find((v) => b.clientKey && v.clientKey === b.clientKey)
    if (same) return json({ view: same })
    const v: FakeView = { id: `srv-${serverViews.length + 1}-${b.name}`, clientKey: b.clientKey ?? null, name: b.name, view: b.view, lists: b.lists, scalars: b.scalars }
    serverViews.push(v)
    return json({ view: v }, 201)
  })
  on('POST', /\/me\/schedule-views\/import$/, (_u, init) => {
    if (savedViewsDown) return down()
    const result = { imported: [] as string[], existing: [] as string[], skipped: [] as { clientKey: string; reason: string }[], views: serverViews }
    for (const b of JSON.parse(String(init.body)).views as FakeView[]) {
      const v: FakeView = { id: `srv-${serverViews.length + 1}-${b.name}`, clientKey: b.clientKey, name: b.name, view: b.view, lists: b.lists, scalars: b.scalars }
      if (serverViews.some((x) => x.clientKey === b.clientKey || sameContent(x, v))) result.existing.push(b.clientKey!)
      else if (serverViews.length >= cap) result.skipped.push({ clientKey: b.clientKey!, reason: 'limit' })
      else { serverViews.push(v); result.imported.push(b.clientKey!) }
    }
    return json(result)
  })
  on('DELETE', /\/me\/schedule-views\/[^/]+$/, (u) => {
    if (savedViewsDown) return down()
    const id = decodeURIComponent(u.split('/').pop()!)
    serverViews = serverViews.filter((v) => v.id !== id)
    return new Response(null, { status: 204 })
  })
}
const LOCAL_KEY = 'jawwid.schedule.views.staff_a'
const emptyLists = { teacherIds: [], categories: [], supervisorIds: [], learnerIds: [], statuses: [], kinds: [], weekdays: [], utilization: [] }
const oldView = (id: string, name: string, over: Record<string, unknown> = {}) => ({ id, name, view: 'day', lists: { ...emptyLists, categories: ['hourly'] }, scalars: {}, ...over })

const manager = makeStaff({ role: 'manager' })

beforeEach(() => {
  // The page keeps a few of the person's choices on the browser (filters opened, panel folded, week start).
  localStorage.clear()
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [m, pattern, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true, calendar: true }))
  on('GET', /\/lessons\/roster$/, () => json({
    teachers: [{ id: 't-1', name: 'Teacher One', isActive: true, timezone: 'Africa/Cairo' }],
    learners: [{ id: 'k-1', name: 'Child Alpha', family: { id: 'f-1', displayName: 'Family One' }, teacherId: 't-1', slots: [], suspension: null }],
  }))
  on('GET', /\/calendar\/options$/, () => json(OPTIONS))
  fakeSavedViews()
  on('GET', /\/calendar\?/, () => json(WINDOW))
  on('GET', /\/calendar\/stats\?/, () => json(STATS))
  on('GET', /\/calendar\/summary\?/, () => json(SUMMARY))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the academy schedule', () => {
  it('a day: each teacher\'s row, the shift and red empty time from the server\'s intervals, lessons by status and color', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-26')
    expect(lastQuery(/\/calendar\?/).get('to')).toBe('2026-10-27')

    const active = within(row).getByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM, Active/ })
    expect(active).toHaveClass('sc-c-sky', 'sc-lesson--active')
    expect(within(row).getByRole('button', { name: /Prospect P.* Trial/ })).toHaveClass('sc-lesson--trial')
    // Two empty stretches, from the server's intervals; the shift band behind them.
    expect(row.querySelectorAll('.sc-empty')).toHaveLength(2)
    // Outside the shift (12-7 PM) is the existing grey: before it and after it.
    expect(row.querySelectorAll('.sc-band--off')).toHaveLength(2)
    // Another supervisor's child: "Booked", time and color only.
    const other = within(screen.getByRole('row', { name: 'Teacher Two' })).getByRole('button', { name: /^Booked, 5:00 PM – 6:00 PM, Temporarily paused/ })
    expect(other).toHaveClass('sc-c-purple', 'sc-lesson--paused')
  })

  it('the stats bar reads the same filters, and the legend names each supervisor\'s color', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const stats = await screen.findByRole('region', { name: 'Figures for this view' })
    // CHATSCHED-014, decision A: PD-38's booked time, named as such; the held hours are the hint.
    expect(within(stats).getByText('Booked hours').parentElement).toHaveTextContent('1.5 h')
    expect(within(stats).getByText('Shift used').parentElement).toHaveTextContent('21%')
    expect(within(stats).getByText('Empty in shift').parentElement).toHaveTextContent('5.5 h')
    expect(lastQuery(/\/calendar\/stats\?/).toString()).toBe(lastQuery(/\/calendar\?/).toString())
    // Third pass: the legend sits behind a "?" beside the views.
    await userEvent.click(screen.getByRole('button', { name: 'What the shapes mean' }))
    const legend = screen.getByRole('region', { name: 'Legend' })
    expect(within(legend).getByRole('button', { name: 'Supervisor One' })).toHaveAttribute('aria-pressed', 'false')
    expect(within(legend).getByText('Working hours')).toBeInTheDocument()
    expect(within(legend).getByText('Outside working hours')).toBeInTheDocument()
  })

  it('every filter combines into the one query the calendar and the stats share', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    const filters = await screen.findByRole('dialog', { name: 'Filters' })
    // Third pass: the teacher and supervisor stay in view; the rest open behind "More filters".
    await userEvent.click(within(filters).getByRole('button', { name: 'Category' }))
    await userEvent.click(within(filters).getByRole('checkbox', { name: 'Full shift' }))
    await userEvent.click(screen.getByRole('button', { name: 'What the shapes mean' }))
    await userEvent.click(within(screen.getByRole('region', { name: 'Legend' })).getByRole('button', { name: 'Supervisor One' }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('supervisorIds')).toBe('sup-1'))
    expect(lastQuery(/\/calendar\?/).get('categories')).toBe('full_shift')
    expect(lastQuery(/\/calendar\/stats\?/).get('categories')).toBe('full_shift')
    expect(lastQuery(/\/calendar\/stats\?/).get('supervisorIds')).toBe('sup-1')
    await userEvent.click(screen.getByRole('button', { name: /Clear all/ }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('categories')).toBeNull())
  })

  it('the month view asks for the summary; a day cell opens that day', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-24') // Saturday
    await userEvent.click(within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name: 'Month' }))
    const cell = await screen.findByRole('button', { name: /Open Teacher One, Monday 26 October/ })
    expect(lastQuery(/\/calendar\/summary\?/).get('from')).toBe('2026-10-01')
    expect(cell).toHaveTextContent('21%')
    expect(cell).toHaveClass('sc-heat--has-empty')
    await userEvent.click(cell)
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-26'))
    expect(lastQuery(/\/calendar\?/).get('to')).toBe('2026-10-27')
  })

  it('a lesson opens its details, with the student\'s profile one click away', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
    expect(within(dialog).getByRole('link', { name: 'Open student profile' })).toHaveAttribute('href', '/students/k-1')
    expect(dialog).toHaveTextContent('Supervisor One')
  })

  it('teacher hours: the by-teacher table opens on the viewed period and one tap shows the day, week or month, with the totals', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Figures by teacher' }))
    const periods = await screen.findByRole('group', { name: 'Period' })
    expect(within(periods).getByRole('button', { name: 'Week' })).toHaveAttribute('aria-pressed', 'true')
    await waitFor(() => expect(document.querySelector('.sc-byteacher')).not.toBeNull())
    const table = document.querySelector('.sc-byteacher') as HTMLElement
    expect(within(table).getByRole('row', { name: /Teacher One/ })).toBeInTheDocument()
    expect(within(table).getByRole('row', { name: /All teachers/ })).toBeInTheDocument()
    await userEvent.click(within(periods).getByRole('button', { name: 'Month' }))
    await waitFor(() => expect(lastQuery(/\/calendar\/stats\?/).get('from')).toBe('2026-10-01'))
    expect(lastQuery(/\/calendar\/stats\?/).get('to')).toBe('2026-11-01')
    await userEvent.click(within(periods).getByRole('button', { name: 'Day' }))
    await waitFor(() => expect(lastQuery(/\/calendar\/stats\?/).get('from')).toBe('2026-10-26'))
    expect(lastQuery(/\/calendar\/stats\?/).get('to')).toBe('2026-10-27')
  })

  it('edit from the calendar: an upcoming lesson offers "Move this lesson only" (its free times) and weekly times; a past, trial or another supervisor\'s lesson offers none', async () => {
    // The fixture's day is in the past: pin only the clock (timers stay real) to a week before it.
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-19T09:00:00Z') })
    try {
      on('GET', /\/lessons\/l-1\/move-slots$/, () =>
        json({ lessonId: 'l-1', startsAt: '2026-10-26T10:00:00Z', durationMinutes: 60, timezone: 'Africa/Cairo', familyTimeZone: null, slots: [], locked: { dates: [], weekdays: [] }, refusal: 'too_late', familyMovesLeft: null }),
      )
      renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
      await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
      expect(within(dialog).getByRole('button', { name: 'Change weekly times from now on' })).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Move this lesson only' }))
      // The student's own Move step, straight on this lesson: the server's answer is shown as it is.
      expect(await screen.findByText('Too close to the start to move.')).toBeInTheDocument()
      expect(urls(/\/lessons\/l-1\/move-slots$/)).toHaveLength(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('edit from the calendar: no edit for a trial, a lesson already past, or another supervisor\'s child', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    // Past (the real clock is after the fixture's day): no move; the weekly change stays for a regular lesson.
    await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
    const past = await screen.findByRole('dialog', { name: 'Child Alpha' })
    expect(within(past).queryByRole('button', { name: 'Move this lesson only' })).not.toBeInTheDocument()
    await userEvent.click(within(past).getByRole('button', { name: 'Close' }))
    await userEvent.click(screen.getByRole('button', { name: /Prospect P.* Trial/ }))
    const trial = await screen.findByRole('dialog', { name: 'Prospect P' })
    expect(within(trial).queryByRole('button', { name: 'Change weekly times from now on' })).not.toBeInTheDocument()
    expect(within(trial).queryByRole('button', { name: 'Move this lesson only' })).not.toBeInTheDocument()
    await userEvent.click(within(trial).getByRole('button', { name: 'Close' }))
    await userEvent.click(within(screen.getByRole('row', { name: 'Teacher Two' })).getByRole('button', { name: /^Booked, 5:00 PM/ }))
    const other = await screen.findByRole('dialog', { name: /Another supervisor/ })
    expect(within(other).queryByRole('button', { name: /Move this lesson only|Change weekly times/ })).not.toBeInTheDocument()
  })

  it('a viewer who may not change a lesson opens it read-only: no move, weekly, pause or trial buttons (owner, 2026-12-15)', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-19T09:00:00Z') })
    try {
      on('GET', /\/calendar\?/, () => json({ ...WINDOW, lessons: WINDOW.lessons.map((l) => ({ ...l, canEdit: false })) }))
      renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
      await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
      expect(within(dialog).queryByRole('button', { name: /Move this lesson only|Change weekly times|Pause student/ })).not.toBeInTheDocument()
      expect(within(dialog).getByRole('link', { name: /Open student/ })).toBeInTheDocument()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Close' }))
      await userEvent.click(screen.getByRole('button', { name: /Prospect P.* Trial/ }))
      const trial = await screen.findByRole('dialog', { name: 'Prospect P' })
      expect(within(trial).queryByRole('button', { name: /Move trial|Cancel trial/ })).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a trial the viewer may change (Sales) offers Move trial and Cancel trial -- and still no paid-lesson edit', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-19T09:00:00Z') })
    try {
      on('GET', /\/calendar\?/, () => json({ ...WINDOW, lessons: WINDOW.lessons.map((l) => ({ ...l, canEdit: l.kind === 'trial' })) }))
      renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
      await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
      const paid = await screen.findByRole('dialog', { name: 'Child Alpha' })
      expect(within(paid).queryByRole('button', { name: /Move this lesson only|Change weekly times/ })).not.toBeInTheDocument()
      await userEvent.click(within(paid).getByRole('button', { name: 'Close' }))
      await userEvent.click(screen.getByRole('button', { name: /Prospect P.* Trial/ }))
      const trial = await screen.findByRole('dialog', { name: 'Prospect P' })
      expect(within(trial).getByRole('button', { name: 'Move trial' })).toBeInTheDocument()
      expect(within(trial).getByRole('button', { name: 'Cancel trial' })).toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it('a paused lesson shows until when and the note it was given; the first lesson after the return says "Returning"', async () => {
    const paused = {
      id: 'l-p', teacherId: 't-1', startsAt: '2026-10-26T12:00:00Z', endsAt: '2026-10-26T13:00:00Z', kind: 'regular' as const,
      status: 'paused' as const, colorKey: 'sky', matches: true, outsideShift: false,
      learner: { id: 'k-1', name: 'Child Alpha' }, prospect: null, outcome: 'suspended', suspendedFor: null, movedFrom: null,
      pause: { id: 'sp-1', active: true, returnOn: '2026-11-02', note: 'Family is travelling' }, returning: false,
    }
    const back = { ...paused, id: 'l-r', startsAt: '2026-10-26T15:00:00Z', endsAt: '2026-10-26T15:30:00Z', status: 'active' as const, outcome: null, pause: null, returning: true }
    on('GET', /\/calendar\?/, () => json({ ...WINDOW, lessons: [paused, back] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 6:00 PM – 6:30 PM.*Returning/ }))
    const returning = await screen.findByRole('dialog', { name: 'Child Alpha' })
    expect(within(returning).getByText('First lesson after the pause')).toBeInTheDocument()
    await userEvent.click(within(returning).getByRole('button', { name: 'Close' }))
    await userEvent.click(screen.getByRole('button', { name: /Child Alpha, 3:00 PM – 4:00 PM/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
    expect(within(dialog).getByText('Paused until 2 November')).toBeInTheDocument()
    expect(within(dialog).getByText('Family is travelling')).toBeInTheDocument()
  })

  it('pause from the calendar: "Pause student" on an upcoming lesson sends the same pause as the desk; a paused lesson says "Back 2 Nov" and offers "Return now"', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-19T09:00:00Z') })
    try {
      const paused = {
        id: 'l-p', teacherId: 't-1', startsAt: '2026-10-26T12:00:00Z', endsAt: '2026-10-26T13:00:00Z', kind: 'regular' as const,
        status: 'paused' as const, colorKey: 'sky', matches: true, outsideShift: false,
        learner: { id: 'k-2', name: 'Child Beta' }, prospect: null, outcome: 'suspended', suspendedFor: null, movedFrom: null,
        pause: { id: 'sp-1', active: true, returnOn: '2026-11-02', note: null }, returning: false,
      }
      on('GET', /\/calendar\?/, () => json({ ...WINDOW, lessons: [...WINDOW.lessons.filter((l) => l.id === 'l-1'), paused] }))
      on('POST', /\/learners\/k-1\/suspensions$/, () => json({ id: 'sp-9' }, 201))
      on('POST', /\/suspensions\/sp-1\/end$/, () => json({ id: 'sp-1' }))
      renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
      // The paused lesson names its return day, on the lesson itself.
      await userEvent.click(await screen.findByRole('button', { name: /Child Beta, 3:00 PM – 4:00 PM.*Back 2 Nov/ }))
      const back = await screen.findByRole('dialog', { name: 'Child Beta' })
      expect(within(back).queryByRole('button', { name: 'Pause student' })).toBeNull()
      await userEvent.click(within(back).getByRole('button', { name: 'Return now' }))
      const confirm = await screen.findByRole('dialog', { name: 'Return now: Child Beta' })
      await userEvent.click(within(confirm).getByRole('button', { name: 'Return now' }))
      await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => /\/suspensions\/sp-1\/end$/.test(String(u)) && (i as RequestInit)?.method === 'POST')).toBe(true))

      await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM/ }))
      const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
      expect(within(dialog).queryByRole('button', { name: 'Return now' })).toBeNull()
      await userEvent.click(within(dialog).getByRole('button', { name: 'Pause student' }))
      const form = await screen.findByRole('dialog', { name: 'Pause student: Child Alpha' })
      fireEvent.change(within(form).getByLabelText(/^Return date/), { target: { value: '2026-11-09' } })
      fireEvent.change(within(form).getByLabelText('Note (optional)'), { target: { value: 'Exams week' } })
      await userEvent.click(within(form).getByRole('button', { name: 'Pause' }))
      await waitFor(() => expect(fetchMock.mock.calls.some(([u, i]) => /\/learners\/k-1\/suspensions$/.test(String(u)) && (i as RequestInit)?.method === 'POST')).toBe(true))
      const [, init] = fetchMock.mock.calls.find(([u, i]) => /\/learners\/k-1\/suspensions$/.test(String(u)) && (i as RequestInit)?.method === 'POST')!
      expect(JSON.parse(String((init as RequestInit).body))).toMatchObject({ kind: 'temporary', returnOn: '2026-11-09', startsOn: '2026-10-19', reason: 'other', note: 'Exams week' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('a teacher with no working hours set carries a visible warning on their row: free time can\'t be shown until they are', async () => {
    on('GET', /\/calendar\?/, () => json({ ...WINDOW, teachers: [...WINDOW.teachers, teacher('t-9', 'No Hours Teacher', { category: 'unset', lessons: 0, matching: 0 })] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'No Hours Teacher' })
    expect(within(row).getByRole('note')).toHaveTextContent("No working hours set: free time can't be shown until they are")
    // A teacher whose hours are set has no such warning.
    expect(within(screen.getByRole('row', { name: 'Teacher One' })).queryByRole('note')).toBeNull()
  })

  it('find a free teacher: days, a start time and a length are sent as one search; teachers free on all the days come first, each opens its calendar', async () => {
    on('GET', /\/calendar\/find-free\?/, () =>
      json({
        zone: 'Africa/Cairo', start: '15:00', minutes: 30, weeks: 4, weekdays: [1, 4],
        occurrences: { '1': ['2026-10-26', '2026-11-02', '2026-11-09', '2026-11-16'], '4': ['2026-10-29', '2026-11-05', '2026-11-12', '2026-11-19'] },
        teachers: [
          { id: 't-1', name: 'Teacher One', category: 'full_shift', freeAll: true, freeCount: 8, total: 8, freeWeekdays: [1, 4], busyDates: [] },
          { id: 't-3', name: 'Teacher Three', category: 'hourly', freeAll: false, freeCount: 4, total: 8, freeWeekdays: [1], busyDates: ['2026-10-29'], leaveDates: ['2026-11-05'] },
        ],
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    await userEvent.click(await screen.findByRole('button', { name: 'Find free teacher' }))
    const dialog = await screen.findByRole('dialog', { name: 'Find a free teacher' })
    const go = within(dialog).getByRole('button', { name: 'Find teachers' })
    expect(go).toBeDisabled() // no day chosen yet
    await userEvent.click(within(dialog).getByRole('button', { name: 'Monday' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Thursday' }))
    await userEvent.click(go)
    await waitFor(() => expect(urls(/\/calendar\/find-free\?/)).toHaveLength(1))
    const asked = lastQuery(/\/calendar\/find-free\?/)
    expect(asked.get('weekdays')).toBe('1,4')
    expect(asked.get('start')).toBe('15:00')
    expect(asked.get('minutes')).toBe('30')
    const all = await within(dialog).findByRole('region', { name: 'Free on all the chosen days' })
    expect(within(all).getByText('Teacher One')).toBeInTheDocument()
    expect(all).toHaveTextContent('Mon, Thu · 3:00 PM – 3:30 PM')
    const some = within(dialog).getByRole('region', { name: 'Free on some of the days' })
    expect(some).toHaveTextContent('Teacher Three')
    expect(some).toHaveTextContent('Not free: 29 Oct')
    // Leave is a note beside the teacher, never why they are missing (owner, 2026-12-15).
    expect(within(some).getByTestId('leave-note')).toHaveTextContent('On leave: 5 Nov')
    expect(within(some).getByRole('link', { name: 'Open calendar' })).toHaveAttribute('href', '/schedule?view=week&date=2026-10-26&teacherIds=t-3')
  })

  it('the week shows the lessons themselves, student and time, each tappable, with the hours as a small total', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    const chip = within(row).getByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM, Active/ })
    expect(chip).toHaveTextContent('Child Alpha')
    expect(chip).toHaveTextContent('1:00')
    // The hours total is still there, and still opens the day.
    expect(within(row).getByRole('button', { name: /Open Teacher One, Monday 26 October/ })).toBeInTheDocument()
    await userEvent.click(chip)
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toBeInTheDocument()
  })

  it('the two old scheduling pages are the Students view now: their addresses redirect and keep their filters', async () => {
    for (const old of ['/teachers/schedules?teacher=t-1', '/schedule/students?teacher=t-1']) {
      const r = renderWithProviders(<AppRoutes />, { staff: manager, route: old })
      const view = await screen.findByRole('button', { name: 'Students' })
      expect(view).toHaveAttribute('aria-pressed', 'true')
      expect(screen.queryByRole('table', { name: 'Schedule' })).toBeNull()
      // The desk's own teacher filter came across.
      expect(await screen.findByRole('combobox', { name: 'Teacher' })).toHaveAttribute('data-value', 't-1')
      r.unmount()
    }
  })

  it('the Students view is one tap from the calendar and back', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Students' }))
    expect(await screen.findByRole('combobox', { name: 'Student' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Week' }))
    expect(await screen.findByRole('row', { name: 'Teacher One' })).toBeInTheDocument()
  })

  it('one search box finds a teacher, a student or a family and narrows the calendar to them', async () => {
    on('GET', /\/calendar\/options/, () => json({ ...OPTIONS, learners: [{ id: 'l-1', name: 'Child Alpha', teacherId: 't-1', familyName: 'Alpha Family' }, { id: 'l-2', name: 'Child Beta', teacherId: 't-1', familyName: 'Alpha Family' }] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    const box = screen.getByRole('combobox', { name: 'Search teacher, student or family' })
    await userEvent.type(box, 'alpha')
    const list = await screen.findByRole('listbox')
    expect(within(list).getByText('Child Alpha')).toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: /Alpha Family/ }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('learnerIds')).toBe('l-1,l-2'))
    await userEvent.type(box, 'teacher one')
    await userEvent.click(within(await screen.findByRole('listbox')).getByRole('button', { name: /Teacher One/ }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('teacherIds')).toBe('t-1'))
  })

  it('saved views: a personal view is kept on the server and brings its filters back', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26&categories=hourly' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Name this filter' }), 'Hourly only')
    await userEvent.click(screen.getByRole('button', { name: 'Save filter' }))
    await waitFor(() => expect(serverViews).toHaveLength(1))
    expect(serverViews[0]).toMatchObject({ name: 'Hourly only', view: 'day', lists: { categories: ['hourly'] } })
    expect(Object.keys(localStorage).filter((k) => k.startsWith('jawwid.schedule.views.'))).toEqual([])
    await userEvent.click(screen.getByRole('menuitem', { name: 'Everyone, today' }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('categories')).toBeNull())
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Hourly only' }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('categories')).toBe('hourly'))
  })

  it('saved views: the list comes from the server, so another device sees it, and a delete goes to the server', async () => {
    serverViews.push({ id: 'srv-x', name: 'From my phone', view: 'week', lists: { supervisorIds: ['sup-1'] }, scalars: {}, clientKey: null })
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    expect(await screen.findByRole('menuitem', { name: 'From my phone' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Delete saved filter: From my phone' }))
    await waitFor(() => expect(serverViews).toHaveLength(0))
    expect(screen.queryByRole('menuitem', { name: 'From my phone' })).toBeNull()
  })

  it('saved views: the views this browser already had move up without loss, once, and leave the browser', async () => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([
      oldView('v-aaa', 'Hourly only'),
      oldView('v-bbb', 'Week, one supervisor', { view: 'week', lists: { ...emptyLists, supervisorIds: ['sup-1', 'sup-2'] } }),
      oldView('v-ccc', 'Morning', { lists: emptyLists, scalars: { timeFrom: '08:00', timeTo: '12:00' } }),
    ]))
    serverViews.push({ id: 'srv-0', name: 'Already there', view: 'day', lists: {}, scalars: {}, clientKey: null })
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await waitFor(() => expect(localStorage.getItem(LOCAL_KEY)).toBeNull())
    expect(serverViews.map((v) => v.name)).toEqual(['Already there', 'Hourly only', 'Week, one supervisor', 'Morning'])
    expect(serverViews[2]).toMatchObject({ view: 'week', lists: { supervisorIds: ['sup-1', 'sup-2'] }, clientKey: 'v-bbb' })
    expect(serverViews[3]).toMatchObject({ scalars: { timeFrom: '08:00', timeTo: '12:00' } })
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    const menu = await screen.findByRole('menu')
    expect(within(menu).getAllByRole('menuitem').map((e) => e.textContent)).toEqual(expect.arrayContaining(['Already there', 'Hourly only', 'Week, one supervisor', 'Morning']))
    // Only the one request moved them; nothing is sent again.
    expect(urls(/\/me\/schedule-views\/import$/)).toHaveLength(1)
  })

  it('saved views: a view both the browser and the server hold is shown once, not doubled', async () => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([oldView('v-aaa', 'Hourly only')]))
    serverViews.push({ id: 'srv-1', name: 'Hourly only', view: 'day', lists: { categories: ['hourly'] }, scalars: {}, clientKey: null })
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await waitFor(() => expect(localStorage.getItem(LOCAL_KEY)).toBeNull())
    expect(serverViews).toHaveLength(1)
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    expect(await screen.findAllByRole('menuitem', { name: 'Hourly only' })).toHaveLength(1)
  })

  it('saved views: while the server cannot be reached the browser\'s views stay, are shown and are kept, then move up later', async () => {
    const mine = [oldView('v-aaa', 'Hourly only'), oldView('v-bbb', 'Second')]
    localStorage.setItem(LOCAL_KEY, JSON.stringify(mine))
    savedViewsDown = true
    const first = renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    expect(await screen.findByRole('menuitem', { name: 'Hourly only' })).toBeInTheDocument()
    expect(screen.getByRole('menuitem', { name: 'Second' })).toBeInTheDocument()
    expect(JSON.parse(localStorage.getItem(LOCAL_KEY)!)).toHaveLength(2)
    first.unmount()
    // Back online on the next visit: they move up and only then leave the browser.
    savedViewsDown = false
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await waitFor(() => expect(localStorage.getItem(LOCAL_KEY)).toBeNull())
    expect(serverViews.map((v) => v.name)).toEqual(['Hourly only', 'Second'])
  })

  it('saved views: a move that fails midway keeps every view on the browser', async () => {
    localStorage.setItem(LOCAL_KEY, JSON.stringify([oldView('v-aaa', 'Hourly only')]))
    on('POST', /\/me\/schedule-views\/import$/, () => json({ error: { code: 'unavailable', message: 'down' } }, 503))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await waitFor(() => expect(urls(/\/me\/schedule-views\/import$/)).toHaveLength(1))
    expect(JSON.parse(localStorage.getItem(LOCAL_KEY)!).map((v: { id: string }) => v.id)).toEqual(['v-aaa'])
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    expect(await screen.findByRole('menuitem', { name: 'Hourly only' })).toBeInTheDocument()
  })

  it('saved views: a view the server refused for its limit stays on the browser; the others leave', async () => {
    fakeSavedViews([{ id: 'srv-0', name: 'Fills the list', view: 'day', lists: {}, scalars: {}, clientKey: null }], { cap: 2 })
    localStorage.setItem(LOCAL_KEY, JSON.stringify([oldView('v-aaa', 'Fits'), oldView('v-bbb', 'No room', { view: 'month' })]))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await waitFor(() => expect(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]').map((v: { id: string }) => v.id)).toEqual(['v-bbb']))
    expect(serverViews.map((v) => v.name)).toEqual(['Fills the list', 'Fits'])
  })

  it('saved views: a save that cannot reach the server is kept on the browser and moves up on a later visit', async () => {
    savedViewsDown = true
    const first = renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26&categories=hourly' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: 'Saved filters' }))
    await userEvent.type(screen.getByRole('textbox', { name: 'Name this filter' }), 'Saved offline')
    await userEvent.click(screen.getByRole('button', { name: 'Save filter' }))
    await waitFor(() => expect(JSON.parse(localStorage.getItem(LOCAL_KEY) ?? '[]')).toHaveLength(1))
    expect(await screen.findByRole('menuitem', { name: 'Saved offline' })).toBeInTheDocument()
    first.unmount()
    savedViewsDown = false
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await waitFor(() => expect(serverViews.map((v) => v.name)).toEqual(['Saved offline']))
    await waitFor(() => expect(localStorage.getItem(LOCAL_KEY)).toBeNull())
  })

  it('an Operations supervisor opens on their own students', async () => {
    on('GET', /\/calendar\/options$/, () => json({ ...OPTIONS, viewer: { staffId: 'staff_a', scope: 'supervisor', canEditShifts: false, canEditColors: false } }))
    renderWithProviders(<AppRoutes />, { staff: makeStaff({ role: 'admin' }), route: '/schedule?view=day&date=2026-10-26' })
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('supervisorIds')).toBe('staff_a'))
    expect(await screen.findByText(/Showing your students/)).toBeInTheDocument()
  })

  it('in Arabic the page is right to left and the time axis follows it', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26', locale: 'ar' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    expect(document.documentElement.dir).toBe('rtl')
    const box = row.querySelector<HTMLElement>('.sc-db__lesson')!
    // Logical, never left/right: under rtl it starts from the right.
    expect(box.style.insetInlineStart).not.toBe('')
    expect(box.style.left).toBe('')
    expect(box.style.right).toBe('')
    expect(screen.getByRole('heading', { level: 1, name: 'الجدول' })).toBeInTheDocument()
  })
})

describe('owner 2026-10-28: filters, the 12-hour clock, a readable day', () => {
  it('the day is 24 hours of half-hour columns on the 12-hour clock, and a lesson says only the student', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    const grid = screen.getByRole('table', { name: 'Day board: teachers by time' })
    const ticks = [...grid.querySelectorAll('.sc-db__tick')]
    expect(ticks).toHaveLength(48)
    const labels = ticks.map((t) => t.textContent ?? '')
    expect(labels[0]).toBe('12 AM')
    expect(labels).toContain('12 PM')
    expect(labels).toContain('1 PM')
    expect(labels).toContain('1:30')
    // Never a 24-hour label: no 13, 14, 15 ... and no leading zero.
    expect(labels.filter(Boolean).every((l) => /^(1[0-2]|[1-9])( AM| PM|:30)$/.test(l))).toBe(true)
    // The block says the student; the time is in its spoken label.
    const block = within(row).getByRole('button', { name: /Child Alpha/ })
    expect(block).toHaveTextContent('Child Alpha')
    expect(block).not.toHaveTextContent('1:00 PM')
    expect(block).toHaveAccessibleName(/1:00 PM – 2:00 PM/)
    // The hours filter speaks the same clock; its values stay HH:MM for the API.
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    await userEvent.click(within(await screen.findByRole('dialog', { name: 'Filters' })).getByRole('button', { name: 'Hours' }))
    const from = within(screen.getByRole('dialog', { name: 'Hours' })).getByRole('combobox', { name: 'From' })
    expect(await optionsOf(userEvent, from)).toContainEqual({ value: '13:00', label: '1:00 PM', disabled: false })
  })

  it('a time in the Hours filter is picked with the mouse, and Escape closes the list before the filter', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    const hours = within(await screen.findByRole('dialog', { name: 'Filters' })).getByRole('button', { name: 'Hours' })
    await userEvent.click(hours)
    const panel = screen.getByRole('dialog', { name: 'Hours' })
    // The list is portalled out of the panel; a pointer on it is still "inside".
    await chooseOption(userEvent, within(panel).getByRole('combobox', { name: 'From' }), '1:00 PM')
    expect(screen.getByRole('dialog', { name: 'Hours' })).toBeInTheDocument()
    expect(within(panel).getByRole('combobox', { name: 'From' })).toHaveAttribute('data-value', '13:00')
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('timeFrom')).toBe('13:00'))

    const to = within(panel).getByRole('combobox', { name: 'To' })
    await userEvent.click(to)
    expect(to).toHaveAttribute('aria-expanded', 'true')
    await userEvent.keyboard('{Escape}')
    expect(to).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByRole('dialog', { name: 'Hours' })).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByRole('dialog', { name: 'Hours' })).toBeNull()
    expect(hours).toHaveFocus()
  })

  it('the lesson details say when on the same clock', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await userEvent.click(await screen.findByRole('button', { name: /Child Alpha, 1:00 PM/ }))
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toHaveTextContent('1:00 PM – 2:00 PM')
  })
})

describe('third pass: what needs a person, the week board, the keys', () => {
  // The panel starts folded on a narrow window (jsdom's is 1024 px): these open it as a person would have.
  beforeEach(() => localStorage.setItem('jawwid.schedule.attention-folded', '0'))

  // Teacher One: a second lesson over Child Alpha's (a double booking); Teacher Two on leave over the 4 PM lesson.
  const busy = (): CalendarWindow => ({
    ...WINDOW,
    days: WINDOW.days.map((d) => (d.teacherId === 't-2' ? { ...d, leave: [['2026-10-26T13:00:00+00:00', '2026-10-26T17:00:00+00:00']] } : d)),
    lessons: [
      ...WINDOW.lessons,
      {
        id: 'l-9', teacherId: 't-1', startsAt: '2026-10-26T10:30:00Z', endsAt: '2026-10-26T11:00:00Z', kind: 'regular',
        status: 'active', colorKey: null, matches: true, outsideShift: false,
        learner: { id: 'k-9', name: 'Child Beta' }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null,
      },
      {
        id: 'l-10', teacherId: 't-2', startsAt: '2026-10-26T13:00:00Z', endsAt: '2026-10-26T13:30:00Z', kind: 'regular',
        status: 'active', colorKey: null, matches: true, outsideShift: false,
        learner: { id: 'k-10', name: 'Child Gamma' }, prospect: null, outcome: null, suspendedFor: 'payment', movedFrom: null,
      },
    ],
  })

  it('a double booking and a teacher on leave are listed, each with one action, and light their row', async () => {
    on('GET', /\/calendar\?/, () => json(busy()))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    // No conflict flag from the server: the two overlapping lessons are found, and drawn with the clash outline.
    expect(within(row).getByRole('button', { name: /Child Alpha, .*Two lessons at once/ })).toHaveClass('sc-lesson--clash')
    expect(within(row).getByRole('button', { name: /Child Beta, .*Two lessons at once/ })).toHaveClass('sc-lesson--clash')
    // The lesson inside the leave is a ghost that needs a substitute.
    const ghost = within(screen.getByRole('row', { name: 'Teacher Two' })).getByRole('button', { name: /Child Gamma, .*needs a substitute/ })
    expect(ghost).toHaveClass('sc-lesson--ghost', 'sc-lesson--held')

    const panel = screen.getByRole('complementary', { name: /Needs your attention/ })
    const items = within(panel).getAllByRole('listitem')
    expect(items.map((i) => i.textContent)).toEqual([
      expect.stringContaining('Teacher One has two lessons at 1:00 PM: Child Alpha and Child Beta.'),
      expect.stringContaining('Teacher Two is on leave with a lesson at 4:00 PM that needs a substitute.'),
      expect.stringContaining('The lesson of Child Gamma with Teacher Two at 4:00 PM is suspended until the family pays.'),
    ])
    // The leave: the desk where a student's teacher is changed (the manager opens it).
    expect(within(items[1]!).getByRole('link', { name: 'Open Teachers\' schedules' })).toHaveAttribute('href', '/schedule?students=1&teacher=t-2')
    expect(within(items[2]!).getByRole('link', { name: 'Open student profile' })).toHaveAttribute('href', '/students/k-10')
    // Pointing at an item lights its teacher's row and its lessons.
    await userEvent.hover(within(items[0]!).getByText(/has two lessons/))
    expect(row).toHaveClass('is-hl')
    expect(within(row).getByRole('button', { name: /Child Beta/ })).toHaveClass('is-hl')
    await userEvent.unhover(within(items[0]!).getByText(/has two lessons/))
    expect(row).not.toHaveClass('is-hl')
    // One action: review the lessons, whose details say what is wrong.
    await userEvent.click(within(items[0]!).getByRole('button', { name: 'Review the lessons' }))
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toHaveTextContent('Two lessons at once')
  })

  it('the panel folds away and stays folded', async () => {
    const first = renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await userEvent.click(await screen.findByRole('button', { name: 'Hide what needs attention' }))
    expect(screen.queryByRole('heading', { name: /Needs your attention/ })).toBeNull()
    first.unmount()
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('row', { name: 'Teacher One' })
    expect(screen.getByRole('button', { name: /Needs your attention/ })).toHaveAttribute('aria-expanded', 'false')
  })

  it('a week cell is load against working hours, marked only where something needs a person, and opens that day', async () => {
    on('GET', /\/calendar\?/, () => json(busy()))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    const cell = await screen.findByRole('button', { name: /^Open Teacher One, Monday 26 October: 2 \/ 7 h, 3 lessons, Clash/ })
    expect(cell).toHaveTextContent('2h')
    expect(cell.querySelector('.sc-mark--conflict')).not.toBeNull()
    await userEvent.click(cell)
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-26'))
    expect(lastQuery(/\/calendar\?/).get('to')).toBe('2026-10-27')
  })

  it('the week starts on Saturday unless the person chooses another day, kept on this browser', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-28' })
    await screen.findByRole('row', { name: 'Teacher One' })
    expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-24')
    await userEvent.click(screen.getByRole('button', { name: /^Filters/ }))
    const filters = await screen.findByRole('dialog', { name: 'Filters' })
    await userEvent.click(within(filters).getByRole('button', { name: /Week starts on/ }))
    await userEvent.click(screen.getByRole('radio', { name: 'Sunday' }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-25'))
    expect(localStorage.getItem('jawwid.schedule.week-start')).toBe('7')
  })

  it('T jumps to today from anywhere but a field', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const row = await screen.findByRole('row', { name: 'Teacher One' })
    within(row).getByRole('button', { name: /Child Alpha/ }).focus()
    await userEvent.keyboard('t')
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('from')).toBe(academyToday()))
  })
})

describe('the day board', () => {
  const FOUR: CalendarWindow = {
    ...WINDOW,
    teachers: [
      teacher('t-4', 'Zara Unset', { category: 'unset', lessons: 0, matching: 0 }),
      teacher('t-2', 'Teacher Two', { category: 'hourly', utilization: null }),
      teacher('t-3', 'Pia Part', { category: 'part_shift', lessons: 0, matching: 0 }),
      teacher('t-1', 'Teacher One'),
    ],
    days: [
      ...WINDOW.days,
      { teacherId: 't-3', day: '2026-10-26', shift: [['2026-10-26T11:00:00+00:00', '2026-10-26T15:00:00+00:00']], work: [], leave: [], empty: [['2026-10-26T11:00:00+00:00', '2026-10-26T15:00:00+00:00']], free: [] },
    ],
  }
  const openBoard = async (route = '/schedule?view=day&date=2026-10-26', locale: 'en' | 'ar' = 'en') => {
    on('GET', /\/calendar\?/, () => json(FOUR))
    renderWithProviders(<AppRoutes />, { staff: manager, route, locale })
    return screen.findByRole('table', { name: locale === 'ar' ? 'لوحة اليوم: المعلمون حسب الوقت' : 'Day board: teachers by time' })
  }

  it('is the schedule\'s front page: with no view in the address it opens one day, today', async () => {
    on('GET', /\/calendar\?/, () => json(FOUR))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule' })
    await screen.findByRole('table', { name: 'Day board: teachers by time' })
    const q = lastQuery(/\/calendar\?/)
    expect(q.get('from')).toBe(academyToday())
    expect(new Date(q.get('to')! + 'T00:00:00Z').getTime() - new Date(q.get('from')! + 'T00:00:00Z').getTime()).toBe(86_400_000)
    // The week's seven days as buttons, today pressed.
    const strip = screen.getByRole('group', { name: 'Days of the week' })
    expect(within(strip).getAllByRole('button')).toHaveLength(7)
  })

  it('groups the rows full-time, part-time, hourly, unset, each on its own pale tint', async () => {
    const grid = await openBoard()
    const labels = [...grid.querySelectorAll('.sc-db__group-label')].map((l) => l.textContent)
    expect(labels).toEqual(['Full-time1', 'Part-time1', 'Hourly1', 'No working hours set1'])
    const rows = grid.querySelectorAll<HTMLElement>('.sc-db__group .sc-db__row')
    expect([...rows].map((r) => r.dataset.category)).toEqual(['full_shift', 'part_shift', 'hourly', 'unset'])
    expect([...rows].map((r) => [...r.classList].find((c) => c.startsWith('sc-db__tint--')))).toEqual([
      'sc-db__tint--full_shift', 'sc-db__tint--part_shift', 'sc-db__tint--hourly', 'sc-db__tint--unset',
    ])
  })

  it('draws free red by category: the shift for full and part time, the whole day for hourly, none for unset', async () => {
    const grid = await openBoard()
    const free = (name: string) => [...within(grid).getByRole('row', { name }).querySelectorAll<HTMLElement>('.sc-empty')]
    expect(free('Teacher One')).toHaveLength(2) // the server's two empty stretches inside 12-7 PM
    expect(free('Pia Part')).toHaveLength(1) // 2-6 PM, the part-time default
    // Hourly: the whole day less the paused 5-6 PM lesson: before it, and after it.
    expect(free('Teacher Two')).toHaveLength(2)
    expect(free('Zara Unset')).toHaveLength(0)
    // Outside the shift is the existing grey; an hourly teacher has none.
    expect(within(grid).getByRole('row', { name: 'Pia Part' }).querySelectorAll('.sc-band--off')).toHaveLength(2)
    expect(within(grid).getByRole('row', { name: 'Teacher Two' }).querySelectorAll('.sc-band--off')).toHaveLength(0)
  })

  it('puts a lesson at its exact minute: a quarter-past start and a 40-minute lesson are not snapped to a column', async () => {
    const odd = { ...WINDOW.lessons[0]!, id: 'l-odd', startsAt: '2026-10-26T14:15:00Z', endsAt: '2026-10-26T14:55:00Z', learner: { id: 'k-7', name: 'Child Odd' } }
    on('GET', /\/calendar\?/, () => json({ ...FOUR, lessons: [...WINDOW.lessons, odd] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const box = await screen.findByRole('button', { name: /Child Odd/ })
    // 17:15 of a 1440-minute day, 40 minutes long.
    expect(parseFloat(box.style.insetInlineStart)).toBeCloseTo((17 * 60 + 15) / 1440 * 100, 5)
    expect(parseFloat(box.style.inlineSize)).toBeCloseTo(40 / 1440 * 100, 5)
  })

  it('switches the clock\'s zone and redraws every label; nothing moves, and the lesson shows both clocks', async () => {
    const grid = await openBoard()
    const alpha = within(grid).getByRole('button', { name: /Child Alpha/ })
    const before = alpha.style.insetInlineStart
    const ticks = () => [...grid.querySelectorAll('.sc-db__tick')].map((t) => t.textContent)
    expect(ticks()[0]).toBe('12 AM')
    await userEvent.selectOptions(screen.getByRole('combobox', { name: 'Time zone' }), 'Asia/Dubai')
    // Cairo is UTC+3 on this day, the UAE UTC+4: every label is an hour later; positions are unchanged.
    expect(ticks()[0]).toBe('1 AM')
    expect(ticks()).toContain('2 PM')
    expect(within(grid).getByRole('button', { name: /Child Alpha/ }).style.insetInlineStart).toBe(before)
    expect(within(grid).getByRole('button', { name: /Child Alpha.*2:00 PM – 3:00 PM UAE/ })).toBeInTheDocument()
    await userEvent.click(within(grid).getByRole('button', { name: /Child Alpha/ }))
    const dialog = await screen.findByRole('dialog', { name: 'Child Alpha' })
    expect(dialog).toHaveTextContent('1:00 PM – 2:00 PM')
    expect(dialog).toHaveTextContent('Cairo time')
    expect(within(dialog).getByText('In UAE').nextElementSibling).toHaveTextContent('2:00 PM – 3:00 PM')
    expect(localStorage.getItem('jawwid.schedule.zone')).toBe('Asia/Dubai')
  })

  it('offers the seven zones and Cairo, Cairo first', async () => {
    await openBoard()
    const options = within(screen.getByRole('combobox', { name: 'Time zone' })).getAllByRole('option').map((o) => o.textContent)
    expect(options).toEqual(['Cairo', 'UAE', 'Saudi Arabia', 'Qatar', 'UK', 'US Eastern', 'US Central', 'US Pacific'])
  })

  it('hides the teachers with no lessons, on request', async () => {
    const grid = await openBoard()
    expect(within(grid).getByRole('row', { name: 'Pia Part' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Hide empty' }))
    expect(within(grid).queryByRole('row', { name: 'Pia Part' })).toBeNull()
    expect(within(grid).queryByRole('row', { name: 'Zara Unset' })).toBeNull()
    expect(within(grid).getByRole('row', { name: 'Teacher One' })).toBeInTheDocument()
  })

  it('zooms between compact and detailed', async () => {
    const grid = await openBoard()
    const root = grid.closest('.sc-db')!
    expect(root).toHaveClass('sc-db--detailed')
    await userEvent.click(screen.getByRole('button', { name: 'Compact' }))
    expect(root).toHaveClass('sc-db--compact')
    // Half-hour labels go in the compact view; hours stay.
    expect([...grid.querySelectorAll('.sc-db__tick')].map((t) => t.textContent)).not.toContain('1:30')
  })

  it('counts the lessons in each half hour; a tap lists them and opens one', async () => {
    const grid = await openBoard()
    const one = within(grid).getByRole('button', { name: 'Lessons at 1:00 PM: 1' })
    await userEvent.click(one)
    const list = await screen.findByRole('dialog', { name: 'Lessons at 1:00 PM' })
    await userEvent.click(within(list).getByRole('button', { name: /Child Alpha/ }))
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toBeInTheDocument()
    // A quiet half hour has nothing to open.
    expect(within(grid).getByRole('button', { name: 'No lessons at 3:00 AM' })).toBeDisabled()
  })

  it('the day summary takes the place of "Who is free" in the toolbar, and the page\'s own "Find free teacher" stays', async () => {
    await openBoard()
    expect(screen.queryByRole('button', { name: 'Who is free' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Find free teacher' })).toBeInTheDocument()
    const tools = screen.getByRole('toolbar', { name: 'Board tools' })
    const buttons = within(tools).getAllByRole('button')
    expect(buttons.at(-1)).toHaveAccessibleName('Day summary')
  })

  it('the day summary: totals, states, who carries the load, and the extras, for the day on screen', async () => {
    on('GET', /\/calendar\?/, () =>
      json({
        ...WINDOW,
        lessons: [
          ...WINDOW.lessons,
          { ...WINDOW.lessons[0], id: 'l-4', startsAt: '2026-10-26T12:00:00Z', endsAt: '2026-10-26T12:30:00Z', outcome: 'student_apology' },
        ],
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('table', { name: 'Day board: teachers by time' })
    await userEvent.click(screen.getByRole('button', { name: 'Day summary' }))
    const panel = await screen.findByRole('dialog', { name: 'Day summary' })
    // l-1 (1 h), l-2 (30 min trial), l-4 (30 min, student apologised); the paused l-3 is not counted.
    expect(within(panel).getByTestId('sum-lessons')).toHaveTextContent('3')
    expect(within(panel).getByTestId('sum-hours')).toHaveTextContent('2 h')
    expect(within(panel).getByTestId('sum-delivered')).toHaveTextContent('1.5 h')
    const states = within(panel).getByRole('region', { name: 'Lessons by state' })
    expect(within(states).getByText('Student apologised').closest('li')).toHaveTextContent('1')
    expect(within(states).getByText('Trial').closest('li')).toHaveTextContent('1')
    const sups = within(panel).getByRole('region', { name: 'By supervisor' })
    expect(within(sups).getAllByRole('listitem')[0]).toHaveTextContent('Supervisor One')
    expect(within(sups).getAllByRole('listitem')[0]).toHaveTextContent('2')
    expect(within(sups).getAllByRole('listitem')[1]).toHaveTextContent('No supervisor')
    const people = within(panel).getByRole('region', { name: 'By teacher' })
    expect(within(people).getAllByRole('listitem')[0]).toHaveTextContent('Teacher One')
    expect(within(panel).getByRole('region', { name: 'Also today' })).toHaveTextContent('1 working, 1 with no lesson')
  })

  it('the day summary lists the top five teachers and "Show all" expands the rest', async () => {
    const many = Array.from({ length: 7 }, (_, i) => teacher(`m-${i}`, `Teacher M${i}`))
    on('GET', /\/calendar\?/, () =>
      json({
        ...WINDOW,
        teachers: many,
        days: [],
        lessons: many.map((t, i) => ({ ...WINDOW.lessons[0], id: `m-l-${i}`, teacherId: t.id, startsAt: `2026-10-26T${String(8 + i).padStart(2, '0')}:00:00Z`, endsAt: `2026-10-26T${String(9 + i).padStart(2, '0')}:00:00Z` })),
      }),
    )
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('table', { name: 'Day board: teachers by time' })
    await userEvent.click(screen.getByRole('button', { name: 'Day summary' }))
    const people = within(await screen.findByRole('dialog', { name: 'Day summary' })).getByRole('region', { name: 'By teacher' })
    expect(within(people).getAllByRole('listitem')).toHaveLength(5)
    await userEvent.click(within(people).getByRole('button', { name: 'Show all (7)' }))
    expect(within(people).getAllByRole('listitem')).toHaveLength(7)
  })

  it('the day summary reads in Arabic', async () => {
    on('GET', /\/calendar\?/, () => json(WINDOW))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26', locale: 'ar' })
    await screen.findByRole('table', { name: 'لوحة اليوم: المعلمون حسب الوقت' })
    await userEvent.click(screen.getByRole('button', { name: 'ملخص اليوم' }))
    const panel = await screen.findByRole('dialog', { name: 'ملخص اليوم' })
    expect(within(panel).getByText('الحصص')).toBeInTheDocument()
    expect(within(panel).getByRole('region', { name: 'حسب المشرف' })).toBeInTheDocument()
  })

  it('on today it draws a red now line, labelled with the time on the board\'s clock', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-26T10:00:00Z') })
    try {
      const grid = await openBoard('/schedule')
      const line = grid.querySelector<HTMLElement>('.sc-db__now')!
      expect(line).not.toBeNull()
      expect(parseFloat(line.style.getPropertyValue('--db-now'))).toBeCloseTo(13 / 24, 5)
      expect(grid.querySelector('.sc-db__now-label')).toHaveTextContent('1:00 PM')
    } finally {
      vi.useRealTimers()
    }
  })

  it('is mirrored in Arabic: the same grid, positions logical, the clock on AM/PM in Arabic', async () => {
    const grid = await openBoard('/schedule?view=day&date=2026-10-26', 'ar')
    expect(document.documentElement.dir).toBe('rtl')
    const labels = [...grid.querySelectorAll('.sc-db__tick--hour')].map((t) => t.textContent ?? '')
    expect(labels[0]).toMatch(/^12 ص$/)
    expect(labels).toContain('1 م')
    for (const el of grid.querySelectorAll<HTMLElement>('.sc-db__lesson, .sc-db__free')) {
      expect(el.style.left).toBe('')
      expect(el.style.right).toBe('')
    }
  })
})

describe('on a phone', () => {
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: /max-width:\s*767px/.test(query),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }))
  })

  it('a day is the same board, smaller: a grid of teachers by half-hours, never a list', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    const grid = await screen.findByRole('table', { name: 'Day board: teachers by time' })
    expect(grid.closest('.sc-db')).not.toBeNull()
    expect(screen.queryByRole('region', { name: 'Monday 26 October' })).toBeNull()
    expect(document.querySelector('.sc-agenda')).toBeNull()
    expect(within(grid).queryAllByRole('listitem')).toHaveLength(0)
    expect(grid.querySelectorAll('.sc-db__tick')).toHaveLength(48)
    // Teachers are rows, on the same sticky-name layout.
    expect(within(grid).getByRole('row', { name: 'Teacher One' })).toBeInTheDocument()
    const lesson = within(grid).getByRole('button', { name: /Child Alpha, 1:00 PM – 2:00 PM, Active/ })
    expect(lesson).toHaveClass('sc-c-sky', 'sc-db__lesson')
    await userEvent.click(lesson)
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toBeInTheDocument()
  })

  it('a week is a grid: days are rows, half-hours are columns, a lesson is a box as wide as it is long', async () => {
    on('GET', /\/calendar\?/, () => json({ ...WINDOW, to: '2026-11-02' }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    const grid = await screen.findByRole('table', { name: 'Days of the week' })
    // Seven day rows, the week's first day first (the academy's week start), under one header row.
    const days = within(grid).getAllByRole('rowheader')
    expect(days).toHaveLength(7)
    expect(days[0]).toHaveTextContent('Monday 26 October')
    expect(days[6]).toHaveTextContent('Sunday 1 November')
    // Times run across the top in half-hour columns from the earliest hour.
    const heads = within(grid).getAllByRole('columnheader').map((h) => h.textContent ?? '')
    expect(heads.slice(1, 5).map((t) => t.replace(/\s?(AM|PM)$/, ''))).toEqual(['12:00', '12:30', '1:00', '1:30'])
    // Child Alpha: 1:00-2:00 PM local is one hour after the grid starts at noon (2 columns of 48px) and 2 columns long.
    const alpha = within(grid).getByRole('button', { name: /Child Alpha/ })
    expect(alpha).toHaveClass('sc-lesson', 'sc-c-sky', 'sc-pwg__lesson')
    expect(alpha.style.insetInlineStart).toBe('96px')
    expect(alpha.style.inlineSize).toBe('96px')
    expect(alpha).toHaveTextContent('Child Alpha')
    expect(alpha).toHaveTextContent('1:00')
    // The teacher's name is on the box too, even when the week has only one teacher.
    expect(within(alpha).getByTestId('pwg-teacher')).toHaveTextContent('Teacher One')
    // A half-hour trial is one column wide and keeps its shape.
    const trial = within(grid).getByRole('button', { name: /Prospect P/ })
    expect(trial.style.inlineSize).toBe('48px')
    expect(trial).toHaveClass('sc-lesson--trial')
    // The server's empty stretches are drawn as free time, and an empty day says so.
    expect(grid.querySelectorAll('.sc-pwg__free').length).toBeGreaterThan(0)
    expect(within(grid).getAllByText('No lessons').length).toBeGreaterThan(0)
    await userEvent.click(alpha)
    expect(await screen.findByRole('dialog', { name: 'Child Alpha' })).toBeInTheDocument()
  })

  it('stacks lessons that overlap in lanes inside the day, and marks a clash', async () => {
    const clash = { ...WINDOW.lessons[0]!, id: 'l-9', startsAt: '2026-10-26T10:30:00Z', endsAt: '2026-10-26T11:30:00Z', learner: { id: 'k-9', name: 'Child Beta' } }
    on('GET', /\/calendar\?/, () => json({ ...WINDOW, to: '2026-11-02', lessons: [...WINDOW.lessons, clash] }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26' })
    const grid = await screen.findByRole('table', { name: 'Days of the week' })
    const alpha = within(grid).getByRole('button', { name: /Child Alpha/ })
    const beta = within(grid).getByRole('button', { name: /Child Beta/ })
    expect(alpha.style.insetBlockStart).not.toBe(beta.style.insetBlockStart)
    expect(alpha).toHaveClass('sc-lesson--clash')
    expect(beta).toHaveClass('sc-lesson--clash')
  })

  it('in Arabic the grid is mirrored: the day column and the time axis follow the page direction', async () => {
    on('GET', /\/calendar\?/, () => json({ ...WINDOW, to: '2026-11-02' }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=week&date=2026-10-26', locale: 'ar' })
    const grid = await screen.findByRole('table', { name: 'أيام الأسبوع' })
    expect(document.documentElement.dir).toBe('rtl')
    expect(within(grid).getAllByRole('rowheader')).toHaveLength(7)
    // Positions are logical (inset-inline-start), never left/right, so rtl needs no second layout.
    const box = grid.querySelector<HTMLElement>('.sc-pwg__lesson')!
    expect(box.style.insetInlineStart).toBe('96px')
    expect(box.style.left).toBe('')
    expect(box.style.right).toBe('')
  })

  // Every button the desktop has is on the phone too: these two were left out below 720px.
  it('keeps the legend and the figures-by-teacher toggle', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('table', { name: 'Day board: teachers by time' })
    expect(screen.getByRole('button', { name: 'Figures by teacher' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'What the shapes mean' }))
    expect(await screen.findByRole('region', { name: /shapes|legend/i })).toBeInTheDocument()
  })

  it('the filters are in a bottom sheet, one open at a time there too', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26' })
    await screen.findByRole('table', { name: 'Day board: teachers by time' })
    expect(screen.queryByRole('group', { name: 'Filters' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Filters' }))
    const sheet = await screen.findByRole('dialog', { name: 'Filters' })
    await userEvent.click(within(sheet).getByRole('button', { name: 'Category' }))
    await userEvent.click(within(sheet).getByRole('checkbox', { name: 'Full shift' }))
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('categories')).toBe('full_shift'))
    await userEvent.click(within(sheet).getByRole('button', { name: 'Supervisor' }))
    expect(within(sheet).queryByRole('dialog', { name: 'Category' })).toBeNull()
    // Escape closes the open filter, not the sheet.
    await userEvent.keyboard('{Escape}')
    expect(screen.getByRole('dialog', { name: 'Filters' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Filters' })).getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog', { name: 'Filters' })).toBeNull()
    expect(screen.getByRole('button', { name: /Filters/ })).toHaveTextContent('1')
  })

  it('a month is a list of days with their totals; a day opens its agenda', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=month&date=2026-10-26' })
    const day = await screen.findByRole('button', { name: /Mon 26 Oct/ })
    expect(day).toHaveTextContent('Lessons: 2, empty: 5.5 h')
    await userEvent.click(day)
    await waitFor(() => expect(lastQuery(/\/calendar\?/).get('from')).toBe('2026-10-26'))
  })

  it('in Arabic the board reads right to left on the 12-hour clock', async () => {
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/schedule?view=day&date=2026-10-26', locale: 'ar' })
    const lesson = await screen.findByRole('button', { name: /Child Alpha.*1:00 م – 2:00 م/ })
    expect(document.documentElement.dir).toBe('rtl')
    expect(lesson.style.insetInlineStart).not.toBe('')
    expect(lesson.style.left).toBe('')
    expect(lesson.style.right).toBe('')
  })
})

describe('the shift, in the Teacher File', () => {
  const PATTERNS: WorkPatterns = {
    teacherId: 't-1',
    today: '2026-11-01',
    patterns: [{
      id: 'p-1', category: 'full_shift', timezone: 'Africa/Cairo', validFrom: '2026-09-01', validTo: null, reason: null,
      createdAt: '2026-09-01T00:00:00Z', windows: [6, 7, 1, 2, 3, 4].map((weekday) => ({ weekday, start: '12:00', end: '19:00' })),
    }],
    defaults: {
      full_shift: { start: '12:00', end: '19:00', weekdays: [6, 7, 1, 2, 3, 4] },
      part_shift: { start: '14:00', end: '18:00', weekdays: [6, 7, 1, 2, 3, 4] },
    },
  }

  it('shows the shift by day; the Teachers Manager changes it to a part shift from a day, with the defaults', async () => {
    on('GET', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS))
    on('POST', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS, 201))
    renderWithProviders(<ShiftSection teacherId="t-1" />, { staff: manager })
    expect(await screen.findByText('Full shift')).toBeInTheDocument()
    expect(screen.getByText('Friday').nextElementSibling).toHaveTextContent('Off')
    expect(screen.getByText('Saturday').nextElementSibling).toHaveTextContent('12:00 PM – 7:00 PM')
    await userEvent.click(screen.getByRole('button', { name: 'Change shift' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Part shift' }))
    const from = within(dialog).getByLabelText(/^From/) as HTMLInputElement
    await userEvent.clear(from)
    await userEvent.type(from, '2026-11-01')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit)?.method === 'POST')).toBe(true))
    const [, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit)?.method === 'POST')!
    const body = JSON.parse(String((init as RequestInit).body))
    expect(body).toMatchObject({ category: 'part_shift', timezone: 'Africa/Cairo', validFrom: '2026-11-01' })
    expect(body).not.toHaveProperty('applyToAvailability')
    expect(body.windows).toHaveLength(6)
    expect(body.windows[0]).toEqual({ weekday: 6, start: '14:00', end: '18:00' })
  })

  it('shift hours are informational: no option makes them bookable hours, and none is ever sent', async () => {
    on('GET', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS))
    on('POST', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS, 201))
    renderWithProviders(<ShiftSection teacherId="t-1" />, { staff: manager })
    await userEvent.click(await screen.findByRole('button', { name: 'Change shift' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByText(/Also make these the bookable hours/)).toBeNull()
    expect(within(dialog).getByText(/never limit booking/)).toBeInTheDocument()
    const from = within(dialog).getByLabelText(/^From/) as HTMLInputElement
    expect(from).toHaveAttribute('min', '2026-11-01')
    await userEvent.clear(from)
    await userEvent.type(from, '2026-12-01')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(fetchMock.mock.calls.some(([, i]) => (i as RequestInit)?.method === 'POST')).toBe(true))
    const [, init] = fetchMock.mock.calls.find(([, i]) => (i as RequestInit)?.method === 'POST')!
    const sent = JSON.parse(String((init as RequestInit).body))
    expect(sent).toMatchObject({ validFrom: '2026-12-01' })
    expect(sent).not.toHaveProperty('applyToAvailability')
  })

  it('a refusal is shown in words, and nothing else changes', async () => {
    on('GET', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS))
    on('POST', /\/teachers\/t-1\/work-pattern$/, () =>
      json({ error: { code: 'COMM.LESSON_STATE', message: 'a pattern begins on 2026-12-01; a change can begin on or after that day' } }, 409))
    renderWithProviders(<ShiftSection teacherId="t-1" />, { staff: manager })
    await userEvent.click(await screen.findByRole('button', { name: 'Change shift' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('A later change already exists')
  })

  it('a reader without the right to change it sees no button', async () => {
    on('GET', /\/calendar\/options$/, () => json({ ...OPTIONS, viewer: { ...OPTIONS.viewer, canEditShifts: false } }))
    on('GET', /\/teachers\/t-1\/work-pattern$/, () => json(PATTERNS))
    renderWithProviders(<ShiftSection teacherId="t-1" />, { staff: manager })
    expect(await screen.findByText('Full shift')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Change shift' })).toBeNull()
  })
})

describe('supervisor colors, on the Organization page', () => {
  it('the Operations Manager picks a palette color; null clears it', async () => {
    on('POST', /\/org\/staff\/sup-2\/calendar-color$/, () => json({ ...OPTIONS.supervisors[1], colorKey: 'green' }, 201))
    renderWithProviders(<SupervisorColors />, { staff: manager })
    const group = await screen.findByRole('group', { name: 'Color for Supervisor Two' })
    await userEvent.click(within(group).getByRole('button', { name: 'Green' }))
    await waitFor(() => expect(urls(/calendar-color/)).toHaveLength(1))
    const [, init] = fetchMock.mock.calls.find(([u]) => /calendar-color/.test(String(u)))!
    expect(JSON.parse(String((init as RequestInit).body))).toEqual({ colorKey: 'green' })
    expect(within(screen.getByRole('group', { name: 'Color for Supervisor One' })).getByRole('button', { name: 'Blue' }))
      .toHaveAttribute('aria-pressed', 'true')
  })

  it('anyone else reads the colors and cannot change them', async () => {
    on('GET', /\/calendar\/options$/, () => json({ ...OPTIONS, viewer: { ...OPTIONS.viewer, canEditColors: false } }))
    renderWithProviders(<SupervisorColors />, { staff: manager })
    expect(await screen.findByText('Blue')).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: /Color for/ })).toBeNull()
  })

  it('is not shown to someone without the schedule', async () => {
    on('GET', /\/calendar\/options$/, () => json({ error: { code: 'COMM.LESSON_DENIED', message: 'no' } }, 403))
    const { container } = renderWithProviders(<SupervisorColors />, { staff: manager })
    await waitFor(() => expect(urls(/calendar\/options/).length).toBeGreaterThan(0))
    expect(container.querySelector('.sc-colors')).toBeNull()
  })
})
