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
  it('shows the two kinds as TABS side by side, each with its count; one section at a time', async () => {
    await openArchive()
    const tabs = await screen.findByRole('group', { name: /Archive sections|أقسام الأرشيف/ })
    const [dead, idle] = within(tabs).getAllByRole('button')
    expect(dead).toHaveAttribute('aria-pressed', 'true')
    expect(dead).toHaveTextContent('1')
    expect(idle).toHaveTextContent('2')
    expect(within(screen.getByTestId('archive-dead')).getByText('Dead team')).toBeInTheDocument()
    expect(screen.queryByTestId('archive-idle')).not.toBeInTheDocument()
    await userEvent.click(idle!)
    const idleSection = screen.getByTestId('archive-idle')
    expect(within(idleSection).getByText('Idle team')).toBeInTheDocument()
    expect(within(idleSection).getByText('Idle two')).toBeInTheDocument()
    expect(screen.queryByText('Dead team')).not.toBeInTheDocument()
    expect(screen.getByTestId('archive-idle-count')).toHaveTextContent('(2)')
  })

  it('on a phone width both tabs are still there, side by side in one row, each reachable by a tap', async () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
    await openArchive()
    const wrap = await screen.findByTestId('archive-tabs')
    const tabs = within(wrap).getAllByRole('button')
    expect(tabs).toHaveLength(2)
    expect(tabs[0]!.parentElement).toBe(tabs[1]!.parentElement) // one row
    await userEvent.click(tabs[1]!)
    expect(screen.getByTestId('archive-idle')).toBeInTheDocument()
    await userEvent.click(tabs[0]!)
    expect(screen.getByTestId('archive-dead')).toBeInTheDocument()
  })

  it('an empty kind still has its tab, with a zero count and an empty note', async () => {
    archive = [make('d-1', 'Dead team', 'dead', true)]
    await openArchive()
    const tabs = await screen.findByRole('group', { name: /Archive sections|أقسام الأرشيف/ })
    const idle = within(tabs).getAllByRole('button')[1]!
    expect(idle).toHaveTextContent('0')
    await userEvent.click(idle)
    expect(screen.getByTestId('archive-idle-count')).toHaveTextContent('(0)')
    archive = []
  })

  it('shows both tabs when the whole archive is empty', async () => {
    archive = []
    await openArchive()
    const tabs = await screen.findByRole('group', { name: /Archive sections|أقسام الأرشيف/ })
    expect(within(tabs).getAllByRole('button')).toHaveLength(2)
    expect(await screen.findByTestId('archive-dead')).toBeInTheDocument()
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
