import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { Breakdown, MoneyInList, MoneyInRow } from './api'
import { parseBands } from './BreakdownTab'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)
const bodyOf = (call: unknown[] | undefined) => {
  if (!call) throw new Error('the request was not sent')
  return JSON.parse(String((call[1] as RequestInit).body))
}

const admin = makeStaff({ id: 's-1', name: 'Super One', role: 'super_admin' })
const finance = makeStaff({ id: 's-9', name: 'Finance One', role: 'finance' })

function row(over: Partial<MoneyInRow> = {}): MoneyInRow {
  return {
    source: 'payment',
    id: 'p-1',
    familyId: 'f-1',
    familyName: 'Family Alpha',
    method: 'bank_transfer',
    amountMinor: 100000,
    currency: 'AED',
    usdMinor: 27226,
    rateUnitsPerUsd: 3.673,
    paidOn: '2026-12-03',
    department: 'sales',
    tagReason: null,
    refundedMinor: 0,
    voided: false,
    posted: true,
    feeMinor: null,
    feeCurrency: null,
    ...over,
  }
}
function list(over: Partial<MoneyInList> = {}): MoneyInList {
  return {
    month: '2026-12',
    booksStarted: true,
    rows: [
      row(),
      row({ id: 'ch_1', source: 'stripe', familyName: 'Family Beta', method: 'card', amountMinor: 50000, usdMinor: 13613, department: 'operations', posted: false, refundedMinor: 10000 }),
      row({ id: 'p-3', familyName: 'Family Gamma', method: 'cash', voided: true, department: 'operations' }),
    ],
    totals: { usdMinor: 68465, count: 3, sales: { usdMinor: 27226, count: 1 }, operations: { usdMinor: 41239, count: 2 } },
    ...over,
  }
}
const breakdown: Breakdown = {
  month: '2026-12',
  totalFamilies: 10,
  totalUsdMinor: 500000,
  bandsAed: [200, 300, 500, 1000],
  amount: [
    { key: 'lt200', families: 1, usdMinor: 10000, percent: 2 },
    { key: '200-299', families: 2, usdMinor: 20000, percent: 4 },
    { key: '300-499', families: 3, usdMinor: 100000, percent: 20 },
    { key: '500-999', families: 3, usdMinor: 170000, percent: 34 },
    { key: 'gte1000', families: 1, usdMinor: 200000, percent: 40 },
  ],
  packageLength: [
    { key: '1', families: 6, usdMinor: 200000, percent: 40 },
    { key: '3', families: 3, usdMinor: 200000, percent: 40 },
    { key: '6', families: 1, usdMinor: 100000, percent: 20 },
    { key: 'other', families: 0, usdMinor: 0, percent: 0 },
  ],
  children: [
    { key: '1', families: 4, usdMinor: 100000, percent: 20 },
    { key: '2', families: 4, usdMinor: 250000, percent: 50 },
    { key: '3', families: 1, usdMinor: 100000, percent: 20 },
    { key: '4+', families: 1, usdMinor: 50000, percent: 10 },
    { key: 'unknown', families: 0, usdMinor: 0, percent: 0 },
  ],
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
  on('GET', /\/money-in\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/money-in\/unmatched$/, () => json({ rows: [] }))
  on('GET', /\/money-in(\?|$)/, () => json(list()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Money in: navigation', () => {
  it('is a tab of the one Payments item, never an item of its own; someone with only Money in still gets that item when the server enabled it', () => {
    for (const role of ['manager', 'finance'] as const) {
      const keys = (moneyIn: boolean) => destinationsFor(role, { moneyIn }).flatMap((d) => entriesOf(d).map((e) => e.key))
      expect(keys(false), role).not.toContain('money-in')
      expect(keys(true), role).not.toContain('money-in')
      expect(keys(false), role).not.toContain('payments')
      expect(keys(true), role).toContain('payments')
    }
    expect(destinationsFor('super_admin', { moneyIn: true }).flatMap((d) => entriesOf(d).map((e) => e.key))).not.toContain('money-in')
  })

  it('says so, and shows no data, when the access answer is disabled', async () => {
    on('GET', /\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: finance, route: '/money-in' })
    expect(await screen.findByText('Supervisor month is not available to you.')).toBeInTheDocument()
    expect(calls('GET', /\/money-in(\?|$)/)).toHaveLength(0)
  })
})

