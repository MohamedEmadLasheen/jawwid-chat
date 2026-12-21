import { useSyncExternalStore } from 'react'
import { api } from '@/core/api/client'

/**
 * The generated picture of a person or group a list screen draws, looked up by id.
 *
 * A list knows ids; the server draws the pictures. Every `<Avatar kind id>` on screen asks here, the asks of one
 * moment go out as ONE request (`POST /avatars/resolve`), and the answer is kept for the session (the links are
 * signed for an hour and carry the picture's fingerprint, so a changed picture is a new link on the next load).
 * Until the answer comes, and when there is none, the avatar shows letters. A failure is never shown.
 */
export type DirectoryKind = 'staff' | 'teacher' | 'contact' | 'conversation' | 'account'

const urls = new Map<string, string | null>()
const asked = new Set<string>()
const queue = new Map<string, { kind: DirectoryKind; id: string }>()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | null = null

const keyOf = (kind: DirectoryKind, id: string) => `${kind}:${id}`
const emit = () => listeners.forEach((l) => l())

async function flush() {
  timer = null
  const batch = [...queue.values()]
  queue.clear()
  for (let i = 0; i < batch.length; i += 300) {
    const part = batch.slice(i, i + 300)
    try {
      const r = await api.post<{ urls?: Record<string, string | null> }>('/avatars/resolve', { subjects: part })
      for (const s of part) urls.set(keyOf(s.kind, s.id), r?.urls?.[keyOf(s.kind, s.id)] ?? null)
    } catch {
      for (const s of part) urls.set(keyOf(s.kind, s.id), null)
    }
  }
  emit()
}

function ask(kind: DirectoryKind, id: string) {
  const k = keyOf(kind, id)
  if (asked.has(k)) return
  asked.add(k)
  queue.set(k, { kind, id })
  if (!timer) timer = setTimeout(() => void flush(), 25)
}

function subscribe(l: () => void) {
  listeners.add(l)
  return () => void listeners.delete(l)
}

/** The picture link for `kind`/`id`, or null while it is unknown or when the subject has none. */
export function useDirectoryAvatar(kind: DirectoryKind | undefined, id: string | null | undefined): string | null {
  const k = kind && id ? keyOf(kind, id) : null
  const url = useSyncExternalStore(
    subscribe,
    () => (k ? urls.get(k) ?? null : null),
    () => null,
  )
  if (kind && id) ask(kind, id)
  return url
}

/** Forget everything (sign-out): the next person must not see the last one's links. */
export function resetDirectoryAvatars() {
  urls.clear()
  asked.clear()
  queue.clear()
  emit()
}
