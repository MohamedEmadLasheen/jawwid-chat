import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AppRoutes } from '@/app/AppRoutes'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { AccountSummary, PurgePreview } from './api'

/**
 * PD-73 "Delete account completely", through the real Accounts page and API client, `fetch` answered
 * at the network boundary: the menu item appears only where the server says `allowed.purge`; the dialog
 * shows the preview (invoice count and total included); the delete button waits for the typed name and a
 * reason; a blocker disables everything and says which payment. Who may delete whom, and what goes, is
 * proven server-side (apps/api pd073-account-purge.spec.ts).
 */
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)

const account = (over: Partial<AccountSummary> = {}): AccountSummary => ({
  accountId: 'a-1',
  kind: 'family',
  name: 'Parent Alpha',
  staffRole: null,
  familyName: 'Family Alpha',
  children: ['Child One'],
  status: 'active',
  hasLogin: true,
  lockedUntil: null,
  lastLoginAt: null,
  allowed: { resetPassword: true, suspend: true, reactivate: false, impersonate: false, purge: true },
  ...over,
})
const preview = (over: Partial<PurgePreview> = {}): PurgePreview => ({
  accountId: 'a-1',
  kind: 'family',
  name: 'Parent Alpha',
  tables: { account: 1, contact: 1, family: 1, learner: 1, invoice: 2, family_instalment: 3, message: 12, some_new_table: 4 },
  kept: {},
  keptTotal: 0,
  invoices: [{ currency: 'USD', count: 2, totalMinor: 15000 }],
  instalments: [{ currency: 'USD', count: 3, totalMinor: 30000, paid: 2 }],
  payments: [{ currency: 'USD', method: 'cash', count: 2, totalMinor: 15000 }],
  blockers: [],
  warnings: [],
  ...over,
})
const manager = makeStaff({ id: 's-1', name: 'Ops Manager', role: 'manager' })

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
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

async function openDialog() {
  renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts' })
  await screen.findByText('Parent Alpha')
  await userEvent.click(screen.getByRole('button', { name: 'More actions: Parent Alpha' }))
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete account completely' }))
  return screen.findByRole('dialog', { name: 'Delete Parent Alpha completely' })
}

describe('PD-73: Delete account completely', () => {
  it('is offered only where the server allows it', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account({ allowed: { resetPassword: true, suspend: true, reactivate: false, impersonate: false } })], truncated: false }))
    renderWithProviders(<AppRoutes />, { staff: manager, route: '/accounts' })
    await screen.findByText('Parent Alpha')
    await userEvent.click(screen.getByRole('button', { name: 'More actions: Parent Alpha' }))
    expect(screen.queryByRole('menuitem', { name: 'Delete account completely' })).not.toBeInTheDocument()
  })

  it('shows what will be deleted with the invoice count and total, and deletes only after the name and a reason are typed', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account()], truncated: false }))
    on('GET', /\/admin\/accounts\/a-1\/purge-preview$/, () => json(preview()))
    on('POST', /\/admin\/accounts\/a-1\/purge$/, () => json({ deleted: true, kind: 'family', name: 'Parent Alpha' }))
    const dialog = await openDialog()
    expect(await within(dialog).findByText(/Invoices: 2 — 150\.00 USD/)).toBeInTheDocument()
    expect(within(dialog).getByText(/Instalments: 3 — 300\.00 USD \(2 marked paid\)/)).toBeInTheDocument()
    expect(within(dialog).getByText('Messages: 12')).toBeInTheDocument()
    expect(within(dialog).getByText('Other linked records: 4')).toBeInTheDocument()
    const del = within(dialog).getByRole('button', { name: 'Delete completely' })
    expect(del).toBeDisabled()

    await userEvent.type(within(dialog).getByLabelText(/Type the name to confirm/), 'parent  alpha')
    expect(del).toBeDisabled() // the reason is still missing
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'test account')
    expect(del).toBeEnabled()
    await userEvent.click(del)
    await waitFor(() => expect(calls('POST', /purge$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('POST', /purge$/)[0]![1] as RequestInit).body))).toEqual({ reason: 'test account', confirmName: 'parent  alpha' })
  })

  it('says how many teacher records will be kept, by kind, and that they stay on the teacher', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account()], truncated: false }))
    on('GET', /\/admin\/accounts\/a-1\/purge-preview$/, () => json(preview({ kept: { teacher_supervision_entry: 2, parent_feedback: 1, lesson: 5, lesson_report: 4 }, keptTotal: 12 })))
    const dialog = await openDialog()
    const kept = await within(dialog).findByRole('region', { name: 'Teacher records that will be kept' })
    expect(within(kept).getByText('Teacher records kept: 12')).toBeInTheDocument()
    expect(within(kept).getByText('Lessons: 5')).toBeInTheDocument()
    expect(within(kept).getByText('Lesson reports: 4')).toBeInTheDocument()
    expect(within(kept).getByText(/stay on the teacher's file/)).toBeInTheDocument()
  })

  it('shows no "kept" section when nothing about a teacher stays', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account()], truncated: false }))
    on('GET', /\/admin\/accounts\/a-1\/purge-preview$/, () => json(preview()))
    const dialog = await openDialog()
    await within(dialog).findByText('Messages: 12')
    expect(within(dialog).queryByRole('region', { name: 'Teacher records that will be kept' })).not.toBeInTheDocument()
  })

  it('a wrong name keeps the button disabled', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account()], truncated: false }))
    on('GET', /\/admin\/accounts\/a-1\/purge-preview$/, () => json(preview()))
    const dialog = await openDialog()
    await within(dialog).findByText('Messages: 12')
    await userEvent.type(within(dialog).getByLabelText(/Type the name to confirm/), 'Parent Beta')
    await userEvent.type(within(dialog).getByLabelText('Reason'), 'test account')
    expect(within(dialog).getByRole('button', { name: 'Delete completely' })).toBeDisabled()
  })

  it('a real card payment blocks, names the payment, and nothing can be sent', async () => {
    on('GET', /\/admin\/accounts(\?|$)/, () => json({ accounts: [account()], truncated: false }))
    on('GET', /\/admin\/accounts\/a-1\/purge-preview$/, () =>
      json(preview({ blockers: [{ code: 'live_card_payment', amountMinor: 9900, currency: 'USD', paidOn: '2026-12-01', cardLast4: '4242' }] })),
    )
    const dialog = await openDialog()
    expect(await within(dialog).findByText(/A real online card payment: 99\.00 USD on 2026-12-01, card ending 4242/)).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete completely' })).toBeDisabled()
    expect(within(dialog).getByLabelText(/Type the name to confirm/)).toBeDisabled()
  })
})
