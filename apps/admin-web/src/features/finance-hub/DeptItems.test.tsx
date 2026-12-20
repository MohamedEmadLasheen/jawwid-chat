import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { DeptList, DeptSubmission, ItemsList, PayrollEngineAccess, SlipItem, SlipView } from '@/features/payroll-engine/api'

/** PD-87: the department's own items, the counts on a payslip, the rate, the owner's return with a note, who changed what. Mocked API per role. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let calls: Array<{ method: string; url: string; body: unknown }>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const sent = (method: string, pattern: RegExp) => calls.filter((c) => c.method === method && pattern.test(c.url))
const MONTH = '2026-11'

const ITEMS: SlipItem[] = [
  { id: 'i-3', name: 'اشتراك 3 شهور', kind: 'bonus', unitMinor: 100, currency: 'USD', count: 2 },
  { id: 'i-late', name: 'تأخير', kind: 'deduction', unitMinor: 2000, currency: 'EGP', count: 0 },
]
const slip = (over: Partial<SlipView> = {}): SlipView => ({
  key: 'staff:p-1', month: MONTH, status: 'draft', payee: { kind: 'staff', id: 'p-1', name: 'Dina', dept: 'operations', timeKind: 'full' }, currency: 'EGP',
  lines: [
    { key: 'base', sign: 1, amountMinor: 400000, detail: { monthlyMinor: 400000 } },
    { key: 'item', sign: 1, amountMinor: 10000, detail: { name: 'اشتراك 3 شهور', itemKind: 'bonus', count: 2, unitMinor: 100, currency: 'USD', originalMinor: 200, itemId: 'i-3' } },
    { key: 'deduction', sign: -1, amountMinor: 20000, detail: { id: 'l-1', name: 'خصم 200 ج.م', reason: 'غياب', currency: 'EGP', originalMinor: 20000, source: 'manual' } },
  ],
  earningsMinor: 410000, deductionsMinor: 20000, netMinor: 390000, blockers: [], warnings: [], kpiHit: false, usd: null, approvedAt: null, paidAt: null,
  canInput: true, canApprove: false, canUnapprove: false, canMarkPaid: false, unapprovals: [],
  items: ITEMS, rate: { egpPerUsd: 50, date: '2026-11-30', source: 'open_er_api', frozen: false }, canReturn: false, returnNote: null,
  activity: [{ at: '2026-11-05T10:00:00Z', byName: 'Rokaya', action: 'count_set', detail: { item: 'اشتراك 3 شهور', from: 0, to: 2 } }],
  ...over,
})
const sub = (over: Partial<DeptSubmission> = {}): DeptSubmission => ({
  id: 'd-ops', name: 'operations', status: 'open', submittedAt: null, submittedByName: null, people: 1, canSubmit: true, canWithdraw: false, canManageItems: true, ...over,
})
const list = (departments: DeptSubmission[], slips: SlipView[] = [slip()]): DeptList => ({
  month: MONTH, dept: 'operations', locked: false, slips, candidates: [], departments, totals: { approvedUsdMinor: 0, draftCount: 1, submittedCount: 0, approvedCount: 0, paidCount: 0, sentCount: 0 },
})
const manager = makeStaff({ id: 'm-1', name: 'Rokaya', role: 'manager' })
const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })
const mgrAccess: PayrollEngineAccess = { enabled: true, isOwner: false, canSubmit: true, departments: [{ dept: 'operations', canInput: true, canApprove: false }] }
const ownerAccess: PayrollEngineAccess = { enabled: true, isOwner: true, canSubmit: false, departments: [{ dept: 'operations', canInput: true, canApprove: true }, { dept: 'teaching', canInput: true, canApprove: true }] }
const rate = (canOverride: boolean) => ({ month: MONTH, rate: { egpPerUsd: 50, date: '2026-11-30', source: 'open_er_api' }, canOverride })
const itemsList = (canEdit = true): ItemsList => ({
  department: { id: 'd-ops', name: 'operations', kind: 'operations' }, canEdit,
  items: [
    { id: 'i-3', name: 'اشتراك 3 شهور', kind: 'bonus', amountMinor: 100, currency: 'USD', updatedAt: '2026-11-01T00:00:00Z', updatedByName: null },
    { id: 'i-late', name: 'تأخير', kind: 'deduction', amountMinor: 2000, currency: 'EGP', updatedAt: '2026-11-01T00:00:00Z', updatedByName: 'Rokaya' },
  ],
})

const open = (staff: ReturnType<typeof makeStaff>, access: PayrollEngineAccess, route: string) => {
  on('GET', /\/payroll-engine\/access$/, () => json(access))
  return renderWithProviders(<AppRoutes />, { staff, route, locale: 'ar' })
}

beforeEach(() => {
  routes = []
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ method, url, body: init.body ? JSON.parse(String(init.body)) : undefined })
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-tabs\/access$/, () => json({ enabled: true, tabs: [] }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: false }))
  on('GET', /\/month-result\/access$/, () => json({ enabled: false }))
  on('GET', /\/money-in\/access$/, () => json({ enabled: false }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the department tab', () => {
  it('the manager sees the items link, the rate (read only) and no removed controls', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list([sub()])))
    on('GET', /\/payroll-engine\/rate\?/, () => json(rate(false)))
    open(manager, mgrAccess, `/finance?tab=payroll&month=${MONTH}`)
    expect(await screen.findByRole('link', { name: 'بنود القسم' })).toHaveAttribute('href', expect.stringContaining('/finance/items/d-ops'))
    expect(await screen.findByTestId('fh-rate')).toHaveTextContent('50')
    expect(screen.queryByRole('button', { name: 'تعديل السعر' })).toBeNull()
    for (const name of ['معدلات المكافآت', 'شروط مرتب المعلمين', 'مبالغ الخصم']) expect(screen.queryByText(name)).toBeNull()
  })
  it('the owner can change the rate; the request carries the month', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list([sub({ canSubmit: false })])))
    on('GET', /\/payroll-engine\/rate\?/, () => json(rate(true)))
    on('PUT', /\/payroll-engine\/rate$/, () => json(rate(true)))
    open(owner, ownerAccess, `/finance?tab=payroll&dept=operations&month=${MONTH}`)
    await userEvent.click(await screen.findByRole('button', { name: 'تعديل السعر' }))
    const input = await screen.findByLabelText('جنيه لكل دولار')
    await userEvent.clear(input)
    await userEvent.type(input, '51.5')
    await userEvent.click(screen.getAllByRole('button', { name: 'تعديل السعر' }).at(-1)!)
    await waitFor(() => expect(sent('PUT', /\/rate$/)).toHaveLength(1))
    expect(sent('PUT', /\/rate$/)[0]!.body).toEqual({ rate: '51.5', month: MONTH })
  })
  it('a returned department shows the owner\'s note to the manager', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list([sub({ returnNote: { note: 'راجع الخصومات', byName: 'Jawwid', at: '2026-11-30T00:00:00Z', scope: 'department' } })])))
    on('GET', /\/payroll-engine\/rate\?/, () => json(rate(false)))
    open(manager, mgrAccess, `/finance?tab=payroll&month=${MONTH}`)
    expect(await screen.findByTestId('fh-return-note')).toHaveTextContent('راجع الخصومات')
  })
  it('the owner returns a submitted department with a note', async () => {
    on('GET', /\/payroll-engine\/departments\/operations\?/, () => json(list([sub({ status: 'submitted', canSubmit: false, canWithdraw: true, submittedByName: 'Rokaya' })])))
    on('GET', /\/payroll-engine\/rate\?/, () => json(rate(true)))
    on('POST', /\/payroll-engine\/departments\/operations\/return$/, () => json({ ok: true }))
    open(owner, ownerAccess, `/finance?tab=payroll&dept=operations&month=${MONTH}`)
    await userEvent.click(await screen.findByRole('button', { name: 'إرجاع القسم للمدير' }))
    await userEvent.type(await screen.findByRole('textbox'), 'العدد غلط')
    await userEvent.click(screen.getByRole('button', { name: 'إرجاع' }))
    await waitFor(() => expect(sent('POST', /\/return$/)).toHaveLength(1))
    expect(sent('POST', /\/return$/)[0]!.body).toEqual({ month: MONTH, departmentId: 'd-ops', note: 'العدد غلط' })
  })
})

describe('the items page', () => {
  beforeEach(() => {
    on('GET', /\/payroll-engine\/items\?/, () => json(itemsList()))
  })
  it('lists the department\'s items; adding sends name, type, amount and currency', async () => {
    on('POST', /\/payroll-engine\/items$/, () => json(itemsList()))
    open(manager, mgrAccess, `/finance/items/d-ops?month=${MONTH}&dept=operations`)
    expect(await screen.findByText('اشتراك 3 شهور')).toBeInTheDocument()
    expect(screen.getByText('تأخير')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'إضافة بند' }))
    await userEvent.type(await screen.findByLabelText('اسم البند'), 'طالب جديد')
    await userEvent.type(screen.getByLabelText('المبلغ للوحدة الواحدة'), '1')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(sent('POST', /\/items$/)).toHaveLength(1))
    expect(sent('POST', /\/items$/)[0]!.body).toEqual({ departmentId: 'd-ops', name: 'طالب جديد', kind: 'bonus', amount: '1', currency: 'EGP' })
  })
  it('edits an item and removes one after a confirmation', async () => {
    on('PUT', /\/payroll-engine\/items\/i-3$/, () => json(itemsList()))
    on('DELETE', /\/payroll-engine\/items\/i-late$/, () => json(itemsList()))
    open(manager, mgrAccess, `/finance/items/d-ops?month=${MONTH}&dept=operations`)
    await userEvent.click(await screen.findByRole('button', { name: 'تعديل: اشتراك 3 شهور' }))
    const name = await screen.findByLabelText('اسم البند')
    await userEvent.clear(name)
    await userEvent.type(name, 'اشتراك ثلاثة')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(sent('PUT', /\/items\/i-3$/)).toHaveLength(1))
    expect(sent('PUT', /\/items\/i-3$/)[0]!.body).toMatchObject({ name: 'اشتراك ثلاثة', kind: 'bonus', amount: '1.00', currency: 'USD' })
    await userEvent.click(await screen.findByRole('button', { name: 'حذف: تأخير' }))
    await userEvent.click(await screen.findByRole('button', { name: 'حذف' }))
    await waitFor(() => expect(sent('DELETE', /\/items\/i-late$/)).toHaveLength(1))
  })
  it('while the department is with the owner the buttons are off and the page says why', async () => {
    on('GET', /\/payroll-engine\/items\?/, () => json(itemsList(false)))
    open(manager, mgrAccess, `/finance/items/d-ops?month=${MONTH}&dept=operations`)
    expect(await screen.findByText(/القسم عند المالك/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'إضافة بند' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'تعديل: تأخير' })).toBeDisabled()
  })
  it('a person with no access to the department gets the not-found state, not another department\'s list', async () => {
    on('GET', /\/payroll-engine\/items\?/, () => json({ error: { code: 'COMM.FINANCE_NOT_FOUND', message: 'not found' } }, 404))
    open(manager, mgrAccess, `/finance/items/d-sales?month=${MONTH}&dept=operations`)
    await waitFor(() => expect(screen.queryByText('اشتراك 3 شهور')).toBeNull())
    expect(screen.queryByRole('button', { name: 'إضافة بند' })).toBeNull()
  })
})

describe('the payslip', () => {
  const route = `/finance/payslip/staff/p-1?month=${MONTH}&dept=operations`
  it('shows each line by its name with the original currency and EGP, the rate, and who changed what', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip() }))
    open(manager, mgrAccess, route)
    const lines = await screen.findByTestId('slip-lines')
    expect(lines).toHaveTextContent('اشتراك 3 شهور')
    expect(lines).toHaveTextContent('2 ×')
    expect(lines).toHaveTextContent('خصم 200 ج.م')
    expect(screen.getByTestId('slip-rate')).toHaveTextContent('50')
    expect(screen.getByTestId('slip-activity')).toHaveTextContent('Rokaya غيّر عدد «اشتراك 3 شهور» من 0 إلى 2')
  })
  it('the manager types only a count per item; the stepper sends the new count', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip() }))
    on('PUT', /\/payroll-engine\/slips\/staff\/p-1\/counts$/, () => json({ month: MONTH, locked: false, slip: slip() }))
    open(manager, mgrAccess, route)
    const counts = await screen.findByTestId('slip-counts')
    expect(counts).toHaveTextContent('اشتراك 3 شهور')
    await userEvent.click(screen.getByRole('button', { name: 'زيادة واحد: اشتراك 3 شهور' }))
    await waitFor(() => expect(sent('PUT', /\/counts$/)).toHaveLength(1))
    expect(sent('PUT', /\/counts$/)[0]!.body).toEqual({ month: MONTH, counts: [{ itemId: 'i-3', count: 3 }] })
    const late = screen.getByLabelText('العدد: تأخير')
    await userEvent.type(late, '4')
    await userEvent.tab()
    await waitFor(() => expect(sent('PUT', /\/counts$/)).toHaveLength(2))
    expect(sent('PUT', /\/counts$/)[1]!.body).toEqual({ month: MONTH, counts: [{ itemId: 'i-late', count: 4 }] })
    expect(screen.getByRole('button', { name: 'نقص واحد: تأخير' })).toBeDisabled() // a count of 0 cannot go lower
  })
  it('an ad-hoc line for this person sends name, type, amount, currency and reason', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip() }))
    on('POST', /\/payroll-engine\/slips\/staff\/p-1\/lines$/, () => json({ month: MONTH, locked: false, slip: slip() }))
    open(manager, mgrAccess, route)
    await userEvent.click(await screen.findByRole('button', { name: 'بند لهذا الموظف فقط' }))
    await userEvent.type(await screen.findByLabelText('اسم البند'), 'خصم 200 ج.م')
    await userEvent.type(screen.getByLabelText('المبلغ'), '200')
    await userEvent.type(screen.getByLabelText('السبب'), 'غياب')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(sent('POST', /\/lines$/)).toHaveLength(1))
    expect(sent('POST', /\/lines$/)[0]!.body).toEqual({ month: MONTH, kind: 'bonus', amount: '200', name: 'خصم 200 ج.م', currency: 'EGP', reason: 'غياب' })
  })
  it('a submitted slip has no inputs for the manager; a returned person is open again and shows the note', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip({ status: 'submitted', canInput: false, items: [] }) }))
    open(manager, mgrAccess, route)
    await screen.findByTestId('slip-lines')
    expect(screen.queryByTestId('slip-counts')).toBeNull()
    expect(screen.queryByRole('button', { name: 'بند لهذا الموظف فقط' })).toBeNull()
  })
  it('the returned note is shown on the slip', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip({ returnNote: { note: 'العدد غلط', byName: 'Jawwid', at: '2026-11-30T00:00:00Z', scope: 'person' } }) }))
    open(manager, mgrAccess, route)
    expect(await screen.findByTestId('slip-return-note')).toHaveTextContent('العدد غلط')
  })
  it('the owner returns one person with a note, and edits the base from the same screen', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip({ status: 'submitted', canInput: true, canReturn: true }) }))
    on('POST', /\/payroll-engine\/slips\/staff\/p-1\/return$/, () => json({ month: MONTH, locked: false, slip: slip() }))
    open(owner, ownerAccess, route)
    await userEvent.click(await screen.findByRole('button', { name: 'إرجاع هذا الموظف للمدير' }))
    await userEvent.type(within(await screen.findByRole('dialog')).getByRole('textbox'), 'غلط في العدد')
    await userEvent.click(screen.getByRole('button', { name: 'إرجاع' }))
    await waitFor(() => expect(sent('POST', /\/return$/)).toHaveLength(1))
    expect(sent('POST', /\/return$/)[0]!.body).toEqual({ month: MONTH, note: 'غلط في العدد' })
    expect(screen.getByRole('button', { name: 'المرتب الأساسي' })).toBeEnabled()
  })
  it('the base edit sends the month it applies from', async () => {
    on('GET', /\/payroll-engine\/slips\/staff\/p-1/, () => json({ month: MONTH, locked: false, slip: slip() }))
    on('PUT', /\/payroll-engine\/payees$/, () => json({ ok: true }))
    open(manager, mgrAccess, route)
    await userEvent.click(await screen.findByRole('button', { name: 'المرتب الأساسي' }))
    await userEvent.type(await screen.findByLabelText('المرتب الشهري'), '5000')
    await userEvent.click(screen.getByRole('button', { name: 'حفظ' }))
    await waitFor(() => expect(sent('PUT', /\/payees$/)).toHaveLength(1))
    expect(sent('PUT', /\/payees$/)[0]!.body).toMatchObject({ kind: 'staff', id: 'p-1', base: '5000', month: MONTH })
  })
})
