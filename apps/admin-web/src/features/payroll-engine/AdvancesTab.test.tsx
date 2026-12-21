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
    await userEvent.type(within(dialog).getByLabelText('Monthly installment (EGP)'), '2000')
    expect(within(dialog).getByText('The installment cannot be more than the advance.')).toBeInTheDocument()
    expect(save).toBeDisabled()
    await userEvent.clear(within(dialog).getByLabelText('Monthly installment (EGP)'))
    await userEvent.type(within(dialog).getByLabelText('Monthly installment (EGP)'), '250')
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

  it('a staff member without a salary file: says to record it first and offers no add button', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ payee: { kind: 'staff', id: 's-1', name: 'Staff One', dept: 'sales' }, advances: [], canInput: false, needsSalary: true, remainingMinor: 0 })))
    renderWithProviders(<AdvancesTab kind="staff" id="s-1" />, { staff })
    expect(await screen.findByText(/Record the employee's salary first/)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add an advance' })).not.toBeInTheDocument()
    expect(calls('GET', /advances\?kind=staff&id=s-1/)).toHaveLength(1)
  })

  it('an employee\'s advance in USD: previews the EGP at the day\'s rate, sends the currency, and the installment is in EGP', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ advances: [], remainingMinor: 0, fx: { USD: 1, EGP: 50, AED: 3.6725 } })))
    on('POST', /\/payroll-engine\/advances$/, () => json(list()))
    renderWithProviders(<AdvancesTab kind="staff" id="s-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: 'Add an advance' }))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getByLabelText('Currency'))
    await userEvent.click(await screen.findByRole('option', { name: 'USD' }))
    await userEvent.type(within(dialog).getByLabelText('Advance amount'), '100')
    expect(within(dialog).getByText(/In EGP: 5,000\.00/)).toBeInTheDocument()
    // The installment is checked against the EGP amount, not the 100 USD.
    await userEvent.type(within(dialog).getByLabelText('Monthly installment (EGP)'), '1000')
    expect(within(dialog).queryByText('The installment cannot be more than the advance.')).not.toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('POST', /\/payroll-engine\/advances$/)).toHaveLength(1))
    const body = JSON.parse(String((calls('POST', /\/payroll-engine\/advances$/)[0]![1] as RequestInit).body))
    expect(body).toMatchObject({ kind: 'staff', id: 's-1', amount: '100', currency: 'USD', installment: '1000' })
  })

  it('shows the original amount and currency on the record', async () => {
    const base = list().advances[0]!
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ advances: [{ ...base, original: { currency: 'USD', minor: 10000, perUsd: 1, egpPerUsd: 50 } }] })))
    renderWithProviders(<AdvancesTab kind="staff" id="s-1" />, { staff })
    expect(await screen.findByText(/Original amount 100\.00 USD at 50 EGP per USD/)).toBeInTheDocument()
  })

  it('only the owner gets "Change installment"; it sends the new EGP installment', async () => {
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ canSetInstallment: false })))
    const { unmount } = renderWithProviders(<AdvancesTab kind="staff" id="s-1" />, { staff })
    await screen.findByText(/Advance 5,000\.00 EGP/)
    expect(screen.queryByRole('button', { name: 'Change installment' })).not.toBeInTheDocument()
    unmount()
    on('GET', /\/payroll-engine\/advances\?/, () => json(list({ canSetInstallment: true })))
    on('PATCH', /\/payroll-engine\/advances\/a-1$/, () => json(list()))
    renderWithProviders(<AdvancesTab kind="staff" id="s-1" />, { staff })
    await userEvent.click(await screen.findByRole('button', { name: 'Change installment' }))
    const dialog = await screen.findByRole('dialog')
    const field = within(dialog).getByLabelText('Monthly installment (EGP)')
    await userEvent.clear(field)
    await userEvent.type(field, '1500')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(calls('PATCH', /advances\/a-1$/)).toHaveLength(1))
    expect(JSON.parse(String((calls('PATCH', /advances\/a-1$/)[0]![1] as RequestInit).body))).toEqual({ installment: '1500' })
  })
})
