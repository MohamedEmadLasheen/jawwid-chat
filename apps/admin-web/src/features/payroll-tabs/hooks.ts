import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { TAB_ORDER, payrollTabsApi, payrollTabsKeys, type PayTab, type SalaryInput } from './api'
import { payrollTabPath } from './paths'

export function usePayrollTabsAccess(enabled = true) {
  return useQuery({ queryKey: payrollTabsKeys.access, queryFn: payrollTabsApi.access, enabled, staleTime: 60_000, retry: false })
}

export function useSalaries(tab: PayTab, month: string, enabled = true) {
  return useQuery({ queryKey: payrollTabsKeys.salaries(tab, month), queryFn: () => payrollTabsApi.salaries(tab, month), enabled })
}

export function useOtherExpenses(month: string, enabled = true) {
  return useQuery({ queryKey: payrollTabsKeys.other(month), queryFn: () => payrollTabsApi.other(month), enabled })
}

function useInvalidating<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: payrollTabsKeys.all })
      // The approved totals feed the month result.
      void client.invalidateQueries({ queryKey: ['month-result'] })
    },
  })
}

export const useCreateSalary = (tab: PayTab) => useInvalidating((v: SalaryInput) => payrollTabsApi.create(tab, v))
export const useUpdateSalary = () => useInvalidating((v: { id: string; amount: string; currency: string; note?: string }) => payrollTabsApi.update(v.id, { amount: v.amount, currency: v.currency, note: v.note }))
export const useRemoveSalary = () => useInvalidating((id: string) => payrollTabsApi.remove(id))
export const useApproveSalary = () => useInvalidating((id: string) => payrollTabsApi.approve(id))
export const useUnapproveSalary = () => useInvalidating((v: { id: string; reason: string }) => payrollTabsApi.unapprove(v.id, v.reason))
export const useCreateOther = () => useInvalidating((v: Parameters<typeof payrollTabsApi.createOther>[0]) => payrollTabsApi.createOther(v))

/** Where a person with department tabs but no teacher-pay right lands from /payroll: their first tab (null: none, or not known yet). */
export function useFirstPayrollTabPath(enabled = true): string | null {
  const access = usePayrollTabsAccess(enabled)
  const first = TAB_ORDER.find((t) => access.data?.enabled === true && access.data.tabs.some((x) => x.tab === t))
  return first ? payrollTabPath(first) : null
}
