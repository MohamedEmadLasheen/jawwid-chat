import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { payrollEngineApi, payrollEngineKeys, type AdvanceInput } from './api'

export function usePayrollEngineAccess(enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.access, queryFn: payrollEngineApi.access, enabled, staleTime: 60_000, retry: false })
}

/** The teacher-file tab السلف exists only where the server says this person may see the teaching department's payroll. */
export function useCanSeeTeacherAdvances(enabled = true): boolean {
  const access = usePayrollEngineAccess(enabled)
  return access.data?.enabled === true && access.data.departments.some((d) => d.dept === 'teaching')
}

export function useAdvances(kind: 'teacher' | 'staff', id: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.advances(kind, id), queryFn: () => payrollEngineApi.advances(kind, id), enabled })
}

function useInvalidating<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: payrollEngineKeys.all })
    },
  })
}
export const useAddAdvance = () => useInvalidating((v: AdvanceInput) => payrollEngineApi.addAdvance(v))
export const useRemoveAdvance = () => useInvalidating((id: string) => payrollEngineApi.removeAdvance(id))
