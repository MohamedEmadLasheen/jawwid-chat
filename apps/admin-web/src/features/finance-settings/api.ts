import { api } from '@/core/api/client'

/**
 * The academy's internal accounting settings (the Finance API). Super admin
 * only: the server answers 403 COMM.FINANCE_FORBIDDEN to anyone else.
 */

export type MoneyLineKind = 'income' | 'expense' | 'asset' | 'liability' | 'equity'
export const MONEY_LINE_KINDS: readonly MoneyLineKind[] = ['income', 'expense', 'asset', 'liability', 'equity']

export type RateSource = 'open_exchange_rates' | 'open_er_api' | 'currency_api' | 'manual'

export interface Department {
  key: string
  nameAr: string
  nameEn: string
}

export interface MoneyLine {
  key: string
  nameAr: string
  nameEn: string
  kind: MoneyLineKind
  departmentKey: string
  isSystem: boolean
  isActive: boolean
}

export interface FixedRate {
  currency: 'AED' | 'SAR' | 'USD'
  perUsd: string
}

export interface EgpRate {
  perUsd: string
  date: string
  source: string
}

export interface EgpHistoryRow {
  date: string
  perUsd: string
  source: RateSource
  note: string | null
  at: string
}

export interface FinanceOverview {
  reportingCurrency: 'USD'
  booksStartDate: string | null
  approvalLimit: string | null
  departments: Department[]
  moneyLines: MoneyLine[]
  rates: { today: string; fixed: FixedRate[]; egp: EgpRate | null; egpHistory: EgpHistoryRow[] }
  lockedMonths: Array<{ month: string; lockedAt: string }>
}

export interface NewMoneyLine {
  key: string
  nameAr: string
  nameEn: string
  kind: MoneyLineKind
  departmentKey: string
}

export interface MoneyLinePatch {
  nameAr?: string
  nameEn?: string
  departmentKey?: string
  isActive?: boolean
}

export const financeApi = {
  overview: () => api.get<FinanceOverview>('/finance/overview'),
  setBooksStart: (date: string) => api.put<unknown>('/finance/books-start', { date }),
  addMoneyLine: (body: NewMoneyLine) => api.post<unknown>('/finance/money-lines', body),
  updateMoneyLine: (key: string, patch: MoneyLinePatch) =>
    api.patch<unknown>(`/finance/money-lines/${encodeURIComponent(key)}`, patch),
  lockMonth: (month: string) => api.post<unknown>('/finance/locks', { month }),
  setEgpRate: (body: { date: string; rate: string; note?: string }) =>
    api.post<unknown>('/finance/rates', { currency: 'EGP', ...body }),
}
