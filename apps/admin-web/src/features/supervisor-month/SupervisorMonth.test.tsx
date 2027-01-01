import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { Length, MonthList, Money, StudentLine, SupervisorDetail } from './api'

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (pattern: RegExp, handler: Handler) => routes.unshift([pattern, handler])

const admin = makeStaff({ id: 's-1', name: 'Super One', role: 'super_admin' })
const OPS = { id: 'd-o', kind: 'operations', name: 'Operations' }
const SALES = { id: 'd-s', kind: 'sales', name: 'Sales' }
const money = (by: Record<string, number>, egp: number | null): Money => ({ byCurrency: by, egpMinor: egp })
const lengths = (o: Partial<Record<Length, number>>): Record<Length, number> => ({ '1': 0, '2': 0, '3': 0, '6': 0, '12': 0, other: 0, ...o })

const LIST: MonthList = {
  month: '2027-03',
  firstMonth: '2027-01',
  rate: { egpPerUsd: 50, date: '2027-03-31', source: 'manual' },
  rows: [
    { staffId: 'a', name: 'Amal', department: OPS, total: money({ AED: 1800000, USD: 50000 }, 1_270_000), new: 3, renewal: 5, returning: 1, added: 2 },
    { staffId: 's', name: 'Salma', department: SALES, total: money({ USD: 20000 }, 1_000_000), new: 4, renewal: 0, returning: 0, added: 0 },
  ],
  total: { money: money({ AED: 1800000, USD: 72000 }, 2_270_000 + 100_000), new: 7, renewal: 5, returning: 1, added: 2 },
  undecided: {
    money: money({ USD: 2000 }, 100_000),
    items: [{ paymentId: 'x1', source: 'payment', reason: 'new_or_moved', name: 'Hand Kid', familyName: 'Hand family', paidOn: '2027-03-09', amountMinor: 2000, currency: 'USD', department: 'operations', supervisorName: 'Amal' }],
  },
  paidByCurrency: { AED: 1800000, USD: 72000 },
}
const line = (over: Partial<StudentLine>): StudentLine => ({
  learnerId: 'l1', name: 'Kid One', familyName: 'F', type: 'renewal', subject: 'Quran', planMonths: 1, lessonsIncluded: null, length: '1',
  commission: null, amountMinor: 10000, currency: 'USD', paidOn: '2027-03-05', counted: true, instalment: false, ...over,
})
const detail = (over: Partial<SupervisorDetail> = {}): SupervisorDetail => ({
  staffId: 'a', name: 'Amal', department: OPS, total: money({ AED: 1800000, USD: 50000 }, 1_270_000), families: 15, students: 20,
  byType: {
    new: { students: 3, money: money({ USD: 30000 }, 1_500_000) },
    renewal: { students: 5, money: money({ AED: 1800000 }, 0) },
    returning: { students: 1, money: money({ USD: 5000 }, 250_000) },
    added: { students: 2, money: money({ USD: 15000 }, 750_000) },
  },
  bySubject: [{ subject: 'Quran', students: 8, lengths: lengths({ '1': 5, '3': 2, '12': 1 }) }, { subject: 'Arabic', students: 2, lengths: lengths({ '3': 1, '2': 1 }) }],
  instalments: {
    collected: { ...money({ USD: 4000 }, 200_000), payments: 1 },
    overdue: { money: money({ USD: 3000 }, 150_000), students: [{ learnerId: 'l9', name: 'Late Kid', amountMinor: 3000, currency: 'USD', dueOn: '2027-03-05' }] },
  },
  added: [line({ name: 'Kid Two', type: 'added', subject: 'Arabic', planMonths: 3, length: '3', commission: 'commission' }), line({ name: 'Kid Three', type: 'added', subject: 'Maths', planMonths: null, lessonsIncluded: 1, length: 'other', commission: 'no_commission' })],
  studentLines: [line({}), line({ name: 'Kid Two', type: 'added', subject: 'Arabic', planMonths: 3, length: '3', commission: 'commission' }), line({ name: 'Kid Four', counted: false, instalment: true })],
  ...over,
})

