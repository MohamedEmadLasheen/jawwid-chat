import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { moneyApi, moneyKeys, type Department, type MoneyInFilters, type MoneySource } from './api'

export function useMoneyInAccess(enabled = true) {
  return useQuery({ queryKey: moneyKeys.access, queryFn: moneyApi.access, enabled, staleTime: 60_000, retry: false })
}

export function useMoneyIn(filters: MoneyInFilters) {
  return useQuery({ queryKey: moneyKeys.list(filters), queryFn: () => moneyApi.list(filters) })
}

export function useUnmatched(enabled: boolean) {
  return useQuery({ queryKey: moneyKeys.unmatched, queryFn: moneyApi.unmatched, enabled })
}

export function useFamilySearch(q: string) {
  return useQuery({ queryKey: moneyKeys.families(q), queryFn: () => moneyApi.families(q), enabled: q.trim().length >= 2 })
}

export function useBreakdown(month: string) {
  return useQuery({ queryKey: moneyKeys.breakdown(month), queryFn: () => moneyApi.breakdown(month) })
}

function useInvalidating<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => client.invalidateQueries({ queryKey: moneyKeys.all }),
  })
}

export function useRetag() {
  return useInvalidating((v: { source: MoneySource; id: string; department: Department; reason: string }) =>
    moneyApi.tag(v.source, v.id, { department: v.department, reason: v.reason }),
  )
}
export function useMatch() {
  return useInvalidating((v: { id: string; familyId: string }) => moneyApi.match(v.id, v.familyId))
}
export function useIgnore() {
  return useInvalidating((v: { id: string; reason: string }) => moneyApi.ignore(v.id, v.reason))
}
export function useSetBands() {
  return useInvalidating((bands: number[]) => moneyApi.setBands(bands))
}
