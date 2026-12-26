import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chooseOption } from '@/test/select'

/** Accounts settings against a mocked API: what each control sends, and who may open the page. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'mgr_m', name: 'Manager M', role: 'manager' })

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Handler = (body: any, url: URL) => unknown
function server(routes: Record<string, Handler | object>) {
  return vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(String(input), 'http://x')
    const path = url.pathname.replace(/^.*\/api\/v1/, '')
    const key = `${(init?.method ?? 'GET').toUpperCase()} ${path}`
    if (key in routes) {
      const r = routes[key]!
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      const out = typeof r === 'function' ? (r as Handler)(body, url) : r
      if (out && typeof out === 'object' && '__status' in out) {
        const o = out as { __status: number; body: unknown }
        return jsonResponse(o.body, o.__status)
      }
      return jsonResponse(out)
    }
    return jsonResponse({ error: { code: 'NOT_FOUND', message: `no route ${key}` } }, 404)
  })
}

const OVERVIEW = {
  reportingCurrency: 'USD',
  booksStartDate: '2026-12-01',
  approvalLimit: null,
  departments: [
    { key: 'quran', nameAr: 'القرآن', nameEn: 'Quran' },
    { key: 'arabic', nameAr: 'العربية', nameEn: 'Arabic' },
    { key: 'admin', nameAr: 'الإدارة', nameEn: 'Administration' },
  ],
  moneyLines: [
    { key: 'tuition', nameAr: 'الرسوم الدراسية', nameEn: 'Tuition', kind: 'income', departmentKey: 'quran', isSystem: true, isActive: true },
    { key: 'rent', nameAr: 'الإيجار', nameEn: 'Rent', kind: 'expense', departmentKey: 'admin', isSystem: false, isActive: true },
  ],
  rates: {
    today: '2026-12-15',
    fixed: [
      { currency: 'AED', perUsd: '3.6725' },
      { currency: 'SAR', perUsd: '3.75' },
      { currency: 'USD', perUsd: '1' },
    ],
    egp: { perUsd: '50.10', date: '2026-12-15', source: 'open_er_api' },
    egpHistory: [
      { date: '2026-12-15', perUsd: '50.10', source: 'open_er_api', note: null, at: '2026-12-15T05:00:00Z' },
      { date: '2026-12-14', perUsd: '50.00', source: 'manual', note: 'bank rate', at: '2026-12-14T09:00:00Z' },
    ],
  },
  lockedMonths: [{ month: '2026-11', lockedAt: '2026-12-02T08:00:00Z' }],
}

function render(locale: 'en' | 'ar' = 'en', staff = superAdmin) {
  return renderWithProviders(<AppRoutes />, { staff, route: '/settings/finance', locale })
}

beforeEach(() => tokenStore.set({ accessToken: 'a', refreshToken: 'r' }))
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const calls = (f: ReturnType<typeof server>, method: string, path: string) =>
  f.mock.calls.filter(([u, i]) => (i?.method ?? 'GET') === method && String(u).includes(path))
const sent = (f: ReturnType<typeof server>, method: string, path: string) =>
  JSON.parse(String(calls(f, method, path)[0]![1]!.body))

describe('Finance settings', () => {
  it('renders every section in English', async () => {
    vi.stubGlobal('fetch', server({ 'GET /finance/overview': OVERVIEW }))
    render()
    expect(await screen.findByRole('heading', { level: 1, name: 'Finance settings' })).toBeInTheDocument()
    await screen.findByRole('heading', { level: 2, name: 'Books start date' })
    for (const h of ['Books start date', 'Month lock', 'Exchange rates', 'Money lines']) {
      expect(screen.getByRole('heading', { level: 2, name: h })).toBeInTheDocument()
    }
    expect(screen.getByText('A locked month never changes', { exact: false })).toBeInTheDocument()
    expect(screen.getByText('AED: 3.6725 per 1 USD')).toBeInTheDocument()
    expect(screen.getByText('SAR: 3.75 per 1 USD')).toBeInTheDocument()
    expect(screen.getByText('Manual')).toBeInTheDocument()
    // The approval limit (nothing reads it) and the read-only departments list are hidden, not removed.
    expect(screen.queryByRole('heading', { level: 2, name: 'Approval limit' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: 'Departments' })).not.toBeInTheDocument()
    expect(screen.queryByText('Not used yet.')).not.toBeInTheDocument()
  })

  it('renders in Arabic', async () => {
    vi.stubGlobal('fetch', server({ 'GET /finance/overview': OVERVIEW }))
    render('ar')
    expect(await screen.findByRole('heading', { level: 1, name: 'إعدادات المالية' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'قفل الشهر' })).toBeInTheDocument()
    expect(screen.queryByText('غير مستخدم بعد.')).not.toBeInTheDocument()
    expect(screen.getByText('يدوي')).toBeInTheDocument()
  })

  it('saves the books start date with PUT /finance/books-start', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'PUT /finance/books-start': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    const input = await screen.findByLabelText('Start date')
    fireEvent.change(input, { target: { value: '2026-12-10' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'PUT', '/finance/books-start')).toHaveLength(1))
    expect(sent(f, 'PUT', '/finance/books-start')).toEqual({ date: '2026-12-10' })
  })

  it('shows the message when the books start date cannot change (409)', async () => {
    vi.stubGlobal('fetch', server({
      'GET /finance/overview': OVERVIEW,
      'PUT /finance/books-start': { __status: 409, body: { error: { code: 'COMM.FINANCE_CLOSED', message: 'An entry exists.' } } },
    }))
    const user = userEvent.setup()
    render()
    fireEvent.change(await screen.findByLabelText('Start date'), { target: { value: '2026-12-10' } })
    await user.click(screen.getByRole('button', { name: 'Save' }))
    expect(await screen.findByText('The books start date cannot change any more: entries already exist.')).toBeInTheDocument()
  })

  it('asks for confirmation before locking a month, then POSTs /finance/locks', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'POST /finance/locks': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    fireEvent.change(await screen.findByLabelText('Month to lock'), { target: { value: '2026-12' } })
    await user.click(screen.getByRole('button', { name: 'Lock month' }))
    const dialog = await screen.findByRole('dialog')
    expect(calls(f, 'POST', '/finance/locks')).toHaveLength(0)
    expect(within(dialog).getByText(/can never be changed or unlocked/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Lock for good' }))
    await waitFor(() => expect(calls(f, 'POST', '/finance/locks')).toHaveLength(1))
    expect(sent(f, 'POST', '/finance/locks')).toEqual({ month: '2026-12' })
  })

  it('does not lock when the confirmation is cancelled', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'POST /finance/locks': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    fireEvent.change(await screen.findByLabelText('Month to lock'), { target: { value: '2026-12' } })
    await user.click(screen.getByRole('button', { name: 'Lock month' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel' }))
    expect(calls(f, 'POST', '/finance/locks')).toHaveLength(0)
  })

  it('POSTs a manual EGP rate to /finance/rates', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'POST /finance/rates': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    fireEvent.change(await screen.findByLabelText('Day'), { target: { value: '2026-12-15' } })
    await user.type(screen.getByLabelText('EGP per 1 USD'), '51.5')
    await user.type(screen.getByLabelText('Note (optional)'), 'bank')
    await user.click(screen.getByRole('button', { name: 'Save rate' }))
    await waitFor(() => expect(calls(f, 'POST', '/finance/rates')).toHaveLength(1))
    expect(sent(f, 'POST', '/finance/rates')).toEqual({ currency: 'EGP', date: '2026-12-15', rate: '51.5', note: 'bank' })
  })

  it('toggles a money line with PATCH, and a built-in line has no off switch', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'PATCH /finance/money-lines/rent': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    expect(await screen.findByRole('switch', { name: 'Active: Rent' })).toBeChecked()
    expect(screen.queryByRole('switch', { name: 'Active: Tuition' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('switch', { name: 'Active: Rent' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/finance/money-lines/rent')).toHaveLength(1))
    expect(sent(f, 'PATCH', '/finance/money-lines/rent')).toEqual({ isActive: false })
  })

  it('edits the names of a money line', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'PATCH /finance/money-lines/rent': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Edit names: Rent' }))
    const dialog = await screen.findByRole('dialog')
    const en = within(dialog).getByLabelText('Name in English')
    await user.clear(en)
    await user.type(en, 'Office rent')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'PATCH', '/finance/money-lines/rent')).toHaveLength(1))
    expect(sent(f, 'PATCH', '/finance/money-lines/rent')).toEqual({ nameAr: 'الإيجار', nameEn: 'Office rent' })
  })

  it('adds a money line with POST /finance/money-lines', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW, 'POST /finance/money-lines': {} })
    vi.stubGlobal('fetch', f)
    const user = userEvent.setup()
    render()
    await user.click(await screen.findByRole('button', { name: 'Add money line' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Short code'), 'books')
    await user.type(within(dialog).getByLabelText('Name in Arabic'), 'كتب')
    await user.type(within(dialog).getByLabelText('Name in English'), 'Books')
    await chooseOption(user, within(dialog).getByRole('combobox', { name: 'Type' }), 'expense')
    await chooseOption(user, within(dialog).getByRole('combobox', { name: 'Department' }), 'arabic')
    await user.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls(f, 'POST', '/finance/money-lines')).toHaveLength(1))
    expect(sent(f, 'POST', '/finance/money-lines')).toEqual({ key: 'books', nameAr: 'كتب', nameEn: 'Books', kind: 'expense', departmentKey: 'arabic' })
  })

  it('never uses the accounting words debit or credit', async () => {
    vi.stubGlobal('fetch', server({ 'GET /finance/overview': OVERVIEW }))
    const user = userEvent.setup()
    const { container } = render()
    await user.click(await screen.findByRole('button', { name: 'Add money line' }))
    await user.click(within(await screen.findByRole('dialog')).getByRole('combobox', { name: 'Type' }))
    expect(document.body.textContent ?? '').not.toMatch(/debit|credit/i)
    expect(container.innerHTML).not.toMatch(/debit|credit/i)
  })

  it('refuses a manager who opens /settings/finance, and never reads the finance API', async () => {
    const f = server({ 'GET /finance/overview': OVERVIEW })
    vi.stubGlobal('fetch', f)
    render('en', manager)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Books start date' })).not.toBeInTheDocument()
    expect(calls(f, 'GET', '/finance')).toHaveLength(0)
  })
})
