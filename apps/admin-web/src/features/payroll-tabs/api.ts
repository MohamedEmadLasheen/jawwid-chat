import { api } from '@/core/api/client'

/** Payroll tabs wire contract (staff-authenticated). The server decides every request again; the page only follows its answers. */

export type PayTab = 'sales' | 'operations' | 'supervision' | 'marketing'
export type Tab = PayTab | 'other'
export const TAB_ORDER: readonly Tab[] = ['sales', 'operations', 'supervision', 'marketing', 'other']

export interface PayrollTabsAccess {
  enabled: boolean
  tabs: Array<{ tab: Tab; canRecord: boolean; canApprove: boolean }>
}

export interface SalaryRow {
  id: string
  tab: PayTab
  payee: { staffId: string | null; name: string }
  currency: string
  amountMinor: number
  rateUnitsPerUsd: number
  usdMinor: number
  note: string | null
  status: 'entered' | 'approved'
  enteredByName: string | null
  approvedAt: string | null
  canEdit: boolean
  canApprove: boolean
  /** Owner only, an approved row in an open month. */
  canUnapprove: boolean
  /** Who took an approval back, when and why (oldest first). */
  unapprovals: Array<{ byName: string | null; at: string; reason: string }>
}

export interface SalaryList {
  month: string
  tab: PayTab
  locked: boolean
  canRecord: boolean
  canApprove: boolean
  rows: SalaryRow[]
  totals: { approvedUsdMinor: number; pendingUsdMinor: number }
  people: Array<{ id: string; name: string; isManager: boolean }>
  allowsTypedName: boolean
}

export interface OtherRow {
  id: string
  kind: 'expense' | 'ads' | 'reversal'
  date: string
  account: { key: string; nameAr: string; nameEn: string }
  currency: string
  amountMinor: number
  usdMinor: number
  note: string | null
  reversed: boolean
  ledger: 'posted' | 'waiting' | 'not_in_books'
}

export interface OtherList {
  month: string
  tab: 'other'
  locked: boolean
  canRecord: boolean
  rows: OtherRow[]
  totalUsdMinor: number
}

export interface SalaryInput {
  month: string
  staffId?: string
  payeeName?: string
  amount: string
  currency: string
  note?: string
  approve?: boolean
}

export const payrollTabsKeys = {
  all: ['payroll-tabs'] as const,
  access: ['payroll-tabs', 'access'] as const,
  salaries: (tab: PayTab, month: string) => ['payroll-tabs', 'salaries', tab, month] as const,
  other: (month: string) => ['payroll-tabs', 'other', month] as const,
}

export const payrollTabsApi = {
  access: () => api.get<PayrollTabsAccess>('/payroll-tabs/access'),
  salaries: (tab: PayTab, month: string) => api.get<SalaryList>(`/payroll-tabs/${tab}/salaries`, { month }),
  create: (tab: PayTab, body: SalaryInput) => api.post<SalaryRow>(`/payroll-tabs/${tab}/salaries`, body),
  update: (id: string, body: { amount: string; currency: string; note?: string }) => api.patch<SalaryRow>(`/payroll-tabs/salaries/${id}`, body),
  remove: (id: string) => api.delete<{ id: string; removed: true }>(`/payroll-tabs/salaries/${id}`),
  unapprove: (id: string, reason: string) => api.post<SalaryRow>(`/payroll-tabs/salaries/${id}/unapprove`, { reason }),
  approve: (id: string) => api.post<SalaryRow>(`/payroll-tabs/salaries/${id}/approve`, {}),
  other: (month: string) => api.get<OtherList>('/payroll-tabs/other/expenses', { month }),
  createOther: (body: { date: string; account: string; currency: string; amount: string; note?: string }) => api.post<OtherRow>('/payroll-tabs/other/expenses', body),
}
