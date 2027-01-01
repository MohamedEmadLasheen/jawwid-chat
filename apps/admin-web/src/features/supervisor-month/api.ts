import { api } from '@/core/api/client'

/** PD-103 "حصيلة المشرفات" wire contract (staff-authenticated). The server decides every request again. */

export interface Money {
  byCurrency: Record<string, number>
  /** EGP minor units at the month's payroll rate; null when a currency has no rate. */
  egpMinor: number | null
}
export interface Dept {
  id: string
  kind: string
  name: string
}
export type PackageType = 'new' | 'renewal' | 'returning' | 'added'
export const TYPES: readonly PackageType[] = ['new', 'renewal', 'returning', 'added']
export type Length = '1' | '2' | '3' | '6' | '12' | 'other'
export const LENGTHS: readonly Length[] = ['1', '2', '3', '6', '12', 'other']

export interface ListRow {
  staffId: string
  name: string
  department: Dept | null
  total: Money
  new: number
  renewal: number
  returning: number
  added: number
}
export interface UndecidedItem {
  paymentId: string
  source: 'payment' | 'stripe'
  reason: 'no_supervisor' | 'new_or_moved' | 'stripe_no_student'
  name: string | null
  familyName: string | null
  paidOn: string
  amountMinor: number
  currency: string
  department: 'sales' | 'operations'
  supervisorName: string | null
}
export interface Rate {
  egpPerUsd: number
  date: string
  source: string
}
export interface MonthList {
  month: string
  firstMonth: string
  rate: Rate | null
  rows: ListRow[]
  total: { money: Money; new: number; renewal: number; returning: number; added: number }
  undecided: { money: Money; items: UndecidedItem[] }
  paidByCurrency: Record<string, number>
}

export interface StudentLine {
  learnerId: string | null
  name: string
  familyName: string | null
  type: PackageType | 'unknown'
  subject: string
  planMonths: number | null
  lessonsIncluded: number | null
  length: Length
  commission: 'commission' | 'no_commission' | 'unknown' | null
  amountMinor: number
  currency: string
  paidOn: string
  counted: boolean
  instalment: boolean
}
export interface SupervisorDetail {
  staffId: string
  name: string
  department: Dept | null
  total: Money
  families: number
  students: number
  byType: Record<PackageType, { students: number; money: Money }>
  bySubject: Array<{ subject: string; students: number; lengths: Record<Length, number> }>
  instalments: {
    collected: Money & { payments: number }
    overdue: { money: Money; students: Array<{ learnerId: string | null; name: string; amountMinor: number; currency: string; dueOn: string }> }
  }
  added: StudentLine[]
  studentLines: StudentLine[]
}
export interface MonthDetail {
  month: string
  rate: Rate | null
  detail: SupervisorDetail
}

export const svmKeys = {
  all: ['supervisor-month'] as const,
  access: ['supervisor-month', 'access'] as const,
  list: (month: string) => ['supervisor-month', 'list', month] as const,
  detail: (staffId: string, month: string) => ['supervisor-month', 'detail', staffId, month] as const,
}

export const svmApi = {
  access: () => api.get<{ enabled: boolean }>('/supervisor-month/access'),
  list: (month: string) => api.get<MonthList>('/supervisor-month', { month }),
  detail: (staffId: string, month: string) => api.get<MonthDetail>(`/supervisor-month/${encodeURIComponent(staffId)}`, { month }),
}
