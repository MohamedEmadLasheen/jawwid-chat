import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import type { Socket } from 'socket.io-client'
import { useRealtime } from '@/core/realtime/RealtimeProvider'
import { chatApi, chatKeys } from './chatApi'
import { journeyKeys } from '@/features/journey/api'
import { draftKeys } from './draftsApi'

/** Events that change a message the thread may be showing. */
const MESSAGE_EVENTS = [
  // message.created has a handler of its own (it also sends the delivery cursor).
  'message.deleted',
  // An author edited a message: the event names it, the thread re-reads it.
  'message.updated',
  'reaction.added',
  'reaction.removed',
  // PD-37: the ticks on this viewer's own messages changed (to them only).
  'message.status',
] as const

/** Events that change the list (activity, unread, membership). */
const LIST_EVENTS = [
  'conversation.updated',
  // PD-80: a held message appeared or was decided (staff only): the red on the row, the chip and the tab.
  'shield.changed',
  'conversation.membership_changed',
  'conversation.added',
  'conversation.access_revoked',
  // PD-36: someone asked this viewer in (their row moves to the top), or a
  // summons here was answered (Group Info's "waiting" rows re-read).
  'mention.created',
  'mention.updated',
  // PD-34/PD-37: this viewer read a chat on ANOTHER device or tab; its badge goes here too.
  'conversation.read',
  // The viewer marked a chat unread (or took the mark off) on ANOTHER device or tab.
  'conversation.unread_marked',
] as const

/** At most one delivery cursor per conversation in this window. */
export const DELIVERED_THROTTLE_MS = 1_000
const SUBSCRIBE_ACK_MS = 8_000
const UNKNOWN_ACTOR_ATTEMPTS = 4
const UNKNOWN_ACTOR_DELAY_MS = 250

/**
 * Ask the server to put this socket in a conversation's room.
 *
 * The client names a conversation, never a room, and the server runs the same
 * read check the REST path runs (staff scope included) before it joins. A
 * refusal is the server's verdict and is NOT retried -- except
 * `COMM.UNKNOWN_ACTOR`, which is the handshake race: the socket's `connect`
 * fires before the server has finished authenticating it.
 */
export async function subscribeConversation(
  socket: Socket,
  conversationId: string,
  isCancelled: () => boolean = () => false,
): Promise<{ ok: boolean; code?: string }> {
  for (let attempt = 1; ; attempt++) {
    let answer: { ok: boolean; code?: string }
    try {
      answer = await socket
        .timeout(SUBSCRIBE_ACK_MS)
        .emitWithAck('conversation.subscribe', { conversationId })
    } catch {
      answer = { ok: false, code: 'COMM.SUBSCRIBE_TIMEOUT' }
    }
    if (answer?.ok || answer?.code !== 'COMM.UNKNOWN_ACTOR') return answer ?? { ok: false }
    if (attempt >= UNKNOWN_ACTOR_ATTEMPTS || isCancelled()) return answer
    await new Promise((r) => setTimeout(r, UNKNOWN_ACTOR_DELAY_MS * attempt))
    if (isCancelled()) return answer
  }
}

/**
 * Live chat for the workspace that is on screen.
 *
 * ONE SOCKET. It uses the session's connection from RealtimeProvider and adds
 * its own listeners to it, removing exactly those on unmount -- so remounting
 * the page, or switching conversations, can never stack a second handler.
 *
 * SUBSCRIPTIONS FOLLOW THE LIST. Every conversation the server listed for this
 * admin is subscribed (so a message in a conversation that is not open still
 * moves the list), diffed rather than torn down and rebuilt when the list
 * changes, and re-requested after every reconnect because rooms do not survive
 * one. The list is the server's answer to "what may I read", so this can never
 * ask for more than that, and the server re-checks each request anyway.
 *
 * SIGNALS, NOT STATE. Nothing is written from an event payload -- a
 * `message.created` carries no body. Events invalidate queries and the data is
 * re-read through the authorized REST routes, which also makes a duplicated or
 * replayed event harmless.
 */
