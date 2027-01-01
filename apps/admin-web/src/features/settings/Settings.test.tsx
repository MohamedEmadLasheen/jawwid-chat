import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useLocation } from 'react-router-dom'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { SETTINGS_SECTIONS } from './sections'

/** The Settings page: six sections, a list on a phone and sections beside content on a laptop, each person's own sections, old addresses. */

const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const opsManager = makeStaff({ id: 'ops_m', name: 'Ops M', role: 'manager' })
const plain = makeStaff({ id: 'adm_a', name: 'Admin A', role: 'admin' })

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const BILLING = (canEdit: boolean) => ({
  canEdit, cardConfigured: false, cardAvailable: false, cardPaused: false, webhookConfigured: false,
  bankAccount: null, invoiceIssuer: null, reminders: [],
})
const GREETINGS = (enabled: boolean) => ({
  enabled,
  canEdit: true,
  templates: [
    { key: 'occasion_birthday', locale: 'ar', title: 'كل سنة وأنت طيب', body: 'من جَوِّد: كل سنة وأنت طيب يا {name}', version: 3, placeholders: ['name', 'sender'] },
    { key: 'occasion_birthday', locale: 'en', title: 'Happy birthday', body: 'From Jawwid: happy birthday {name}', version: 3, placeholders: ['name', 'sender'] },
    { key: 'occasion_anniversary', locale: 'ar', title: 'ذكرى انضمامك', body: 'بقالك {duration} معانا يا {name}', version: 2, placeholders: ['name', 'sender', 'duration', 'years'] },
    { key: 'occasion_anniversary', locale: 'en', title: 'Join anniversary', body: '{duration} with us, {name}', version: 2, placeholders: ['name', 'sender', 'duration', 'years'] },
  ],
})

function server(opts: { billingEdit?: boolean; greetingsOn?: boolean } = {}) {
  const calls: { method: string; path: string; body: unknown }[] = []
  const fn = vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), 'http://x').pathname.replace(/^.*\/api\/v1/, '')
    const method = (init?.method ?? 'GET').toUpperCase()
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body })
    const key = `${method} ${path}`
    if (key === 'GET /instalments/access') return json({ billingReader: true })
    if (key === 'GET /billing/settings') return json(BILLING(opts.billingEdit === true))
    if (key === 'GET /finance/overview') return json({ reportingCurrency: 'USD', booksStartDate: null, approvalLimit: '500', departments: [{ key: 'q', nameAr: 'ق', nameEn: 'Q' }], moneyLines: [], rates: { today: '2026-12-26', fixed: [], egp: null, egpHistory: [] }, lockedMonths: [] })
    if (key === 'GET /app-update/settings') return json({ ios: { version: '1.0.4', type: 'normal' }, android: { version: '', type: 'normal' } })
    if (key === 'GET /org-settings/contact-shield') return json({ mode: 'monitor', allowlist: { emails: [], phones: [] }, lessonLink: 'https://zoom.example/lesson' })
    if (key === 'GET /occasions/settings') return json(GREETINGS(opts.greetingsOn !== false))
    if (key === 'PATCH /occasions/settings') return json({ enabled: (body as { enabled: boolean }).enabled })
    if (key === 'PUT /occasions/templates/occasion_birthday/ar') return json({ ...GREETINGS(true).templates[0], ...(body as object), version: 4 })
    return json({ error: { code: 'NOT_FOUND', message: key } }, 404)
  })
  return Object.assign(fn, { calls })
}

function viewport(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    const max = /max-width:\s*(\d+)px/.exec(query)
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1])) && Boolean(min || max)
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }
  })
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}
const render = (route: string, staff = superAdmin, locale: 'en' | 'ar' = 'ar') =>
  renderWithProviders(<><AppRoutes /><Where /></>, { staff, route, locale })

