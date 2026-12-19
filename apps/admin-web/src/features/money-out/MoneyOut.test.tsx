import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { MoneyOutList, MoneyOutOptions, MoneyOutRow } from './api'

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
const manager = makeStaff({ id: 's-2', name: 'Manager One', role: 'manager' })

const SALES = { key: 'sales', nameAr: 'المبيعات', nameEn: 'Sales' }
const OPS = { key: 'operations', nameAr: 'العمليات', nameEn: 'Operations' }
const RENT = { key: 'rent', nameAr: 'الإيجار', nameEn: 'Rent' }
const TOOLS = { key: 'tools', nameAr: 'الأدوات', nameEn: 'Software tools' }

const options: MoneyOutOptions = {
  departments: [OPS, SALES],
  accounts: [
    { ...RENT, departmentKey: 'operations' },
    { ...TOOLS, departmentKey: 'sales' },
  ],
  adsPlatforms: [
    { key: 'meta', nameAr: 'ميتا', nameEn: 'Meta' },
    { key: 'google', nameAr: 'جوجل', nameEn: 'Google' },
  ],
  currencies: ['USD', 'EGP', 'AED', 'SAR'],
  canManage: true,
}

function row(over: Partial<MoneyOutRow> = {}): MoneyOutRow {
  return {
    id: 'e-1',
    kind: 'expense',
    date: '2026-12-03',
    department: OPS,
    account: RENT,
    currency: 'EGP',
    amountMinor: 500000,
    rateUnitsPerUsd: 50,
    usdMinor: 10000,
    note: 'Office rent',
    hasReceipt: true,
    adsPlatform: null,
    campaign: null,
    periodFrom: null,
    periodTo: null,
    recurring: false,
    reversed: false,
    reversesId: null,
    reverseReason: null,
    ledger: 'posted',
    ...over,
  }
}
function list(over: Partial<MoneyOutList> = {}): MoneyOutList {
  return {
    month: '2026-12',
    booksStarted: true,
    rows: [
      row(),
      row({ id: 'e-2', note: 'Mistaken tool', account: TOOLS, department: SALES, currency: 'USD', amountMinor: 2000, usdMinor: 2000, hasReceipt: false, reversed: true, ledger: 'waiting' }),
      row({ id: 'e-3', kind: 'reversal', note: 'Reversal of e-2', hasReceipt: false, reversesId: 'e-2', reverseReason: 'Entered twice', ledger: 'not_in_books', amountMinor: -2000, usdMinor: -2000, currency: 'USD' }),
    ],
    totals: { usdMinor: 10000, count: 3 },
    egpPerUsd: 50,
    ...over,
  }
}
const adsRow = row({ id: 'a-1', kind: 'ads', adsPlatform: 'meta', campaign: 'Winter push', periodFrom: '2026-12-01', periodTo: '2026-12-31', note: null, hasReceipt: false, department: SALES, currency: 'USD', amountMinor: 30000, usdMinor: 30000 })
const draft = {
  id: 'd-1', recurringId: 'r-1', name: 'Office internet', department: OPS, account: RENT, currency: 'EGP',
  amountMinor: 120000, month: '2026-12', dueDate: '2026-12-05', status: 'draft' as const,
}
const item = { id: 'r-1', name: 'Office internet', department: OPS, account: RENT, currency: 'EGP', amountMinor: 120000, dayOfMonth: 5, active: true, note: null }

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
  on('GET', /\/money-in\/access$/, () => json({ enabled: false, canManage: false }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/money-out\/options$/, () => json(options))
  on('GET', /\/money-out\/recurring$/, () => json({ items: [item], drafts: [draft] }))
  on('GET', /\/money-out(\?|$)/, (url) => json(url.includes('kind=ads') ? list({ rows: [adsRow], totals: { usdMinor: 30000, count: 1 } }) : list()))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Expenses: navigation', () => {
  it('is listed only when the server enabled it', () => {
    for (const role of ['super_admin', 'manager', 'finance'] as const) {
      const keys = (moneyOut: boolean) => destinationsFor(role, { moneyOut }).flatMap((d) => entriesOf(d).map((e) => e.key))
      expect(keys(false), role).not.toContain('expenses')
      expect(keys(true), role).toContain('expenses')
    }
  })

  it('says so, and shows no data, when the access answer is disabled', async () => {
    on('GET', /\/money-out\/access$/, () => json({ enabled: false, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/expenses' })
    expect(await screen.findByText('Expenses are not available to you.')).toBeInTheDocument()
    expect(calls('GET', /\/money-out(\?|$)/)).toHaveLength(0)
  })
})

describe('Expenses: the list', () => {
  it('shows rows with reversal markers, ledger state, receipt and filters', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    expect(await screen.findByText('Office rent')).toBeInTheDocument()
    const rows = within(screen.getByRole('table')).getAllByRole('row')
    const original = rows.find((r) => within(r).queryByText('Mistaken tool'))!
    expect(within(original).getByText('Reversed')).toBeInTheDocument()
    expect(within(original).getByText('Waiting to post')).toBeInTheDocument()
    expect(within(original).queryByRole('button', { name: /Reverse/ })).not.toBeInTheDocument()
    const reversal = rows.find((r) => within(r).queryByText('Reversal of e-2'))!
    expect(within(reversal).getByText('Reversal')).toBeInTheDocument()
    expect(within(reversal).getByText('Before the books began')).toBeInTheDocument()
    expect(within(reversal).queryByRole('button', { name: /Reverse/ })).not.toBeInTheDocument()
    const first = rows.find((r) => within(r).queryByText('Office rent'))!
    expect(within(first).getByText('Posted')).toBeInTheDocument()
    expect(within(first).getByRole('button', { name: /Open the receipt/ })).toBeInTheDocument()
    expect(String(calls('GET', /\/money-out\?/)[0]![0])).not.toContain('kind=')

    await userEvent.selectOptions(screen.getByLabelText('Department'), 'sales')
    await userEvent.selectOptions(screen.getByLabelText('Currency'), 'EGP')
    await waitFor(() => {
      const last = String(calls('GET', /\/money-out\?/).at(-1)![0])
      expect(last).toContain('department=sales')
      expect(last).toContain('currency=EGP')
      expect(last).toMatch(/month=\d{4}-\d{2}/)
    })
  })

  it('converts the total to EGP with the toggle, and hides the toggle without a rate', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    const total = await screen.findByTestId('total-all')
    expect(within(total).getByText(/100\.00/)).toBeInTheDocument()
    expect(within(total).getByText('USD')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'EGP' }))
    await waitFor(() => expect(within(screen.getByTestId('total-all')).getByText(/5,?000\.00/)).toBeInTheDocument())
    expect(within(screen.getByTestId('total-all')).getByText('EGP')).toBeInTheDocument()
  })

  it('has no EGP toggle when there is no rate', async () => {
    on('GET', /\/money-out(\?|$)/, () => json(list({ egpPerUsd: null })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    await screen.findByTestId('total-all')
    expect(screen.queryByRole('button', { name: 'EGP' })).not.toBeInTheDocument()
  })

  it('says the books have not started', async () => {
    on('GET', /\/money-out(\?|$)/, () => json(list({ booksStarted: false })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    expect(await screen.findByTestId('books-not-started')).toBeInTheDocument()
  })

  it('opens a receipt through the signed link', async () => {
    on('GET', /\/money-out\/e-1\/receipt$/, () => json({ url: 'https://files.example/r.pdf' }))
    const fake = { opener: {}, location: { href: '' }, close: vi.fn() }
    const open = vi.spyOn(window, 'open').mockReturnValue(fake as unknown as Window)
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    await userEvent.click(await screen.findByRole('button', { name: /Open the receipt/ }))
    await waitFor(() => expect(fake.location.href).toBe('https://files.example/r.pdf'))
    expect(fake.opener).toBeNull()
    open.mockRestore()
  })
})

describe('Expenses: a manager who cannot manage', () => {
  it('sees the list but no add, reverse or Recurring tab', async () => {
    on('GET', /\/money-out\/access$/, () => json({ enabled: true, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/expenses' })
    await screen.findByText('Office rent')
    expect(screen.queryByRole('button', { name: 'Add expense' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Reverse/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Recurring' })).not.toBeInTheDocument()
    expect(calls('GET', /\/money-out\/recurring$/)).toHaveLength(0)
  })

  it('does not open the Recurring tab from the address', async () => {
    on('GET', /\/money-out\/access$/, () => json({ enabled: true, canManage: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/expenses?tab=recurring' })
    await screen.findByText('Office rent')
    expect(calls('GET', /\/money-out\/recurring$/)).toHaveLength(0)
  })
})

describe('Expenses: adding and reversing', () => {
  it('posts the expense with its receipt: upload slot, PUT, then the key', async () => {
    on('POST', /\/money-out\/receipt$/, () => json({ objectKey: 'k/1.pdf', uploadUrl: 'https://store.example/up', method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, expiresAt: '2026-12-16T10:00:00Z' }))
    on('PUT', /store\.example\/up$/, () => new Response(null, { status: 200 }))
    on('POST', /\/money-out$/, () => json(row()))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    await screen.findByText('Office rent')
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }))
    const dialog = await screen.findByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    expect(save).toBeDisabled()
    await userEvent.selectOptions(within(dialog).getByLabelText('Department'), 'operations')
    await userEvent.selectOptions(within(dialog).getByLabelText('Money line'), 'rent')
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), '123.45')
    await userEvent.selectOptions(within(dialog).getByLabelText('Currency'), 'EGP')
    await userEvent.type(within(dialog).getByLabelText(/Short note/), 'Office rent')
    await userEvent.upload(within(dialog).getByLabelText(/^Receipt/), new File(['pdf'], 'r.pdf', { type: 'application/pdf' }))
    expect(save).toBeEnabled()
    await userEvent.click(save)
    await waitFor(() => expect(calls('POST', /\/money-out$/)).toHaveLength(1))
    const body = bodyOf(calls('POST', /\/money-out$/)[0])
    expect(body).toMatchObject({ department: 'operations', account: 'rent', currency: 'EGP', amount: '123.45', note: 'Office rent', receiptKey: 'k/1.pdf' })
    expect(body.date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(bodyOf(calls('POST', /\/money-out\/receipt$/)[0])).toEqual({ mimeType: 'application/pdf', byteSize: 3 })
    expect(calls('PUT', /store\.example\/up$/)).toHaveLength(1)
  })

  it('rejects a receipt of the wrong type', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    await screen.findByText('Office rent')
    await userEvent.click(screen.getByRole('button', { name: 'Add expense' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.selectOptions(within(dialog).getByLabelText('Money line'), 'rent')
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), '5')
    await userEvent.type(within(dialog).getByLabelText(/Short note/), 'x')
    await userEvent.upload(within(dialog).getByLabelText(/^Receipt/), new File(['x'], 'r.exe', { type: 'application/x-msdownload' }), { applyAccept: false })
    expect(within(dialog).getByText(/must be a PDF, JPEG or PNG/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled()
  })

  it('the reverse dialog needs a reason, then posts it', async () => {
    on('POST', /\/money-out\/e-1\/reverse$/, () => json(row({ kind: 'reversal' })))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses' })
    await screen.findByText('Office rent')
    await userEvent.click(screen.getByRole('button', { name: 'Reverse: Office rent' }))
    const dialog = screen.getByRole('dialog')
    const go = within(dialog).getByRole('button', { name: 'Reverse' })
    expect(go).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason'), '   ')
    expect(go).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'Entered twice')
    await userEvent.click(go)
    await waitFor(() => expect(calls('POST', /\/reverse$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/reverse$/)[0])).toEqual({ reason: 'Entered twice' })
  })
})

describe('Expenses: ads', () => {
  it('lists ad rows with kind=ads', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses?tab=ads' })
    expect(await screen.findByText('Winter push')).toBeInTheDocument()
    expect(screen.getByText('Meta')).toBeInTheDocument()
    expect(String(calls('GET', /\/money-out\?/)[0]![0])).toContain('kind=ads')
  })

  it('defaults the department to sales and posts from and to for a month', async () => {
    on('POST', /\/money-out\/ads$/, () => json(adsRow))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses?tab=ads' })
    await screen.findByText('Winter push')
    await userEvent.click(screen.getByRole('button', { name: 'Add ad spend' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Department')).toHaveValue('sales')
    await userEvent.type(within(dialog).getByLabelText('Campaign name'), 'Spring push')
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), '300')
    fireMonth(within(dialog).getByLabelText('Month', { selector: 'input[type=month]' }), '2026-02')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/money-out\/ads$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/money-out\/ads$/)[0])).toEqual({
      platform: 'meta', campaign: 'Spring push', department: 'sales', from: '2026-02-01', to: '2026-02-28', amount: '300', currency: 'USD',
    })
  })

  it('posts a date range', async () => {
    on('POST', /\/money-out\/ads$/, () => json(adsRow))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses?tab=ads' })
    await screen.findByText('Winter push')
    await userEvent.click(screen.getByRole('button', { name: 'Add ad spend' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Campaign name'), 'Mid')
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), '10.5')
    await userEvent.click(within(dialog).getByRole('radio', { name: 'Date range' }))
    fireMonth(within(dialog).getByLabelText('From'), '2026-03-04')
    fireMonth(within(dialog).getByLabelText('To'), '2026-03-09')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/money-out\/ads$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/money-out\/ads$/)[0])).toMatchObject({ from: '2026-03-04', to: '2026-03-09', amount: '10.5' })
  })
})

describe('Expenses: recurring', () => {
  it('confirms a draft with the edited amount, skips and stops', async () => {
    on('POST', /\/drafts\/d-1\/confirm$/, () => json(row()))
    on('POST', /\/drafts\/d-1\/skip$/, () => json({ ok: true }))
    on('POST', /\/recurring\/r-1\/stop$/, () => json({ ok: true }))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses?tab=recurring' })
    const drafts = await screen.findByRole('region', { name: 'This month’s drafts' })
    const input = within(drafts).getByLabelText('Amount for Office internet')
    expect(input).toHaveValue('1200.00')
    await userEvent.clear(input)
    await userEvent.type(input, '1350.50')
    await userEvent.click(within(drafts).getByRole('button', { name: 'Confirm' }))
    await waitFor(() => expect(calls('POST', /\/confirm$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/confirm$/)[0])).toEqual({ amount: '1350.50' })
    await userEvent.click(within(drafts).getByRole('button', { name: 'Skip' }))
    await waitFor(() => expect(calls('POST', /\/skip$/)).toHaveLength(1))
    await userEvent.click(screen.getByRole('button', { name: 'Stop Office internet' }))
    await waitFor(() => expect(calls('POST', /\/stop$/)).toHaveLength(1))
  })

  it('adds a recurring expense', async () => {
    on('POST', /\/money-out\/recurring$/, () => json(item))
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses?tab=recurring' })
    await screen.findByRole('region', { name: 'Recurring expenses' })
    await userEvent.click(screen.getByRole('button', { name: 'Add recurring expense' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.type(within(dialog).getByLabelText('Name'), 'Hosting')
    await userEvent.selectOptions(within(dialog).getByLabelText('Money line'), 'rent')
    await userEvent.type(within(dialog).getByLabelText(/^Amount/), '20')
    await userEvent.clear(within(dialog).getByLabelText(/Day of month/))
    await userEvent.type(within(dialog).getByLabelText(/Day of month/), '15')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/money-out\/recurring$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/money-out\/recurring$/)[0])).toEqual({ name: 'Hosting', department: 'operations', account: 'rent', currency: 'USD', amount: '20', dayOfMonth: 15 })
  })
})

describe('Expenses: Arabic', () => {
  it('shows the Arabic labels and status words', async () => {
    renderWithProviders(<AppRoutes />, { staff: admin, route: '/expenses', locale: 'ar' })
    expect(await screen.findByText('Office rent')).toBeInTheDocument()
    expect(screen.getByText('ملغاة')).toBeInTheDocument()
    expect(screen.getAllByText('عكس').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'إضافة مصروف' })).toBeInTheDocument()
  })
})

function fireMonth(el: HTMLElement, value: string) {
  // type=month/date inputs take a whole value at once; typing character by character does not work in jsdom.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!
  setter.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}
