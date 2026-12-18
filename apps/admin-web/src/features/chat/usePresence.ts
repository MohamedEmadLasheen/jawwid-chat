import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useRealtime } from '@/core/realtime/RealtimeProvider'
import { chatApi, chatKeys, type ChatMember, type PresenceEntry } from './chatApi'

/**
 * Online / last seen of the staff, teachers AND parents (contacts) among
 * `members`, as the server lets this viewer see them (anyone they share a live
 * conversation with). Anyone the server leaves out is simply absent -- not
 * "offline". `presence.changed` re-reads, as every chat event does.
 */
export function usePresence(members: readonly ChatMember[], selfId: string | undefined): Map<string, PresenceEntry> {
  const { socket } = useRealtime()
  const queryClient = useQueryClient()
  const staff = members.filter((m) => m.actorKind === 'staff' && m.actorId !== selfId).map((m) => m.actorId)
  const teachers = members.filter((m) => m.actorKind === 'teacher').map((m) => m.actorId)
  const contacts = members.filter((m) => m.actorKind === 'contact' && m.actorId !== selfId).map((m) => m.actorId)
  const key = [...staff].sort().join(',') + '|' + [...teachers].sort().join(',') + '|' + [...contacts].sort().join(',')
  const asked = staff.length + teachers.length + contacts.length > 0

  const presence = useQuery({
    queryKey: chatKeys.presence(key),
    queryFn: () => {
      const s = staff.slice(0, 100)
      const t = teachers.slice(0, 100 - s.length)
      const c = contacts.slice(0, 100 - s.length - t.length)
      return chatApi.presence({ staff: s, teachers: t, contacts: c })
    },
    enabled: asked,
    staleTime: 30_000,
  })

  useEffect(() => {
    if (!socket || !asked) return
    const watched = new Set([...staff, ...teachers, ...contacts])
    const onChange = (p: { actorId?: unknown } | undefined) => {
      if (typeof p?.actorId === 'string' && watched.has(p.actorId)) {
        void queryClient.invalidateQueries({ queryKey: chatKeys.presence(key) })
      }
    }
    socket.on('presence.changed', onChange)
    return () => {
      socket.off('presence.changed', onChange)
    }
    // `key` is the membership; the arrays are rebuilt from it each render.
  }, [socket, queryClient, key, asked])

  return new Map((presence.data ?? []).map((p) => [p.actorId, p]))
}
