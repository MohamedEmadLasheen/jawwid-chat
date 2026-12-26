import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { appUpdateApi, type UpdatePlatform, type UpdateSetting } from './api'

export function useAppUpdateSettings() {
  return useQuery({ queryKey: qk.appUpdate, queryFn: appUpdateApi.get })
}

export function useSaveAppUpdate() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: (v: { platform: UpdatePlatform; setting: UpdateSetting }) => appUpdateApi.save(v.platform, v.setting),
    onSuccess: () => client.invalidateQueries({ queryKey: qk.appUpdate }),
  })
}
