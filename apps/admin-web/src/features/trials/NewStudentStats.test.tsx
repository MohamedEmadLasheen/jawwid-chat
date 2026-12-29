import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'
import { NewStudentStats } from './NewStudentStats'
import { presetRange, signed } from './newStudentStatsRange'
import type { NewStudentStatsDto } from './api'

/**
 * The New Students numbers: this month's families and students side by side, one
 * supervisor's, a chosen period against the one before, month by month, and the
 * students nothing dates (apart from every month, with the way to set the day).
 * Synthetic people only. Fixed days: nothing here reads the real clock.
 */

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

let fetchMock: ReturnType<typeof vi.fn>
let statsAnswer: (url: URL) => NewStudentStatsDto
const urls = () => fetchMock.mock.calls.map(([u]) => new URL(String(u), 'http://x'))
const statsCalls = () => urls().filter((u) => u.pathname.endsWith('/trials/new-students/stats'))

const answer = (over: Partial<NewStudentStatsDto> = {}): NewStudentStatsDto => ({
  today: '2026-12-29',
  range: { from: '2026-12-01', to: '2026-12-31' },
  previousRange: { from: '2026-10-31', to: '2026-11-30' },
  current: { families: 3, students: 5 },
  previous: { families: 1, students: 2 },
  thisMonth: { families: 3, students: 5 },
  lastMonth: { families: 4, students: 4 },
  months: [
    { month: '2026-11', families: 4, students: 4 },
    { month: '2026-12', families: 3, students: 5 },
  ],
  families: [
    {
      familyId: 'f-1',
      familyName: 'Family Alpha',
      supervisorNames: ['Sara Supervisor'],
      joinedOn: '2026-12-03',
      students: [{ learnerId: 'l-1', name: 'Child Alpha', joinedOn: '2026-12-03', source: 'first_payment', supervisorId: 'sup-1' }],
    },
  ],
  unknown: {
    families: 1,
    students: 2,
    list: [{ learnerId: 'l-9', name: 'Old Child', familyId: 'f-9', familyName: 'Old Family', supervisorName: 'Sara Supervisor', canSetJoinDate: true }],
    truncated: false,
  },
  supervisors: [{ id: 'sup-1', name: 'Sara Supervisor' }, { id: 'sup-2', name: 'Mona Supervisor' }],
  ...over,
})

