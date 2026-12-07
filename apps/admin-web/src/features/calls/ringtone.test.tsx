import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { act, screen, waitFor } from '@testing-library/react'
import { renderWithProviders, makeStaff } from '@/test/utils'
import { createRingtone, type RingContext } from './ringtone'

/** The session's socket: lets a test play the server's call events. */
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
  serverEmits(event: string, payload: unknown) {
    for (const h of this.handlers.get(event) ?? []) h(payload)
  },
}

vi.mock('@/core/realtime/RealtimeProvider', () => ({
  useRealtime: () => ({ state: 'connected', hasEverConnected: true, socket: fakeSocket }),
}))

const { CallProvider } = await import('./CallProvider')
const { CallOverlay } = await import('./CallOverlay')

/** A recording AudioContext: counts the oscillators that were scheduled to sound. */
function fakeContext(state: 'running' | 'suspended' = 'running') {
  const ctx = {
    state,
    currentTime: 0,
    destination: {},
    oscillators: 0,
    closed: false,
    resumes: 0,
    async resume() {
      ctx.resumes++
      ctx.state = 'running'
    },
    async close() {
      ctx.closed = true
    },
    createOscillator() {
      ctx.oscillators++
      return { type: '', frequency: { value: 0 }, connect: () => undefined, start: () => undefined, stop: () => undefined }
    },
    createGain() {
      return { gain: { value: 0, setValueAtTime: () => undefined, linearRampToValueAtTime: () => undefined }, connect: () => undefined }
    },
  }
  return ctx as typeof ctx & RingContext
}

describe('the web ringtone', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('sounds at once, then repeats every loop, until stopped', () => {
    const ctx = fakeContext()
    const ring = createRingtone(() => ctx, null)
    ring.start()
    expect(ctx.oscillators).toBe(4) // two bursts of a two-tone ring
    vi.advanceTimersByTime(3000)
    expect(ctx.oscillators).toBe(8)
    ring.stop()
    vi.advanceTimersByTime(9000)
    expect(ctx.oscillators).toBe(8) // silent after stop
    expect(ctx.closed).toBe(true)
  })

  it('a browser that has not yet allowed audio rings as soon as the person touches the page', async () => {
    const ctx = fakeContext('suspended')
    // A suspended context only resumes on a gesture: this fake refuses until one happens.
    const listeners = new Map<string, () => void>()
    const doc = {
      title: 'Jawwid',
      addEventListener: (e: string, l: () => void) => listeners.set(e, l),
      removeEventListener: (e: string) => listeners.delete(e),
    }
    let allowed = false
    ctx.resume = async () => {
      if (allowed) ctx.state = 'running'
    }
    const ring = createRingtone(() => ctx, doc as never)
    ring.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(ctx.oscillators).toBe(0) // nothing can sound yet
    expect(doc.title).toContain('Jawwid')
    expect(doc.title).not.toBe('Jawwid') // but the tab says a call is waiting
    allowed = true
    listeners.get('pointerdown')!()
    await vi.advanceTimersByTimeAsync(0)
    expect(ctx.oscillators).toBe(4)
    ring.stop()
    expect(doc.title).toBe('Jawwid')
  })

  it('does nothing, and does not throw, where there is no Web Audio', () => {
    const ring = createRingtone(() => null, null)
    expect(() => {
      ring.start()
      ring.stop()
    }).not.toThrow()
  })
})

describe('an incoming call in Admin Web rings', () => {
  const sound = { starts: 0, stops: 0 }
  const createSound = () => ({
    start: () => void sound.starts++,
    stop: () => void sound.stops++,
  })
  const incoming = { callId: 'call-9', conversationId: 'conv-1', type: 'direct', initiatorId: 't1', initiatorName: 'Teacher T' }

  beforeEach(() => {
    fakeSocket.handlers.clear()
    sound.starts = 0
    sound.stops = 0
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({}), { status: 200, headers: { 'Content-Type': 'application/json' } })))
  })
  afterEach(() => vi.unstubAllGlobals())

  function render() {
    return renderWithProviders(
      <CallProvider createSound={createSound}>
        <CallOverlay />
      </CallProvider>,
      { staff: makeStaff({ id: 'staff_a', role: 'admin' }) },
    )
  }

  it('rings when a call comes in, and stops when the caller gives up', async () => {
    render()
    act(() => fakeSocket.serverEmits('call.incoming', incoming))
    await screen.findByRole('button', { name: 'Answer' })
    expect(sound.starts).toBe(1)
    act(() => fakeSocket.serverEmits('call.ended', { callId: 'call-9', conversationId: 'conv-1', outcome: 'missed', durationSeconds: null }))
    await waitFor(() => expect(sound.stops).toBeGreaterThanOrEqual(1))
  })

  it('stops when another of this admin\'s devices answers', async () => {
    render()
    act(() => fakeSocket.serverEmits('call.incoming', incoming))
    await screen.findByRole('button', { name: 'Answer' })
    expect(sound.starts).toBe(1)
    const stopsBefore = sound.stops
    act(() => fakeSocket.serverEmits('call.accepted', { callId: 'call-9', conversationId: 'conv-1', actorId: 'me' }))
    await waitFor(() => expect(sound.stops).toBeGreaterThan(stopsBefore))
  })
})
