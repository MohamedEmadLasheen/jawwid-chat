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

export type PayeeKind = 'teacher' | 'staff'
export type TimeKind = 'full' | 'part'
export type AwardKey = 'sales_commission' | 'renewal_3m' | 'renewal_6m' | 'cross_sell'
export type LineKey = 'base' | 'hours' | 'kpi' | 'name_request' | 'bonus' | 'deduction' | 'advance' | AwardKey
export type Blocker = 'no_base' | 'no_rate' | 'time_kind_missing' | 'negative_net'

export interface SlipLine {
  key: LineKey
  /** +1 adds to the net, -1 takes from it. */
  sign: 1 | -1
  amountMinor: number
  /** Numbers and codes the screen shows as the line's arithmetic. */
  detail: Record<string, string | number | boolean | null>
}

export interface SlipView {
  key: string
  month: string
  status: 'draft' | 'approved' | 'paid'
  payee: { kind: PayeeKind; id: string; name: string; dept: PayDept; timeKind: TimeKind | null; teacherType?: 'hourly' | 'part' | 'full' | 'setup' | null; subject?: string | null }
  /** PD-85: when the payslip was sent to its person (إرسال); null / absent = not sent. */
  sentAt?: string | null
  currency: string
  lines: SlipLine[]
  earningsMinor: number
  deductionsMinor: number
  netMinor: number
  blockers: Blocker[]
  warnings: Array<{ code: 'unpriced_deductions' | 'lessons_without_report' | 'rate_not_set'; count: number }>
  kpiHit: boolean
  usd: { rateUnitsPerUsd: number; netUsdMinor: number } | null
  approvedAt: string | null
  paidAt: string | null
  canInput: boolean
  canApprove: boolean
  canUnapprove: boolean
  canMarkPaid: boolean
  unapprovals: Array<{ byName: string | null; at: string; reason: string }>
}

export interface DeptList {
  month: string
  dept: PayDept
  locked: boolean
  slips: SlipView[]
  candidates: Array<{ id: string; name: string }>
  totals: { approvedUsdMinor: number; draftCount: number; approvedCount: number; paidCount: number; sentCount?: number }
}
export interface SlipResult {
  month: string
  locked: boolean
  slip: SlipView
}
export interface NameRequestList {
  teacherId: string
  canInput: boolean
  learners: Array<{ id: string; name: string; requested: boolean }>
}
/** PD-84: the four owner-set bonus rates, USD in minor units; null = not set yet. */
export interface AwardRates {
  salesCommissionUsdMinor: number | null
  renewal3mUsdMinor: number | null
  renewal6mUsdMinor: number | null
  crossSellUsdMinor: number | null
}
export interface CrossSellList {
  canInput: boolean
  subscriptions: Array<{ subscriptionId: string; learnerName: string; planMonths: number | null; marked: boolean; awarded: boolean }>
}

export interface UploadedPng {
  objectKey: string
  mimeType: 'image/png'
  byteSize: number
  width: number
  height: number
}

export const payrollEngineKeys = {
  all: ['payroll-engine'] as const,
  access: ['payroll-engine', 'access'] as const,
  advances: (kind: string, id: string) => ['payroll-engine', 'advances', kind, id] as const,
  dept: (dept: PayDept, month: string) => ['payroll-engine', 'dept', dept, month] as const,
  slip: (kind: string, id: string, month: string) => ['payroll-engine', 'slip', kind, id, month] as const,
  nameRequests: (teacherId: string, month: string) => ['payroll-engine', 'name-requests', teacherId, month] as const,
  rates: ['payroll-engine', 'rates'] as const,
  crossSell: (staffId: string, month: string) => ['payroll-engine', 'cross-sell', staffId, month] as const,
}

const slipPath = (kind: string, id: string) => `/payroll-engine/slips/${kind}/${encodeURIComponent(id)}`

export const payrollEngineApi = {
  access: () => api.get<PayrollEngineAccess>('/payroll-engine/access'),
  rates: () => api.get<{ rates: AwardRates }>('/payroll-engine/settings'),
  setRates: (body: AwardRates) => api.put<{ rates: AwardRates }>('/payroll-engine/settings', body),
  crossSell: (staffId: string, month: string) => api.get<CrossSellList>('/payroll-engine/cross-sell', { staffId, month }),
  setCrossSell: (body: { subscriptionId: string; marked: boolean }) => api.put<{ ok: true }>('/payroll-engine/cross-sell', body),
  advances: (kind: string, id: string) => api.get<AdvanceList>('/payroll-engine/advances', { kind, id }),
  addAdvance: (body: AdvanceInput) => api.post<AdvanceList>('/payroll-engine/advances', body),
  removeAdvance: (id: string) => api.delete<AdvanceList>(`/payroll-engine/advances/${encodeURIComponent(id)}`),
  dept: (dept: PayDept, month: string) => api.get<DeptList>(`/payroll-engine/departments/${dept}`, { month }),
  slip: (kind: PayeeKind, id: string, month: string) => api.get<SlipResult>(slipPath(kind, id), { month }),
  setKpi: (kind: PayeeKind, id: string, month: string, kpiHit: boolean) => api.put<SlipResult>(`${slipPath(kind, id)}/kpi`, { month, kpiHit }),
  addLine: (kind: PayeeKind, id: string, body: { month: string; kind: 'bonus' | 'deduction'; amount: string; reason: string }) => api.post<SlipResult>(`${slipPath(kind, id)}/lines`, body),
  removeLine: (lineId: string) => api.delete<SlipResult>(`/payroll-engine/lines/${encodeURIComponent(lineId)}`),
  approve: (kind: PayeeKind, id: string, month: string) => api.post<SlipResult>(`${slipPath(kind, id)}/approve`, { month }),
  markPaid: (kind: PayeeKind, id: string, month: string) => api.post<SlipResult>(`${slipPath(kind, id)}/paid`, { month }),
  unapprove: (kind: PayeeKind, id: string, month: string, reason: string) => api.post<SlipResult>(`${slipPath(kind, id)}/unapprove`, { month, reason }),
  setPayee: (body: { kind: PayeeKind; id: string; dept?: PayDept; timeKind: TimeKind | null; currency?: string; base?: string }) => api.put<{ ok: true }>('/payroll-engine/payees', body),
  nameRequests: (teacherId: string, month: string) => api.get<NameRequestList>('/payroll-engine/name-requests', { teacherId, month }),
  setNameRequest: (body: { teacherId: string; learnerId: string; requested: boolean }) => api.put<unknown>('/payroll-engine/name-requests', body),
  openSend: (kind: PayeeKind, id: string, month: string) => api.post<{ conversationId: string; text: string }>(`${slipPath(kind, id)}/send/open`, { month }),
  send: (kind: PayeeKind, id: string, body: { month: string; attachment: UploadedPng; clientMessageId: string }) =>
    api.post<{ conversationId: string; messageId: string }>(`${slipPath(kind, id)}/send`, body),
}
