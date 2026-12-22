import { useQuery } from '@tanstack/react-query'
import { chatApi, chatKeys, type ChatConversation, type SupervisorTab } from './chatApi'

/**
 * The supervisor tabs at the top of the chat list (owner, 2026-12-22). The SERVER decides who sees which tab: the super
 * admin all of them, a department manager her department's, a primary supervisor only her own, and a backup one for every
 * primary she covers, for good. A staff-only query: anyone else never asks.
 */
export function useSupervisorTabs(enabled: boolean) {
  return useQuery({ queryKey: chatKeys.supervisorTabs, queryFn: chatApi.supervisorTabs, enabled, staleTime: 60_000 })
}

/**
 * Whose labels the viewer works with on this chat: the chat's supervisor when the viewer covers her (her labels are shared
 * both ways), else undefined = the viewer's own.
 */
export function labelOwnerFor(conv: Pick<ChatConversation, 'supervisor'> | undefined, tabs: readonly SupervisorTab[] | undefined, selfId: string | undefined) {
  const sup = conv?.supervisor?.id
  if (!sup || sup === selfId) return undefined
  return tabs?.find((t) => t.id === sup)?.canLabel ? sup : undefined
}
