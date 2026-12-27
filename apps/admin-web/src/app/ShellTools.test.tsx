import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { makeStaff, renderWithProviders } from '@/test/utils'

/** Language and appearance sit at the top of the sidebar, beside the bell, not in the account menu. */
function viewport(width: number) {
  vi.stubGlobal('matchMedia', (query: string) => {
    const min = /min-width:\s*(\d+)px/.exec(query)
    const max = /max-width:\s*(\d+)px/.exec(query)
    const matches = (!min || width >= Number(min[1])) && (!max || width <= Number(max[1])) && Boolean(min || max)
    return { matches, media: query, addEventListener: () => {}, removeEventListener: () => {} }
  })
}
const staff = makeStaff({ role: 'super_admin' })
const stubFetch = () => vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } })))

describe('language and theme buttons at the top of the sidebar', () => {
  beforeEach(() => {
    localStorage.clear()
    stubFetch()
  })
  afterEach(() => vi.unstubAllGlobals())

  it('desktop rail: both sit beside the bell; the account menu keeps profile and sign out only', async () => {
    viewport(1440)
    renderWithProviders(<AppRoutes />, { staff, route: '/' })
    const side = await screen.findByRole('complementary')
    expect(within(side).getByRole('button', { name: /Appearance|المظهر/ })).toBeInTheDocument()
    expect(within(side).getByRole('button', { name: /Switch to|التحويل/ })).toBeInTheDocument()
    await userEvent.click(within(side).getByRole('button', { name: /Account|الحساب/ }))
    const items = await screen.findAllByRole('menuitem')
    expect(items).toHaveLength(2)
    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
  })

  it('below desktop: the top bar carries both', async () => {
    viewport(390)
    renderWithProviders(<AppRoutes />, { staff, route: '/' })
    await screen.findByRole('complementary', { hidden: true })
    const bar = document.querySelector<HTMLElement>('header.topbar')!
    await waitFor(() => expect(within(bar).getByRole('button', { name: /Appearance|المظهر/ })).toBeInTheDocument())
    expect(within(bar).getByRole('button', { name: /Switch to|التحويل/ })).toBeInTheDocument()
  })
})

describe('embedded in the mobile app: one bottom bar, not two', () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    stubFetch()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    sessionStorage.clear()
    window.history.replaceState({}, '', '/')
  })

  it('on a phone in a browser: the web tab bar is there and the menu button is not', async () => {
    viewport(390)
    renderWithProviders(<AppRoutes />, { staff, route: '/' })
    await screen.findByRole('navigation', { name: /Quick navigation|تنقّل سريع/ })
    expect(document.querySelector('header.topbar .topbar__menu')).toBeNull()
  })

  it('on a phone inside the app (?embedded=1): no web tab bar, and the menu opens the navigation', async () => {
    viewport(390)
    window.history.replaceState({}, '', '/?embedded=1')
    renderWithProviders(<AppRoutes />, { staff, route: '/' })
    await screen.findByRole('complementary', { hidden: true })
    await waitFor(() => expect(document.querySelector('header.topbar .topbar__menu')).not.toBeNull())
    expect(screen.queryByRole('navigation', { name: /Quick navigation|تنقّل سريع/ })).toBeNull()
  })
})
