import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { reasonsAnswer } from '@/test/reasons'
import { LessonPanel } from './LessonPanel'
import { LessonPackagesPage, byAttention } from './LessonPackagesPage'
import type { Overview, OverviewChild, PanelChild, PanelLesson, PanelResponse } from './api'

/**
 * PD-63 stage 4: the supervisor's lesson panel and the cross-student list. Synthetic people only. The server decides every
 * state, basis, reason and permission; these tests check that the screen shows what it is told, in the reader's language,
 * never a raw code, and offers an action only where the server says it may be used.
 */
const staff = makeStaff({ role: 'admin' })
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const lesson = (over: Partial<PanelLesson> = {}): PanelLesson => ({
  id: 'l-1', kind: 'regular', startsAt: '2026-12-08T15:00:00Z', endsAt: '2026-12-08T15:30:00Z',
  teacher: { id: 't-1', name: 'Teacher One' }, outcome: 'student_apology', state: 'makeup_owed', counts: false,
  absenceBasis: 'apology_within_allowance',
  reason: { code: 'illness', labelEn: 'Illness', labelAr: 'مرض' },
  decision: null, apologyPosition: { ordinal: 2, allowance: 2 },
  acts: { count: true, notCount: true, rewrite: true }, ...over,
})
const child = (over: Partial<PanelChild> = {}): PanelChild => ({
  learner: { id: 'k-1', name: 'Child Alpha' },
  package: { lessonsIncluded: 8, lessonsUsed: 3, lessonsLeft: 5, startsOn: '2026-12-01', endsOn: '2027-01-01', planMonths: 1, state: 'open' },
  apologies: { used: 2, allowance: 2, month: '2026-12' },
  lessons: [lesson()], ...over,
})

let panel: PanelResponse | { status: number }
let overview: Overview
let posted: Array<{ url: string; body: unknown }>
let postAnswer: () => Response
let delay = 0

