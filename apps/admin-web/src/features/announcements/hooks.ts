import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { useDebounced } from '@/shared/hooks/useDebounced'
import { announcementsApi, type Audience } from './api'

export function useAnnouncementFacts() {
  return useQuery({ queryKey: qk.announcementFacts, queryFn: announcementsApi.facts, staleTime: 60_000 })
}

/** The live count: debounced, keyed on the audience so a chip toggled back is instant. */
export function useAnnouncementEstimate(audience: Audience | null) {
  const key = useDebounced(JSON.stringify(audience), 250)
  const parsed = JSON.parse(key) as Audience | null
  return useQuery({
    queryKey: qk.announcementEstimate(key),
    queryFn: () => announcementsApi.estimate(parsed!),
    enabled: parsed !== null,
    placeholderData: (previous) => previous,
  })
}

export function useCampaigns() {
  return useQuery({ queryKey: qk.announcementList, queryFn: announcementsApi.list })
}

export function useCampaign(id: string | null) {
  return useQuery({
    queryKey: qk.announcement(id ?? 'none'),
    queryFn: () => announcementsApi.get(id!),
    enabled: id !== null,
  })
}

export function useSendTest() {
  return useMutation({ mutationFn: announcementsApi.test })
}

export function useSendAnnouncement() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: announcementsApi.send,
    onSuccess: () => void client.invalidateQueries({ queryKey: qk.announcementList }),
  })
}
