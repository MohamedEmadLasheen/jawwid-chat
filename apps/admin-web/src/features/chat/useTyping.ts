import { useCallback, useEffect, useRef, useState } from 'react'
import { useRealtime } from '@/core/realtime/RealtimeProvider'

/** How often a typist says "still typing" (the server re-announces at most every 5 s). */
export const TYPING_PING_MS = 3_000
/** A pause this long is a stop. */
export const TYPING_IDLE_MS = 5_000
/** An indicator not heard about for this long is dropped (realtime.typing_ttl_seconds). */
export const TYPING_SHOW_MS = 8_000

/**
 * PD-37: tell the conversation this person is typing. Throttled here and
 * debounced again on the server; the server decides whether the typist may
 * type at all (a seated member) and who hears it (seated members only).
 *
 * `typed(text)` on every change of the draft; `stop()` on send. Leaving the
 * chat, an empty draft or a pause all stop.
 */
export function useTypingSignal(conversationId: string): {
  typed: (text: string) => void
  recording: (on: boolean) => void
  stop: () => void
} {
  const { socket } = useRealtime()
  const lastPing = useRef(0)
  const active = useRef(false)
  const idle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const recordingTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined)

  const stop = useCallback(() => {
    clearTimeout(idle.current)
    clearInterval(recordingTimer.current)
    recordingTimer.current = undefined
    if (!active.current) return
    active.current = false
    lastPing.current = 0
    socket?.emit('typing.stop', { conversationId })
  }, [socket, conversationId])

  const typed = useCallback(
    (text: string) => {
      if (!socket) return
      if (text.trim() === '') {
        stop()
        return
      }
      const now = Date.now()
      if (now - lastPing.current >= TYPING_PING_MS) {
        socket.emit('typing.start', { conversationId, activity: 'typing' })
        lastPing.current = now
        active.current = true
      }
      clearTimeout(idle.current)
      idle.current = setTimeout(stop, TYPING_IDLE_MS)
    },
    [socket, conversationId, stop],
  )

  // "Recording audio…": announced while a voice note is being recorded, renewed
  // like typing (the server lapses it), stopped by `recording(false)`.
  const recording = useCallback(
    (on: boolean) => {
      if (!on) {
        stop()
        return
      }
      if (!socket) return
      clearInterval(recordingTimer.current)
      socket.emit('typing.start', { conversationId, activity: 'recording' })
      active.current = true
      recordingTimer.current = setInterval(
        () => socket.emit('typing.start', { conversationId, activity: 'recording' }),
        TYPING_PING_MS,
      )
    },
    [socket, conversationId, stop],
  )

  // Switching chats or leaving the page is a stop.
  useEffect(() => stop, [stop])
  return { typed, recording, stop }
}

export type LiveActivity = 'typing' | 'recording'
export interface Typer {
  actorId: string
  name: string
  activity: LiveActivity
}

interface TypingPayload {
  conversationId?: unknown
  actorId?: unknown
  displayName?: unknown
  activity?: unknown
}

/**
 * Who is typing or recording a voice note, in EVERY conversation, by
 * conversation id. The server sends it to whoever may read the conversation
 * (seated members and staff with standing alike), so nothing here is gated on
 * membership. `activity` is absent from old servers: that means typing. An
 * indicator lapses after TYPING_SHOW_MS without news, so a lost stop cannot
 * leave it on screen.
 */
export function useTypingByConversation(selfId: string | undefined): Map<string, Typer[]> {
  const { socket } = useRealtime()
  const [typers, setTypers] = useState<Map<string, Map<string, Typer & { until: number }>>>(() => new Map())

  useEffect(() => {
    setTypers(new Map())
    if (!socket) return
    const valid = (p: TypingPayload | undefined) =>
      typeof p?.conversationId === 'string' && typeof p.actorId === 'string' && p.actorId !== selfId
    const onStart = (p: TypingPayload | undefined) => {
      if (!valid(p)) return
      const conv = p!.conversationId as string
      const actorId = p!.actorId as string
      setTypers((all) => {
        const next = new Map(all)
        const inConv = new Map(next.get(conv) ?? [])
        inConv.set(actorId, {
          actorId,
          name: typeof p!.displayName === 'string' && p!.displayName ? p!.displayName : '…',
          activity: p!.activity === 'recording' ? 'recording' : 'typing',
          until: Date.now() + TYPING_SHOW_MS,
        })
        next.set(conv, inConv)
        return next
      })
    }
    const onStop = (p: TypingPayload | undefined) => {
      if (!valid(p)) return
      const conv = p!.conversationId as string
      const actorId = p!.actorId as string
      setTypers((all) => {
        if (!all.get(conv)?.has(actorId)) return all
        const next = new Map(all)
        const inConv = new Map(next.get(conv)!)
        inConv.delete(actorId)
        if (inConv.size === 0) next.delete(conv)
        else next.set(conv, inConv)
        return next
      })
    }
    socket.on('typing.started', onStart)
    socket.on('typing.stopped', onStop)
    return () => {
      socket.off('typing.started', onStart)
      socket.off('typing.stopped', onStop)
    }
  }, [socket, selfId])

  // Lapse indicators nobody renewed.
  useEffect(() => {
    let soonest = Infinity
    for (const inConv of typers.values()) for (const t of inConv.values()) soonest = Math.min(soonest, t.until)
    if (soonest === Infinity) return
    const timer = setTimeout(() => {
      const now = Date.now()
      setTypers((all) => {
        const next = new Map<string, Map<string, Typer & { until: number }>>()
        for (const [conv, inConv] of all) {
          const alive = new Map([...inConv].filter(([, t]) => t.until > now))
          if (alive.size > 0) next.set(conv, alive)
        }
        return next
      })
    }, Math.max(0, soonest - Date.now()) + 10)
    return () => clearTimeout(timer)
  }, [typers])

  return new Map([...typers].map(([conv, inConv]) => [conv, [...inConv.values()].map(({ actorId, name, activity }) => ({ actorId, name, activity }))]))
}

/** Who is typing or recording in ONE conversation. */
export function useTypers(conversationId: string, selfId: string | undefined): Typer[] {
  const all = useTypingByConversation(selfId)
  return all.get(conversationId) ?? []
}
