import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { DepartmentFigures, MonthResult } from './api'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) => fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[] | undefined) => {
  if (!call) throw new Error('the request was not sent')
  return JSON.parse(String((call[1] as RequestInit).body))
}

const admin = makeStaff({ id: 's-1', name: 'Super One', role: 'super_admin' })

const dept = (over: Partial<DepartmentFigures>): DepartmentFigures => ({
  key: 'sales', nameAr: 'المبيعات', nameEn: 'Sales', moneyInUsd: 0, adsUsd: 0, toolsUsd: 0, otherUsd: 0, salariesUsd: 0, outUsd: 0, resultUsd: 0, ...over,
})
const SALES = dept({ moneyInUsd: 100000, adsUsd: 30000, toolsUsd: 5000, otherUsd: 1000, salariesUsd: 20000, outUsd: 56000, resultUsd: 44000 })
const OPS = dept({ key: 'operations', nameAr: 'العمليات', nameEn: 'Operations', moneyInUsd: 50000, adsUsd: 0, toolsUsd: 2000, otherUsd: 3000, salariesUsd: 70000, outUsd: 75000, resultUsd: -25000 })

function report(over: Partial<MonthResult> = {}): MonthResult {
  return {
    month: '2026-12', state: 'ready', locked: false, lockedAt: null, reportingCurrency: 'USD', booksStart: '2026-11-01', egpPerUsd: 50,
    departments: [SALES, OPS],
    total: { moneyInUsd: 150000, adsUsd: 30000, toolsUsd: 7000, otherUsd: 4000, salariesUsd: 90000, outUsd: 131000, resultUsd: 19000 },
    moneyInSplit: { salesUsd: 100000, operationsUsd: 50000 },
    costPerStudent: { salesOutUsd: 56000, families: 3, students: 4, perStudentUsd: 14000 },
    ...over,
  }
}

let access: { enabled: boolean; canManage: boolean }
beforeEach(() => {
  access = { enabled: true, canManage: true }
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: false, canManage: false }))
  on('GET', /\/month-result\/access$/, () => json(access))
  on('GET', /\/month-result(\?|$)/, () => json(report()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Month result: navigation', () => {
  it('is listed only when the server enabled it', () => {
    for (const role of ['super_admin', 'manager', 'finance'] as const) {
      const keys = (monthResult: boolean) => destinationsFor(role, { monthResult }).flatMap((d) => entriesOf(d).map((e) => e.key))
      expect(keys(false), role).not.toContain('month-result')
      expect(keys(true), role).toContain('month-result')
    }
  })

  it('says so, and loads no figures, when access is disabled', async () => {
    access = { enabled: false, canManage: false }
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    expect(await screen.findByText('Month result is not available to you.')).toBeInTheDocument()
    expect(calls('GET', /\/month-result(\?|$)/)).toHaveLength(0)
  })
})

describe('Month result: empty states', () => {
  it('books not started: a readable message, no figures, no buttons, nothing asked to change', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ state: 'books_not_started', departments: [], total: null, moneyInSplit: null, costPerStudent: null, booksStart: null })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const note = await screen.findByTestId('books-not-started')
    expect(note).toHaveTextContent('The books have not started yet')
    expect(note).toHaveTextContent('Nothing is calculated and nothing is closed')
    expect(screen.queryByRole('button', { name: /Close month|Edit salaries|EGP/ })).not.toBeInTheDocument()
    expect(screen.queryByTestId('card-in')).not.toBeInTheDocument()
  })

  it('before the books started: says so, with no figures or buttons', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ state: 'before_books_start', departments: [], total: null, moneyInSplit: null, costPerStudent: null })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    expect(await screen.findByTestId('before-books-start')).toHaveTextContent('before the books started')
    expect(screen.queryByRole('button', { name: /Close month|Edit salaries/ })).not.toBeInTheDocument()
  })

  it('uses a theme token that reads in light and dark', () => {
    // the notice background is --waiting-tint, never --waiting-bg
    const css = readFileSync('src/features/month-result/month-result.css', 'utf8')
    expect(css).toContain('var(--waiting-tint)')
    expect(css).not.toContain('--waiting-bg')
  })
})

