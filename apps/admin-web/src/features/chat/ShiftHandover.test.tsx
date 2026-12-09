import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ShiftHandoverDialog, takesPartInHandovers } from './ShiftHandover'

/** Shift handover: pick the primary and the substitute, one button, no dates; the way back. Synthetic people only. */
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
interface Call { method: string; path: string; body: unknown }
let calls: Call[]
let live: Array<Record<string, unknown>>

const row = (id: string, primaryStaffId: string, primaryName: string, substituteStaffId: string, substituteName: string) => ({
  id, primaryStaffId, primaryName, substituteStaffId, substituteName, createdByName: 'Manager', createdAt: '2026-12-08T10:00:00.000Z',
})

function stub(candidates: { primaries: Array<{ id: string; name: string }>; substitutes: Array<{ id: string; name: string }> }) {
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
    const method = (init.method ?? 'GET').toUpperCase()
    calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : undefined })
    if (method === 'GET' && path === '/org/shift-handovers') return json(live)
    if (method === 'GET' && path === '/org/shift-handovers/candidates') return json(candidates)
    if (method === 'POST' && path === '/org/shift-handovers') {
      const body = JSON.parse(String(init.body)) as { primaryStaffId: string; substituteStaffId: string }
      const made = row('h-new', body.primaryStaffId, 'Noor', body.substituteStaffId, 'Maryam')
      live = [...live, made]
      return json(made, 201)
    }
    const end = path.match(/^\/org\/shift-handovers\/([^/]+)\/end$/)
    if (method === 'POST' && end) {
      live = live.filter((h) => h.id !== end[1])
      return json({ ok: true })
    }
    return json({ error: { code: 'NOT_FOUND', message: 'no' } }, 404)
  }))
}

beforeEach(() => {
  calls = []
  live = []
  tokenStore.set({ accessToken: 'a', refreshToken: 'r' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('the handover screen', () => {
  it('a supervisor: herself is already chosen, she picks the substitute, one button, no dates; then takes her chats back', async () => {
    stub({ primaries: [{ id: 'sup-1', name: 'Noor' }], substitutes: [{ id: 'sup-1', name: 'Noor' }, { id: 'sub-1', name: 'Maryam' }] })
    renderWithProviders(<ShiftHandoverDialog onClose={() => undefined} />, { staff: makeStaff({ id: 'sup-1', name: 'Noor', role: 'admin' }) })
    const dialog = await screen.findByRole('dialog')
    // no date or reason fields anywhere
    expect(dialog.querySelector('input[type="datetime-local"], input[type="date"]')).toBeNull()
    expect(within(dialog).queryByText(/until|from|to\b/i)).toBeNull()
    const primary = await within(dialog).findByLabelText('Supervisor')
    await waitFor(() => expect(primary).toHaveValue('sup-1'))
    expect(primary).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Hand over' })).toBeDisabled()
    await userEvent.selectOptions(within(dialog).getByLabelText('Substitute'), 'sub-1')
    await userEvent.click(within(dialog).getByRole('button', { name: 'Hand over' }))
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toEqual([{ method: 'POST', path: '/org/shift-handovers', body: { primaryStaffId: 'sup-1', substituteStaffId: 'sub-1' } }]))
    const list = await within(dialog).findByTestId('handover-list')
    expect(within(list).getByText("Maryam holds Noor's chats")).toBeInTheDocument()
    await userEvent.click(within(list).getByRole('button', { name: 'Take my chats back' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/org/shift-handovers/h-new/end')).toBe(true))
    await waitFor(() => expect(within(dialog).getByText("Nobody holds anyone's chats right now.")).toBeInTheDocument())
  })

  it('the manager: picks any of his supervisors, and can end a handover he did not make ("End handover")', async () => {
    live = [row('h-1', 'sup-2', 'Hala', 'sub-1', 'Maryam')]
    stub({ primaries: [{ id: 'sup-1', name: 'Noor' }, { id: 'sup-2', name: 'Hala' }], substitutes: [{ id: 'sup-1', name: 'Noor' }, { id: 'sup-2', name: 'Hala' }, { id: 'sub-1', name: 'Maryam' }] })
    renderWithProviders(<ShiftHandoverDialog onClose={() => undefined} />, { staff: makeStaff({ id: 'mgr-1', name: 'Manager', role: 'manager' }) })
    const dialog = await screen.findByRole('dialog')
    const primary = await within(dialog).findByLabelText('Supervisor')
    expect(primary).not.toBeDisabled()
    // the substitute list never offers the chosen supervisor herself
    await userEvent.selectOptions(primary, 'sup-1')
    const subs = within(dialog).getByLabelText('Substitute')
    expect(within(subs).queryByRole('option', { name: 'Noor' })).toBeNull()
    expect(within(subs).getByRole('option', { name: 'Hala' })).toBeInTheDocument()
    // one substitute may already hold another supervisor: nothing warns about it, and she is still offered
    expect(within(subs).getByRole('option', { name: 'Maryam' })).toBeInTheDocument()
    const list = await within(dialog).findByTestId('handover-list')
    await userEvent.click(within(list).getByRole('button', { name: 'End handover' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/org/shift-handovers/h-1/end')).toBe(true))
  })

  it('someone who may hand over nothing is told so (no form)', async () => {
    stub({ primaries: [], substitutes: [] })
    renderWithProviders(<ShiftHandoverDialog onClose={() => undefined} />, { staff: makeStaff({ id: 'x', role: 'manager' }) })
    expect(await screen.findByText('There are no chats you can hand over.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Hand over' })).toBeNull()
  })
})

describe('who is offered the handover screen', () => {
  it('supervisors and backups (their own chats), the operations manager and the super admin -- nobody else', () => {
    for (const role of ['admin', 'coverage', 'manager', 'super_admin']) expect(takesPartInHandovers(role)).toBe(true)
    for (const role of ['finance', 'sales', 'academic', 'teachers_manager', undefined]) expect(takesPartInHandovers(role)).toBe(false)
  })

  it('the super admin picks any supervisor and can end a handover he did not make', async () => {
    live = [row('h-1', 'sup-2', 'Hala', 'sub-1', 'Maryam')]
    stub({ primaries: [{ id: 'sup-1', name: 'Noor' }, { id: 'sup-2', name: 'Hala' }], substitutes: [{ id: 'sup-1', name: 'Noor' }, { id: 'sup-2', name: 'Hala' }, { id: 'sub-1', name: 'Maryam' }] })
    renderWithProviders(<ShiftHandoverDialog onClose={() => undefined} />, { staff: makeStaff({ id: 'sa-1', name: 'Owner', role: 'super_admin' }) })
    const dialog = await screen.findByRole('dialog')
    expect(await within(dialog).findByLabelText('Supervisor')).not.toBeDisabled()
    await userEvent.click(within(await within(dialog).findByTestId('handover-list')).getByRole('button', { name: 'End handover' }))
    await waitFor(() => expect(calls.some((c) => c.path === '/org/shift-handovers/h-1/end')).toBe(true))
  })
})