export function useChatRealtime(conversationIds: readonly string[]): void {
  const { socket } = useRealtime()
  const queryClient = useQueryClient()
  const subscribed = useRef(new Set<string>())
  const wantedKey = [...new Set(conversationIds)].sort().join(',')

  // Event handlers: registered once per socket, removed by reference.
  useEffect(() => {
    if (!socket) return
    let listTimer: ReturnType<typeof setTimeout> | undefined
    const refreshList = () => {
      clearTimeout(listTimer)
      // A burst (a busy group, a reconnect) becomes one list read.
      listTimer = setTimeout(() => void queryClient.invalidateQueries({ queryKey: chatKeys.list }), 250)
    }
    const onMessage = (payload: { conversationId?: unknown } | undefined) => {
      const id = typeof payload?.conversationId === 'string' ? payload.conversationId : null
      if (id) {
        void queryClient.invalidateQueries({ queryKey: chatKeys.messages(id) })
      }
      refreshList()
    }
    const onList = (payload: { conversationId?: unknown } | undefined) => {
      const id = typeof payload?.conversationId === 'string' ? payload.conversationId : null
      if (id) {
        void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(id) })
        // A pin or unpin arrives as conversation.updated: the pinned bar and
        // the messages' pinned flags re-read too.
        void queryClient.invalidateQueries({ queryKey: chatKeys.pins(id) })
        void queryClient.invalidateQueries({ queryKey: chatKeys.messages(id) })
      }
      refreshList()
    }

    // This browser has the message -- the author's ticks go to two grey. A
    // cursor over HTTP (the authorized route), never a list of ids; the server
    // moves only this viewer's own receipt, forward only. It runs for every
    // conversation the viewer may read, open or not, throttled per conversation
    // so a burst becomes one call carrying the newest seq.
    // One listener per event, so this one also does what onMessage does.
    const pending = new Map<string, string>()
    const lastSent = new Map<string, number>()
    const timers = new Map<string, ReturnType<typeof setTimeout>>()
    const flush = (id: string) => {
      timers.delete(id)
      const seq = pending.get(id)
      pending.delete(id)
      if (!seq) return
      lastSent.set(id, Date.now())
      void chatApi.markDelivered(id, seq).catch(() => undefined)
    }
    const onCreated = (payload: { conversationId?: unknown; seq?: unknown } | undefined) => {
      if (typeof payload?.conversationId === 'string' && typeof payload.seq === 'string') {
        const id = payload.conversationId
        const prev = pending.get(id)
        if (!prev || BigInt(payload.seq) > BigInt(prev)) pending.set(id, payload.seq)
        if (!timers.has(id)) {
          const wait = Math.max(0, DELIVERED_THROTTLE_MS - (Date.now() - (lastSent.get(id) ?? 0)))
          if (wait === 0) flush(id)
          else timers.set(id, setTimeout(() => flush(id), wait))
        }
      }
      onMessage(payload)
    }

    // PD-46 / CHATSCHED-002: a lesson changed -- the time cards of each conversation
    // it reaches re-read where their lessons stand, and "+" its tickets. It names its
    // conversations as a list; a query nobody shows is only marked stale.
    const onLesson = (payload: { conversationIds?: unknown } | undefined) => {
      const ids = Array.isArray(payload?.conversationIds) ? payload.conversationIds : []
      for (const id of ids) {
        if (typeof id !== 'string' || !id) continue
        void queryClient.invalidateQueries({ queryKey: journeyKeys.lessonNow(id) })
        void queryClient.invalidateQueries({ queryKey: journeyKeys.tickets(id) })
      }
    }

    // PD-94: a draft was saved, sent or deleted (here or on another device). No text travels: the drafts are re-read
    // through the authorized route -- the chat's own and the list's previews. A reconnect re-reads too (events may
    // have been missed while it was down).
    const onDraft = () => void queryClient.invalidateQueries({ queryKey: draftKeys.all })
    socket.on('draft.changed', onDraft)
    for (const event of MESSAGE_EVENTS) socket.on(event, onMessage)
    for (const event of LIST_EVENTS) socket.on(event, onList)
    socket.on('message.created', onCreated)
    socket.on('lesson.changed', onLesson)
    return () => {
      clearTimeout(listTimer)
      for (const t of timers.values()) clearTimeout(t)
      for (const event of MESSAGE_EVENTS) socket.off(event, onMessage)
      for (const event of LIST_EVENTS) socket.off(event, onList)
      socket.off('message.created', onCreated)
      socket.off('lesson.changed', onLesson)
      socket.off('draft.changed', onDraft)
    }
  }, [socket, queryClient])

  // Rooms do not survive a reconnect: re-request everything held.
  useEffect(() => {
    if (!socket) return
    const held = subscribed.current
    const resubscribe = () => {
      for (const id of held) void subscribeConversation(socket, id)
      // PD-94: a draft signal may have been missed while the connection was down.
      void queryClient.invalidateQueries({ queryKey: draftKeys.all })
    }
    socket.on('connect', resubscribe)
    return () => {
      socket.off('connect', resubscribe)
      for (const id of held) socket.emit('conversation.unsubscribe', { conversationId: id })
      held.clear()
    }
  }, [socket, queryClient])

  // Follow the list: subscribe what is new, unsubscribe what left.
  useEffect(() => {
    if (!socket) return
    const wanted = new Set(wantedKey ? wantedKey.split(',') : [])
    const held = subscribed.current
    for (const id of [...held]) {
      if (!wanted.has(id)) {
        held.delete(id)
        socket.emit('conversation.unsubscribe', { conversationId: id })
      }
    }
    for (const id of wanted) {
      if (held.has(id)) continue
      held.add(id)
      if (socket.connected) void subscribeConversation(socket, id, () => !held.has(id))
    }
  }, [socket, wantedKey])
}