describe('Month result: figures', () => {
  it('shows the cards, the Sales / Operations split, departments and the salaries line', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const inCard = await screen.findByTestId('card-in')
    expect(within(inCard).getByText(/1,?500\.00/)).toBeInTheDocument()
    expect(within(inCard).getByText('Sales (new students)')).toBeInTheDocument()
    expect(within(inCard).getByText(/1,?000\.00/)).toBeInTheDocument()
    expect(within(inCard).getByText('Operations (renewals, upgrades, curricula, camps, siblings)')).toBeInTheDocument()
    expect(within(inCard).getByText(/^500\.00$/)).toBeInTheDocument()
    expect(within(screen.getByTestId('card-out')).getByText(/1,?310\.00/)).toBeInTheDocument()
    const sales = screen.getByTestId('dept-sales')
    expect(within(sales).getByText('Salaries (total typed by hand)')).toBeInTheDocument()
    expect(within(sales).getByText(/200\.00/)).toBeInTheDocument()
    expect(screen.getByTestId('dept-total')).toBeInTheDocument()
    expect(String(calls('GET', /\/month-result\?/)[0]![0])).toMatch(/month=\d{4}-\d{2}/)
  })

  it('a department whose salaries come from the approved Payroll entries says so and offers no hand edit', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ departments: [dept({ ...SALES, salariesFromApproved: true }), OPS] })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const sales = await screen.findByTestId('dept-sales')
    expect(within(sales).getByText('Salaries (approved in Payroll)')).toBeInTheDocument()
    expect(within(sales).queryByRole('button', { name: /Edit salaries/ })).not.toBeInTheDocument()
    expect(within(screen.getByTestId('dept-operations')).getByRole('button', { name: /Edit salaries/ })).toBeInTheDocument()
  })

  it('marks a negative result with a minus sign and the word, not only colour', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const ops = await screen.findByTestId('dept-operations')
    expect(within(ops).getByText(/-250\.00|−250\.00/)).toBeInTheDocument()
    expect(within(ops).getByText('Loss')).toBeInTheDocument()
    expect(within(screen.getByTestId('dept-sales')).queryByText('Loss')).not.toBeInTheDocument()
  })

  it('converts to EGP at the stored rate, and disables EGP without a rate', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await screen.findByTestId('card-in')
    await userEvent.click(screen.getByRole('button', { name: 'EGP' }))
    // 1500.00 USD x 50 = 75,000.00 EGP
    await waitFor(() => expect(within(screen.getByTestId('card-in')).getByText(/75,?000\.00/)).toBeInTheDocument())
  })

  it('has EGP disabled with a note when there is no rate', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ egpPerUsd: null })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await screen.findByTestId('card-in')
    expect(screen.getByRole('button', { name: 'EGP' })).toBeDisabled()
    expect(screen.getByText(/No daily rate is stored yet/)).toBeInTheDocument()
  })
})

describe('Month result: cost of a new student', () => {
  it('shows the cost, the sales money out and the counts', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const card = await screen.findByTestId('cost-card')
    expect(within(card).getByTestId('cost-per-student')).toHaveTextContent(/140\.00/)
    expect(within(card).getByText(/560\.00/)).toBeInTheDocument()
    expect(within(card).getByTestId('new-students')).toHaveTextContent('4')
    expect(within(card).getByText('Families').nextSibling).toHaveTextContent('3')
  })

  it('shows a dash and the reason when there are no new students', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ costPerStudent: { salesOutUsd: 56000, families: 0, students: 0, perStudentUsd: null } })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const card = await screen.findByTestId('cost-card')
    expect(within(card).getByText('—')).toBeInTheDocument()
    expect(within(card).getByText('No new students this month')).toBeInTheDocument()
    expect(within(card).queryByTestId('cost-per-student')).not.toBeInTheDocument()
  })
})

describe('Month result: salaries', () => {
  it('posts the typed amount for the department and month', async () => {
    on('POST', /\/month-result\/salaries$/, () => json({ month: '2026-12', department: 'sales', amountUsdMinor: 123450 }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await userEvent.click(await screen.findByRole('button', { name: 'Edit salaries: Sales' }))
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Salaries total (USD)')
    expect(input).toHaveValue('200.00')
    await userEvent.clear(input)
    await userEvent.type(input, '1234.50')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/month-result\/salaries$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/month-result\/salaries$/)[0])).toEqual({ month: expect.stringMatching(/^\d{4}-\d{2}$/), department: 'sales', amount: '1234.50' })
  })

  it('shows the server refusal in the dialog', async () => {
    on('POST', /\/month-result\/salaries$/, () => json({ error: { code: 'FINANCE_CLOSED', message: 'closed', messageAr: 'الشهر مُغلق' } }, 409))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await userEvent.click(await screen.findByRole('button', { name: 'Edit salaries: Sales' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Save' }))
    expect(await within(screen.getByRole('dialog')).findByRole('alert')).toBeInTheDocument()
  })

  it('has no edit action, no close button, and a locked badge when the month is closed', async () => {
    on('GET', /\/month-result(\?|$)/, () => json(report({ locked: true, lockedAt: '2026-12-31T10:00:00Z' })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    const badge = await screen.findByTestId('locked-badge')
    expect(badge).toHaveTextContent('Month closed')
    expect(badge).toHaveTextContent('2026-12-31')
    expect(screen.queryByRole('button', { name: /Edit salaries/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close month' })).not.toBeInTheDocument()
  })

  it('offers no edit or close to someone who cannot manage', async () => {
    access = { enabled: true, canManage: false }
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await screen.findByTestId('card-in')
    expect(screen.queryByRole('button', { name: /Edit salaries/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Close month' })).not.toBeInTheDocument()
  })
})

describe('Month result: closing', () => {
  it('needs both confirmations; posts only after the second, with both flags', async () => {
    on('POST', /\/month-result\/close$/, () => json({ month: '2026-12', locked: true }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await userEvent.click(await screen.findByRole('button', { name: 'Close month' }))
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('cannot be undone')
    expect(within(dialog).queryByRole('button', { name: 'Yes, close the month for good' })).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Continue' }))
    expect(calls('POST', /\/month-result\/close$/)).toHaveLength(0)
    dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('alert')).toHaveTextContent('final')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, close the month for good' }))
    await waitFor(() => expect(calls('POST', /\/month-result\/close$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/month-result\/close$/)[0])).toEqual({ month: expect.stringMatching(/^\d{4}-\d{2}$/), confirmed: true, confirmedAgain: true })
  })

  it('cancelling after the first step posts nothing', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/month-result' })
    await userEvent.click(await screen.findByRole('button', { name: 'Close month' }))
    await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls('POST', /\/month-result\/close$/)).toHaveLength(0)
  })
})
