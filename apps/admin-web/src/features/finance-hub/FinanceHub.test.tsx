import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { DeptList, PayrollEngineAccess, SlipLine, SlipView } from '@/features/payroll-engine/api'

/** PD-82 part B: الحسابات, the payslip screen and إرسال, with `fetch` answered at the network boundary. Synthetic people only; a fixed past month. */

vi.mock('./slipImage', () => ({ renderSlipImage: vi.fn(async () => ({ blob: new Blob(['png'], { type: 'image/png' }), width: 1560, height: 1800 })) }))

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
const MONTH = '2026-11'

const L = (key: SlipLine['key'], amountMinor: number, detail: SlipLine['detail'] = {}, sign: 1 | -1 = key === 'deduction' || key === 'advance' ? -1 : 1): SlipLine => ({ key, sign, amountMinor, detail })
const slipOf = (over: Partial<SlipView> = {}): SlipView => ({
  key: 'teacher:t-1', month: MONTH, status: 'draft',
  payee: { kind: 'teacher', id: 't-1', name: 'Teacher One', dept: 'teaching', timeKind: null },
  currency: 'EGP',
  lines: [
    L('hours', 400000, { hourlyMinor: 10000, minutes: 2400, lessons: 40, trialLessons: 2 }),
    L('kpi', 40000, { perHourMinor: 1000, minutes: 2400 }),
    L('name_request', 10000, { perLessonMinor: 1000, lessons: 10 }),
    L('bonus', 5000, { id: 'b-1', reason: 'extra class', source: 'manual' }),
    L('deduction', 2000, { id: 'd-1', reason: 'late', source: 'discipline' }),
    L('advance', 100000, { advanceId: 'a-1', advanceMinor: 500000, takenMinor: 100000, remainingMinor: 400000, note: null }),
  ],
  earningsMinor: 455000, deductionsMinor: 102000, netMinor: 353000, blockers: [], warnings: [], kpiHit: true, usd: null, approvedAt: null, paidAt: null,
  canInput: true, canApprove: true, canUnapprove: false, canMarkPaid: false, unapprovals: [], ...over,
})
const approved = (over: Partial<SlipView> = {}) =>
  slipOf({ status: 'approved', canInput: false, canApprove: false, canUnapprove: true, canMarkPaid: true, approvedAt: '2026-12-01T10:00:00Z', usd: { rateUnitsPerUsd: 50, netUsdMinor: 7060 }, ...over })

const access: PayrollEngineAccess = { enabled: true, isOwner: true, departments: ['teaching', 'sales', 'operations', 'supervision', 'marketing'].map((dept) => ({ dept: dept as never, canInput: true, canApprove: true })) }
let slip: SlipView

beforeEach(() => {
  slip = slipOf()
  routes = []
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-engine\/access$/, () => json(access))
  on('GET', /\/payroll-tabs\/access$/, () => json({ enabled: true, tabs: [] }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/month-result\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/money-in\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
  on('GET', /\/payroll-engine\/departments\/teaching\?/, () => {
    const list: DeptList = { month: MONTH, dept: 'teaching', locked: false, slips: [slip], candidates: [], totals: { approvedUsdMinor: 0, draftCount: 1, approvedCount: 0, paidCount: 0 } }
    return json(list)
  })
  on('GET', /\/payroll-engine\/slips\/teacher\/t-1\?/, () => json({ month: MONTH, locked: false, slip }))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('الحسابات: the one page', () => {
  it('has exactly the three tabs, in the owner\'s order, and parent payments are not one of them', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: `/finance?tab=payroll&month=${MONTH}`, locale: 'ar' })
    const group = await screen.findByRole('group', { name: 'أقسام الحسابات' })
    expect(within(group).getAllByRole('button').map((b) => b.textContent)).toEqual(['المرتبات', 'المصاريف والإعلانات', 'نتيجة الشهر'])
    expect(screen.getByRole('heading', { level: 1, name: 'الحسابات' })).toBeInTheDocument()
  })

  it('the المرتبات tab lists the people of a department with their status and net, and opens the payslip', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: `/finance?tab=payroll&month=${MONTH}`, locale: 'ar' })
    const link = await screen.findByRole('link', { name: /Teacher One/ })
    expect(link).toHaveAttribute('href', `/finance/payslip/teacher/t-1?month=${MONTH}&dept=teaching`)
    expect(within(link).getByText('مسودة')).toBeInTheDocument()
    expect(screen.getByTestId('fh-counts')).toHaveTextContent('1 مسودة · 0 معتمد · 0 مدفوع')
  })

  it('an empty staff department says what to do, and the add button follows the candidates', async () => {
    on('GET', /\/payroll-engine\/departments\/sales\?/, () => json({ month: MONTH, dept: 'sales', locked: false, slips: [], candidates: [{ id: 'p-9', name: 'Sales Person' }], totals: { approvedUsdMinor: 0, draftCount: 0, approvedCount: 0, paidCount: 0 } }))
    renderWithProviders(<AppRoutes />, { staff: owner, route: `/finance?tab=payroll&dept=sales&month=${MONTH}`, locale: 'ar' })
    expect(await screen.findByText('لم يُضف أحد في هذا القسم بعد.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'إضافة شخص' })).toBeEnabled()
  })

  it('the old Expenses and Month result addresses lead into the tabs of this page', async () => {
    renderWithProviders(<AppRoutes />, { staff: owner, route: '/month-result' })
    await waitFor(() => expect(screen.getByRole('group', { name: 'Accounting sections' })).toBeInTheDocument())
    expect(within(screen.getByRole('group', { name: 'Accounting sections' })).getByRole('button', { name: 'Month result' })).toHaveAttribute('aria-pressed', 'true')
  })
})

