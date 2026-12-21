import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ConversationInfo } from './ConversationInfo'
import type { ChatConversation } from './chatApi'

/**
 * PD-71: the group's own photo control in Group Info. Shown only when the server says this viewer may
 * (`viewerMayChangePhoto`); Remove only when the group has a photo of its own. The API decides again on every
 * write (proven in group-photo.spec.ts). Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock: ReturnType<typeof vi.fn>
const calls = (method: string, pattern: RegExp) =>
  fetchMock.mock.calls.filter(([u, i]) => pattern.test(String(u)) && ((i as RequestInit)?.method ?? 'GET') === method)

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
    if ((init.method ?? 'GET') === 'DELETE' && /\/conversations\/c-1\/avatar$/.test(url)) return json({ avatarUrl: null })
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

describe('the group photo control', () => {
  it('is offered to a viewer the server allows, as "Add" when the group has no photo of its own, with no Remove', async () => {
    renderWithProviders(<ConversationInfo c={group({ viewerMayChangePhoto: true, hasOwnPhoto: false })} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    expect(await screen.findByRole('button', { name: 'Add group photo' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reset to the generated picture' })).not.toBeInTheDocument()
  })

  it('offers Change and Remove when the group has a photo of its own, and Remove calls DELETE', async () => {
    renderWithProviders(<ConversationInfo c={group({ viewerMayChangePhoto: true, hasOwnPhoto: true })} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    expect(await screen.findByRole('button', { name: 'Change group photo' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Reset to the generated picture' }))
    await waitFor(() => expect(calls('DELETE', /\/conversations\/c-1\/avatar$/)).toHaveLength(1))
  })

  it('is absent for a viewer the server does not allow, and on a chat that never said', async () => {
    const { unmount } = renderWithProviders(<ConversationInfo c={group({ viewerMayChangePhoto: false, hasOwnPhoto: true })} />, { staff: makeStaff({ id: 'x-1', role: 'admin' }) })
    expect(await screen.findByText('Members')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /group photo/ })).not.toBeInTheDocument()
    unmount()
    renderWithProviders(<ConversationInfo c={group({})} />, { staff: makeStaff({ id: 'x-1', role: 'admin' }) })
    expect(await screen.findByText('Members')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /group photo/ })).not.toBeInTheDocument()
  })
})
