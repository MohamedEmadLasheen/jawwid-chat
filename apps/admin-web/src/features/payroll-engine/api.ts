import { api } from '@/core/api/client'

/** Payroll engine (PD-82) wire contract. Amounts are integer minor units; the server decides every request again. */

export type PayDept = 'teaching' | 'sales' | 'operations' | 'supervision' | 'marketing'

export interface PayrollEngineAccess {
  enabled: boolean
  isOwner: boolean
  departments: Array<{ dept: PayDept; canInput: boolean; canApprove: boolean }>
}

export interface AdvanceInstallment {
  month: string
  amountMinor: number
}
export interface Advance {
  id: string
  currency: string | null
  amountMinor: number
  installmentMinor: number
  startMonth: string
  note: string | null
  takenMinor: number
  remainingMinor: number
  createdAt: string | null
  installments: AdvanceInstallment[]
  canDelete: boolean
}
export interface AdvanceList {
  payee: { kind: 'teacher' | 'staff'; id: string; name: string; dept: PayDept }
  currency: string | null
  canInput: boolean
  advances: Advance[]
  remainingMinor: number
}
export interface AdvanceInput {
  kind: 'teacher' | 'staff'
  id: string
  amount: string
  installment: string
  startMonth: string
  note?: string
}

export const payrollEngineKeys = {
  all: ['payroll-engine'] as const,
  access: ['payroll-engine', 'access'] as const,
  advances: (kind: string, id: string) => ['payroll-engine', 'advances', kind, id] as const,
}

export const payrollEngineApi = {
  access: () => api.get<PayrollEngineAccess>('/payroll-engine/access'),
  advances: (kind: string, id: string) => api.get<AdvanceList>('/payroll-engine/advances', { kind, id }),
  addAdvance: (body: AdvanceInput) => api.post<AdvanceList>('/payroll-engine/advances', body),
  removeAdvance: (id: string) => api.delete<AdvanceList>(`/payroll-engine/advances/${encodeURIComponent(id)}`),
}