beforeEach(() => {
  statsAnswer = () => answer()
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = new URL(String(input), 'http://x')
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && url.pathname.endsWith('/trials/new-students/stats')) return json(statsAnswer(url))
    if (method === 'POST' && url.pathname.endsWith('/learners/l-9/enrollment')) return json({ learnerId: 'l-9', joinedOn: '2026-03-02' })
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url.pathname}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('range helpers', () => {
  it('works quick ranges out on the academy day it is given, across a year end', () => {
    expect(presetRange('thisMonth', '2026-12-29')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetRange('lastMonth', '2027-01-05')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(presetRange('last3Months', '2027-01-05')).toEqual({ from: '2026-11-01', to: '2027-01-31' })
    expect(presetRange('thisYear', '2026-12-29')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(signed(3)).toBe('+3')
    expect(signed(-2)).toBe('\u22122')
    expect(signed(0)).toBe('0')
  })
})

describe('New Students numbers', () => {
  it('shows this month\u2019s families and students side by side, each against last month', async () => {
    renderWithProviders(<NewStudentStats />)
    const tiles = await screen.findByRole('heading', { name: 'This month' })
    const block = tiles.parentElement as HTMLElement
    expect(within(block).getByText('Families').nextElementSibling).toHaveTextContent('3')
    expect(within(block).getByText('Students').nextElementSibling).toHaveTextContent('5')
    expect(block).toHaveTextContent('last month: 4 (\u22121)')
    expect(block).toHaveTextContent('last month: 4 (+1)')
  })

  it('compares the chosen period with the one before and shows the difference', async () => {
    renderWithProviders(<NewStudentStats />)
    const table = (await screen.findByRole('heading', { name: 'Compared with the period before' })).parentElement as HTMLElement
    const diff = within(table).getByRole('row', { name: /Difference/ })
    expect(within(diff).getAllByRole('cell').map((c) => c.textContent)).toEqual(['+2', '+3'])
  })

  it('asks for the academy\u2019s current month first, then for the quick range on the academy day', async () => {
    const user = userEvent.setup()
    renderWithProviders(<NewStudentStats />)
    await screen.findByRole('heading', { name: 'This month' })
    expect(statsCalls()[0]!.search).not.toContain('from=')
    await user.click(screen.getByRole('button', { name: 'Last month' }))
    await waitFor(() => expect(statsCalls().some((u) => u.searchParams.get('from') === '2026-11-01' && u.searchParams.get('to') === '2026-11-30')).toBe(true))
  })

  it('filters by a supervisor chosen by typing her name', async () => {
    const user = userEvent.setup()
    renderWithProviders(<NewStudentStats />)
    await screen.findByRole('heading', { name: 'This month' })
    await user.type(screen.getByRole('combobox', { name: 'Supervisor' }), 'Mona')
    await chooseOption(user, screen.getByRole('combobox', { name: 'Supervisor' }), 'sup-2')
    await waitFor(() => expect(statsCalls().some((u) => u.searchParams.get('supervisorId') === 'sup-2')).toBe(true))
  })

  it('warns instead of asking when the first day is after the last', async () => {
    const user = userEvent.setup()
    renderWithProviders(<NewStudentStats />)
    await screen.findByRole('heading', { name: 'This month' })
    await user.click(screen.getByRole('button', { name: 'Choose dates' }))
    const to = screen.getByLabelText('To')
    await user.clear(to)
    await user.type(to, '2026-12-10')
    const from = screen.getByLabelText('From')
    await user.clear(from)
    await user.type(from, '2026-12-20')
    expect(await screen.findByRole('alert')).toHaveTextContent('The first day is after the last day.')
    expect(statsCalls().every((u) => u.searchParams.get('from') !== '2026-12-20')).toBe(true)
  })

  it('lists every month in a table with its difference from the month before', async () => {
    renderWithProviders(<NewStudentStats />)
    const block = (await screen.findByRole('heading', { name: 'Month by month' })).parentElement as HTMLElement
    const dec = within(block).getByRole('row', { name: /December 2026/ })
    expect(within(dec).getAllByRole('cell').map((c) => c.textContent)).toEqual(['3', '\u22121', '5', '+1'])
    const nov = within(block).getByRole('row', { name: /November 2026/ })
    expect(within(nov).getAllByRole('cell').map((c) => c.textContent)).toEqual(['4', '\u2014', '4', '\u2014'])
    expect(within(block).getByRole('img', { name: 'New families and students in each month' })).toBeInTheDocument()
  })

  it('shows the students with no join date apart, and lets staff who may set the real day', async () => {
    const user = userEvent.setup()
    renderWithProviders(<NewStudentStats />)
    const summary = await screen.findByText(/Join date unknown: 1 Families \u00b7 2 Students/)
    await user.click(summary)
    await user.click(screen.getByRole('button', { name: 'Set join date' }))
    const dialog = await screen.findByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await user.type(within(dialog).getByLabelText('The day the student joined'), '2026-03-02')
    await user.click(save)
    await waitFor(() => {
      const post = fetchMock.mock.calls.find(([u, i]) => String(u).endsWith('/learners/l-9/enrollment') && (i as RequestInit)?.method === 'POST')
      expect(JSON.parse(String((post![1] as RequestInit).body))).toEqual({ joinedOn: '2026-03-02' })
    })
  })

  it('offers no date button to someone who may not set it, and hides the block when every student has a day', async () => {
    statsAnswer = () => answer({ unknown: { families: 1, students: 1, truncated: false, list: [{ learnerId: 'l-9', name: 'Old Child', familyId: 'f-9', familyName: 'Old Family', supervisorName: null, canSetJoinDate: false }] } })
    const user = userEvent.setup()
    const first = renderWithProviders(<NewStudentStats />)
    await user.click(await screen.findByText(/Join date unknown/))
    expect(screen.queryByRole('button', { name: 'Set join date' })).toBeNull()
    first.unmount()
    statsAnswer = () => answer({ unknown: { families: 0, students: 0, truncated: false, list: [] } })
    renderWithProviders(<NewStudentStats />)
    await screen.findByRole('heading', { name: 'This month' })
    expect(screen.queryByText(/Join date unknown/)).toBeNull()
  })

  it('reads in Arabic, with the rule in plain words', async () => {
    renderWithProviders(<NewStudentStats />, { locale: 'ar' })
    expect(await screen.findByRole('heading', { name: 'هذا الشهر' })).toBeInTheDocument()
    expect(screen.getByText(/تاريخ الانضمام غير معروف: 1/)).toBeInTheDocument()
    expect(screen.getByText('كيف نحسب؟')).toBeInTheDocument()
    expect(screen.getByRole('combobox', { name: 'المشرفة' })).toBeInTheDocument()
  })
})
