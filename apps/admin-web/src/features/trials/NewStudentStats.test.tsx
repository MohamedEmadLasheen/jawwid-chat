import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { NewStudentStats } from './NewStudentStats'
import type { NewStudentStatsDto } from './api'

/** New-student statistics block. Synthetic people only; the clock is fixed to 29 Dec 2026 (Cairo). */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
/** trial&paid, transferred, entered by hand, trial not paid yet -- students, then families (default: one family each). */
const by = (t: number, m: number, e: number, tf = t, mf = m, ef = e, u = 0) => ({
  trial: { families: tf, students: t },
  transferred: { families: mf, students: m },
  entered: { families: ef, students: e },
  trial_unpaid: { families: u, students: u },
})
const months = Array.from({ length: 12 }, (_, i) => ({
  month: `2026-${String(i + 1).padStart(2, '0')}`,
  families: i === 11 ? 1 : i === 10 ? 1 : 0,
  students: i === 11 ? 2 : i === 10 ? 1 : 0,
  by: i === 11 ? by(2, 48, 1, 1, 46, 1, 3) : i === 10 ? by(1, 3, 0) : by(0, 0, 0),
  diff: { families: i === 11 ? 0 : i === 10 ? 1 : 0, students: i === 11 ? 1 : i === 10 ? 1 : 0 },
}))
const BASE: NewStudentStatsDto = {
  zone: 'Africa/Cairo',
  today: '2026-12-29',
  scope: { supervisorId: null, source: null },
  thisMonth: { month: '2026-12', families: 1, students: 2, by: by(2, 48, 1, 1, 46, 1, 3) },
  period: {
    from: '2026-12-01',
    to: '2026-12-29',
    current: { families: 1, students: 2, by: by(2, 48, 1, 1, 46, 1, 3) },
    previous: { from: '2026-11-01', to: '2026-11-29', families: 1, students: 1, by: by(1, 3, 0) },
    diff: { families: 0, students: 1 },
  },
  months,
  people: [],
  noJoinDate: { families: 0, students: 0 },
  supervisors: [
    { id: 'sup-1', name: 'Supervisor One', students: 30 },
    { id: 'sup-2', name: 'Supervisor Two', students: 21 },
  ],
}

let calls: string[]
let answer: (url: URL) => NewStudentStatsDto

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-29T10:00:00Z'))
  calls = []
  answer = () => BASE
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL) => {
      const url = new URL(String(input), 'http://x')
      if (url.pathname.endsWith('/trials/new-students/stats')) {
        calls.push(url.search)
        return json(answer(url))
      }
      return json({ error: { code: 'unrouted', message: 'no mock' } }, 404)
    }),
  )
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const staff = makeStaff({ role: 'admin' })
const render = (locale: 'en' | 'ar' = 'en') => renderWithProviders(<NewStudentStats />, { staff, locale })