describe('الحسابات in the navigation', () => {
  it('replaces Payroll, Expenses and Month result with one entry, and Money in follows Payments', () => {
    const on = { payrollTabs: true, moneyOut: true, monthResult: true, moneyIn: true, billingReader: true }
    for (const role of ['super_admin', 'manager'] as const) {
      const paths = destinationsFor(role, on).flatMap((d) => entriesOf(d).map((e) => e.path))
      expect(paths, role).toContain('/finance')
      for (const gone of ['/payroll', '/expenses', '/month-result', '/money-in']) expect(paths, `${role} ${gone}`).not.toContain(gone)
    }
    // The feature off: exactly what it was.
    const off = destinationsFor('super_admin', { moneyOut: true, monthResult: true }).flatMap((d) => entriesOf(d).map((e) => e.path))
    expect(off).toEqual(expect.arrayContaining(['/payroll', '/expenses', '/month-result']))
    expect(off).not.toContain('/finance')
  })

  it('the entry is named الحسابات and is never the login-accounts page', () => {
    const e = destinationsFor('super_admin', { payrollTabs: true }).flatMap((d) => entriesOf(d)).find((x) => x.path === '/finance')!
    expect('text' in e.label && e.label.text.ar).toBe('الحسابات')
    expect(destinationsFor('super_admin', { payrollTabs: true }).flatMap((d) => entriesOf(d)).filter((x) => x.path === '/accounts')).toHaveLength(1)
  })
})

