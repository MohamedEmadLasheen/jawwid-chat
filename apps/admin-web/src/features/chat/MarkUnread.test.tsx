import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes, useLocation } from 'react-router-dom'
import { renderWithProviders, makeStaff, ROLES } from '@/test/utils'
import type { ChatConversation, ChatMessage } from './chatApi'

/**
 * "Mark as unread" (PD-91): personal to the viewer, offered to every staff account that can open a chat (the UI has no
 * role check), from the list row and from inside the open chat; a plain dot, never a number; the Unread filter counts it.
 */
type Handler = (payload: unknown) => void
const fakeSocket = {
  connected: true,
  handlers: new Map<string, Set<Handler>>(),
  on(event: string, h: Handler) {
    if (!this.handlers.has(event)) this.handlers.set(event, new Set())
    this.handlers.get(event)!.add(h)
  },
  off(event: string, h: Handler) {
    this.handlers.get(event)?.delete(h)
  },
  emit() {},
  timeout: () => ({ emitWithAck: async () => ({ ok: true }) }),
  serverEmits(event: string, payload: unknown) {
    for (const h of this.handlers.get(event) ?? []) h(payload)
  },
}
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))

const { ChatPage } = await import('./ChatPage')

function conv(id: string, over: Partial<ChatConversation> = {}): ChatConversation {
  return {
    id,
    type: 'student_group',
    familyId: 'fam-1',
    learnerId: 'l-1',
    title: `Group ${id}`,
    state: 'open',
    needsReply: false,
    lastSeq: '2',
    lastActivityAt: '2026-10-14T08:00:00.000Z',
    archivedAt: null,
    unreadCount: 0,
    ...over,
  }
}
const marked = (extra: Partial<ChatConversation> = {}) =>
  ({ viewerState: { pinned: false, archived: false, mutedUntil: null, markedUnread: true }, ...extra }) as Partial<ChatConversation>

function msg(id: string, seq: number): ChatMessage {
  return {
    id,
    conversationId: 'c1',
    seq: String(seq),
    authorKind: 'contact',
    authorId: 'parent-1',
    authorDisplayName: 'Parent One',
    type: 'text',
    body: `body ${id}`,
    visibility: 'customer',
    moderation: 'published',
    clientMessageId: null,
    deletedForAll: false,
    createdAt: '2026-10-14T08:00:00.000Z',
    attachments: [],
  } as ChatMessage
}

type Call = { method: string; path: string; body: unknown }
/** An in-memory server: POST /unread flips the viewer's mark, a read clears it, like the real one. */
function stubApi(viewer: ReturnType<typeof makeStaff>, conversations: ChatConversation[], opts: { readDelayMs?: number } = {}) {
  const calls: Call[] = []
  const json = (data: unknown, status = 200) =>
    new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
      const method = init?.method ?? 'GET'
      const body = init?.body ? JSON.parse(String(init.body)) : undefined
      calls.push({ method, path, body })
      if (path === '/me') return json(viewer)
      if (path === '/conversations' && method === 'GET') return json({ conversations })
      if (path === '/presence') return json({ presence: [] })
      const m = path.match(/^\/conversations\/([^/]+)(\/.*)?$/)
      if (m) {
        const c = conversations.find((x) => x.id === decodeURIComponent(m[1]!))
        const rest = m[2] ?? ''
        if (!rest) return json(c ?? {})
        if (rest === '/unread') {
          if (c) c.viewerState = { pinned: false, archived: false, mutedUntil: null, ...c.viewerState, markedUnread: body.unread }
          if (c && !body.unread) c.unreadCount = 0
          return json({ ok: true })
        }
        if (rest === '/messages/read') {
          if (opts.readDelayMs) await new Promise((r) => setTimeout(r, opts.readDelayMs))
          if (c) {
            c.unreadCount = 0
            if (c.viewerState) c.viewerState = { ...c.viewerState, markedUnread: false }
          }
          return json({ ok: true })
        }
        if (rest === '/messages/delivered') return json({ ok: true })
        if (rest === '/messages') return json({ messages: [msg('m2', 2), msg('m1', 1)], nextBefore: null })
      }
      return json({ error: { code: 'NOT_FOUND', message: 'nope' } }, 404)
    }),
  )
  return calls
}

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>
}
function renderChat(viewer: ReturnType<typeof makeStaff>, route = '/chat') {
  return renderWithProviders(
    <>
      <Routes>
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/chat/:conversationId" element={<ChatPage />} />
      </Routes>
      <Where />
    </>,
    { route, staff: viewer },
  )
}
const listRow = (title: string) => within(document.getElementById('chat-list')!).getByText(title).closest('li')!