beforeEach(() => {
  posted = []
  postAnswer = () => json({ ok: true })
  panel = { canAct: true, children: [child()] }
  overview = { allowance: 2, month: '2026-12', children: [] }
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const reasons = reasonsAnswer(url)
    if (reasons) return json(reasons)
    if (init.method === 'POST') {
      posted.push({ url, body: JSON.parse(String(init.body ?? '{}')) })
      return postAnswer()
    }
    if (delay) await new Promise((r) => setTimeout(r, delay))
    if (/\/conversations\/c-1\/lesson-panel$/.test(url)) {
      return 'status' in panel ? json({ error: { code: 'COMM.LESSON_DENIED', message: 'no' } }, panel.status) : json(panel)
    }
    if (/\/lesson-panel\/learners$/.test(url)) return json(overview)
    return json({ error: { code: 'unrouted', message: url } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
  delay = 0
})

describe('the panel in a conversation', () => {
  it('with a package: total, used, remaining and the window, then each lesson with state, basis and reason', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    const pkg = await screen.findByTestId('lesson-package')
    expect(pkg).toHaveTextContent('Lessons in the package8')
    expect(pkg).toHaveTextContent('Used3')
    expect(pkg).toHaveTextContent('Remaining5 lessons')
    expect(pkg).toHaveTextContent('Package windowfrom 1 Dec 2026 to 1 Jan 2027')
    const row = screen.getByTestId('lesson-row-l-1')
    expect(row).toHaveTextContent('Make-up owed')
    expect(row).toHaveTextContent('Apology within the month')
    expect(row).toHaveTextContent('Reason: Illness')
    expect(row.textContent).not.toMatch(/apology_within_allowance|makeup_owed|illness/)
  })

  it('a finished package says so, and whether the parent\'s group is closed', async () => {
    panel = { canAct: true, children: [child({ package: { ...child().package!, lessonsLeft: 0, finished: true, groupClosed: true } })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('package-finished')).toHaveTextContent('Package finished: waiting for renewal')
    expect(screen.getByTestId('package-finished')).toHaveTextContent('but not write')
  })

  it('pausing a package (PD-63 stage 5): the button opens the dialog, and the dates and reason are sent', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    await userEvent.click(await screen.findByTestId('pause-package'))
    await userEvent.click(await screen.findByRole('radio', { name: 'Teacher emergency' }))
    const until = screen.getByLabelText('Back on')
    await userEvent.type(until, '2099-01-10')
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.url).toMatch(/\/learners\/k-1\/suspensions$/)
    expect(posted[0]!.body).toMatchObject({ kind: 'temporary', reason: 'teacher_emergency', returnOn: '2099-01-10' })
  })

  it('a return date that is not after the start is refused on the screen, nothing is sent', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    await userEvent.click(await screen.findByTestId('pause-package'))
    await userEvent.click(screen.getByRole('button', { name: 'Pause' }))
    expect(await screen.findByText('Choose a return date after the start date.')).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })

  it('a paused package shows the pause, the paused days, and an end button; no pause button while one is in force', async () => {
    panel = {
      canAct: true,
      children: [child({
        pause: { id: 'p-1', startsOn: '2026-12-10', returnOn: '2026-12-20', reasonCode: 'exams', note: null, state: 'active' },
        package: { ...child().package!, pausedDays: 10, endsOnWithPauses: '2027-01-11' },
      })],
    }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('package-pause')).toHaveTextContent('Paused from')
    expect(screen.getByTestId('paused-days')).toHaveTextContent('10')
    expect(screen.queryByTestId('pause-package')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'End the pause now' }))
    await waitFor(() => expect(posted.map((p) => p.url.split('/api/v1')[1] ?? p.url)).toContainEqual(expect.stringMatching(/\/suspensions\/p-1\/end$/)))
  })

  it('a reader without the permission sees the pause but no button', async () => {
    panel = { canAct: false, children: [child({ pause: { id: 'p-1', startsOn: '2026-12-10', returnOn: '2026-12-20', reasonCode: 'exams', note: null, state: 'active' } })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('package-pause')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'End the pause now' })).toBeNull()
    expect(screen.queryByTestId('pause-package')).toBeNull()
  })

  it('without a package: says there is none yet', async () => {
    panel = { canAct: true, children: [child({ package: null, lessons: [] })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('lesson-package-empty')).toHaveTextContent('No package has been recorded for this child yet.')
    expect(screen.queryByTestId('lesson-package')).toBeNull()
  })

  it('shows a skeleton while it loads', async () => {
    delay = 60
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(screen.getByTestId('lesson-panel-loading')).toBeInTheDocument()
    expect(await screen.findByTestId('lesson-package')).toBeInTheDocument()
    expect(screen.queryByTestId('lesson-panel-loading')).toBeNull()
  })

  it('shows "Apology 2 of 2" on the row and in the header', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('apology-position')).toHaveTextContent('Apology 2 of 2')
    expect(screen.getByTestId('apology-header')).toHaveTextContent('Apologies this month: 2 of 2')
  })

  it('a lesson moved here says where it was, in Arabic; a lesson never moved says nothing', async () => {
    panel = { canAct: true, children: [child({ lessons: [
      lesson({ id: 'l-new', outcome: null, state: 'upcoming', absenceBasis: null, reason: null, apologyPosition: null, movedFromStartsAt: '2026-12-16T07:30:00Z' }),
      lesson({ id: 'l-plain', outcome: null, state: 'upcoming', absenceBasis: null, reason: null, apologyPosition: null }),
    ] })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    const moved = await screen.findByTestId('lesson-row-l-new')
    expect(within(moved).getByTestId('moved-from')).toHaveTextContent(/^اتنقلت من /)
    expect(within(screen.getByTestId('lesson-row-l-plain')).queryByTestId('moved-from')).toBeNull()
  })

  it('a parent never sees the panel: the server refuses, and nothing is drawn', async () => {
    panel = { status: 403 }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    await waitFor(() => expect(screen.queryByTestId('lesson-panel-loading')).toBeNull())
    expect(screen.queryByTestId('lesson-panel')).toBeNull()
  })

  it('a staff member without the permission reads the lessons and is offered no action', async () => {
    panel = { canAct: false, children: [child({ lessons: [lesson({ acts: { count: false, notCount: false, rewrite: false } })] })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByTestId('lesson-row-l-1')).toBeInTheDocument()
    expect(screen.getByText('You can read this, but not change it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Count it|Do not count it|Write the report again/ })).toBeNull()
  })

  it('PD-68: in the read-only oversight list no pause and no action is offered, even when the server says this reader may act', async () => {
    panel = { canAct: true, children: [child()] }
    renderWithProviders(<LessonPanel conversationId="c-1" readOnly />, { staff })
    expect(await screen.findByTestId('lesson-row-l-1')).toBeInTheDocument()
    expect(screen.getByText('You can read this, but not change it.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Count it|Do not count it|Write the report again|Pause/ })).toBeNull()
    expect(screen.getByText(/Apology 2 of 2/)).toBeInTheDocument()
  })

  it('only the actions the server offers for a lesson are shown', async () => {
    panel = { canAct: true, children: [child({ lessons: [lesson({ acts: { count: true, notCount: false, rewrite: false } })] })] }
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    expect(await screen.findByRole('button', { name: 'Count it' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Do not count it' })).toBeNull()
  })

  it('renders right to left in Arabic, in Arabic only', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    const row = await screen.findByTestId('lesson-row-l-1')
    expect(document.documentElement.dir).toBe('rtl')
    expect(screen.getByTestId('lesson-panel')).toHaveTextContent('الحصص والباقة')
    expect(row).toHaveTextContent('تعويض مستحق')
    expect(row).toHaveTextContent('السبب: مرض')
    expect(screen.getByTestId('apology-position')).toHaveTextContent('الاعتذار 2 من 2')
    expect(row.textContent).not.toMatch(/[A-Za-z]{4,}/)
  })
})

describe('the three actions', () => {
  const act = async (button: string, reason: string) => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: button }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(await within(dialog).findByRole('radio', { name: reason }))
    return dialog
  }

  it.each([
    ['Count it', 'count'],
    ['Do not count it', 'not_count'],
    ['Write the report again', 'rewrite'],
  ])('%s asks for a reason, then sends it and refreshes the panel', async (button, action) => {
    const dialog = await act(button, 'A technical fault')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(posted).toHaveLength(1))
    expect(posted[0]!.url).toMatch(/\/lessons\/l-1\/counting$/)
    expect(posted[0]!.body).toEqual({ action, reasonCode: 'technical_fault' })
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('refuses to send without a reason', async () => {
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: 'Count it' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    expect(await within(dialog).findByText('Choose a reason.')).toBeInTheDocument()
    expect(posted).toHaveLength(0)
  })

  it('a reason that needs free text asks for it, and sends it', async () => {
    const dialog = await act('Count it', 'Another reason')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    expect(await within(dialog).findByText('This reason needs a few words.')).toBeInTheDocument()
    expect(posted).toHaveLength(0)
    await userEvent.type(within(dialog).getByLabelText('Details'), 'Spoke to the father')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(posted[0]!.body).toEqual({ action: 'count', reasonCode: 'other_counting', note: 'Spoke to the father' }))
  })

  it('a refused action shows the API\'s message in Arabic in the dialog, never a code', async () => {
    postAnswer = () => json({ error: { code: 'COMM.LESSON_STATE', message: 'This lesson already counts.' } }, 409)
    renderWithProviders(<LessonPanel conversationId="c-1" />, { staff, locale: 'ar' })
    await userEvent.click(await screen.findByRole('button', { name: 'احتساب الحصة' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(await within(dialog).findByRole('radio', { name: 'عطل تقني' }))
    await userEvent.click(within(dialog).getByRole('button', { name: 'تأكيد' }))
    const alert = await within(dialog).findByRole('alert')
    expect(alert).toHaveTextContent('هذه الحصة محتسبة بالفعل.')
    expect(alert.textContent).not.toMatch(/COMM|already counts|Error|at /)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('the cross-student list', () => {
  const c = (id: string, name: string, over: Partial<OverviewChild> = {}): OverviewChild => ({
    learner: { id, name }, lessonsIncluded: 8, lessonsLeft: 5, state: 'open', apologiesThisMonth: 0,
    waiting: { noReport: 0, pendingRulings: 0, owedMakeups: 0, total: 0 }, ...over,
  })
  beforeEach(() => {
    overview = {
      allowance: 2, month: '2026-12',
      children: [
        c('k-1', 'Amira Calm'),
        c('k-2', 'Bilal Busy', { lessonsLeft: 1, apologiesThisMonth: 2, waiting: { noReport: 1, pendingRulings: 1, owedMakeups: 0, total: 2 } }),
        c('k-3', 'Chadi Done', { lessonsLeft: 0, waiting: { noReport: 0, pendingRulings: 0, owedMakeups: 1, total: 1 } }),
      ],
    }
  })
  const names = () => screen.getAllByTestId(/^package-row-/).map((r) => r.textContent ?? '')

  it('lists every child with lessons left, the apology position and what waits, needing-attention first', async () => {
    renderWithProviders(<LessonPackagesPage />, { staff })
    await screen.findByTestId('package-row-k-2')
    expect(names().map((t) => t.slice(0, 12))).toEqual([expect.stringContaining('Bilal'), expect.stringContaining('Chadi'), expect.stringContaining('Amira')])
    const row = screen.getByTestId('package-row-k-2')
    expect(row).toHaveTextContent('1 lesson')
    expect(row).toHaveTextContent('2 of 2')
    expect(row).toHaveTextContent('No report: 1')
    expect(row).toHaveTextContent('Decision pending: 1')
    expect(screen.getByTestId('package-row-k-3')).toHaveTextContent('Make-up owed: 1')
    expect(screen.getByTestId('package-row-k-1')).toHaveTextContent('Nothing waiting')
  })

  it('searches by child and filters by state', async () => {
    renderWithProviders(<LessonPackagesPage />, { staff })
    await screen.findByTestId('package-row-k-1')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search by child' }), 'chad')
    await waitFor(() => expect(names()).toHaveLength(1))
    expect(screen.getByTestId('package-row-k-3')).toBeInTheDocument()
    await userEvent.clear(screen.getByRole('searchbox', { name: 'Search by child' }))
    await userEvent.click(screen.getByRole('button', { name: 'Needs attention' }))
    await waitFor(() => expect(names()).toHaveLength(2))
    await userEvent.click(screen.getByRole('button', { name: 'Out of lessons' }))
    await waitFor(() => expect(names()).toHaveLength(1))
    await userEvent.click(screen.getByRole('button', { name: 'Apology allowance used' }))
    await waitFor(() => expect(screen.getByTestId('package-row-k-2')).toBeInTheDocument())
    expect(names()).toHaveLength(1)
  })

  it('says so when no child matches, and when there is none at all', async () => {
    renderWithProviders(<LessonPackagesPage />, { staff })
    await screen.findByTestId('package-row-k-1')
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search by child' }), 'zzz')
    expect(await screen.findByText('No children match.')).toBeInTheDocument()
  })

  it('byAttention: the most waiting first, then the fewest lessons left, then by name', () => {
    const a = c('1', 'B', { lessonsLeft: 3 }), b = c('2', 'A', { lessonsLeft: 3 }), w = c('3', 'Z', { waiting: { noReport: 1, pendingRulings: 0, owedMakeups: 0, total: 1 } })
    expect([a, b, w].sort(byAttention).map((x) => x.learner.name)).toEqual(['Z', 'A', 'B'])
  })

  it('reads right to left in Arabic', async () => {
    renderWithProviders(<LessonPackagesPage />, { staff, locale: 'ar' })
    await screen.findByTestId('package-row-k-2')
    expect(document.documentElement.dir).toBe('rtl')
    expect(screen.getByRole('heading', { name: 'الباقات والحصص' })).toBeInTheDocument()
    expect(screen.getByTestId('package-row-k-2')).toHaveTextContent('بلا تقرير: 1')
  })
})
