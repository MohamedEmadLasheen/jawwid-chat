import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { DeptList, PayrollEngineAccess, SlipView } from '@/features/payroll-engine/api'

/** PD-85: the teachers list by type (بالساعة / بارت تايم / فول تايم / يحتاج إعدادًا), the subject chips, and the sent / not-sent lists. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })
const MONTH = '2026-11'

type T = NonNullable<SlipView['payee']['teacherType']>
const teacher = (id: string, name: string, teacherType: T | null, subject: string | null, sentAt: string | null = null): SlipView => ({
  key: `teacher:${id}`, month: MONTH, status: sentAt ? 'approved' : 'draft',
  payee: { kind: 'teacher', id, name, dept: 'teaching', timeKind: null, teacherType, subject },
  sentAt, currency: 'EGP', lines: [], earningsMinor: 0, deductionsMinor: 0, netMinor: 100000, blockers: [], warnings: [], kpiHit: false, usd: null, approvedAt: null, paidAt: null,
  canInput: true, canApprove: true, canUnapprove: false, canMarkPaid: false, unapprovals: [],
})
const SLIPS = [
  teacher('t-1', 'Hourly Quran', 'hourly', 'quran'),
  teacher('t-2', 'Hourly Math', 'hourly', 'math'),
  teacher('t-3', 'Hourly Unset', 'hourly', null),
  teacher('t-4', 'Part Arabic', 'part', 'arabic'),
  teacher('t-5', 'Full English', 'full', 'english'),
  teacher('t-6', 'No Terms', 'setup', 'science'),
  teacher('t-7', 'Hourly Sent', 'hourly', 'quran', '2026-12-01T10:00:00Z'),
]
const access: PayrollEngineAccess = { enabled: true, isOwner: true, departments: [{ dept: 'teaching', canInput: true, canApprove: true }] }
const names = () => screen.queryAllByRole('link', { name: /^فتح القسيمة: / }).map((l) => l.getAttribute('aria-label')!.replace(/^.*: /, ''))

beforeEach(() => {
  routes = []
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    for (const [pattern, m, handler] of routes) if (m === method && pattern.test(url)) return handler(url, init)
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
  on('GET', /\/payroll-engine\/access$/, () => json(access))
  on('GET', /\/payroll-tabs\/access$/, () => json({ enabled: true, tabs: [] }))
  on('GET', /\/money-out\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/month-result\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/money-in\/access$/, () => json({ enabled: true, canManage: true }))
  on('GET', /\/lessons\/access$/, () => json({ lessonManager: true }))
  on('GET', /\/payroll-engine\/departments\/teaching\?/, () => {
    const list: DeptList = { month: MONTH, dept: 'teaching', locked: false, slips: SLIPS, candidates: [], totals: { approvedUsdMinor: 0, draftCount: 6, approvedCount: 1, paidCount: 0, sentCount: 1 } }
    return json(list)
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const open = (search = '') => renderWithProviders(<AppRoutes />, { staff: owner, route: `/finance?tab=payroll&month=${MONTH}${search}`, locale: 'ar' })

describe('المعلمون: by type', () => {
  it('splits into بالساعة / بارت تايم / فول تايم / يحتاج إعدادًا with a count on each, and opens on the first that has people', async () => {
    open()
    const types = await screen.findByRole('group', { name: 'نوع المعلم' })
    const buttons = within(types).getAllByRole('button')
    expect(buttons.map((b) => b.textContent)).toEqual(['بالساعة3', 'بارت تايم1', 'فول تايم1', 'يحتاج إعدادًا1'])
    expect(within(types).getByRole('button', { name: /بالساعة/ })).toHaveAttribute('aria-pressed', 'true')
    expect(names()).toEqual(['Hourly Quran', 'Hourly Math', 'Hourly Unset'])
  })

  it('a tab shows only its own teachers; teachers with no terms are in يحتاج إعدادًا', async () => {
    open()
    const types = await screen.findByRole('group', { name: 'نوع المعلم' })
    await userEvent.click(within(types).getByRole('button', { name: /بارت تايم/ }))
    expect(names()).toEqual(['Part Arabic'])
    await userEvent.click(within(types).getByRole('button', { name: /يحتاج إعدادًا/ }))
    expect(names()).toEqual(['No Terms'])
  })

  it('the setup group is hidden while it is empty', async () => {
    on('GET', /\/payroll-engine\/departments\/teaching\?/, () => json({ month: MONTH, dept: 'teaching', locked: false, slips: SLIPS.filter((s) => s.payee.teacherType !== 'setup'), candidates: [], totals: { approvedUsdMinor: 0, draftCount: 5, approvedCount: 1, paidCount: 0 } }))
    open()
    const types = await screen.findByRole('group', { name: 'نوع المعلم' })
    expect(within(types).queryByRole('button', { name: /يحتاج إعدادًا/ })).not.toBeInTheDocument()
  })
})

describe('المعلمون: subject chips', () => {
  it('filter inside a type, with counts; an unset subject is counted under أخرى', async () => {
    open()
    const subjects = await screen.findByRole('group', { name: 'المادة' })
    expect(within(subjects).getAllByRole('button').map((b) => b.textContent)).toEqual(['الكل3', 'قرآن1', 'عربي0', 'ماث1', 'إنجليش0', 'ساينس0', 'أخرى1'])
    await userEvent.click(within(subjects).getByRole('button', { name: /قرآن/ }))
    expect(names()).toEqual(['Hourly Quran'])
    await userEvent.click(within(subjects).getByRole('button', { name: /أخرى/ }))
    expect(names()).toEqual(['Hourly Unset'])
    await userEvent.click(within(subjects).getByRole('button', { name: /الكل/ }))
    expect(names()).toHaveLength(3)
  })

  it('switching the type clears the subject filter', async () => {
    open('&subject=math')
    const types = await screen.findByRole('group', { name: 'نوع المعلم' })
    expect(names()).toEqual(['Hourly Math'])
    await userEvent.click(within(types).getByRole('button', { name: /فول تايم/ }))
    expect(names()).toEqual(['Full English'])
  })
})

describe('sent vs not sent', () => {
  it('a sent teacher leaves the main list and shows under تم الإرسال; both lists carry a count', async () => {
    open()
    const lists = await screen.findByRole('group', { name: 'الإرسال' })
    expect(within(lists).getAllByRole('button').map((b) => b.textContent)).toEqual(['لم يُرسل6', 'تم الإرسال1'])
    expect(names()).not.toContain('Hourly Sent')
    await userEvent.click(within(lists).getByRole('button', { name: /تم الإرسال/ }))
    expect(names()).toEqual(['Hourly Sent'])
  })

  it('a month nobody was sent in starts everyone in the main list and says so under تم الإرسال', async () => {
    on('GET', /\/payroll-engine\/departments\/teaching\?/, () => json({ month: MONTH, dept: 'teaching', locked: false, slips: SLIPS.map((s) => ({ ...s, sentAt: null })), candidates: [], totals: { approvedUsdMinor: 0, draftCount: 7, approvedCount: 0, paidCount: 0 } }))
    open()
    const lists = await screen.findByRole('group', { name: 'الإرسال' })
    expect(within(lists).getAllByRole('button').map((b) => b.textContent)).toEqual(['لم يُرسل7', 'تم الإرسال0'])
    await userEvent.click(within(lists).getByRole('button', { name: /تم الإرسال/ }))
    expect(await screen.findByText('لم تُرسل أي قسيمة هذا الشهر بعد.')).toBeInTheDocument()
  })

  it('applies to the other departments too (no type or subject chips there)', async () => {
    on('GET', /\/payroll-engine\/departments\/sales\?/, () => json({
      month: MONTH, dept: 'sales', locked: false, candidates: [],
      slips: [{ ...teacher('p-1', 'Sales One', null, null), payee: { kind: 'staff', id: 'p-1', name: 'Sales One', dept: 'sales', timeKind: null } }, { ...teacher('p-2', 'Sales Two', null, null, '2026-12-01T10:00:00Z'), payee: { kind: 'staff', id: 'p-2', name: 'Sales Two', dept: 'sales', timeKind: null } }],
      totals: { approvedUsdMinor: 0, draftCount: 1, approvedCount: 1, paidCount: 0 },
    }))
    on('GET', /\/payroll-engine\/access$/, () => json({ ...access, departments: [...access.departments, { dept: 'sales', canInput: true, canApprove: true }] }))
    open('&dept=sales')
    const lists = await screen.findByRole('group', { name: 'الإرسال' })
    expect(within(lists).getAllByRole('button').map((b) => b.textContent)).toEqual(['لم يُرسل1', 'تم الإرسال1'])
    expect(screen.queryByRole('group', { name: 'نوع المعلم' })).not.toBeInTheDocument()
    expect(names()).toEqual(['Sales One'])
  })
})
