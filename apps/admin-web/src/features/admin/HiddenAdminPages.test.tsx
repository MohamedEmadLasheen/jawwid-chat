import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useLocation } from 'react-router-dom'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { tokenStore } from '@/core/auth/tokens'
import { SearchPalette } from '@/features/search/SearchPalette'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ADMIN_SECTIONS, FINANCE_SETTINGS_PATH, adminSectionPath, isUnfinishedAdminSection } from './sections'

/**
 * The owner's decision (2026-12): the unfinished Admin & Settings pages are hidden for everyone, the super admin
 * included, behind VITE_SHOW_UNFINISHED_ADMIN_PAGES (off). Accounts settings moved to Finance as Finance settings.
 */

const HIDDEN = ADMIN_SECTIONS.filter(isUnfinishedAdminSection).map((s) => s.key)
const superAdmin = makeStaff({ id: 'owner_o', name: 'Owner O', role: 'super_admin' })
const manager = makeStaff({ id: 'staff_m', name: 'Manager M', role: 'manager', permissions: [] })

function mockFetch() {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
    new Response(JSON.stringify({ error: { code: 'NOT_FOUND', message: 'not found' } }), { status: 404, headers: { 'Content-Type': 'application/json' } }),
  )
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

beforeEach(() => {
  localStorage.clear()
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  tokenStore.clear()
})

describe('hidden unfinished admin pages (flag off)', () => {
  it('names exactly the unbuilt sections', () => {
    expect([...HIDDEN].sort()).toEqual(['academy', 'approvals', 'audit', 'forms', 'integrations', 'quality', 'whatsapp'])
  })

  it('leaves them, and the whole Admin & Settings section, out of the super admin\'s navigation', () => {
    const destinations = destinationsFor('super_admin')
    expect(destinations.map((d) => d.key)).not.toContain('admin')
    const paths = destinations.flatMap((d) => entriesOf(d).map((e) => e.path))
    for (const key of HIDDEN) expect(paths, key).not.toContain(adminSectionPath(key))
    expect(paths).not.toContain('/admin/settings')
  })

  it('shows them again with the flag on', () => {
    vi.stubEnv('VITE_SHOW_UNFINISHED_ADMIN_PAGES', 'true')
    const destinations = destinationsFor('super_admin')
    expect(destinations.map((d) => d.key)).toContain('admin')
    const paths = destinations.flatMap((d) => entriesOf(d).map((e) => e.path))
    for (const key of HIDDEN) expect(paths, key).toContain(adminSectionPath(key))
  })

  it('moves Accounts settings under Finance as Finance settings, last, with the same super-admin-only listing', () => {
    const finance = destinationsFor('super_admin').find((d) => d.key === 'finance')!
    const last = entriesOf(finance).at(-1)!
    expect(last.path).toBe(FINANCE_SETTINGS_PATH)
    expect(last.label).toEqual({ text: { en: 'Finance settings', ar: 'إعدادات المالية' } })
    for (const role of ['manager', 'admin', 'coverage', 'finance'] as const) {
      const paths = destinationsFor(role, { billingReader: true, moneyIn: true, moneyOut: true } as never).flatMap((d) => entriesOf(d).map((e) => e.path))
      expect(paths, role).not.toContain(FINANCE_SETTINGS_PATH)
    }
  })

  it.each(HIDDEN)('/admin/%s answers "not available" and requests nothing', async (key) => {
    const fetchMock = mockFetch()
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: `/admin/${key}`, locale: 'ar' })
    const page = await screen.findByTestId('section-unavailable')
    expect(page).toHaveTextContent('هذه الصفحة غير متاحة حاليًا.')
    expect(screen.queryByTestId('development-placeholder')).not.toBeInTheDocument()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/admin/'))).toBe(false)
  })

  it('with the flag on, a hidden URL shows its page again', async () => {
    vi.stubEnv('VITE_SHOW_UNFINISHED_ADMIN_PAGES', 'true')
    mockFetch()
    renderWithProviders(<AppRoutes />, { staff: superAdmin, route: '/admin/quality' })
    expect(await screen.findByTestId('development-placeholder')).toBeInTheDocument()
    expect(screen.queryByTestId('section-unavailable')).not.toBeInTheDocument()
  })

  it('redirects the old /admin/settings link to Finance settings, keeping the query', async () => {
    mockFetch()
    renderWithProviders(<><AppRoutes /><Where /></>, { staff: superAdmin, route: '/admin/settings?x=1' })
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe(`${FINANCE_SETTINGS_PATH}?x=1`))
  })

  it('redirects /admin/reports (the duplicate Reports & analytics) to the Teachers Statistics tab', async () => {
    mockFetch()
    renderWithProviders(<><AppRoutes /><Where /></>, { staff: superAdmin, route: '/admin/reports' })
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/teachers'))
  })

  it('lists Statistics under People > Teachers for the super admin, current on /teachers only', () => {
    const people = destinationsFor('super_admin').find((d) => d.key === 'people')!
    const teachers = people.groups.find((g) => g.key === 'teachers')!
    expect(teachers.entries.map((e) => e.path)).toEqual(['/admin/teachers', '/teachers', '/admin/teacher-attendance', '/moderation'])
    expect(teachers.entries[1]!.label).toEqual({ text: { en: 'Statistics', ar: 'الإحصائيات' } })
  })

  it('keeps Finance settings for the super admin only', async () => {
    mockFetch()
    renderWithProviders(<AppRoutes />, { staff: manager, route: FINANCE_SETTINGS_PATH })
    expect(await screen.findByRole('alert')).toBeInTheDocument()
  })

  it('the Cmd+K search offers none of the hidden pages, and offers Finance settings', async () => {
    mockFetch()
    renderWithProviders(<SearchPalette onClose={() => {}} />, { staff: superAdmin, locale: 'en' })
    const input = screen.getByRole('combobox')
    for (const name of ['Quality', 'Academy operations', 'Forms', 'Integrations', 'Approvals', 'Audit', 'WhatsApp']) {
      await userEvent.clear(input)
      await userEvent.type(input, name)
      expect(within(screen.getByRole('dialog')).queryByText(new RegExp(name, 'i')), name).toBeNull()
    }
    await userEvent.clear(input)
    await userEvent.type(input, 'Finance settings')
    expect(await within(screen.getByRole('dialog')).findByText(/Finance settings/)).toBeInTheDocument()
  })
})
