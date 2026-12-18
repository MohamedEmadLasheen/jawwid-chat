import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ConversationInfo } from './ConversationInfo'
import type { ChatConversation } from './chatApi'

/**
 * Owner, 2026-12-17: whoever manages a family group renames it. The control is offered only when the server says this
 * viewer may (`viewerMayRename`); the PATCH decides again. Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock: ReturnType<typeof vi.fn>
const patches = () => fetchMock.mock.calls.filter(([u, i]) => /\/conversations\/c-1\/title$/.test(String(u)) && (i as RequestInit)?.method === 'PATCH')

const group = (extra: Partial<ChatConversation>) =>
  ({
    id: 'c-1',
    type: 'family_group',
    familyId: 'f-1',
    learnerId: null,
    title: 'Teacher One — Child Alpha',
    state: 'open',
    needsReply: false,
    lastSeq: '4',
    lastActivityAt: '2026-10-21T15:00:00Z',
    archivedAt: null,
    members: [{ actorId: 'sup-1', actorKind: 'staff', memberRole: 'admin', displayName: 'Supervisor One' }],
    viewerState: { pinned: false, archived: false, mutedUntil: null },
    ...extra,
  }) as unknown as ChatConversation

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    if ((init.method ?? 'GET') === 'PATCH' && /\/conversations\/c-1\/title$/.test(url)) return json({ ok: true })
    if (/\/learners$/.test(url)) return json({ learners: [] })
    return json({ error: { code: 'unrouted', message: `no mock for ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

describe('renaming a family group', () => {
  it('a viewer who manages the group edits the name and saves it', async () => {
    renderWithProviders(<ConversationInfo c={group({ viewerMayRename: true })} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    const input = await screen.findByLabelText('Group name')
    expect(input).toHaveValue('Teacher One — Child Alpha')
    const save = screen.getByRole('button', { name: 'Rename' })
    expect(save).toBeDisabled()
    await userEvent.clear(input)
    await userEvent.type(input, 'Salma\u2019s family — Teacher Zeinab')
    await userEvent.click(save)
    await waitFor(() => expect(patches()).toHaveLength(1))
    expect(JSON.parse(String((patches()[0]![1] as RequestInit).body))).toEqual({ title: 'Salma\u2019s family — Teacher Zeinab' })
  })

  it('is not offered to a viewer the server does not allow, nor on a student group', async () => {
    const { unmount } = renderWithProviders(<ConversationInfo c={group({ viewerMayRename: false })} />, { staff: makeStaff({ id: 'x-1', role: 'admin' }) })
    await screen.findByText(/Supervisor One/)
    expect(screen.queryByLabelText('Group name')).not.toBeInTheDocument()
    unmount()
    renderWithProviders(<ConversationInfo c={group({ type: 'student_group', viewerMayRename: true })} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    await screen.findByText(/Supervisor One/)
    expect(screen.queryByLabelText('Group name')).not.toBeInTheDocument()
  })
})
