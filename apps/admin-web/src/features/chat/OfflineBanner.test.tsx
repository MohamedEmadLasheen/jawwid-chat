import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, renderHook, screen } from '@testing-library/react'
import { Route, Routes } from 'react-router-dom'
import { renderWithProviders, makeStaff } from '@/test/utils'

/**
 * "غير متصل بالتحديثات الفورية" flashed every time the page was opened or the tab woke, because the live connection
 * is re-made then and was reported as an outage. It now appears only after the connection has stayed down for a while,
 * and never as a flash on opening.
 */
const fakeSocket = { connected: false, on() {}, off() {}, emit() {}, timeout: () => ({ emitWithAck: async () => ({ ok: true }) }) }
let connection: 'connecting' | 'connected' = 'connecting'
vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: connection, hasEverConnected: true, socket: fakeSocket }),
}))

const { ChatPage, useAfterDelay, OFFLINE_BANNER_DELAY_MS } = await import('./ChatPage')

const ADMIN = makeStaff({ id: 'staff_a', role: 'admin' })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: string) => {
      const path = new URL(String(input), 'http://localhost').pathname.replace(/^\/api\/v1/, '')
      const json = (data: unknown) => new Response(JSON.stringify(data), { status: 200, headers: { 'Content-Type': 'application/json' } })
      if (path === '/me') return json(ADMIN)
      if (path === '/conversations') return json({ conversations: [] })
      if (path === '/presence') return json({ presence: [] })
      return json({})
    }),
  )
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('useAfterDelay', () => {
  it('is false at first, true only after the condition has held for the whole delay, and false at once when it ends', () => {
    const { result, rerender } = renderHook(({ on }) => useAfterDelay(on, 5000), { initialProps: { on: true } })
    expect(result.current).toBe(false)
    act(() => void vi.advanceTimersByTime(4999))
    expect(result.current).toBe(false)
    act(() => void vi.advanceTimersByTime(2))
    expect(result.current).toBe(true)
    rerender({ on: false })
    expect(result.current).toBe(false)
  })

  it('a flash shorter than the delay never shows', () => {
    const { result, rerender } = renderHook(({ on }) => useAfterDelay(on, 5000), { initialProps: { on: true } })
    act(() => void vi.advanceTimersByTime(3000))
    rerender({ on: false })
    act(() => void vi.advanceTimersByTime(10_000))
    expect(result.current).toBe(false)
  })
})

describe('the chat page', () => {
  it('says "not connected to live updates" only after the connection has stayed down, never as a flash on opening', async () => {
    connection = 'connecting'
    renderWithProviders(<Routes><Route path="/chat" element={<ChatPage />} /></Routes>, { route: '/chat', staff: ADMIN, locale: 'ar' })
    await act(async () => void (await vi.advanceTimersByTimeAsync(50)))
    expect(screen.queryByText(/غير متصل بالتحديثات الفورية/)).not.toBeInTheDocument()
    await act(async () => void (await vi.advanceTimersByTimeAsync(OFFLINE_BANNER_DELAY_MS + 100)))
    expect(screen.getByText(/غير متصل بالتحديثات الفورية/)).toBeInTheDocument()
  })
})
