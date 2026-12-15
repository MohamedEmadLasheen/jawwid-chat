import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { qk } from '@/core/api/queryKeys'
import { financeApi, type MoneyLinePatch, type NewMoneyLine } from './api'

export function useFinanceOverview() {
  return useQuery({ queryKey: qk.financeOverview, queryFn: financeApi.overview })
}

/** Every write refetches the one overview, which holds all six sections. */
function useFinanceMutation<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => client.invalidateQueries({ queryKey: qk.financeAll }),
  })
}

export const useSetBooksStart = () => useFinanceMutation((date: string) => financeApi.setBooksStart(date))
export const useLockMonth = () => useFinanceMutation((month: string) => financeApi.lockMonth(month))
export const useSetEgpRate = () =>
  useFinanceMutation((v: { date: string; rate: string; note?: string }) => financeApi.setEgpRate(v))
export const useAddMoneyLine = () => useFinanceMutation((v: NewMoneyLine) => financeApi.addMoneyLine(v))
export const useUpdateMoneyLine = () =>
  useFinanceMutation((v: { key: string; patch: MoneyLinePatch }) => financeApi.updateMoneyLine(v.key, v.patch))
