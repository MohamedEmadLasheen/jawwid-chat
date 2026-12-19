import { describe, expect, it, vi } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useTypingSignal } from './useTyping'

const emit = vi.fn()
vi.mock('@/core/realtime/RealtimeProvider', () => ({ useRealtime: () => ({ socket: { emit, on: vi.fn(), off: vi.fn() } }) }))

describe('useTypingSignal recording', () => {
  it('announces "recording" while the web user records, renews it, and stops', () => {
    vi.useFakeTimers()
    const { result } = renderHook(() => useTypingSignal('c1'))
    act(() => result.current.recording(true))
    expect(emit).toHaveBeenLastCalledWith('typing.start', { conversationId: 'c1', activity: 'recording' })
    act(() => void vi.advanceTimersByTime(3_000))
    expect(emit.mock.calls.filter((c) => c[0] === 'typing.start' && c[1].activity === 'recording')).toHaveLength(2)
    act(() => result.current.recording(false))
    expect(emit).toHaveBeenLastCalledWith('typing.stop', { conversationId: 'c1' })
    vi.useRealTimers()
  })
})
