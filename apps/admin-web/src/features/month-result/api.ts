import { api } from '@/core/api/client'

/** Phase 5 "month result" wire contract (staff-authenticated). Every *Usd is an integer of cents; the server decides every request again. */

export interface MonthResultAccess {
  enabled: boolean
  /** The super admin: may type the salaries and close the month. */
  canManage: boolean
}

export type MonthState = 'ready' | 'books_not_started' | 'before_books_start'

export interface DepartmentFigures {
  key: string
  nameAr: string
  nameEn: string
  moneyInUsd: number
  adsUsd: number
  toolsUsd: number
  otherUsd: number
  salariesUsd: number
  outUsd: number
  resultUsd: number
  /** The salaries figure is the sum of the approved salaries of the Payroll tabs (not the hand-typed total). */
  salariesFromApproved?: boolean
}

export type TotalFigures = Omit<DepartmentFigures, 'key' | 'nameAr' | 'nameEn'> & Partial<Pick<DepartmentFigures, 'key' | 'nameAr' | 'nameEn'>>

export interface MonthResult {
  month: string
  state: MonthState
  locked: boolean
  lockedAt: string | null
  reportingCurrency: 'USD'
  booksStart: string | null
  egpPerUsd: number | null
  departments: DepartmentFigures[]
  total: TotalFigures | null
  moneyInSplit: { salesUsd: number; operationsUsd: number } | null
  costPerStudent: { salesOutUsd: number; families: number; students: number; perStudentUsd: number | null } | null
}

export interface SalaryRow {
  department: string
  amountUsdMinor: number
}

export const resultKeys = {
  all: ['month-result'] as const,
  access: ['month-result', 'access'] as const,
  report: (month: string) => ['month-result', 'report', month] as const,
}

export const resultApi = {
  access: () => api.get<MonthResultAccess>('/month-result/access'),
  report: (month: string) => api.get<MonthResult>('/month-result', { month }),
  salaries: (month: string) => api.get<{ month: string; salaries: SalaryRow[] }>('/month-result/salaries', { month }),
  saveSalary: (body: { month: string; department: string; amount: string }) =>
    api.post<{ month: string; department: string; amountUsdMinor: number }>('/month-result/salaries', body),
  close: (month: string) => api.post<{ month: string; locked: true }>('/month-result/close', { month, confirmed: true, confirmedAgain: true }),
}
