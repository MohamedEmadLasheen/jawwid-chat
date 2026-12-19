import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { destinationsFor, entriesOf } from '@/app/navigation'
import { useLocation } from 'react-router-dom'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'

/** الأقساط، المدفوعات، الفلوس الداخلة: one page, exactly three tabs, one menu item; the old addresses land on their tab. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let access: { billingReader: boolean; moneyIn: boolean }
const owner = makeStaff({ id: 's-1', name: 'Jawwid Management', role: 'super_admin' })
const manager = makeStaff({ id: 's-2', name: 'Ops Manager', role: 'manager' })

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

beforeEach(() => {
  access = { billingReader: true, moneyIn: true }
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input)
    if (/\/instalments\/access$/.test(url)) return json({ billingReader: access.billingReader })
    if (/\/money-in\/access$/.test(url)) return json({ enabled: access.moneyIn, canManage: false })
    if (/\/money-in\/unmatched/.test(url)) return json({ rows: [] })
    if (/\/money-in(\?|$)/.test(url)) return json({ month: '2026-11', booksStarted: true, rows: [], totals: { usdMinor: 0, count: 0, sales: { usdMinor: 0, count: 0 }, operations: { usdMinor: 0, count: 0 } } })
    return json({ error: { code: 'unrouted', message: `no mock for ${url}` } }, 404)
  }))
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const strip = () => screen.findByRole('group', { name: 'أقسام مدفوعات أولياء الأمور' })
const open = (route: string, staff = manager) => renderWithProviders(<><AppRoutes /><Where /></>, { staff, route, locale: 'ar' })

describe('parent money: one page', () => {
  it('has exactly the three tabs, named as before, and opens on المدفوعات', async () => {
    open('/payments')
    await waitFor(async () => expect(within(await strip()).getAllByRole('button').map((b) => b.textContent)).toEqual(['الأقساط', 'المدفوعات', 'الفلوس الداخلة']))
    expect(within(await strip()).getByRole('button', { name: 'المدفوعات' })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('button', { name: 'الفلوس الداخلة', pressed: true })).not.toBeInTheDocument()
  })

  it('switching tabs changes ?section= and shows that page', async () => {
    open('/payments')
    await userEvent.click(within(await strip()).getByRole('button', { name: 'الأقساط' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments?section=instalments'))
    expect(await screen.findByRole('heading', { level: 1, name: /الأقساط/ })).toBeInTheDocument()
    await userEvent.click(within(await strip()).getByRole('button', { name: 'الفلوس الداخلة' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments?section=income'))
    expect(await screen.findByRole('heading', { level: 1, name: 'الفلوس الداخلة' })).toBeInTheDocument()
    await userEvent.click(within(await strip()).getByRole('button', { name: 'المدفوعات' }))
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments'))
  })

  it('the old addresses land on their tab', async () => {
    const a = open('/instalments?responsible=none')
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments?responsible=none&section=instalments'))
    expect(within(await strip()).getByRole('button', { name: 'الأقساط' })).toHaveAttribute('aria-pressed', 'true')
    a.unmount()
    const b = open('/money-in')
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments?section=income'))
    expect(within(await strip()).getByRole('button', { name: 'الفلوس الداخلة' })).toHaveAttribute('aria-pressed', 'true')
    b.unmount()
    // PR #759's own link: Money in as a tab of Payments.
    open('/payments?tab=income')
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments?section=income'))
  })

  it('Money in is offered only when the server enabled it, and the instalment and payment tabs only to a billing reader', async () => {
    access = { billingReader: true, moneyIn: false }
    const a = open('/payments')
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/payments'))
    await waitFor(async () => expect(within(await strip()).getAllByRole('button').map((b) => b.textContent)).toEqual(['الأقساط', 'المدفوعات']))
    a.unmount()
    // Money in only (not a billing reader): no strip, the one page is Money in.
    access = { billingReader: false, moneyIn: true }
    open('/money-in')
    expect(await screen.findByRole('heading', { level: 1, name: 'الفلوس الداخلة' })).toBeInTheDocument()
    expect(screen.queryByRole('group', { name: 'أقسام مدفوعات أولياء الأمور' })).not.toBeInTheDocument()
  })

  it('the menu has ONE item for it (no Instalments, no Money in), for the super admin too', () => {
    for (const [role, opts] of [['manager', { billingReader: true, moneyIn: true }], ['admin', { billingReader: true, moneyIn: true }], ['super_admin', { moneyIn: true }]] as const) {
      const keys = destinationsFor(role, opts).flatMap((d) => entriesOf(d).map((e) => e.key))
      expect(keys.filter((k) => ['instalments', 'payments', 'money-in'].includes(k)), role).toEqual(['payments'])
    }
    const item = destinationsFor('super_admin').flatMap(entriesOf).find((e) => e.key === 'payments')!
    expect(item.path).toBe('/admin/payments')
  })

  it('the super admin\'s old Instalments address lands on the tab', async () => {
    open('/admin/instalments', owner)
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/admin/payments?section=instalments'))
    expect(within(await strip()).getByRole('button', { name: 'الأقساط' })).toHaveAttribute('aria-pressed', 'true')
  })
})