describe('Money in: the list', () => {
  it('renders rows, markers and totals, and sends the filters to the API', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in' })
    expect(await screen.findByText('Family Alpha')).toBeInTheDocument()
    const table = screen.getByRole('table')
    const rows = within(table).getAllByRole('row')
    const beta = rows.find((r) => within(r).queryByText('Family Beta'))!
    expect(within(beta).getByText('Stripe')).toBeInTheDocument()
    expect(within(beta).getByText('Operations')).toBeInTheDocument()
    expect(within(beta).getByText(/Refunded 100\.00/)).toBeInTheDocument()
    expect(within(beta).getByText('Not posted')).toBeInTheDocument()
    const gamma = rows.find((r) => within(r).queryByText('Family Gamma'))!
    expect(within(gamma).getByText('Cash')).toBeInTheDocument()
    expect(within(gamma).getByText('Void')).toBeInTheDocument()
    expect(within(screen.getByTestId('total-all')).getByText(/684\.65/)).toBeInTheDocument()
    expect(within(screen.getByTestId('total-sales')).getByText(/272\.26/)).toBeInTheDocument()
    expect(within(screen.getByTestId('total-operations')).getByText(/412\.39/)).toBeInTheDocument()
    expect(screen.queryByTestId('books-not-started')).not.toBeInTheDocument()

    await userEvent.selectOptions(screen.getByLabelText('Department'), 'sales')
    await userEvent.selectOptions(screen.getByLabelText('Method'), 'bank_transfer')
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'AED')
    await waitFor(() => {
      const last = String(calls('GET', /\/money-in\?/).at(-1)![0])
      expect(last).toContain('department=sales')
      expect(last).toContain('method=bank_transfer')
      expect(last).toContain('currency=AED')
      expect(last).toMatch(/month=\d{4}-\d{2}/)
    })
  })

  it('says the books have not started, and still shows the payments', async () => {
    on('GET', /\/money-in(\?|$)/, () => json(list({ booksStarted: false })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in' })
    expect(await screen.findByTestId('books-not-started')).toBeInTheDocument()
    expect(screen.getByText('Family Alpha')).toBeInTheDocument()
  })

  it('offers change tag and the matching panel to the super admin only', async () => {
    on('GET', /\/money-in\/access$/, () => json({ enabled: true, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: finance, route: '/money-in' })
    await screen.findByText('Family Alpha')
    expect(screen.queryByRole('button', { name: /Change tag/ })).not.toBeInTheDocument()
    expect(calls('GET', /\/money-in\/unmatched$/)).toHaveLength(0)
  })

  it('a retag needs a reason, then sends the department and the reason', async () => {
    on('POST', /\/money-in\/payment\/p-1\/tag$/, () => json({ ok: true }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in' })
    await screen.findByText('Family Alpha')
    await userEvent.click(screen.getByRole('button', { name: 'Change tag: Family Alpha' }))
    const dialog = screen.getByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason'), '   ')
    expect(save).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Closed by operations')
    expect(save).toBeEnabled()
    await userEvent.click(save)
    await waitFor(() => expect(calls('POST', /\/tag$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/tag$/)[0])).toEqual({ department: 'operations', reason: 'Closed by operations' })
  })
})

describe('Money in: needs matching', () => {
  const charge = { id: 'u-1', amountMinor: 25000, currency: 'AED', paidOn: '2026-12-02', payerEmail: 'payer@example.com', customerId: 'cus_1', createdAt: '2026-12-02T10:00:00Z' }

  it('searches a family, matches, and ignores with a reason', async () => {
    on('GET', /\/money-in\/unmatched$/, () => json({ rows: [charge] }))
    on('GET', /\/money-in\/families\?/, () => json({ rows: [{ id: 'f-9', name: 'Family Nine' }] }))
    on('POST', /\/unmatched\/u-1\/match$/, () => json({ ok: true }))
    on('POST', /\/unmatched\/u-1\/ignore$/, () => json({ ok: true }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in' })
    const panel = await screen.findByRole('region', { name: 'Needs matching' })
    expect(within(panel).getByText('payer@example.com', { exact: false })).toBeInTheDocument()
    await userEvent.type(within(panel).getByRole('searchbox'), 'Nin')
    await waitFor(() => expect(calls('GET', /\/families\?q=Nin/)).toHaveLength(1))
    await userEvent.click(await within(panel).findByRole('button', { name: 'Match to Family Nine' }))
    await waitFor(() => expect(calls('POST', /\/match$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/match$/)[0])).toEqual({ familyId: 'f-9' })

    await userEvent.click(within(panel).getByRole('button', { name: 'Ignore' }))
    const dialog = screen.getByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'Ignore charge' })
    expect(confirm).toBeDisabled()
    await userEvent.type(within(dialog).getByRole('textbox'), 'Test charge')
    await userEvent.click(confirm)
    await waitFor(() => expect(calls('POST', /\/ignore$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/ignore$/)[0])).toEqual({ reason: 'Test charge' })
  })

  it('is hidden when nothing waits', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in' })
    await screen.findByText('Family Alpha')
    expect(screen.queryByRole('region', { name: 'Needs matching' })).not.toBeInTheDocument()
  })
})

describe('Money in: customer breakdown', () => {
  it('renders three tables with families and percents, labelled from the bands, and edits the bands', async () => {
    on('GET', /\/customer-breakdown\?/, () => json(breakdown))
    on('PUT', /\/money-in\/bands$/, () => json({ ok: true }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in?tab=breakdown' })
    const amount = await screen.findByRole('region', { name: 'By monthly amount (AED)' })
    expect(within(amount).getByText('< 200')).toBeInTheDocument()
    expect(within(amount).getByText('200–299')).toBeInTheDocument()
    expect(within(amount).getByText('1000+')).toBeInTheDocument()
    expect(within(amount).getByText('34%')).toBeInTheDocument()
    const pkg = screen.getByRole('region', { name: 'By package length' })
    expect(within(pkg).getByText('3 months')).toBeInTheDocument()
    expect(within(pkg).getAllByText('40%')).toHaveLength(2)
    const kids = screen.getByRole('region', { name: 'By number of children' })
    expect(within(kids).getByText('4 or more')).toBeInTheDocument()
    expect(within(kids).getByText('50%')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Edit bands' }))
    const dialog = screen.getByRole('dialog')
    const input = within(dialog).getByLabelText('Bands')
    await userEvent.clear(input)
    await userEvent.type(input, '300, 100')
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, '250, 600')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('PUT', /\/bands$/)).toHaveLength(1))
    expect(bodyOf(calls('PUT', /\/bands$/)[0])).toEqual({ bandsAed: [250, 600] })
  })

  it('hides the band editor from a viewer who cannot manage', async () => {
    on('GET', /\/money-in\/access$/, () => json({ enabled: true, canManage: false }))
    on('GET', /\/customer-breakdown\?/, () => json(breakdown))
    renderWithProviders(<AppRoutes />, { staff: finance, route: '/money-in?tab=breakdown' })
    await screen.findByRole('region', { name: 'By package length' })
    expect(screen.queryByRole('button', { name: 'Edit bands' })).not.toBeInTheDocument()
  })

  it('parses bands: 1 to 6 ascending positive integers', () => {
    expect(parseBands('200, 300 500')).toEqual([200, 300, 500])
    expect(parseBands('')).toBeNull()
    expect(parseBands('300, 200')).toBeNull()
    expect(parseBands('0, 5')).toBeNull()
    expect(parseBands('1.5')).toBeNull()
    expect(parseBands('1,2,3,4,5,6,7')).toBeNull()
  })

  it('works in Arabic', async () => {
    on('GET', /\/customer-breakdown\?/, () => json(breakdown))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/money-in?tab=breakdown', locale: 'ar' })
    expect(await screen.findByRole('region', { name: 'حسب مدة الباقة' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'حسب عدد الأبناء' })).toBeInTheDocument()
  })
})