beforeEach(() => {
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
  viewport(390)
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('Settings: the six sections', () => {
  it('has exactly six sections, none about payroll, each with an icon, a name and one line', () => {
    expect(SETTINGS_SECTIONS.map((s) => s.key)).toEqual(['app-update', 'app-top-bars', 'finance', 'payments', 'contact-shield', 'greetings'])
    for (const s of SETTINGS_SECTIONS) {
      expect(s.icon).toBeTruthy()
      expect(s.label.ar.length).toBeGreaterThan(5)
      expect(s.purpose.ar.length).toBeGreaterThan(10)
      expect(`${s.label.ar}${s.purpose.ar}${s.label.en}${s.purpose.en}`).not.toMatch(/مرتب|salary|payroll|deduction|خصم|bonus|مكافآ/i)
    }
  })

  it('phone: a simple list of the six sections; a tap opens one; the way back is the list', async () => {
    vi.stubGlobal('fetch', server())
    render('/settings')
    const list = await screen.findByRole('navigation', { name: 'أقسام الإعدادات' })
    const links = within(list).getAllByRole('link')
    expect(links.map((l) => l.getAttribute('href'))).toEqual(['/settings/app-update', '/settings/app-top-bars', '/settings/finance', '/settings/payments', '/settings/contact-shield', '/settings/greetings'])
    expect(within(list).getByText('إعدادات تحديث التطبيق')).toBeInTheDocument()
    expect(within(list).getByText('إعدادات المالية')).toBeInTheDocument()
    await userEvent.click(within(list).getByText('إعدادات المالية'))
    expect(await screen.findByRole('heading', { level: 1, name: 'إعدادات المالية' })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'أقسام الإعدادات' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('link', { name: /كل الإعدادات/ }))
    expect(await screen.findByRole('navigation', { name: 'أقسام الإعدادات' })).toBeInTheDocument()
  })

  it('laptop: the sections stay on the side and the first one opens beside them', async () => {
    viewport(1440)
    vi.stubGlobal('fetch', server())
    render('/settings')
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/settings/app-update'))
    expect(await screen.findByRole('navigation', { name: 'أقسام الإعدادات' })).toBeInTheDocument()
    expect(await screen.findByRole('heading', { level: 2, name: 'إعدادات تحديث التطبيق' })).toBeInTheDocument()
    expect(await screen.findByDisplayValue('1.0.4')).toBeInTheDocument()
  })

  it('app update: iPhone and Android rows with the "save only after it can be downloaded" hint', async () => {
    vi.stubGlobal('fetch', server())
    render('/settings/app-update')
    expect(await screen.findByTestId('app-update-store-hint')).toHaveTextContent('متاحة للتحميل من المتجر')
    expect(await screen.findByText('آيفون')).toBeInTheDocument()
    expect(screen.getByText('أندرويد')).toBeInTheDocument()
  })

  it('finance: the four used settings, each with a line, and no approval limit or departments list', async () => {
    vi.stubGlobal('fetch', server())
    render('/settings/finance', superAdmin, 'en')
    for (const h of ['Books start date', 'Month lock', 'Exchange rates', 'Money lines']) {
      expect(await screen.findByRole('heading', { level: 2, name: h })).toBeInTheDocument()
    }
    expect(screen.queryByText('Approval limit')).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Departments' })).not.toBeInTheDocument()
  })
})

describe('Settings: who sees what', () => {
  it('the super admin has the menu item; the Operations manager only when the server lets them edit payments; nobody else', async () => {
    expect(entriesOf(destinationsFor('super_admin').find((d) => d.key === 'settings')!).map((e) => e.path)).toEqual(['/settings'])
    vi.stubGlobal('fetch', server({ billingEdit: true }))
    render('/settings', opsManager)
    const list = await screen.findByRole('navigation', { name: 'أقسام الإعدادات' })
    expect(within(list).getAllByRole('link').map((l) => l.getAttribute('href'))).toEqual(['/settings/payments'])
    expect(await screen.findByText('إعدادات المدفوعات')).toBeInTheDocument()
  })

  it('someone the server does not let edit anything is refused, and a section that is not theirs goes back to their list', async () => {
    vi.stubGlobal('fetch', server({ billingEdit: false }))
    const a = render('/settings/finance', plain)
    expect(await screen.findByRole('alert')).toBeInTheDocument()
    a.unmount()
    vi.stubGlobal('fetch', server({ billingEdit: true }))
    render('/settings/finance', opsManager)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/settings'))
    expect(await screen.findByRole('navigation', { name: 'أقسام الإعدادات' })).toBeInTheDocument()
  })
})

describe('Settings: the old addresses', () => {
  it.each([
    ['/finance/settings', '/settings/finance'],
    ['/admin/settings', '/settings/finance'],
  ])('%s redirects to %s', async (from, to) => {
    vi.stubGlobal('fetch', server())
    render(from)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(to))
    expect(await screen.findByRole('heading', { level: 1, name: 'إعدادات المالية' })).toBeInTheDocument()
  })

  it('/payments?tab=settings lands on the payment settings, /settings/contact-shield stays where it was', async () => {
    vi.stubGlobal('fetch', server({ billingEdit: true }))
    const a = render('/payments?tab=settings', opsManager)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/settings/payments'))
    a.unmount()
    vi.stubGlobal('fetch', server())
    render('/settings/contact-shield')
    expect(await screen.findByRole('heading', { level: 1, name: 'حماية التواصل ورابط الحصة' })).toBeInTheDocument()
    // What is saved is what is shown: the mode and the lesson link as the server holds them.
    expect(await screen.findByDisplayValue('https://zoom.example/lesson')).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /مراقبة/ })).toBeChecked()
  })
})

