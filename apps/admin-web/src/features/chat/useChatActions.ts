import { useMutation, useQueryClient } from '@tanstack/react-query'
import { chatApi, chatKeys, type ChatConversation, type ChatViewerState } from './chatApi'
import { muteForeverUntil } from './chatView'

type Prefs = { archived?: boolean; pinned?: boolean; mutedUntil?: string | null; favorite?: boolean }

/**
 * Archive / pin / mute / favorite: the viewer's own preferences. Applied to the cached
 * list at once (they only ever affect this viewer), then confirmed by
 * re-reading the server's copy; a refusal rolls the list back.
 */
export function useConversationPreferences() {
  const queryClient = useQueryClient()
  const mutation = useMutation({
    mutationFn: ({ id, prefs }: { id: string; prefs: Prefs }) => chatApi.setPreferences(id, prefs),
    onMutate: async ({ id, prefs }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.list })
      const before = queryClient.getQueryData<ChatConversation[]>(chatKeys.list)
      queryClient.setQueryData<ChatConversation[]>(chatKeys.list, (all) =>
        all?.map((c) => (c.id === id ? { ...c, viewerState: merge(c.viewerState, prefs) } : c)),
      )
      return { before }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) queryClient.setQueryData(chatKeys.list, ctx.before)
    },
    onSettled: (_d, _e, { id }) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(id) })
    },
  })
  const unreadMutation = useMutation({
    mutationFn: ({ id, unread }: { id: string; unread: boolean }) => chatApi.markUnread(id, unread),
    onMutate: async ({ id, unread }) => {
      await queryClient.cancelQueries({ queryKey: chatKeys.list })
      const before = queryClient.getQueryData<ChatConversation[]>(chatKeys.list)
      queryClient.setQueryData<ChatConversation[]>(chatKeys.list, (all) =>
        all?.map((c) =>
          c.id === id
            ? { ...c, unreadCount: unread ? c.unreadCount : 0, viewerState: { ...merge(c.viewerState, {}), markedUnread: unread } }
            : c,
        ),
      )
      return { before }
    },
    onError: (_e, _v, ctx) => {
      if (ctx?.before) queryClient.setQueryData(chatKeys.list, ctx.before)
    },
    onSettled: (_d, _e, { id }) => {
      void queryClient.invalidateQueries({ queryKey: chatKeys.list })
      void queryClient.invalidateQueries({ queryKey: chatKeys.conversation(id) })
    },
  })
  return {
    /** Mark as unread (true) or as read (false). Resolves when the server has it; rejects on refusal (the list is rolled back). */
    markUnread: (id: string, unread: boolean) => unreadMutation.mutateAsync({ id, unread }),
    pin: (id: string, pinned: boolean) => mutation.mutate({ id, prefs: { pinned } }),
    archive: (id: string, archived: boolean) => mutation.mutate({ id, prefs: { archived } }),
    favorite: (id: string, favorite: boolean) => mutation.mutate({ id, prefs: { favorite } }),
    mute: (id: string, muted: boolean) =>
      mutation.mutate({ id, prefs: { mutedUntil: muted ? muteForeverUntil() : null } }),
    error: mutation.error,
  }
}

function merge(state: ChatViewerState | undefined, prefs: Prefs): ChatViewerState {
  const base = state ?? { pinned: false, archived: false, mutedUntil: null, favorite: false }
  return {
    pinned: prefs.pinned ?? base.pinned,
    favorite: prefs.favorite ?? base.favorite ?? false,
    archived: prefs.archived ?? base.archived,
    mutedUntil: prefs.mutedUntil === undefined ? base.mutedUntil : prefs.mutedUntil,
    markedUnread: base.markedUnread,
  }
}
