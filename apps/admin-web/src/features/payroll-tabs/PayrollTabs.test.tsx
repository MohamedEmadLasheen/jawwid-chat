import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { OtherList, PayrollTabsAccess, SalaryList, SalaryRow, Tab } from './api'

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

const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })
const salesManager = makeStaff({ id: 's-2', name: 'Sales Manager', role: 'manager' })

const row = (over: Partial<SalaryRow> = {}): SalaryRow => ({
  id: 'e-1', tab: 'sales', payee: { staffId: 'p-1', name: 'Sales Person' }, currency: 'EGP', amountMinor: 1000000, rateUnitsPerUsd: 50, usdMinor: 20000,
  note: null, status: 'entered', enteredByName: 'Sales Manager', approvedAt: null, canEdit: true, canApprove: false, canUnapprove: false, unapprovals: [], ...over,
})
const list = (over: Partial<SalaryList> = {}): SalaryList => ({
  month: '2026-12', tab: 'sales', locked: false, canRecord: true, canApprove: false, rows: [row()], totals: { approvedUsdMinor: 0, pendingUsdMinor: 20000 },
  people: [{ id: 'p-1', name: 'Sales Person', isManager: false }], allowsTypedName: false, ...over,
})
const accessOf = (...tabs: Tab[]): PayrollTabsAccess => ({ enabled: true, tabs: tabs.map((tab) => ({ tab, canRecord: true, canApprove: false })) })