describe('Mark as unread (admin web)', () => {
  beforeEach(() => fakeSocket.handlers.clear())
  afterEach(() => vi.unstubAllGlobals())

  it.each(ROLES)('offers "Mark as unread" in the list row menu to a %s account', async (role) => {
    stubApi(makeStaff({ role }), [conv('c1')])
    renderChat(makeStaff({ role }))
    await screen.findAllByText('Group c1')
    fireEvent.click(within(listRow('Group c1')).getByRole('button', { name: /Chat options/ }))
    expect(await screen.findByRole('menuitem', { name: 'Mark as unread' })).toBeInTheDocument()
  })

  it('marks from the list: calls the API with unread:true and shows a plain dot, no number, and a bold row', async () => {
    const calls = stubApi(makeStaff(), [conv('c1')])
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    fireEvent.click(within(listRow('Group c1')).getByRole('button', { name: /Chat options/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as unread' }))

    await waitFor(() => expect(calls.find((c) => c.path === '/conversations/c1/unread')?.body).toEqual({ unread: true }))
    const row = listRow('Group c1')
    await waitFor(() => expect(within(row).getByRole('img', { name: 'Marked as unread' })).toBeInTheDocument())
    expect(row.querySelector('.cw-unread')).toBeNull()
    expect(row.querySelector('.cw-row__main--unread')).not.toBeNull()
    // The menu now offers the opposite.
    fireEvent.click(within(row).getByRole('button', { name: /Chat options/ }))
    expect(await screen.findByRole('menuitem', { name: 'Mark as read' })).toBeInTheDocument()
  })

  it('"Mark as read" calls the API with unread:false', async () => {
    const calls = stubApi(makeStaff(), [conv('c1', marked())])
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    fireEvent.click(within(listRow('Group c1')).getByRole('button', { name: /Chat options/ }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as read' }))
    await waitFor(() => expect(calls.find((c) => c.path === '/conversations/c1/unread')?.body).toEqual({ unread: false }))
    await waitFor(() => expect(within(listRow('Group c1')).queryByRole('img', { name: 'Marked as unread' })).toBeNull())
  })

  it('a chat with real unread messages is also offered "Mark as read" and shows its number', async () => {
    stubApi(makeStaff(), [conv('c1', { unreadCount: 4 })])
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    expect(within(listRow('Group c1')).getByLabelText('4 unread')).toBeInTheDocument()
    fireEvent.click(within(listRow('Group c1')).getByRole('button', { name: /Chat options/ }))
    expect(await screen.findByRole('menuitem', { name: 'Mark as read' })).toBeInTheDocument()
  })

  it('shows the number, not the dot, when real messages arrived after the mark', async () => {
    stubApi(makeStaff(), [conv('c1', marked({ unreadCount: 3 }))])
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    const row = listRow('Group c1')
    expect(within(row).getByLabelText('3 unread')).toBeInTheDocument()
    expect(within(row).queryByRole('img', { name: 'Marked as unread' })).toBeNull()
  })

  it('the Unread filter and its count include a marked chat', async () => {
    stubApi(makeStaff(), [conv('c1', marked()), conv('c2'), conv('c3', { unreadCount: 2 })])
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    const unreadFilter = screen.getByRole('button', { name: /^Unread/ })
    expect(unreadFilter).toHaveTextContent('2')
    fireEvent.click(unreadFilter)
    const list = within(document.getElementById('chat-list')!)
    await waitFor(() => expect(list.queryByText('Group c2')).toBeNull())
    expect(list.getByText('Group c1')).toBeInTheDocument()
    expect(list.getByText('Group c3')).toBeInTheDocument()
  })

  it('refreshes the list when the viewer marks a chat on another device (conversation.unread_marked)', async () => {
    const convs = [conv('c1')]
    stubApi(makeStaff(), convs)
    renderChat(makeStaff())
    await screen.findAllByText('Group c1')
    expect(within(listRow('Group c1')).queryByRole('img', { name: 'Marked as unread' })).toBeNull()
    convs[0]!.viewerState = { pinned: false, archived: false, mutedUntil: null, markedUnread: true }
    act(() => fakeSocket.serverEmits('conversation.unread_marked', { conversationId: 'c1', unread: true }))
    expect(await within(listRow('Group c1')).findByRole('img', { name: 'Marked as unread' })).toBeInTheDocument()
  })

  it.each(ROLES)('inside an open chat a %s account can mark it unread: it closes the chat and no read follows', async (role) => {
    const viewer = makeStaff({ role })
    const calls = stubApi(viewer, [conv('c1')], { readDelayMs: 30 })
    renderChat(viewer, '/chat/c1')
    await screen.findByText('body m2')
    // The thread's own read is on its way (slow server): the mark waits for it and lands after it.
    fireEvent.click(await screen.findByRole('button', { name: 'Chat options' }))
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Mark as unread' }))

    await waitFor(() => expect(screen.getByTestId('where')).toHaveTextContent(/^\/chat$/))
    const order = calls.filter((c) => c.path.endsWith('/unread') || c.path.endsWith('/messages/read')).map((c) => c.path)
    expect(order.filter((p) => p.endsWith('/unread'))).toHaveLength(1)
    expect(order[order.length - 1]).toBe('/conversations/c1/unread')
    expect(calls.find((c) => c.path === '/conversations/c1/unread')?.body).toEqual({ unread: true })
    // Nothing reads it afterwards, and the list shows the dot.
    await new Promise((r) => setTimeout(r, 80))
    expect(calls.filter((c) => c.path.endsWith('/messages/read'))).toHaveLength(order.filter((p) => p.endsWith('/messages/read')).length)
    expect(await within(listRow('Group c1')).findByRole('img', { name: 'Marked as unread' })).toBeInTheDocument()
  })
})
