import { api } from '@/core/api/client'

/** Phase 4 "money out" wire contract (staff-authenticated). The server decides every request again. */

export type Kind = 'expense' | 'ads' | 'reversal'
export type Ledger = 'posted' | 'waiting' | 'not_in_books'

export interface Named {
  key: string
  nameAr: string
  nameEn: string
}

export interface MoneyOutAccess {
  enabled: boolean
  /** The super admin: may add, reverse and manage recurring expenses. */
  canManage: boolean
}

export interface MoneyOutOptions {
  departments: Named[]
  accounts: Array<Named & { departmentKey: string }>
  adsPlatforms: Named[]
  currencies: string[]
  canManage: boolean
}

export interface MoneyOutRow {
  id: string
  kind: Kind
  date: string
  department: Named
  account: Named
  currency: string
  amountMinor: number
  rateUnitsPerUsd: number
  usdMinor: number
  note: string | null
  hasReceipt: boolean
  adsPlatform: string | null
  campaign: string | null
  periodFrom: string | null
  periodTo: string | null
  recurring: boolean
  reversed: boolean
  reversesId: string | null
  reverseReason: string | null
  ledger: Ledger
}

export interface MoneyOutList {
  month: string
  booksStarted: boolean
  rows: MoneyOutRow[]
  totals: { usdMinor: number; count: number }
  egpPerUsd: number | null
}

export interface MoneyOutFilters {
  month: string
  department: string
  account: string
  currency: string
  kind?: 'expense' | 'ads'
}

export interface RecurringItem {
  id: string
  name: string
  department: Named
  account: Named
  currency: string
  amountMinor: number
  dayOfMonth: number
  active: boolean
  note: string | null
}

export interface RecurringDraft {
  id: string
  recurringId: string
  name: string
  department: Named
  account: Named
  currency: string
  amountMinor: number
  month: string
  dueDate: string
  status: 'draft'
}

export interface ReceiptUpload {
  objectKey: string
  uploadUrl: string
  method: 'PUT'
  headers: Record<string, string>
  expiresAt: string
}

export interface NewExpense {
  date: string
  department: string
  account: string
  currency: string
  amount: string
  note: string
  receiptKey?: string
}

export interface NewAds {
  platform: string
  campaign: string
  department: string
  from: string
  to: string
  amount: string
  currency: string
  note?: string
}

export interface NewRecurring {
  name: string
  department: string
  account: string
  currency: string
  amount: string
  dayOfMonth: number
  note?: string
}

export const outKeys = {
  all: ['money-out'] as const,
  access: ['money-out', 'access'] as const,
  options: ['money-out', 'options'] as const,
  list: (f: MoneyOutFilters) => ['money-out', 'list', f] as const,
  recurring: ['money-out', 'recurring'] as const,
}

const seg = encodeURIComponent

export const outApi = {
  access: () => api.get<MoneyOutAccess>('/money-out/access'),
  options: () => api.get<MoneyOutOptions>('/money-out/options'),
  list: (f: MoneyOutFilters) =>
    api.get<MoneyOutList>('/money-out', {
      month: f.month,
      ...(f.department ? { department: f.department } : {}),
      ...(f.account ? { account: f.account } : {}),
      ...(f.currency ? { currency: f.currency } : {}),
      ...(f.kind ? { kind: f.kind } : {}),
    }),
  create: (body: NewExpense) => api.post<MoneyOutRow>('/money-out', body),
  createAds: (body: NewAds) => api.post<MoneyOutRow>('/money-out/ads', body),
  reverse: (id: string, reason: string) => api.post<MoneyOutRow>(`/money-out/${seg(id)}/reverse`, { reason }),
  receiptUpload: (body: { mimeType: string; byteSize: number }) => api.post<ReceiptUpload>('/money-out/receipt', body),
  receiptUrl: (id: string) => api.get<{ url: string }>(`/money-out/${seg(id)}/receipt`),
  recurring: () => api.get<{ items: RecurringItem[]; drafts: RecurringDraft[] }>('/money-out/recurring'),
  createRecurring: (body: NewRecurring) => api.post<RecurringItem>('/money-out/recurring', body),
  stopRecurring: (id: string) => api.post<{ ok: true }>(`/money-out/recurring/${seg(id)}/stop`),
  confirmDraft: (id: string, amount: string) => api.post<MoneyOutRow>(`/money-out/drafts/${seg(id)}/confirm`, { amount }),
  skipDraft: (id: string) => api.post<{ ok: true }>(`/money-out/drafts/${seg(id)}/skip`),
}

/** Uploads the file straight to the storage URL the API signed; returns the key to send with the expense. */
export async function uploadReceipt(file: File): Promise<string> {
  const slot = await outApi.receiptUpload({ mimeType: file.type, byteSize: file.size })
  const res = await fetch(slot.uploadUrl, { method: slot.method, headers: slot.headers, body: file })
  if (!res.ok) throw new Error('receipt upload failed')
  return slot.objectKey
}
