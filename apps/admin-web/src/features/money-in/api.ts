import { api } from '@/core/api/client'

/** Phase 3 "money in" wire contract (staff-authenticated). The server decides every request again. */

export type Department = 'sales' | 'operations'
export type MoneyMethod = 'card' | 'bank_transfer' | 'cash' | 'invoice'
export type MoneySource = 'payment' | 'stripe'

export interface MoneyInAccess {
  enabled: boolean
  /** The super admin: may retag, match and edit the bands. */
  canManage: boolean
}

export interface MoneyInRow {
  source: MoneySource
  id: string
  familyId: string | null
  familyName: string | null
  method: string
  amountMinor: number
  currency: string
  usdMinor: number
  rateUnitsPerUsd: number
  paidOn: string
  department: Department
  tagReason: string | null
  refundedMinor: number
  voided: boolean
  posted: boolean
  feeMinor: number | null
  feeCurrency: string | null
}

export interface DepartmentTotal {
  usdMinor: number
  count: number
}

export interface MoneyInList {
  month: string
  booksStarted: boolean
  rows: MoneyInRow[]
  totals: { usdMinor: number; count: number; sales: DepartmentTotal; operations: DepartmentTotal }
}

export interface MoneyInFilters {
  month: string
  department: '' | Department
  method: '' | MoneyMethod
  currency: string
}

export interface UnmatchedCharge {
  id: string
  amountMinor: number
  currency: string
  paidOn: string
  payerEmail: string | null
  customerId: string | null
  createdAt: string
}

export interface BreakdownRow {
  key: string
  families: number
  usdMinor: number
  percent: number
}

export interface Breakdown {
  month: string
  totalFamilies: number
  totalUsdMinor: number
  bandsAed: number[]
  amount: BreakdownRow[]
  packageLength: BreakdownRow[]
  children: BreakdownRow[]
}

export const moneyKeys = {
  all: ['money-in'] as const,
  access: ['money-in', 'access'] as const,
  list: (f: MoneyInFilters) => ['money-in', 'list', f] as const,
  unmatched: ['money-in', 'unmatched'] as const,
  families: (q: string) => ['money-in', 'families', q] as const,
  breakdown: (month: string) => ['money-in', 'breakdown', month] as const,
}

const seg = encodeURIComponent

export const moneyApi = {
  access: () => api.get<MoneyInAccess>('/money-in/access'),
  list: (f: MoneyInFilters) =>
    api.get<MoneyInList>('/money-in', {
      month: f.month,
      ...(f.department ? { department: f.department } : {}),
      ...(f.method ? { method: f.method } : {}),
      ...(f.currency ? { currency: f.currency } : {}),
    }),
  tag: (source: MoneySource, id: string, body: { department: Department; reason: string }) =>
    api.post<unknown>(`/money-in/${seg(source)}/${seg(id)}/tag`, body),
  unmatched: () => api.get<{ rows: UnmatchedCharge[] }>('/money-in/unmatched'),
  families: (q: string) => api.get<{ rows: Array<{ id: string; name: string }> }>('/money-in/families', { q }),
  match: (id: string, familyId: string) => api.post<unknown>(`/money-in/unmatched/${seg(id)}/match`, { familyId }),
  ignore: (id: string, reason: string) => api.post<unknown>(`/money-in/unmatched/${seg(id)}/ignore`, { reason }),
  breakdown: (month: string) => api.get<Breakdown>('/money-in/customer-breakdown', { month }),
  setBands: (bandsAed: number[]) => api.put<unknown>('/money-in/bands', { bandsAed }),
}
