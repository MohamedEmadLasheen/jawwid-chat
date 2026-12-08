import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { SubstituteSender, type GroupSubstitution } from './SubstituteSender'

/** PD-61 in Admin Web: the substitute sender panel of a group, with `fetch` answered at the network boundary. Synthetic people only. */

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
let fetchMock: ReturnType<typeof vi.fn>
let rows: GroupSubstitution[]

const row = (over: Partial<GroupSubstitution> = {}): GroupSubstitution => ({
  id: 'sub-1',
  conversationId: 'conv-1',
  mainStaffId: 'sup-1',
  mainName: 'Supervisor One',
  substituteStaffId: 'sub-staff-1',
  substituteName: 'Substitute One',
  startsAt: '2026-12-07T08:00:00.000Z',
  endsAt: '2026-12-14T08:00:00.000Z',
  reason: 'annual leave',
  state: 'active',
  ...over,
})

beforeEach(() => {
  rows = [row()]
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && /group-substitutions\/candidates/.test(url)) {
      return json({ supervisors: [{ id: 'sup-1', name: 'Supervisor One' }], substitutes: [{ id: 'sub-staff-1', name: 'Substitute One' }, { id: 'sup-1', name: 'Supervisor One' }] })
    }
    if (method === 'GET' && /group-substitutions\?/.test(url)) return json(rows)
    if (method === 'POST' && /group-substitutions\/sub-1\/end$/.test(url)) {
      rows = [row({ state: 'ended' })]
      return json(rows[0])
    }
    return json({ error: { code: 'unrouted', message: `no mock for ${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('substitute sender panel', () => {
  it('lists who writes as whom, and ends one with a single request', async () => {
    renderWithProviders(<SubstituteSender conversationId="conv-1" />, { staff: makeStaff({ id: 'mgr-1', name: 'Manager One', role: 'manager' }) })
    expect(await screen.findByText('Substitute One')).toBeInTheDocument()
    expect(screen.getByText(/Writes as Supervisor One/)).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'End now' }))
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, i]) => /group-substitutions\/sub-1\/end$/.test(String(u)) && (i as RequestInit).method === 'POST')).toBe(true),
    )
    await waitFor(() => expect(screen.getByText('No substitute for this group.')).toBeInTheDocument())
  })

  it('shows nothing at all where the server refuses the viewer', async () => {
    fetchMock.mockImplementation(async () => json({ error: { code: 'COMM.ORG_STRUCTURE_DENIED', message: 'no' } }, 403))
    const { container } = renderWithProviders(<SubstituteSender conversationId="conv-1" />, { staff: makeStaff({ id: 'adm-1', name: 'Admin One', role: 'admin' }) })
    await waitFor(() => expect(fetchMock).toHaveBeenCalled())
    await waitFor(() => expect(container.querySelector('section')).toBeNull())
  })
})