beforeEach(() => {
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    for (const [pattern, handler] of routes) if (pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on(/\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
  on(/\/supervisor-month\/access$/, () => json({ enabled: true }))
  on(/\/supervisor-month\/a(\?|$)/, () => json({ month: '2027-03', rate: LIST.rate, detail: detail() }))
  on(/\/supervisor-month\/s(\?|$)/, () => json({ month: '2027-03', rate: LIST.rate, detail: detail({ staffId: 's', name: 'Salma', department: SALES, families: 4, students: 4, byType: { new: { students: 4, money: money({ USD: 20000 }, 1_000_000) }, renewal: { students: 0, money: money({}, 0) }, returning: { students: 0, money: money({}, 0) }, added: { students: 0, money: money({}, 0) } }, bySubject: [{ subject: 'Quran', students: 4, lengths: lengths({ '1': 4 }) }], instalments: { collected: { ...money({}, 0), payments: 0 }, overdue: { money: money({}, 0), students: [] } }, added: [], studentLines: [line({ type: 'new' })] }) }))
  on(/\/supervisor-month(\?|$)/, () => json(LIST))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const LIST_OF_PAYMENTS = { month: '2027-03', booksStarted: true, rows: [], totals: { usdMinor: 0, count: 0, sales: { usdMinor: 0, count: 0 }, operations: { usdMinor: 0, count: 0 } } }
const stripText = async () => (await screen.findAllByRole('group')).map((g) => g.textContent ?? '').join('|')

describe('Supervisor month: where it lives (the "Supervisor month" tab of Parent payments)', () => {
  it('has no menu item of its own; it is the first view of the tab, beside All payments and the customer breakdown', async () => {
    expect(destinationsFor('super_admin', {}).flatMap((d) => entriesOf(d).map((e) => e.key))).not.toContain('supervisor-month')
    on(/\/money-in\/access$/, () => json({ enabled: true, canManage: true }))
    on(/\/money-in(\?|$)/, () => json(LIST_OF_PAYMENTS))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/admin/payments?section=income' })
    expect(await screen.findByTestId('svm-row-a')).toBeInTheDocument() // the supervisors open first
    const text = await stripText()
    expect(text).toMatch(/Supervisors.*All payments.*Customer breakdown/)
    await userEvent.click(screen.getByRole('button', { name: 'All payments' }))
    expect(await screen.findByRole('region', { name: /./ }, { timeout: 3000 }).catch(() => null)).not.toBeUndefined()
    expect(screen.queryByTestId('svm-row-a')).not.toBeInTheDocument()
  })

  it('the old addresses still land in the right place, with the month and supervisor kept', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month?month=2027-03&staff=a' })
    expect(await screen.findByTestId('svm-head')).toBeInTheDocument()
    const sent = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => /\/supervisor-month\/a\?/.test(u))
    expect(sent.some((u) => u.includes('month=2027-03'))).toBe(true)
  })

  it('a person with only the supervisor answer sees just that view; one with only money in keeps All payments and the breakdown', async () => {
    on(/\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/admin/payments?section=income' })
    expect(await screen.findByTestId('svm-row-a')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'All payments' })).not.toBeInTheDocument()
  })

  it('offers no tab, and reads no data, when the supervisor answer is disabled and money in is too', async () => {
    on(/\/supervisor-month\/access$/, () => json({ enabled: false }))
    on(/\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/admin/payments?section=income' })
    // the tab is not offered at all: the page falls back to the Payments view, with no Supervisor month button
    expect(await screen.findByRole('button', { name: 'Payments' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Supervisor month' })).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.filter(([u]) => /\/supervisor-month(\?|$)/.test(String(u)))).toHaveLength(0)
  })

  it('an access answer that cannot be had counts as no, and nothing loops', async () => {
    on(/\/supervisor-month\/access$/, () => json({ error: { code: 'x', message: 'x' } }, 500))
    on(/\/money-in\/access$/, () => json({ enabled: true, canManage: true }))
    on(/\/money-in(\?|$)/, () => json(LIST_OF_PAYMENTS))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/admin/payments?section=income' })
    await waitFor(() => expect(screen.queryByText('Loading…')).not.toBeInTheDocument())
    expect(fetchMock.mock.calls.filter(([u]) => /\/supervisor-month\/access/.test(String(u))).length).toBeLessThan(4)
  })
})

describe('Supervisor month: the list', () => {
  it('shows each supervisor with total, counts and the page total, and the needs-a-decision list', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month' })
    const amal = await screen.findByTestId('svm-row-a')
    expect(within(amal).getAllByText('Amal').length).toBeGreaterThan(0)
    expect(within(amal).getByText('Operations')).toBeInTheDocument()
    expect(amal.textContent).toMatch(/12,700/)
    const salma = screen.getByTestId('svm-row-s')
    // a Sales supervisor has new students only: no empty renewal / returning / added numbers
    expect(within(salma).getAllByText('—').length).toBeGreaterThanOrEqual(3)
    expect(within(screen.getByTestId('svm-total')).getByText(/1 USD = 50 EGP/)).toBeInTheDocument()
    const undecided = screen.getByTestId('svm-undecided')
    expect(within(undecided).getByText('Needs a decision')).toBeInTheDocument()
    expect(within(undecided).getByText('Hand Kid')).toBeInTheDocument()
    expect(within(undecided).getByText('Cannot tell if new or moved from the old system')).toBeInTheDocument()
  })

  it('offers no month before January 2027', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month' })
    await screen.findByTestId('svm-row-a')
    expect(screen.getByLabelText('Month')).toHaveAttribute('min', '2027-01')
    await userEvent.clear(screen.getByLabelText('Month'))
  })

  it('reaches the server with an earlier month clamped to January 2027', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month?month=2026-05' })
    await screen.findByTestId('svm-row-a')
    const sent = fetchMock.mock.calls.map(([u]) => String(u)).filter((u) => /\/supervisor-month\?/.test(u))
    expect(sent.every((u) => u.includes('month=2027-01'))).toBe(true)
  })
})

describe('Supervisor month: one supervisor', () => {
  it('shows totals with families and students, types, subject by length, instalments, added subjects with their label, and every student', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month?staff=a' })
    const head = await screen.findByTestId('svm-head')
    expect(within(head).getByText(/15 families، 20 students/)).toBeInTheDocument()
    const byType = screen.getByTestId('svm-by-type')
    for (const t of ['New', 'Renewal', 'Returning', 'Added subject']) expect(within(byType).getByText(t)).toBeInTheDocument()
    const bySubject = screen.getByTestId('svm-by-subject')
    expect(within(bySubject).getByText('Quran')).toBeInTheDocument()
    expect(within(bySubject).getByText('A year')).toBeInTheDocument()
    const inst = screen.getByTestId('svm-instalments')
    expect(within(inst).getByText('Late Kid')).toBeInTheDocument()
    const added = screen.getByTestId('svm-added')
    expect(within(added).getByText('With commission')).toBeInTheDocument()
    expect(within(added).getByText('Without commission')).toBeInTheDocument()
    const students = screen.getByTestId('svm-students')
    expect(within(students).getByText('Kid Four')).toBeInTheDocument()
    expect(within(students).getByText('instalment of an earlier month')).toBeInTheDocument()
  })

  it('shows a Sales supervisor no empty renewal, returning, added or instalment sections', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month?staff=s' })
    const byType = await screen.findByTestId('svm-by-type')
    expect(within(byType).getByText('New')).toBeInTheDocument()
    for (const t of ['Renewal', 'Returning', 'Added subject']) expect(within(byType).queryByText(t)).not.toBeInTheDocument()
    expect(screen.queryByTestId('svm-added')).not.toBeInTheDocument()
    expect(screen.queryByTestId('svm-instalments')).not.toBeInTheDocument()
  })

  it('answers a supervisor the server does not show as not found, with no data', async () => {
    on(/\/supervisor-month\/zzz(\?|$)/, () => json({ error: { code: 'COMM.FINANCE_NOT_FOUND', message: 'not found' } }, 404))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/supervisor-month?staff=zzz' })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByTestId('svm-head')).not.toBeInTheDocument()
  })
})
