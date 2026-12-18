import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { makeStaff, renderWithProviders } from '@/test/utils'
import { chatCopy } from './copy'
import type { ChatConversation, ChatMessage } from './chatApi'

/** PD-80 in the staff thread: the held message, its decision, the pinned lesson link and the per-chat override. */
const socket = {
  connected: true,
  on() {},
  off() {},
  emit() {},
  timeout: () => ({ emitWithAck: async () => ({ ok: true }) }),
}
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket }),
}))
const { ChatPage } = await import('./ChatPage')

const ADMIN = makeStaff({ id: 'staff_a', role: 'manager' })
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })

function setup(opts: { lessonLink?: ChatConversation['lessonLink']; decision?: Response } = {}) {
  const c: ChatConversation = {
    id: 'c1', type: 'family_group', familyId: 'f1', learnerId: null, title: 'Group c1', state: 'open', needsReply: false,
    lastSeq: '1', lastActivityAt: '2026-10-14T08:00:00.000Z', archivedAt: null, unreadCount: 0,
    lessonLink: opts.lessonLink === undefined ? { url: 'https://example.test/lesson', label: 'x', overridden: true } : opts.lessonLink,
  }
  const held: ChatMessage = {
    id: 'm1', conversationId: 'c1', seq: '1', authorKind: 'contact', authorId: 'p1', authorDisplayName: 'Parent P', type: 'text',
    body: 'اتصل بي 0000 الان', visibility: 'customer', moderation: 'pending', clientMessageId: null, deletedForAll: false,
    createdAt: '2026-10-14T08:00:00.000Z', attachments: [],
    shield: { state: 'held', notice: 'n', holdId: 'h1', spans: [{ kind: 'phone', start: 8, end: 12 }] },
  }
  const calls: Array<{ method: string; path: string; body: unknown }> = []
  vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
    const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
    const method = init?.method ?? 'GET'
    calls.push({ method, path, body: init?.body ? JSON.parse(String(init.body)) : undefined })
    if (path === '/me') return json(ADMIN)
    if (path === '/conversations') return json({ conversations: [c] })
    if (path === '/presence') return json({ presence: [] })
    if (path === '/conversations/c1') return json(c)
    if (path === '/conversations/c1/messages' && method === 'GET') return json({ messages: [held], nextBefore: null })
    if (path === '/conversations/c1/messages/m1/shield-decision') return opts.decision ?? json({ status: 'released' })
    if (path === '/conversations/c1/lesson-link') return json({})
    return json({ items: [], messages: [], pins: [], conversations: [] })
  }))
  return calls
}

beforeEach(() => undefined)
afterEach(() => vi.unstubAllGlobals())

function renderChat() {
  return renderWithProviders(
    <Routes>
      <Route path="/chat/:conversationId" element={<ChatPage />} />
    </Routes>,
    { route: '/chat/c1', staff: ADMIN, locale: 'ar' },
  )
}

describe('PD-80 staff thread', () => {
  it('draws the held message with its marked range and decides it', async () => {
    const calls = setup()
    renderChat()
    const mark = await screen.findByTestId('shield-span')
    expect(mark.textContent).toContain('0000')
    expect(screen.getByText('رسالة محجوزة - بانتظار قرار الإدارة')).toBeInTheDocument()
    fireEvent.click(within(screen.getByTestId('shield-panel')).getByRole('button', { name: 'رفض مع تحذير' }))
    await waitFor(() =>
      expect(calls.find((x) => x.path.endsWith('/shield-decision'))?.body).toEqual({ decision: 'reject_warn' }),
    )
  })

  it('on 409 shows the real state note', async () => {
    setup({ decision: json({ error: { code: 'COMM.SHIELD_DECIDED', message: 'x' } }, 409) })
    renderChat()
    fireEvent.click(within(await screen.findByTestId('shield-panel')).getByRole('button', { name: 'إرسال' }))
    expect(await screen.findByText(/سبق أن قرّر شخص آخر/)).toBeInTheDocument()
  })

  it('pins the lesson link and offers the override and the way back', async () => {
    const calls = setup()
    renderChat()
    expect(await screen.findByTestId('lesson-link-bar')).toHaveTextContent('https://example.test/lesson')
    fireEvent.click(screen.getByRole('button', { name: chatCopy.ar.chatActions }))
    expect(screen.getByRole('menuitem', { name: 'تغيير رابط هذه المحادثة' })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('menuitem', { name: 'استخدام رابط الأكاديمية' }))
    await waitFor(() => {
      const put = calls.find((x) => x.method === 'PUT' && x.path === '/conversations/c1/lesson-link')
      expect(put?.body).toEqual({ url: null })
    })
  })
})

/** A deciding manager who is not in the chat: the thread is refused, the review opens (read-only, last messages, buttons). */
describe('PD-80 review from the task, outside the chat', () => {
  it('shows the held message marked, the messages before it, and the decisions', async () => {
    const calls: string[] = []
    const earlier = { id: 'm0', conversationId: 'c1', seq: '0', authorKind: 'staff', authorId: 's', authorDisplayName: 'Teacher T', type: 'text', body: 'مرحبا', visibility: 'customer', moderation: 'published', clientMessageId: null, deletedForAll: false, createdAt: '2026-10-14T07:00:00.000Z', attachments: [] }
    const held = { ...earlier, id: 'm1', seq: '1', authorKind: 'contact', authorDisplayName: 'Parent P', body: 'اتصل بي 0000 الان', moderation: 'pending', shield: { state: 'held', notice: 'n', holdId: 'h1', spans: [{ kind: 'phone', start: 8, end: 12 }] } }
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
      calls.push(path)
      if (path === '/me') return json(ADMIN)
      if (path === '/conversations/c1') return json({ code: 'COMM.FORBIDDEN', message: 'no' }, 403)
      if (path === '/conversations/c1/messages/m1/shield-view') return json({ holdId: 'h1', messages: [earlier, held] })
      return json({ conversations: [], items: [], messages: [], pins: [] })
    }))
    renderWithProviders(
      <Routes>
        <Route path="/chat/:conversationId" element={<ChatPage />} />
      </Routes>,
      { route: '/chat/c1?m=m1', staff: ADMIN, locale: 'ar' },
    )
    const review = await screen.findByTestId('shield-review')
    expect(await within(review).findByText('مرحبا')).toBeTruthy()
    expect(within(review).getAllByTestId('shield-span')).toHaveLength(1)
    expect(within(review).getByRole('button', { name: 'إرسال' })).toBeTruthy()
    expect(calls).toContain('/conversations/c1/messages/m1/shield-view')
  })
})
