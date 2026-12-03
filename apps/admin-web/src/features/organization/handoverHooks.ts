import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { chatKeys } from '@/features/chat/chatApi'
import { handoverApi, handoverKeys, type StartHandover } from './handoverApi'

export function useHandovers(enabled = true) {
  return useQuery({ queryKey: handoverKeys.list, queryFn: handoverApi.list, staleTime: 30_000, enabled })
}

export function useMyHandovers(enabled = true) {
  return useQuery({ queryKey: handoverKeys.mine, queryFn: handoverApi.mine, staleTime: 60_000, enabled })
}

export function useBook(supervisorId: string) {
  return useQuery({ queryKey: handoverKeys.book(supervisorId), queryFn: () => handoverApi.book(supervisorId), staleTime: 5_000 })
}

/** A handover moves who reaches which families and chats: refresh the structure, the chat list and the handovers. */
function useInvalidate() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: ['org'] })
    void qc.invalidateQueries({ queryKey: chatKeys.list })
  }
}

export function useStartHandover() {
  const done = useInvalidate()
  return useMutation({ mutationFn: (body: StartHandover) => handoverApi.start(body), onSuccess: done })
}

export function useTakeBack() {
  const done = useInvalidate()
  return useMutation({ mutationFn: (v: { id: string; reason: string }) => handoverApi.takeBack(v.id, v.reason), onSuccess: done })
}
