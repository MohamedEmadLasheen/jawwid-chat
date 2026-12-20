import type { PayDept, PayeeKind } from '@/features/payroll-engine/api'

export const FINANCE_HUB_PATH = '/finance'
export type HubTab = 'payroll' | 'expenses' | 'result'

export const hubPath = (tab: HubTab, extra: Record<string, string> = {}): string => {
  const p = new URLSearchParams({ tab, ...extra })
  return `${FINANCE_HUB_PATH}?${p.toString()}`
}
export const payslipPath = (kind: PayeeKind, id: string, month: string, dept: PayDept): string =>
  `${FINANCE_HUB_PATH}/payslip/${kind}/${encodeURIComponent(id)}?${new URLSearchParams({ month, dept }).toString()}`
export const itemsPath = (departmentId: string, month: string, dept: PayDept): string =>
  `${FINANCE_HUB_PATH}/items/${encodeURIComponent(departmentId)}?${new URLSearchParams({ month, dept }).toString()}`
