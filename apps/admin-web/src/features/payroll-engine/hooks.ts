import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { payrollEngineApi, payrollEngineKeys, type AdvanceInput, type ItemCurrency, type ItemKind, type PayDept, type PayeeKind } from './api'

export function usePayrollEngineAccess(enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.access, queryFn: payrollEngineApi.access, enabled, staleTime: 60_000, retry: false })
}

/** The teacher-file tab السلف exists only where the server says this person may see the teaching department's payroll. */
export function useCanSeeTeacherAdvances(enabled = true): boolean {
  const access = usePayrollEngineAccess(enabled)
  return access.data?.enabled === true && access.data.departments.some((d) => d.dept === 'teaching')
}

export function useAdvances(kind: 'teacher' | 'staff', id: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.advances(kind, id), queryFn: () => payrollEngineApi.advances(kind, id), enabled, retry: false })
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
export const useSetAdvanceInstallment = () => useInvalidating((v: { id: string; installment: string }) => payrollEngineApi.setAdvanceInstallment(v.id, v.installment))
export const useRemoveAdvance = () => useInvalidating((id: string) => payrollEngineApi.removeAdvance(id))

// ---- the الحسابات page: department lists, one payslip, its inputs and its steps

export function useDeptSlips(dept: PayDept, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.dept(dept, month), queryFn: () => payrollEngineApi.dept(dept, month), enabled })
}
/** PD-88: the owner's summaries. `enabled` is false for everyone else, so no request is ever made (the server refuses them with 403 anyway). */
export function useAcademySummary(month: string, compare: string | null, enabled: boolean) {
  return useQuery({ queryKey: payrollEngineKeys.summary('academy', month, compare), queryFn: () => payrollEngineApi.summaryAcademy(month, compare), enabled, retry: false })
}
export function useDeptSummary(dept: PayDept, month: string, compare: string | null, enabled: boolean) {
  return useQuery({ queryKey: payrollEngineKeys.summary(dept, month, compare), queryFn: () => payrollEngineApi.summaryDept(dept, month, compare), enabled, retry: false })
}
export function useSlip(kind: PayeeKind, id: string, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.slip(kind, id, month), queryFn: () => payrollEngineApi.slip(kind, id, month), enabled })
}
export function useNameRequests(teacherId: string, month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.nameRequests(teacherId, month), queryFn: () => payrollEngineApi.nameRequests(teacherId, month), enabled })
}

export function useStudentTiers(enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.studentTiers, queryFn: payrollEngineApi.studentTiers, enabled })
}
/** `preview`: the subjects to count instead of the saved ones (null = the saved choice), so the total shows before anyone saves. */
export function useStudentCount(teacherId: string, month: string, enabled = true, preview: string[] | null = null) {
  return useQuery({
    queryKey: [...payrollEngineKeys.studentCount(teacherId, month), preview === null ? 'saved' : [...preview].sort().join(',')],
    queryFn: () => payrollEngineApi.studentCount(teacherId, month, preview ?? undefined),
    enabled,
    placeholderData: (prev) => prev,
  })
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
export const useAddLine = () => useStep((v: Who & { line: ItemKind; amount: string; reason?: string; name?: string; currency?: ItemCurrency }) => payrollEngineApi.addLine(v.kind, v.id, { month: v.month, kind: v.line, amount: v.amount, reason: v.reason, name: v.name, currency: v.currency }))
export const useRemoveLine = () => useStep((lineId: string) => payrollEngineApi.removeLine(lineId))
export const useApproveSlip = () => useStep((v: Who) => payrollEngineApi.approve(v.kind, v.id, v.month))
export const useMarkPaid = () => useStep((v: Who) => payrollEngineApi.markPaid(v.kind, v.id, v.month))
export const useUnapproveSlip = () => useStep((v: Who & { reason: string }) => payrollEngineApi.unapprove(v.kind, v.id, v.month, v.reason))
export const useSetPayee = () => useStep((v: Parameters<typeof payrollEngineApi.setPayee>[0]) => payrollEngineApi.setPayee(v))
export const useSetNameRequest = () => useStep((v: Parameters<typeof payrollEngineApi.setNameRequest>[0]) => payrollEngineApi.setNameRequest(v))

export const useSetStudentTiers = () => useStep((v: Parameters<typeof payrollEngineApi.setStudentTiers>[0]) => payrollEngineApi.setStudentTiers(v))
export const useSetCountSubject = () => useStep((v: Parameters<typeof payrollEngineApi.setCountSubject>[0]) => payrollEngineApi.setCountSubject(v))
export const useAdjustStudentCount = () => useStep((v: Parameters<typeof payrollEngineApi.adjustStudentCount>[0]) => payrollEngineApi.adjustStudentCount(v))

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

// ---- PD-87: the department's items, the counts of a person, the rate, and the owner's returns
export function useItems(departmentId: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.items(departmentId), queryFn: () => payrollEngineApi.items(departmentId), enabled })
}
export function useRate(month: string, enabled = true) {
  return useQuery({ queryKey: payrollEngineKeys.rate(month), queryFn: () => payrollEngineApi.rate(month), enabled })
}
export const useAddItem = () => useStep((v: Parameters<typeof payrollEngineApi.addItem>[0]) => payrollEngineApi.addItem(v))
export const useChangeItem = () => useStep((v: { id: string } & Parameters<typeof payrollEngineApi.changeItem>[1]) => payrollEngineApi.changeItem(v.id, { name: v.name, kind: v.kind, amount: v.amount, currency: v.currency }))
export const useRemoveItem = () => useStep((id: string) => payrollEngineApi.removeItem(id))
export const useSetCounts = () => useStep((v: Who & { counts: Array<{ itemId: string; count: number }> }) => payrollEngineApi.setCounts(v.kind, v.id, { month: v.month, counts: v.counts }))
export const useSetRate = () => useStep((v: Parameters<typeof payrollEngineApi.setRate>[0]) => payrollEngineApi.setRate(v))
export const useReturnSlip = () => useStep((v: Who & { note: string }) => payrollEngineApi.returnSlip(v.kind, v.id, { month: v.month, note: v.note }))
export const useReturnDept = () => useStep((v: { dept: PayDept; month: string; departmentId?: string; note: string }) => payrollEngineApi.returnDept(v.dept, { month: v.month, departmentId: v.departmentId, note: v.note }))