let access: PayrollTabsAccess
let salaries: SalaryList
let other: OtherList
beforeEach(() => {
  access = accessOf('sales')
  salaries = list()
  other = { month: '2026-12', tab: 'other', locked: false, canRecord: true, rows: [], totalUsdMinor: 0 }
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-tabs\/access$/, () => json(access))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
  on('GET', /\/payroll-tabs\/[a-z]+\/salaries\?/, () => json(salaries))
  on('GET', /\/payroll-tabs\/other\/expenses\?/, () => json(other))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

/** The Payroll tab strip, once it shows exactly `expected` (the tabs follow the server's answer, so it settles after the first paint). */
const expectTabs = (expected: Array<[string, string]>) =>
  waitFor(() => {
    const nav = screen.getByRole('navigation', { name: 'Payroll sections' })
    expect(within(nav).getAllByRole('link').map((l) => [l.textContent, l.getAttribute('href')])).toEqual(expected)
  })

describe('Payroll tabs: which role sees which tab', () => {
  it('the owner sees the five department tabs, then Teacher pay and Settings', async () => {
    access = accessOf('sales', 'operations', 'supervision', 'marketing', 'other')
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll/sales' })
    await expectTabs([
      ['Sales', '/payroll/sales'], ['Operations', '/payroll/operations'], ['Teachers supervision', '/payroll/supervision'],
      ['Marketing salaries', '/payroll/marketing'], ['Other expenses', '/payroll/other'], ['Teacher pay', '/payroll'], ['Settings', '/payroll/settings'],
    ])
  })

  it('a Sales manager sees the Sales tab only: no Teacher pay, no Marketing, no other department', async () => {
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    await expectTabs([['Sales', '/payroll/sales']])
  })

  it('an Operations manager sees Operations and Other expenses', async () => {
    access = accessOf('operations', 'other')
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/operations' })
    await expectTabs([['Operations', '/payroll/operations'], ['Other expenses', '/payroll/other']])
  })

  it('a Teachers manager sees Teachers supervision, and Teacher pay as today', async () => {
    access = accessOf('supervision')
    on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/supervision' })
    await expectTabs([['Teachers supervision', '/payroll/supervision'], ['Teacher pay', '/payroll'], ['Settings', '/payroll/settings']])
  })

  it('a tab the server does not list says so and loads no salaries', async () => {
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/marketing' })
    expect(await screen.findByText('This section is not available to you.')).toBeInTheDocument()
    expect(calls('GET', /\/payroll-tabs\/marketing\/salaries/)).toHaveLength(0)
  })

  it('with the feature off it is exactly the old Payroll: Teacher pay and Settings', async () => {
    access = { enabled: false, tabs: [] }
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll' })
    await expectTabs([['Teacher pay', '/payroll'], ['Settings', '/payroll/settings']])
  })

  it('Payroll is offered to a department manager only when the server confirms the tabs', () => {
    const keys = (payrollTabs: boolean) => destinationsFor('manager', { payrollTabs }).flatMap((d) => entriesOf(d).map((e) => e.key))
    expect(keys(false)).not.toContain('payroll')
    expect(keys(true)).toContain('payroll')
  })

  it('/payroll sends a manager who has no teacher-pay right to their first tab', async () => {
    access = accessOf('operations', 'other')
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll' })
    expect(await screen.findByRole('heading', { name: 'Operations' })).toBeInTheDocument()
  })
})

describe('Payroll tabs: a department tab', () => {
  it('lists the salaries with a status that is a word, and totals approved and waiting', async () => {
    salaries = list({ rows: [row(), row({ id: 'e-2', payee: { staffId: 'p-2', name: 'Approved Person' }, status: 'approved', canEdit: false })], totals: { approvedUsdMinor: 20000, pendingUsdMinor: 20000 } })
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    const pending = await screen.findByTestId('salary-e-1')
    expect(within(pending).getByText('Waiting for approval')).toBeInTheDocument()
    expect(within(pending).getByRole('button', { name: 'Edit the salary of Sales Person' })).toBeInTheDocument()
    const done = screen.getByTestId('salary-e-2')
    expect(within(done).getByText('Approved')).toBeInTheDocument()
    expect(within(done).queryByRole('button')).not.toBeInTheDocument()
    expect(screen.getByText('An approved salary is read-only.')).toBeInTheDocument()
    expect(within(screen.getByTestId('total-approved')).getByText(/200\.00/)).toBeInTheDocument()
  })

  it('a manager adds a salary in EGP by default and cannot approve it', async () => {
    on('POST', /\/payroll-tabs\/sales\/salaries$/, () => json(row({ id: 'e-9' })))
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    await userEvent.click(await screen.findByRole('button', { name: 'Add a salary' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByLabelText('Person'))
    await userEvent.click(await screen.findByRole('option', { name: /Sales Person/ }))
    await userEvent.type(within(dialog).getByLabelText('Amount'), '12000')
    expect(within(dialog).queryByLabelText('Approve it now')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/payroll-tabs\/sales\/salaries$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payroll-tabs\/sales\/salaries$/)[0])).toMatchObject({ staffId: 'p-1', amount: '12000', currency: 'EGP' })
    expect(bodyOf(calls('POST', /\/payroll-tabs\/sales\/salaries$/)[0]).approve).toBeUndefined()
  })

  it('the owner approves an entered salary after a confirmation; an approved one then has no actions', async () => {
    access = { enabled: true, tabs: [{ tab: 'sales', canRecord: true, canApprove: true }] }
    salaries = list({ canApprove: true, rows: [row({ canApprove: true, canEdit: true })] })
    on('POST', /\/payroll-tabs\/salaries\/e-1\/approve$/, () => json(row({ status: 'approved', canEdit: false, canApprove: false })))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll/sales' })
    await userEvent.click(await screen.findByRole('button', { name: 'Approve the salary of Sales Person' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/read-only and counts in the month result/)).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Yes, approve it' }))
    await waitFor(() => expect(calls('POST', /\/payroll-tabs\/salaries\/e-1\/approve$/)).toHaveLength(1))
  })

  it('marketing: the owner may type a name instead of picking someone', async () => {
    access = { enabled: true, tabs: [{ tab: 'marketing', canRecord: true, canApprove: true }] }
    salaries = list({ tab: 'marketing', canApprove: true, allowsTypedName: true, rows: [] })
    on('POST', /\/payroll-tabs\/marketing\/salaries$/, () => json(row({ tab: 'marketing' })))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll/marketing' })
    await userEvent.click(await screen.findByRole('button', { name: 'Add a salary' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Or type a name' }))
    await userEvent.type(within(dialog).getByLabelText('Typed name'), 'Designer One')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '5000')
    await userEvent.click(within(dialog).getByLabelText('Approve it now'))
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/payroll-tabs\/marketing\/salaries$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payroll-tabs\/marketing\/salaries$/)[0])).toMatchObject({ payeeName: 'Designer One', amount: '5000', currency: 'EGP', approve: true })
  })

  it('a closed month offers nothing to add, and says so', async () => {
    salaries = list({ locked: true, rows: [row({ canEdit: false })] })
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    expect(await screen.findByTestId('locked-badge')).toHaveTextContent('The month is closed')
    expect(screen.queryByRole('button', { name: 'Add a salary' })).not.toBeInTheDocument()
  })

  it('refuses a bad amount before sending it', async () => {
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    await userEvent.click(await screen.findByRole('button', { name: 'Add a salary' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '12.345')
    expect(within(dialog).getByText('Type an amount above zero with at most two decimals.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })
})

describe('Payroll tabs: un-approve', () => {
  const approved = (over: Partial<SalaryRow> = {}) => row({ status: 'approved', canEdit: false, canUnapprove: true, ...over })

  it('the owner un-approves an approved row with a reason; the Save is disabled without one', async () => {
    access = { enabled: true, tabs: [{ tab: 'sales', canRecord: true, canApprove: true }] }
    salaries = list({ canApprove: true, rows: [approved()] })
    on('POST', /\/payroll-tabs\/salaries\/e-1\/unapprove$/, () => json(row()))
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/payroll/sales' })
    await userEvent.click(await screen.findByRole('button', { name: 'Un-approve the salary of Sales Person' }))
    const dialog = await screen.findByRole('dialog')
    const go = within(dialog).getByRole('button', { name: 'Yes, un-approve it' })
    expect(go).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason for un-approving'), 'wrong amount')
    await userEvent.click(go)
    await waitFor(() => expect(calls('POST', /\/payroll-tabs\/salaries\/e-1\/unapprove$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payroll-tabs\/salaries\/e-1\/unapprove$/)[0])).toEqual({ reason: 'wrong amount' })
  })

  it('a manager never gets the button, even on an approved row', async () => {
    salaries = list({ rows: [approved({ canUnapprove: false })] })
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    await screen.findByTestId('salary-e-1')
    expect(screen.queryByRole('button', { name: /Un-approve/ })).not.toBeInTheDocument()
  })

  it('shows who un-approved, why and when', async () => {
    salaries = list({ rows: [row({ unapprovals: [{ byName: 'Jawwid Management', at: '2026-12-10T09:00:00Z', reason: 'typo in the amount' }] })] })
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/sales' })
    const hist = await within(await screen.findByTestId('salary-e-1')).findByRole('list', { name: 'Un-approval history' })
    expect(hist).toHaveTextContent('Jawwid Management: typo in the amount')
    expect(hist).toHaveTextContent('2026-12-10')
  })
})

describe('Payroll tabs: other expenses', () => {
  it('the Operations manager records an expense into the expenses ledger', async () => {
    access = accessOf('operations', 'other')
    other = { ...other, rows: [{ id: 'x-1', kind: 'expense', date: '2026-12-03', account: { key: 'maintenance', nameAr: 'صيانة', nameEn: 'Maintenance' }, currency: 'EGP', amountMinor: 500000, usdMinor: 10000, note: 'AC', reversed: false, ledger: 'not_in_books' }], totalUsdMinor: 10000 }
    on('POST', /\/payroll-tabs\/other\/expenses$/, () => json(other.rows[0]))
    renderWithProviders(<AppRoutes />, { staff: salesManager, route: '/payroll/other' })
    const card = await screen.findByTestId('expense-x-1')
    expect(within(card).getByText('Maintenance')).toBeInTheDocument()
    expect(within(card).getByText('Not in the books yet')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Add an expense' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Amount'), '2500')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/payroll-tabs\/other\/expenses$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/payroll-tabs\/other\/expenses$/)[0])).toMatchObject({ account: 'office_rent', currency: 'EGP', amount: '2500' })
  })
})

describe('Payroll tabs: phone layout', () => {
  it('uses cards on a phone: no table, a 44px touch target, no fixed widths', () => {
    const css = readFileSync('src/features/payroll-tabs/payroll-tabs.css', 'utf8')
    expect(css).toContain('min-block-size: 44px')
    expect(css).toMatch(/\.pt-list \{[^}]*grid/)
    expect(readFileSync('src/features/payroll-tabs/PayrollTabsPages.tsx', 'utf8')).not.toContain('<table')
  })
})
