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
  it('lists both kinds under their own labelled sections', async () => {
    await openArchive()
    const dead = await screen.findByTestId('archive-dead')
    const idle = screen.getByTestId('archive-idle')
    expect(within(dead).getByText('Dead team')).toBeInTheDocument()
    expect(within(idle).getByText('Idle team')).toBeInTheDocument()
    expect(within(idle).getByText('Idle two')).toBeInTheDocument()
    expect(within(dead).queryByText('Idle team')).not.toBeInTheDocument()
  })

  it('shows Delete permanently only where the server allows it', async () => {
    await openArchive()
    await screen.findByTestId('archive-dead')
    expect(screen.getAllByTestId('archive-delete')).toHaveLength(2)
    expect(within(screen.getByTestId('archive-idle')).getAllByTestId('archive-delete')).toHaveLength(1)
  })

  it('never offers Delete permanently in the main list', async () => {
    renderPage()
    await screen.findByRole('button', { name: /^(الأرشيف|Archive)/ })
    expect(screen.queryByTestId('archive-delete')).not.toBeInTheDocument()
  })

  it('needs the confirmation: cancel deletes nothing; confirm calls the endpoint with confirm true and removes the row', async () => {
    await openArchive()
    await screen.findByTestId('archive-dead')
    await userEvent.click(within(screen.getByTestId('archive-dead')).getByTestId('archive-delete'))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText(/Dead team/)).toBeInTheDocument()
    expect(calls(/delete-permanently$/, 'POST')).toHaveLength(0)
    await userEvent.click(within(dialog).getAllByRole('button').find((b) => /cancel|إلغاء/i.test(b.textContent ?? ''))!)
    expect(calls(/delete-permanently$/, 'POST')).toHaveLength(0)

    await userEvent.click(within(screen.getByTestId('archive-dead')).getByTestId('archive-delete'))
    const again = await screen.findByRole('dialog')
    await userEvent.click(within(again).getAllByRole('button').find((b) => b.className.includes('btn--danger'))!)
    await waitFor(() => expect(calls(/\/conversations\/d-1\/delete-permanently$/, 'POST')).toHaveLength(1))
    expect(JSON.parse(String((calls(/delete-permanently$/, 'POST')[0]![1] as RequestInit).body))).toEqual({ confirm: true })
    await waitFor(() => expect(screen.queryByText('Dead team')).not.toBeInTheDocument())
    expect(screen.getByText('Idle team')).toBeInTheDocument()
  })

  it("shows the server's message on a 409 and keeps the chat", async () => {
    deleteReply = () =>
      json({ error: { code: 'COMM.ARCHIVE_DELETE_BLOCKED', message: 'Blocked by invoice INV-77', messageAr: 'محجوب بالفاتورة INV-77' } }, 409)
    await openArchive()
    await screen.findByTestId('archive-dead')
    await userEvent.click(within(screen.getByTestId('archive-dead')).getByTestId('archive-delete'))
    const dialog = await screen.findByRole('dialog')
    await userEvent.click(within(dialog).getAllByRole('button').find((b) => b.className.includes('btn--danger'))!)
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(/INV-77/)
    expect(screen.getByText('Dead team')).toBeInTheDocument()
  })
})
