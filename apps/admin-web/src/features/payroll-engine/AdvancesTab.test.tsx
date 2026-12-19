import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { AdvancesTab } from './AdvancesTab'
import type { AdvanceList } from './api'

/** PD-82 the السلف tab of a teacher's file, with `fetch` answered at the network boundary. Synthetic people only. */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}
type Handler = (url: string, init: RequestInit) => Response | Promise<Response>
let routes: Array<[RegExp, string, Handler]>
let fetchMock: ReturnType<typeof vi.fn>
const on = (method: string, pattern: RegExp, handler: Handler) => routes.unshift([pattern, method, handler])
const calls = (method: string, pattern: RegExp) => fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)

const list = (over: Partial<AdvanceList> = {}): AdvanceList => ({
  payee: { kind: 'teacher', id: 't-1', name: 'Teacher One', dept: 'teaching' },
  currency: 'EGP',
  canInput: true,
  remainingMinor: 400000,
  advances: [
    {
      id: 'a-1', currency: 'EGP', amountMinor: 500000, installmentMinor: 100000, startMonth: '2027-01', note: null, takenMinor: 100000, remainingMinor: 400000,
      createdAt: '2026-12-20T09:00:00Z', installments: [{ month: '2027-01', amountMinor: 100000 }], canDelete: false,
    },
  ],
  ...over,
})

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

const staff = makeStaff({ id: 'm-1', name: 'Teachers Manager', role: 'manager' })

describe('the advances tab', () => {
  it('says what was taken and what is left, as the owner reads it: "سلفة 5000، اتخصم 1000، باقي 4000"', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list()))
    renderWithProviders(<AdvancesTab teacherId="t-1" />, { staff, locale: 'ar' })
    expect(await screen.findByText(/سلفة 5,000\.00.*اتخصم 1,000\.00.*باقي 4,000\.00/)).toBeInTheDocument()
    expect(calls('GET', /advances\?kind=teacher&id=t-1/)).toHaveLength(1)
    // An advance with an installment taken cannot be deleted.
    expect(screen.queryByRole('button', { name: 'حذف السلفة' })).not.toBeInTheDocument()
  })

  it('records an advance: amount, installment (not above the advance) and first month; the server computes the rest', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ advances: [], remainingMinor: 0 })))
    on('POST', /\/payroll-engine\/advances$/, () => json(list()))
    renderWithProviders(<AdvancesTab teacherId="t-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: 'Add an advance' }))
    const dialog = await screen.findByRole('dialog')
    const save = within(dialog).getByRole('button', { name: 'Save' })
    await userEvent.type(within(dialog).getByLabelText('Advance amount'), '1000')
    await userEvent.type(within(dialog).getByLabelText('Monthly installment'), '2000')
    expect(within(dialog).getByText('The installment cannot be more than the advance.')).toBeInTheDocument()
    expect(save).toBeDisabled()
    await userEvent.clear(within(dialog).getByLabelText('Monthly installment'))
    await userEvent.type(within(dialog).getByLabelText('Monthly installment'), '250')
    await userEvent.click(save)
    await waitFor(() => expect(calls('POST', /\/payroll-engine\/advances$/)).toHaveLength(1))
    const body = JSON.parse(String((calls('POST', /\/payroll-engine\/advances$/)[0]![1] as RequestInit).body))
    expect(body).toMatchObject({ kind: 'teacher', id: 't-1', amount: '1000', installment: '250' })
    expect(body.startMonth).toMatch(/^\d{4}-\d{2}$/)
  })

  it('an unused advance can be deleted; a viewer who may not enter advances has no buttons', async () => {
    const unused = list({ advances: [{ ...list().advances[0]!, takenMinor: 0, remainingMinor: 500000, installments: [], canDelete: true }], remainingMinor: 500000 })
    on('GET', /\/payroll-engine\/advances\?/, () => json(unused))
    on('DELETE', /\/payroll-engine\/advances\/a-1$/, () => json(list({ advances: [], remainingMinor: 0 })))
    const { unmount } = renderWithProviders(<AdvancesTab teacherId="t-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: 'Delete the advance' }))
    await waitFor(() => expect(calls('DELETE', /advances\/a-1$/)).toHaveLength(1))
    unmount()
    on('GET', /\/payroll-engine\/advances\?/, () => json({ ...unused, canInput: false }))
    renderWithProviders(<AdvancesTab teacherId="t-1" />, { staff })
    await screen.findByText(/Advance 5,000\.00 EGP/)
    expect(screen.queryByRole('button', { name: 'Add an advance' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Delete the advance' })).not.toBeInTheDocument()
  })

  it('a teacher without pay terms: says to record them first', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ advances: [], currency: null, remainingMinor: 0 })))
    renderWithProviders(<AdvancesTab teacherId="t-1" />, { staff })
    expect(await screen.findByText(/Record the teacher's pay terms first/)).toBeInTheDocument()
  })
})
