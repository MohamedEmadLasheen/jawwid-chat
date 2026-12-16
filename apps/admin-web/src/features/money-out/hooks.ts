import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { outApi, outKeys, uploadReceipt, type MoneyOutFilters, type NewAds, type NewExpense, type NewRecurring } from './api'

export function useMoneyOutAccess(enabled = true) {
  return useQuery({ queryKey: outKeys.access, queryFn: outApi.access, enabled, staleTime: 60_000, retry: false })
}

export function useMoneyOutOptions(enabled = true) {
  return useQuery({ queryKey: outKeys.options, queryFn: outApi.options, enabled, staleTime: 60_000 })
}

export function useMoneyOut(filters: MoneyOutFilters) {
  return useQuery({ queryKey: outKeys.list(filters), queryFn: () => outApi.list(filters) })
}

export function useRecurring(enabled: boolean) {
  return useQuery({ queryKey: outKeys.recurring, queryFn: outApi.recurring, enabled })
}

function useInvalidating<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => client.invalidateQueries({ queryKey: outKeys.all }),
  })
}

/** Uploads the receipt (when one is chosen), then creates the expense with its key. */
export function useCreateExpense() {
  return useInvalidating(async (v: { body: NewExpense; file: File | null }) => {
    const receiptKey = v.file ? await uploadReceipt(v.file) : undefined
    return outApi.create({ ...v.body, ...(receiptKey ? { receiptKey } : {}) })
  })
}
export function useCreateAds() {
  return useInvalidating((body: NewAds) => outApi.createAds(body))
}
export function useReverse() {
  return useInvalidating((v: { id: string; reason: string }) => outApi.reverse(v.id, v.reason))
}
export function useCreateRecurring() {
  return useInvalidating((body: NewRecurring) => outApi.createRecurring(body))
}
export function useStopRecurring() {
  return useInvalidating((id: string) => outApi.stopRecurring(id))
}
export function useConfirmDraft() {
  return useInvalidating((v: { id: string; amount: string }) => outApi.confirmDraft(v.id, v.amount))
}
export function useSkipDraft() {
  return useInvalidating((id: string) => outApi.skipDraft(id))
}