describe('Settings > Greetings: live values are read, never reset', () => {
  it('opening the page changes nothing: the switch shows ON as the server holds it, the texts are the live ones, and no write is sent', async () => {
    const f = server({ greetingsOn: true })
    vi.stubGlobal('fetch', f)
    render('/settings/greetings')
    expect(await screen.findByTestId('greetings-state')).toHaveTextContent('شغّالة')
    expect(screen.getByDisplayValue('كل سنة وأنت طيب')).toBeInTheDocument()
    expect(screen.getByDisplayValue('Happy birthday')).toBeInTheDocument()
    expect(f.calls.filter((c) => c.method !== 'GET')).toEqual([])
    // A text with no edit cannot be saved.
    for (const b of screen.getAllByRole('button', { name: 'حفظ النص' })) expect(b).toBeDisabled()
  })

  it('turning off asks first, sends exactly { enabled: false }, and leaves the texts alone', async () => {
    const f = server({ greetingsOn: true })
    vi.stubGlobal('fetch', f)
    render('/settings/greetings')
    await userEvent.click(await screen.findByRole('button', { name: 'إيقاف' }))
    expect(f.calls.filter((c) => c.method !== 'GET')).toEqual([])
    await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'أيوه، إيقاف' }))
    await waitFor(() => expect(f.calls.filter((c) => c.method === 'PATCH')).toEqual([{ method: 'PATCH', path: '/occasions/settings', body: { enabled: false } }]))
    expect(await screen.findByText('مقفولة: مفيش تهاني بتتبعت.')).toBeInTheDocument()
    expect(f.calls.some((c) => c.method === 'PUT')).toBe(false)
  })

  it('an edited text is saved with its own title and body only', async () => {
    const f = server({ greetingsOn: true })
    vi.stubGlobal('fetch', f)
    render('/settings/greetings')
    const body = await screen.findByDisplayValue('من جَوِّد: كل سنة وأنت طيب يا {name}')
    fireEvent.change(body, { target: { value: 'من جَوِّد: كل سنة وأنت طيب يا {name} 🎂' } })
    const form = body.closest('form')!
    await userEvent.click(within(form).getByRole('button', { name: 'حفظ النص' }))
    await waitFor(() => expect(f.calls.filter((c) => c.method === 'PUT')).toHaveLength(1))
    expect(f.calls.find((c) => c.method === 'PUT')).toEqual({ method: 'PUT', path: '/occasions/templates/occasion_birthday/ar', body: { title: 'كل سنة وأنت طيب', body: 'من جَوِّد: كل سنة وأنت طيب يا {name} 🎂' } })
    expect(f.calls.some((c) => c.method === 'PATCH')).toBe(false)
  })
})
