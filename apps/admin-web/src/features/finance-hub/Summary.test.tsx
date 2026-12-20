import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { AcademySummary, DeptList, DeptSummary, PayDept, PayrollEngineAccess, SummaryMetric } from '@/features/payroll-engine/api'
import { earlierMonths } from './SummaryParts'

/** PD-88: the payroll summaries are the owner's alone. The owner sees the academy total and a ملخص sub-tab per department; a manager and a Teachers Supervision member see neither and never ask for them. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let calls: Array<{ method: string; url: string }>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const MONTH = '2026-11'
const PREV = '2026-10'

const m = (value: number, other: number | null = null): SummaryMetric => {
  if (other === null) return { value, other: null, diff: null, diffPct: null }
  return { value, other, diff: value - other, diffPct: other === 0 ? null : Math.round(((value - other) / Math.abs(other)) * 1000) / 10 }
}
const statuses = (cmp: boolean) => ({ draft: m(1, cmp ? 2 : null), submitted: m(0, cmp ? 0 : null), approved: m(1, cmp ? 1 : null), paid: m(1, cmp ? 0 : null) })
const academy = (cmp: boolean): AcademySummary => ({
  month: MONTH, compareMonth: cmp ? PREV : null, people: m(8, cmp ? 7 : null), total: m(366200000, cmp ? 369500000 : null), statuses: statuses(cmp),
  departments: (['teaching', 'sales', 'operations', 'supervision', 'marketing'] as const).map((dept) => ({ dept, people: m(1), total: m(100) })), noRate: 0,
})
const ops = (cmp: boolean): DeptSummary => ({
  month: MONTH, compareMonth: cmp ? PREV : null, dept: 'operations', people: m(3, cmp ? 3 : null), total: m(159700000, cmp ? 163000000 : null),
  base: m(160000000, cmp ? 160000000 : null), itemsTotal: m(-300000, cmp ? 3000000 : null), other: m(0, cmp ? 0 : null), statuses: statuses(cmp), hours: null, noRate: 0,
  items: [
    { key: 'item:a', name: 'اشتراك 3 شهور', kind: 'bonus', source: 'item', count: m(4, cmp ? 1 : null), amount: m(20000, cmp ? 4000 : null) },
    { key: 'item:b', name: 'معسكر', kind: 'bonus', source: 'item', count: m(0, cmp ? 2 : null), amount: m(0, cmp ? 6000 : null) },
    { key: 'item:c', name: 'دورة', kind: 'bonus', source: 'item', count: m(2, cmp ? 0 : null), amount: m(5000, cmp ? 0 : null) },
    { key: 'adhoc:deduction:خصم 200 ج.م', name: 'خصم 200 ج.م', kind: 'deduction', source: 'adhoc', count: m(2, cmp ? 0 : null), amount: m(40000, cmp ? 0 : null) },
  ],
})
const teaching = (cmp: boolean): DeptSummary => ({
  ...ops(cmp), dept: 'teaching', items: [], hours: { taught: m(11700, cmp ? 9000 : null), paid: m(9000, cmp ? 9000 : null) },
})
const list = (dept: PayDept): DeptList => ({
  month: MONTH, dept, locked: false, slips: [], candidates: [], departments: [],
  totals: { approvedUsdMinor: 0, draftCount: 0, submittedCount: 0, approvedCount: 0, paidCount: 0, sentCount: 0 },
})

const open = (staff: ReturnType<typeof makeStaff>, access: PayrollEngineAccess, query = '') => {
  on('GET', /\/payroll-engine\/access$/, () => json(access))
  return renderWithProviders(<AppRoutes />, { staff, route: `/finance?tab=payroll&month=${MONTH}${query}`, locale: 'ar' })
}
const summaryCalls = () => calls.filter((c) => c.url.includes('/payroll-engine/summary'))

beforeEach(() => {
  routes = []
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ method, url })
    for (const [pattern, mm, handler] of routes) if (mm === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-tabs\/access$/, () => json({ enabled: true, tabs: [] }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: false }))
  on('GET', /\/month-result\/access$/, () => json({ enabled: false }))
  on('GET', /\/money-in\/access$/, () => json({ enabled: false }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: false }))
  on('GET', /\/payroll-engine\/rate\?/, () => json({ rate: null, canOverride: false }))
  on('GET', /\/payroll-engine\/departments\/(\w+)\?/, (u) => json(list(/departments\/(\w+)\?/.exec(u)![1] as PayDept)))
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const ownerAccess: PayrollEngineAccess = {
  enabled: true, isOwner: true, canSubmit: false,
  departments: (['teaching', 'sales', 'operations', 'supervision', 'marketing'] as const).map((dept) => ({ dept, canInput: true, canApprove: true })),
}
const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })

describe('the owner', () => {
  it('sees the academy total with the draft / approved / paid counts at the top of the payroll tab', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, () => json(academy(false)))
    open(owner, ownerAccess, '&dept=operations')
    const card = await screen.findByTestId('fh-academy-total')
    expect(await within(card).findByText('إجمالي المرتبات')).toBeInTheDocument()
    expect(within(card).getByText(/3,662,000\.00/)).toBeInTheDocument()
    const states = within(card).getByTestId('fh-sum-statuses')
    for (const label of ['مسودة', 'عند المالك', 'معتمد', 'مدفوع']) expect(within(states).getByText(label)).toBeInTheDocument()
    expect(within(card).queryByTestId('fh-delta')).toBeNull() // no month to compare with yet
  })

  it('opens ملخص in a department: every item with its count and EGP total, built from what the server sends', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, () => json(academy(false)))
    on('GET', /\/payroll-engine\/summary\/operations\?/, () => json(ops(false)))
    open(owner, ownerAccess, '&dept=operations')
    await screen.findByTestId('fh-academy-total')
    await userEvent.click(screen.getByRole('button', { name: 'ملخص' }))
    const items = await screen.findByTestId('fh-sum-items')
    for (const name of ['اشتراك 3 شهور', 'معسكر', 'دورة', 'خصم 200 ج.م']) expect(within(items).getByText(name)).toBeInTheDocument()
    const adhoc = within(items).getByText('خصم 200 ج.م').closest('li')!
    expect(within(adhoc).getByText('بند لشخص واحد')).toBeInTheDocument()
    expect(within(adhoc).getByText('2')).toBeInTheDocument()
    expect(within(adhoc).getByText(/400\.00/)).toBeInTheDocument()
    expect(screen.queryByTestId('fh-hours')).toBeNull()
    expect(summaryCalls().some((c) => /summary\/operations\?/.test(c.url) && !c.url.includes('compare'))).toBe(true)
  })

  it('compares with any earlier month: the other value and an up / down chip with amount and percent; against 0 the percent is a dash', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, (u) => json(academy(u.includes(`compare=${PREV}`))))
    on('GET', /\/payroll-engine\/summary\/operations\?/, (u) => json(ops(u.includes(`compare=${PREV}`))))
    open(owner, ownerAccess, `&dept=operations&view=summary&compare=${PREV}`)
    const items = await screen.findByTestId('fh-sum-items')
    const row = (name: string) => within(items).getByText(name).closest('li')!
    const three = within(row('اشتراك 3 شهور')).getAllByTestId('fh-delta')
    expect(three).toHaveLength(2)
    expect(three[0]!).toHaveTextContent('+3')
    expect(three[0]!).toHaveTextContent('+300%')
    expect(three[0]!.querySelector('.fh-chip--up')).not.toBeNull()
    const camp = within(row('معسكر')).getAllByTestId('fh-delta')
    expect(camp[0]!.querySelector('.fh-chip--down')).not.toBeNull()
    expect(camp[0]!).toHaveTextContent('-100%')
    const course = within(row('دورة')).getAllByTestId('fh-delta')
    expect(course[0]!).toHaveTextContent('+2 · —')
    expect(course[0]!.textContent).not.toMatch(/NaN|Infinity/)
    expect(await screen.findByTestId('fh-comparing')).toHaveTextContent('أكتوبر 2026')
    expect(within(screen.getByTestId('fh-academy-total')).getAllByTestId('fh-delta').length).toBeGreaterThan(0)
  })

  it('the compare picker offers earlier months only, and choosing one puts it in the address and asks for it', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, (u) => json(academy(u.includes('compare='))))
    open(owner, ownerAccess, '&dept=operations')
    const card = await screen.findByTestId('fh-academy-total')
    const picker = await within(card).findByRole('combobox', { name: 'قارن مع' })
    await userEvent.click(picker)
    expect(screen.queryByRole('option', { name: 'نوفمبر 2026' })).toBeNull()
    expect(screen.queryByRole('option', { name: 'ديسمبر 2026' })).toBeNull()
    await userEvent.click(await screen.findByRole('option', { name: 'أكتوبر 2026' }))
    await waitFor(() => expect(summaryCalls().some((c) => c.url.includes(`compare=${PREV}`))).toBe(true))
  })

  it('the teachers summary shows hours taught, hours paid and no items', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, () => json(academy(false)))
    on('GET', /\/payroll-engine\/summary\/teaching\?/, () => json(teaching(true)))
    open(owner, ownerAccess, `&dept=teaching&view=summary&compare=${PREV}`)
    const hours = await screen.findByTestId('fh-hours')
    expect(within(hours).getByText('ساعات التدريس الفعلية').parentElement).toHaveTextContent('195')
    expect(within(hours).getByText('الساعات المدفوعة (دروس لها تقرير)').parentElement).toHaveTextContent('150')
    expect(screen.queryByTestId('fh-sum-items')).toBeNull()
  })

  it('an empty department says so instead of an empty page', async () => {
    on('GET', /\/payroll-engine\/summary\/academy\?/, () => json(academy(false)))
    on('GET', /\/payroll-engine\/summary\/sales\?/, () => json({ ...ops(false), dept: 'sales', items: [] }))
    open(owner, ownerAccess, '&dept=sales&view=summary')
    expect(await screen.findByText('لا توجد بنود لهذا القسم بعد.')).toBeInTheDocument()
  })
})

describe('earlierMonths', () => {
  it('lists the months before the given one, across a year boundary, never the month itself', () => {
    expect(earlierMonths('2026-02', 3)).toEqual(['2026-01', '2025-12', '2025-11'])
    expect(earlierMonths('2026-11', 36)).toHaveLength(36)
    expect(earlierMonths('2026-11')).not.toContain('2026-11')
  })
})

describe.each([
  ['a department manager', makeStaff({ id: 'm-1', name: 'Ops Manager', role: 'manager' }), { enabled: true, isOwner: false, canSubmit: true, departments: [{ dept: 'operations' as const, canInput: true, canApprove: false }] }],
  ['a Teachers Supervision member', makeStaff({ id: 'a-1', name: 'Supervisor', role: 'admin' }), { enabled: true, isOwner: false, canSubmit: false, departments: [{ dept: 'teaching' as const, canInput: true, canApprove: false }] }],
])('%s', (_label, who, access) => {
  it('sees no academy total and no ملخص tab, and the app never asks for a summary (even with the owner\'s address typed in)', async () => {
    on('GET', /\/payroll-engine\/summary\//, () => json({ error: { code: 'COMM.FINANCE_FORBIDDEN', message: 'forbidden' } }, 403))
    open(who, access as PayrollEngineAccess, `&view=summary&compare=${PREV}`)
    await waitFor(() => expect(calls.some((c) => /\/payroll-engine\/departments\//.test(c.url))).toBe(true))
    expect(screen.queryByTestId('fh-academy-total')).toBeNull()
    expect(screen.queryByTestId('fh-dept-summary')).toBeNull()
    expect(screen.queryByRole('button', { name: 'ملخص' })).toBeNull()
    expect(screen.queryByText('إجمالي مرتبات الأكاديمية')).toBeNull()
    expect(summaryCalls()).toEqual([])
  })
})
