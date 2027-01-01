import { useQuery } from '@tanstack/react-query'
import { svmApi, svmKeys } from './api'

export function useSupervisorMonthAccess(enabled = true) {
  return useQuery({ queryKey: svmKeys.access, queryFn: svmApi.access, enabled, staleTime: 60_000, retry: false })
}
export function useSupervisorMonth(month: string) {
  return useQuery({ queryKey: svmKeys.list(month), queryFn: () => svmApi.list(month) })
}
export function useSupervisorDetail(staffId: string | null, month: string) {
  return useQuery({ queryKey: svmKeys.detail(staffId ?? '', month), queryFn: () => svmApi.detail(staffId as string, month), enabled: staffId !== null })
}
