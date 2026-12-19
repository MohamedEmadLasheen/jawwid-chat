import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { payrollEngineApi, payrollEngineKeys, type AdvanceInput, type PayDept, type PayeeKind } from './api'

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

// ---- the الحسابات page: department lists, one payslip, its inputs and its steps

export function useDeptSlips(dept: PayDept, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.dept(dept, month), queryFn: () => payrollEngineApi.dept(dept, month), enabled })
}
export function useSlip(kind: PayeeKind, id: string, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.slip(kind, id, month), queryFn: () => payrollEngineApi.slip(kind, id, month), enabled })
}
export function useNameRequests(teacherId: string, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.nameRequests(teacherId, month), queryFn: () => payrollEngineApi.nameRequests(teacherId, month), enabled })
}

/** Every step changes the same payslip, the department list and (once approved) the month result. */
function useStep<V>(fn: (v: V) => Promise<unknown>) {
  const client = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void client.invalidateQueries({ queryKey: payrollEngineKeys.all })
      void client.invalidateQueries({ queryKey: ['month-result'] })
    },
  })
}
type Who = { kind: PayeeKind; id: string; month: string }
export const useSetKpi = () => useStep((v: Who & { kpiHit: boolean }) => payrollEngineApi.setKpi(v.kind, v.id, v.month, v.kpiHit))
export const useAddLine = () => useStep((v: Who & { line: 'bonus' | 'deduction'; amount: string; reason: string }) => payrollEngineApi.addLine(v.kind, v.id, { month: v.month, kind: v.line, amount: v.amount, reason: v.reason }))
export const useRemoveLine = () => useStep((lineId: string) => payrollEngineApi.removeLine(lineId))
export const useApproveSlip = () => useStep((v: Who) => payrollEngineApi.approve(v.kind, v.id, v.month))
export const useMarkPaid = () => useStep((v: Who) => payrollEngineApi.markPaid(v.kind, v.id, v.month))
export const useUnapproveSlip = () => useStep((v: Who & { reason: string }) => payrollEngineApi.unapprove(v.kind, v.id, v.month, v.reason))
export const useSetPayee = () => useStep((v: Parameters<typeof payrollEngineApi.setPayee>[0]) => payrollEngineApi.setPayee(v))
export const useSetNameRequest = () => useStep((v: Parameters<typeof payrollEngineApi.setNameRequest>[0]) => payrollEngineApi.setNameRequest(v))

// ---- phase 7: the owner-set bonus rates and the cross-sale marker
export function useAwardRates(enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.rates, queryFn: payrollEngineApi.rates, enabled })
}
export function useCrossSell(staffId: string, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.crossSell(staffId, month), queryFn: () => payrollEngineApi.crossSell(staffId, month), enabled })
}
export const useSetAwardRates = () => useStep((v: Parameters<typeof payrollEngineApi.setRates>[0]) => payrollEngineApi.setRates(v))
export const useSetCrossSell = () => useStep((v: Parameters<typeof payrollEngineApi.setCrossSell>[0]) => payrollEngineApi.setCrossSell(v))

// ---- PD-86: the manager hands the department to the owner; the owner approves it in one action
export const useSubmitDept = () => useStep((v: { month: string; departmentId?: string }) => payrollEngineApi.submit(v))
export const useWithdrawDept = () => useStep((v: { month: string; departmentId: string }) => payrollEngineApi.withdraw(v.departmentId, v.month))
export const useApproveDept = () => useStep((v: { dept: PayDept; month: string; departmentId?: string }) => payrollEngineApi.approveDept(v.dept, { month: v.month, departmentId: v.departmentId }))