describe('the payslip screen', () => {
  const open = () => renderWithProviders(<AppRoutes />, { staff: owner, route: `/finance/payslip/teacher/t-1?month=${MONTH}&dept=teaching`, locale: 'ar' })

  it('lists every line with its number before approval, including the advance sentence', async () => {
    open()
    const lines = within(await screen.findByTestId('slip-lines'))
    expect(lines.getByText('الحصص التي لها تقرير مكتوب')).toBeInTheDocument()
    expect(lines.getByText(/100\.00 .* للساعة × 40 ساعة \(40 حصة، منها 2 تجريبية اشترك طلابها\)/)).toBeInTheDocument()
    expect(lines.getByText('مكافأة KPI')).toBeInTheDocument()
    expect(lines.getByText(/10\.00 .* للساعة × 40 ساعة/)).toBeInTheDocument()
    expect(lines.getByText('طلب المعلم بالاسم')).toBeInTheDocument()
    expect(lines.getByText(/10\.00 .* × 10 حصة/)).toBeInTheDocument()
    expect(lines.getByText('مكافأة: extra class')).toBeInTheDocument()
    expect(lines.getByText('خصم: late')).toBeInTheDocument()
    expect(lines.getByText('من صفحة التأخير والاعتذار')).toBeInTheDocument()
    expect(lines.getByText(/سلفة 5,000\.00.*اتخصم 1,000\.00.*باقي 4,000\.00/)).toBeInTheDocument()
    expect(within(screen.getByTestId('slip-net')).getByText(/3,530\.00/)).toBeInTheDocument()
    // A draft is not sent, and a manual line can be removed.
    expect(screen.queryByRole('button', { name: 'إرسال' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /حذف: مكافأة: extra class/ })).toBeInTheDocument()
  })

  it('a blocker is said in words, and nothing can be approved', async () => {
    slip = slipOf({ blockers: ['no_base'], lines: [], canApprove: false })
    open()
    expect(await screen.findByRole('alert')).toHaveTextContent('لم يُسجَّل مرتب لهذا الشخص بعد.')
    expect(screen.queryByRole('button', { name: 'اعتماد' })).not.toBeInTheDocument()
  })

  it('ticking KPI sends the input; approving sends the month', async () => {
    on('PUT', /\/slips\/teacher\/t-1\/kpi$/, () => json({ month: MONTH, locked: false, slip }))
    on('POST', /\/slips\/teacher\/t-1\/approve$/, () => json({ month: MONTH, locked: false, slip: approved() }))
    open()
    await userEvent.click(await screen.findByRole('checkbox', { name: /تحقق الـ KPI/ }))
    await waitFor(() => expect(calls('PUT', /\/kpi$/)).toHaveLength(1))
    expect(bodyOf(calls('PUT', /\/kpi$/)[0])).toEqual({ month: MONTH, kpiHit: false })
    await userEvent.click(screen.getByRole('button', { name: 'اعتماد' }))
    await waitFor(() => expect(calls('POST', /\/approve$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/approve$/)[0])).toEqual({ month: MONTH })
  })

  it('إلغاء الاعتماد is the owner\'s, needs a reason, and sends it', async () => {
    slip = approved()
    on('POST', /\/slips\/teacher\/t-1\/unapprove$/, () => json({ month: MONTH, locked: false, slip: slipOf() }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'إلغاء الاعتماد' }))
    const dialog = await screen.findByRole('dialog')
    const confirm = within(dialog).getByRole('button', { name: 'إلغاء الاعتماد' })
    expect(confirm).toBeDisabled()
    await userEvent.type(within(dialog).getByLabelText('السبب'), 'wrong hours')
    await userEvent.click(confirm)
    await waitFor(() => expect(calls('POST', /\/unapprove$/)).toHaveLength(1))
    expect(bodyOf(calls('POST', /\/unapprove$/)[0])).toEqual({ month: MONTH, reason: 'wrong hours' })
  })

  it('a person who may not take an approval back is not offered it', async () => {
    slip = approved({ canUnapprove: false })
    open()
    await screen.findByTestId('slip-lines')
    expect(screen.queryByRole('button', { name: 'إلغاء الاعتماد' })).not.toBeInTheDocument()
  })

  it('إرسال: the image goes into the private chat the server opened, with the server\'s text, and the result is said', async () => {
    slip = approved()
    on('POST', /\/slips\/teacher\/t-1\/send\/open$/, () => json({ conversationId: 'c-1', text: 'نص الرسالة' }))
    on('POST', /\/conversations\/c-1\/messages\/attachments\/authorize$/, () => json({ objectKey: 'conversations/c-1/k1', uploadUrl: 'https://storage.test/put/k1', method: 'PUT', expiresAt: '2030-01-01T00:00:00Z' }))
    on('PUT', /^https:\/\/storage\.test\/put\/k1$/, () => new Response(null, { status: 201 }))
    on('POST', /\/slips\/teacher\/t-1\/send$/, () => json({ conversationId: 'c-1', messageId: 'm-1' }))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'إرسال' }))
    expect(await screen.findByText('أُرسلت إلى Teacher One في محادثته الخاصة.')).toBeInTheDocument()
    expect(bodyOf(calls('POST', /\/send\/open$/)[0])).toEqual({ month: MONTH })
    const send = bodyOf(calls('POST', /\/slips\/teacher\/t-1\/send$/)[0])
    expect(send).toMatchObject({ month: MONTH, attachment: { objectKey: 'conversations/c-1/k1', mimeType: 'image/png', width: 1560, height: 1800 } })
    expect(typeof send.clientMessageId).toBe('string')
    expect(send.attachment.byteSize).toBeGreaterThan(0)
    // The text is the server's own: the client never builds it.
    expect(JSON.stringify(send)).not.toContain('السلام')
  })

  it('a failed send says nothing was posted', async () => {
    slip = approved()
    on('POST', /\/send\/open$/, () => json({ error: { code: 'FINANCE_FORBIDDEN', message: 'no' } }, 403))
    open()
    await userEvent.click(await screen.findByRole('button', { name: 'إرسال' }))
    expect(await screen.findByText('تعذّر الإرسال. لم تُنشر أي رسالة.')).toBeInTheDocument()
    expect(calls('POST', /\/slips\/teacher\/t-1\/send$/)).toHaveLength(0)
  })
})
