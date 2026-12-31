import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { hiringStageBarApi, type StageBarSettings } from './api'

export function useHiringStageBar() {
  return useQuery({ queryKey: qk.hiringStageBar, queryFn: hiringStageBarApi.get })
}

export function useSaveHiringStageBar() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (settings: StageBarSettings) => hiringStageBarApi.save(settings),
    onSuccess: (payload) => client.setQueryData(qk.hiringStageBar, payload),
  })
}
