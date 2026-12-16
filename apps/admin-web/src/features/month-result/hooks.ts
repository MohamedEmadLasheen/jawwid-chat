import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { resultApi, resultKeys } from './api'

export function useMonthResultAccess(enabled = true) {
  return useQuery({ queryKey: resultKeys.access, queryFn: resultApi.access, enabled, staleTime: 60_000, retry: false })
}

export function useMonthResult(month: string, enabled = true) {
  return useQuery({ queryKey: resultKeys.report(month), queryFn: () => resultApi.report(month), enabled })
}

function useInvalidating<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({ mutationFn: fn, onSettled: () => client.invalidateQueries({ queryKey: resultKeys.all }) })
}

export function useSaveSalary() {
  return useInvalidating((v: { month: string; department: string; amount: string }) => resultApi.saveSalary(v))
}
export function useCloseMonth() {
  return useInvalidating((month: string) => resultApi.close(month))
}
