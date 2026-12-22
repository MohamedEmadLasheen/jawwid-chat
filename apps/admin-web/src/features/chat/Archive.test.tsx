import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Route, Routes } from 'react-router-dom'
import { tokenStore } from '@/core/auth/tokens'
import { makeStaff, renderWithProviders } from '@/test/utils'
import type { ArchivedConversation } from './chatApi'

/** The server's archive: two labelled sections, and a guarded permanent delete. API mocked to the contract; synthetic people only. */

const fakeSocket = { connected: true, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))
const { ChatPage } = await import('./ChatPage')
const { ConversationInfo } = await import('./ConversationInfo')

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

const base = {
  type: 'staff_group',
  familyId: null,
  learnerId: null,
  state: 'open',
  needsReply: false,
  lastSeq: '0',
  lastActivityAt: '2026-10-15T10:00:00Z',
  archivedAt: null,
  members: [],
}
const make = (id: string, title: string, archiveKind: 'dead' | 'idle', may: boolean): ArchivedConversation =>
  ({ ...base, id, title, archiveKind, viewerMayDeleteArchived: may }) as ArchivedConversation

let archive: ArchivedConversation[]
let deleteReply: () => Response
let fetchMock: ReturnType<typeof vi.fn>
const calls = (re: RegExp, method: string) =>
  fetchMock.mock.calls.filter(([u, i]) => re.test(String(u)) && ((i as RequestInit)?.method ?? 'GET').toUpperCase() === method)

beforeEach(() => {
  archive = [make('d-1', 'Dead team', 'dead', true), make('i-1', 'Idle team', 'idle', false), make('i-2', 'Idle two', 'idle', true)]
  deleteReply = () => json({ ok: true })
  fetchMock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input)
    const method = (init.method ?? 'GET').toUpperCase()
    if (method === 'GET' && /\/conversations\/staff-groups\/access$/.test(url)) return json({ enabled: true })
    if (method === 'GET' && /\/conversations\/archive$/.test(url)) return json({ conversations: archive })
    if (method === 'GET' && /\/conversations$/.test(url)) return json({ conversations: [] })
    if (method === 'POST' && /\/conversations\/[^/]+\/delete-permanently$/.test(url)) return deleteReply()
    return json({ error: { code: 'unrouted', message: `${method} ${url}` } }, 404)
  })
  vi.stubGlobal('fetch', fetchMock)
  tokenStore.set({ accessToken: 'access-1', refreshToken: 'refresh-1' })
})
afterEach(() => {
  vi.unstubAllGlobals()
  tokenStore.clear()
})

const renderPage = () =>
  renderWithProviders(
    <Routes>
      <Route path="/chat" element={<ChatPage />} />
      <Route path="/chat/:conversationId" element={<ChatPage />} />
    </Routes>,
    { staff: makeStaff({ id: 'me', role: 'manager' }), route: '/chat' },
  )

const openArchive = async () => {
  renderPage()
  await userEvent.click(await screen.findByRole('button', { name: /^(الأرشيف|Archive)/ }))
}

describe('the archive view', () => {
  it('lists both kinds under their own labelled sections, with counts', async () => {
    await openArchive()
    const dead = await screen.findByTestId('archive-dead')
    const idle = screen.getByTestId('archive-idle')
    expect(within(dead).getByText('Dead team')).toBeInTheDocument()
    expect(within(idle).getByText('Idle team')).toBeInTheDocument()
    expect(within(idle).getByText('Idle two')).toBeInTheDocument()
    expect(within(dead).queryByText('Idle team')).not.toBeInTheDocument()
    expect(screen.getByTestId('archive-dead-count')).toHaveTextContent('(1)')
    expect(screen.getByTestId('archive-idle-count')).toHaveTextContent('(2)')
  })

  it('shows both sections even when one is empty', async () => {
    archive = [make('d-1', 'Dead team', 'dead', true)]
    await openArchive()
    await screen.findByTestId('archive-dead')
    expect(screen.getByTestId('archive-idle')).toBeInTheDocument()
    expect(screen.getByTestId('archive-idle-count')).toHaveTextContent('(0)')
    archive = []
  })

  it('shows both sections when the whole archive is empty', async () => {
    archive = []
    await openArchive()
    expect(await screen.findByTestId('archive-dead')).toBeInTheDocument()
    expect(screen.getByTestId('archive-idle')).toBeInTheDocument()
  })

  it('has no Delete permanently button on any list row', async () => {
    await openArchive()
    await screen.findByTestId('archive-dead')
    expect(screen.queryByTestId('archive-delete')).not.toBeInTheDocument()
  })

  it('never offers Delete permanently in the main list', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^(الأرشيف|Archive)/ })
    expect(screen.queryByTestId('archive-delete')).not.toBeInTheDocument()
  })
})

describe('Delete permanently inside the opened archived chat', () => {
  const info = (c: ArchivedConversation) =>
    renderWithProviders(<ConversationInfo c={c} />, { staff: makeStaff({ id: 'me', role: 'manager' }) })

  it('is offered only when the server says this viewer may', async () => {
    const { unmount } = info(make('d-1', 'Dead team', 'dead', true))
    expect(await screen.findByTestId('archive-delete')).toBeInTheDocument()
    unmount()
    info(make('d-2', 'Other', 'dead', false))
    await screen.findByText('Archive chat')
    expect(screen.queryByTestId('archive-delete')).not.toBeInTheDocument()
  })

  it('is not offered on a chat that is not archived', async () => {
    info({ ...make('c-1', 'Live', 'dead', true), archiveKind: null } as unknown as ArchivedConversation)
    await screen.findByText('Archive chat')
    expect(screen.queryByTestId('archive-delete')).not.toBeInTheDocument()
  })

  it('needs the confirmation: cancel deletes nothing; confirm calls the endpoint with confirm true', async () => {
    info(make('d-1', 'Dead team', 'dead', true))
    await userEvent.click(await screen.findByTestId('archive-delete'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Dead team/)).toBeInTheDocument()
    expect(calls(/delete-permanently$/, 'POST')).toHaveLength(0)
    await userEvent.click(within(dialog).getAllByRole('button').find((b) => /cancel|إلغاء/i.test(b.textContent ?? ''))!)
    expect(calls(/delete-permanently$/, 'POST')).toHaveLength(0)

    await userEvent.click(screen.getByTestId('archive-delete'))
    const again = await screen.findByRole('dialog')
    await userEvent.click(within(again).getAllByRole('button').find((b) => b.className.includes('btn--danger'))!)
    await waitFor(() => expect(calls(/\/conversations\/d-1\/delete-permanently$/, 'POST')).toHaveLength(1))
    expect(JSON.parse(String((calls(/delete-permanently$/, 'POST')[0]![1] as RequestInit).body))).toEqual({ confirm: true })
  })

  it("shows the server's message on a 409 and keeps the dialog", async () => {
    deleteReply = () =>
      json({ error: { code: 'COMM.ARCHIVE_DELETE_BLOCKED', message: 'Blocked by invoice INV-77', messageAr: 'محجوب بالفاتورة INV-77' } }, 409)
    info(make('d-1', 'Dead team', 'dead', true))
    await userEvent.click(await screen.findByTestId('archive-delete'))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getAllByRole('button').find((b) => b.className.includes('btn--danger'))!)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/INV-77/)
  })
})