describe('New-student statistics', () => {
  it('shows this month\'s families and students side by side, and asks for this month so far by default', async () => {
    render()
    // The main number is the trial-and-paid students; the transferred have their own number beside it.
    expect(await screen.findByTestId('nss-month-families')).toHaveTextContent('1')
    expect(screen.getByTestId('nss-month-students')).toHaveTextContent('2')
    expect(screen.getByTestId('nss-month-transferred-families')).toHaveTextContent('46')
    expect(screen.getByTestId('nss-month-transferred-students')).toHaveTextContent('48')
    // Not paid yet and entered-by-hand students are shown apart, not added to either.
    expect(screen.getByTestId('nss-apart')).toHaveTextContent(/3 trial lesson, not paid yet.*1 entered by hand/)
    expect(calls[0]).toContain('from=2026-12-01')
    expect(calls[0]).toContain('to=2026-12-29')
    expect(calls[0]).toContain('compareFrom=2026-11-01')
    expect(calls[0]).toContain('compareTo=2026-11-29')
    expect(calls[0]).not.toContain('supervisorId')
  })

  it('compares the period with the previous one: both numbers and the difference', async () => {
    render()
    const table = await screen.findByTestId('nss-compare')
    const rows = within(table).getAllByRole('row')
    expect(rows[1]).toHaveTextContent(/This period.*1.*2/)
    expect(rows[2]).toHaveTextContent(/Previous period.*1.*1/)
    expect(rows[3]).toHaveTextContent(/Difference.*0.*\+1/)
  })

  it('a quick choice asks for its own period and previous month', async () => {
    render()
    await screen.findByTestId('nss-compare')
    await userEvent.click(screen.getByRole('button', { name: 'Last month' }))
    await waitFor(() => expect(calls.at(-1)).toContain('from=2026-11-01'))
    expect(calls.at(-1)).toContain('to=2026-11-30')
    expect(calls.at(-1)).toContain('compareFrom=2026-10-01')
    expect(calls.at(-1)).toContain('compareTo=2026-10-31')
    expect(screen.getByRole('button', { name: 'Last month' })).toHaveAttribute('aria-pressed', 'true')
  })

  it('a supervisor picked by name narrows the numbers and lists her students', async () => {
    answer = (url) =>
      url.searchParams.get('supervisorId') === 'sup-1'
        ? {
            ...BASE,
            scope: { supervisorId: 'sup-1', source: null },
            thisMonth: { month: '2026-12', families: 1, students: 2, by: by(2, 0, 0, 1, 0, 0) },
            people: [
              { learnerId: 'l1', name: 'Child Alpha', familyId: 'f1', familyName: 'Family Alpha', joinedOn: '2026-12-03', source: 'transferred' as const },
              { learnerId: 'l2', name: 'Child Beta', familyId: 'f1', familyName: 'Family Alpha', joinedOn: '2026-12-03', source: 'transferred' as const },
            ],
          }
        : BASE
    render()
    await screen.findByTestId('nss-compare')
    expect(screen.queryByTestId('nss-people')).toBeNull()
    const box = screen.getByRole('combobox', { name: 'Supervisor' })
    await userEvent.click(box)
    await userEvent.type(box, 'One')
    await userEvent.click(await screen.findByRole('option', { name: /Supervisor One/ }))
    await waitFor(() => expect(calls.at(-1)).toContain('supervisorId=sup-1'))
    const people = await screen.findByTestId('nss-people')
    expect(within(people).getByText('Child Alpha')).toBeInTheDocument()
    expect(within(people).getByText('Child Beta')).toBeInTheDocument()
    expect(screen.getByTestId('nss-month-students')).toHaveTextContent('2')
  })

  it('month by month: a row for each month, newest first, with the difference from the month before; and a chart', async () => {
    render()
    const table = await screen.findByTestId('nss-months')
    const rows = within(table).getAllByRole('row')
    expect(rows).toHaveLength(13)
    // main families/students, their change, transferred (families / students), and the ones not counted (3 unpaid + 1 by hand)
    expect(rows[1]).toHaveTextContent(/December 2026.*1.*2.*0.*\+1.*46 \/ 48.*4/)
    expect(rows[2]).toHaveTextContent(/November 2026.*1.*1.*\+1.*\+1/)
    expect(screen.getByTestId('nss-chart')).toHaveAttribute('role', 'img')
    expect(document.querySelectorAll('.nss-col')).toHaveLength(12)
  })

  it('says apart how many students have no join date, only when there are some', async () => {
    render()
    await screen.findByTestId('nss-compare')
    expect(screen.queryByTestId('nss-no-date')).toBeNull()
    answer = () => ({ ...BASE, noJoinDate: { families: 7, students: 9 } })
    await userEvent.click(screen.getByRole('button', { name: 'Last month' }))
    const note = await screen.findByTestId('nss-no-date')
    expect(note).toHaveTextContent(/9.*7 families.*not counted in any month/)
  })

  it('reads in Arabic, right to left, with the same numbers', async () => {
    render('ar')
    expect((await screen.findAllByText('الأسر')).length).toBeGreaterThan(0)
    expect(screen.getByTestId('nss-month-transferred-students')).toHaveTextContent('48')
    expect(screen.getByRole('button', { name: 'الشهر الماضي' })).toBeInTheDocument()
    expect(document.documentElement.dir).toBe('rtl')
  })

  it('when the numbers cannot load, one quiet line with a retry; the page is not blocked', async () => {
    vi.mocked(fetch).mockImplementation(async () => json({ error: { code: 'x', message: 'down' } }, 500))
    render()
    expect(await screen.findByText('The statistics could not be loaded.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument()
  })
  it('splits by kind: trial and paid (the main number), transferred, trial not paid yet, entered by hand', async () => {
    render()
    const t = await screen.findByTestId('nss-by-source')
    const rows = within(t).getAllByRole('row')
    expect(rows[1]).toHaveTextContent(/From a trial lesson, paid.*1.*0.*2.*\+1/)
    expect(rows[2]).toHaveTextContent(/Transferred.*46.*48/)
    expect(rows[3]).toHaveTextContent(/From a trial lesson, not paid yet.*3.*3/)
    expect(rows[4]).toHaveTextContent(/Entered by hand, source not recorded.*1.*1/)
  })

  it('never asks for a source: the server answers the main number by default', async () => {
    render()
    await screen.findByTestId('nss-by-source')
    expect(calls.every((c) => !c.includes('source='))).toBe(true)
  })
});
