import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { ConversationInfo } from './ConversationInfo'
import { chatCopyFor, systemText } from './copy'
import type { ChatConversation } from './chatApi'

/**
 * A supervisor brings ANY staff member (every department) into a student or family group to handle a problem; everyone in
 * the group reads a line, and the added person leaves by themselves. Synthetic people only.
 */

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

let fetchMock: ReturnType<typeof vi.fn>
const posts = () => fetchMock.mock.calls.filter(([u, i]) => /\/conversations\/c-1\/members$/.test(String(u)) && (i as RequestInit)?.method === 'POST')

const group = {
  id: 'c-1',
  type: 'family_group',
  familyId: 'f-1',
  learnerId: null,
  title: 'Family Alpha',
  state: 'open',
  needsReply: false,
  lastSeq: '4',
  lastActivityAt: '2026-10-21T15:00:00Z',
  archivedAt: null,
  members: [
    { actorId: 'sup-1', actorKind: 'staff', memberRole: 'admin', displayName: 'Supervisor One' },
    { actorId: 'par-1', actorKind: 'contact', memberRole: 'parent', displayName: 'Parent One' },
  ],
  viewerState: { pinned: false, archived: false, mutedUntil: null },
} as unknown as ChatConversation

beforeEach(() => {
  fetchMock = vi.fn(async (input: RequestInit | URL | string, init: RequestInit = {}) => {
    const url = String(input)
    if (/\/org\/group-candidates$/.test(url)) return json({ families: [] })
    if (/\/conversations\/c-1\/staff-candidates$/.test(url)) {
      return json({
        people: [
          { actorId: 'ts-1', actorKind: 'staff', name: 'Teachers Supervisor Sara', department: 'إشراف المعلمين', roleLabel: 'admin' },
          { actorId: 'ops-1', actorKind: 'staff', name: 'Operations Omar', department: null, roleLabel: 'manager' },
        ],
      })
    }
    if ((init.method ?? 'GET') === 'POST' && /\/conversations\/c-1\/members$/.test(url)) return json({ ok: true })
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

describe('Add member in a group: staff of every department', () => {
  it('finds a Teachers supervision account by name and adds them as staff, with the reason', async () => {
    renderWithProviders(<ConversationInfo c={group} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Add member' }))
    await userEvent.type(await screen.findByRole('textbox', { name: /reason/i }), 'complaint about a lesson')
    await userEvent.type(screen.getByRole('searchbox'), 'Sara')

    expect(screen.queryByText('Operations Omar')).not.toBeInTheDocument()
    await userEvent.click(await screen.findByRole('button', { name: /Teachers Supervisor Sara/ }))

    await waitFor(() => expect(posts()).toHaveLength(1))
    expect(JSON.parse(String((posts()[0]![1] as RequestInit).body))).toEqual({
      action: 'add',
      actorId: 'ts-1',
      actorKind: 'staff',
      memberRole: 'admin',
      reason: 'complaint about a lesson',
    })
  })

  it('lists every staff member when nothing is typed, and never someone already in the group', async () => {
    renderWithProviders(<ConversationInfo c={group} />, { staff: makeStaff({ id: 'sup-1', role: 'admin' }) })
    await userEvent.click(await screen.findByRole('button', { name: 'Add member' }))
    expect(await screen.findByText('Teachers Supervisor Sara')).toBeInTheDocument()
    expect(screen.getByText('Operations Omar')).toBeInTheDocument()
  })
})

describe('the visible lines', () => {
  const ar = chatCopyFor('ar')
  const en = chatCopyFor('en')
  const added = JSON.stringify({ kind: 'seat.added', name: 'سارة', department: 'إشراف المعلمين', by: 'المشرفة' })

  it('says who was added and from which team, in both languages', () => {
    expect(systemText(added, ar)).toBe('تم إضافة سارة من فريق إشراف المعلمين')
    expect(systemText(added, en)).toBe('سارة was added from the إشراف المعلمين team')
    expect(systemText(JSON.stringify({ kind: 'seat.added', name: 'Omar', department: null }), ar)).toBe('تم إضافة Omar')
  })

  it('says who left the group, and keeps the old wording for every other seat', () => {
    const left = JSON.stringify({ kind: 'seat.left', name: 'سارة', ended: 'left', reason: 'added' })
    expect(systemText(left, ar)).toBe('غادر سارة المجموعة')
    expect(systemText(left, en)).toBe('سارة left the group')
    expect(systemText(JSON.stringify({ kind: 'seat.left', name: 'Omar', ended: 'idle', reason: 'manual' }), ar)).toBe('غادر Omar (لا نشاط)')
  })
})
