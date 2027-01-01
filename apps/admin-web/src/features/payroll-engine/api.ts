import { api } from '@/core/api/client'

/** Payroll engine (PD-82) wire contract. Amounts are integer minor units; the server decides every request again. */

export type PayDept = 'teaching' | 'sales' | 'operations' | 'supervision' | 'marketing'

export interface PayrollEngineAccess {
  enabled: boolean
  isOwner: boolean
  /** PD-86: the manager of a department hands it to the owner. */
  canSubmit?: boolean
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
  /** What was typed, when it was not EGP, with the rates of that day. */
  original?: { currency: string; minor: number; perUsd: number | null; egpPerUsd: number | null } | null
}
export type AdvanceCurrency = 'EGP' | 'USD' | 'AED'
export interface AdvanceList {
  payee: { kind: 'teacher' | 'staff'; id: string; name: string; dept: PayDept }
  /** Always EGP: an advance is stored, deducted and counted in EGP. */
  currency: string | null
  canInput: boolean
  /** A staff member with no salary file yet: no advance can be taken from a payslip that does not exist. */
  needsSalary?: boolean
  /** Only the owner changes the monthly installment once it is set. */
  canSetInstallment?: boolean
  /** Today's units per USD (EGP, USD, AED), to preview the conversion; null for a viewer who cannot enter. */
  fx?: Partial<Record<AdvanceCurrency, number | null>> | null
  advances: Advance[]
  remainingMinor: number
}
export interface AdvanceInput {
  kind: 'teacher' | 'staff'
  id: string
  amount: string
  currency?: AdvanceCurrency
  installment: string
  startMonth: string
  note?: string
}

/** `former`: a person deleted completely whose slips stay; its id is the payee row's. Read and paid by the owner only. */
export type PayeeKind = 'teacher' | 'staff' | 'former'
export type TimeKind = 'full' | 'part'
export type AwardKey = 'sales_commission' | 'renewal_3m' | 'renewal_6m' | 'cross_sell'
export type LineKey = 'base' | 'hours' | 'tier_hours' | 'group_hours' | 'kpi' | 'name_request' | 'bonus' | 'deduction' | 'advance' | 'item' | AwardKey
export type Blocker = 'no_base' | 'no_rate' | 'time_kind_missing' | 'negative_net'

export interface SlipLine {
  key: LineKey
  /** +1 adds to the net, -1 takes from it. */
  sign: 1 | -1
  amountMinor: number
  /** Numbers and codes the screen shows as the line's arithmetic. */
  detail: Record<string, string | number | boolean | null>
}

/** PD-86: a teacher's month beside the pay (Teachers Supervision). Minutes are the paid minutes (lessons with a written report). */
export interface TeacherMonthStats {
  lessonsWithReport: number
  minutesWithReport: number
  /** PD-94: group lessons with a report, apart from the private ones. Absent from an older server. */
  groupLessonsWithReport?: number
  groupMinutesWithReport?: number
  trialsSubscribed: number
  trialsNotSubscribed: number
  absences: number
  lateness: number
  apologies: number
  disciplineDeductions: number
  disciplineDeductionMinor: number
  /** Decided deductions with no amount yet: not in the pay. Missing on an older server answer. */
  disciplineUnpriced?: number
}

/** PD-87: a department item (bonus / KPI / deduction, an amount per unit in EGP, USD or AED) and what the manager types: this month's count. */
export type ItemKind = 'bonus' | 'kpi' | 'deduction'
export type ItemCurrency = 'EGP' | 'USD' | 'AED'
export interface SlipItem {
  id: string
  name: string
  kind: ItemKind
  unitMinor: number
  currency: ItemCurrency
  count: number
}
/** The EGP-per-USD rate behind a slip: frozen (submitted / approved) or today's, with its date and source. */
export interface SlipRate {
  egpPerUsd: number
  date: string | null
  source: string | null
  frozen: boolean
}
export interface ReturnNote {
  note: string
  byName: string | null
  at: string
  scope: 'department' | 'person'
}
export interface SlipActivity {
  at: string
  byName: string | null
  action: string
  detail: Record<string, unknown>
}
export interface PayrollItem {
  id: string
  name: string
  kind: ItemKind
  amountMinor: number
  currency: ItemCurrency
  updatedAt: string
  updatedByName: string | null
}
export interface ItemsList {
  department: { id: string; name: string; kind: string }
  canEdit: boolean
  items: PayrollItem[]
}
export interface RateInfo {
  month: string
  rate: { egpPerUsd: number; date: string; source: string } | null
  canOverride: boolean
}

export type SlipStatus = 'draft' | 'submitted' | 'approved' | 'paid'
/** PD-86: one department behind a payroll department and where its month stands (`open` = the manager is still entering). */
export interface DeptSubmission {
  id: string
  name: string
  status: 'open' | 'submitted' | 'approved'
  submittedAt: string | null
  submittedByName: string | null
  people: number
  canSubmit: boolean
  canWithdraw: boolean
  /** PD-87 */
  canManageItems?: boolean
  returnNote?: ReturnNote | null
  rateEgpPerUsd?: number | null
}

export interface SlipView {
  key: string
  month: string
  status: SlipStatus
  stats?: TeacherMonthStats | null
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
  /** PD-87 (a staff payee's open slip, single-slip reads): the department's items with this month's count. */
  items?: SlipItem[]
  rate?: SlipRate | null
  canReturn?: boolean
  returnNote?: ReturnNote | null
  activity?: SlipActivity[]
}

export interface DeptList {
  month: string
  dept: PayDept
  locked: boolean
  slips: SlipView[]
  candidates: Array<{ id: string; name: string }>
  departments?: DeptSubmission[]
  totals: { approvedUsdMinor: number; draftCount: number; submittedCount?: number; approvedCount: number; paidCount: number; sentCount?: number }
}
export interface ApproveDeptResult {
  month: string
  dept: PayDept
  approved: number
  skipped: Array<{ key: string; name: string; reason: string }>
}
export interface SlipResult {
  month: string
  locked: boolean
  slip: SlipView
}
/** PD-93: the student-count tiers of the hourly teachers. Prices are EGP piastres an hour. */
export interface StudentTierSettings {
  minDays: number
  startMonth: string
  tiers: Array<{ from: number; rateMinor: number }>
  canEdit: boolean
}
export type NotCountedWhy = 'few_days' | 'not_arab' | 'not_marked' | 'other_course' | 'removed'
export interface StudentCountList {
  teacherId: string
  month: string
  scope: 'arab' | 'non_arab' | 'both' | null
  minDays: number
  /** The tiers pay this teacher this month (hourly, Arabs or both, from the first tier month). */
  applies: boolean
  /** The slip is approved or paid: the list is no longer shown, the slip keeps its numbers. */
  frozen: boolean
  /** Change the month's count (a student by hand, a subject on or off): the owner, the Teachers manager and the Teachers department. */
  canEdit: boolean
  /** Change the tiers and the 15-day number: the owner and the Teachers manager. */
  canEditTiers: boolean
  rateMinor: number | null
  count: number | null
  counted: Array<CountStudent & { added: boolean; reason: string | null }>
  notCounted: Array<CountStudent & { why: NotCountedWhy; reason: string | null }>
  /** How many students the teacher has in each subject, and whether the subject counts. */
  subjects: CountSubject[]
  /** The subjects switched on for this teacher (saved, or the preview). */
  optIns: string[]
  previewing: boolean
}
export interface CountStudent {
  learnerId: string
  name: string
  days: number
  subjects: Array<{ courseId: string | null; courseName: string | null; counted: boolean; days: number }>
  notice: { pausedSince: string | null; closedSince: string | null; closedSubject: string | null; closedUnsureSince: string | null; closedUnsureSubject: string | null; lastLessonOn: string | null }
}
export interface CountSubject { courseId: string | null; courseName: string | null; category: string | null; counted: boolean; byCategory: boolean; students: number; active: number }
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

/** PD-88 (owner only): a number beside the same number of the compared month. `other` is null when no month is compared; diffPct is null against 0. */
export interface SummaryMetric { value: number; other: number | null; diff: number | null; diffPct: number | null }
export interface SummaryItem { key: string; name: string; kind: ItemKind; source: 'item' | 'adhoc'; count: SummaryMetric; amount: SummaryMetric }
export interface SummaryStatuses { draft: SummaryMetric; submitted: SummaryMetric; approved: SummaryMetric; paid: SummaryMetric }
export interface DeptSummary {
  month: string
  compareMonth: string | null
  dept: PayDept
  people: SummaryMetric
  /** EGP minor units. */
  total: SummaryMetric
  base: SummaryMetric
  itemsTotal: SummaryMetric
  other: SummaryMetric
  statuses: SummaryStatuses
  items: SummaryItem[]
  /** Teachers: minutes taught / minutes paid on. */
  hours: { taught: SummaryMetric; paid: SummaryMetric } | null
  noRate: number
  /** EGP minor units: advances still owed at the end of the month, and what the month's payslips took. */
  advances?: SummaryAdvances
}
export interface SummaryAdvances { outstanding: SummaryMetric; deducted: SummaryMetric }
export interface AcademySummary {
  month: string
  compareMonth: string | null
  people: SummaryMetric
  total: SummaryMetric
  statuses: SummaryStatuses
  departments: Array<{ dept: PayDept; people: SummaryMetric; total: SummaryMetric; advances?: SummaryAdvances }>
  noRate: number
  advances?: SummaryAdvances
}

export const payrollEngineKeys = {
  summary: (scope: string, month: string, compare: string | null) => ['payroll-engine', 'summary', scope, month, compare] as const,
  all: ['payroll-engine'] as const,
  access: ['payroll-engine', 'access'] as const,
  advances: (kind: string, id: string) => ['payroll-engine', 'advances', kind, id] as const,
  dept: (dept: PayDept, month: string) => ['payroll-engine', 'dept', dept, month] as const,
  slip: (kind: string, id: string, month: string) => ['payroll-engine', 'slip', kind, id, month] as const,
  nameRequests: (teacherId: string, month: string) => ['payroll-engine', 'name-requests', teacherId, month] as const,
  studentTiers: ['payroll-engine', 'student-tiers'] as const,
  studentCount: (teacherId: string, month: string) => ['payroll-engine', 'student-count', teacherId, month] as const,
  rates: ['payroll-engine', 'rates'] as const,
  crossSell: (staffId: string, month: string) => ['payroll-engine', 'cross-sell', staffId, month] as const,
  items: (departmentId: string) => ['payroll-engine', 'items', departmentId] as const,
  rate: (month: string) => ['payroll-engine', 'rate', month] as const,
}

const slipPath = (kind: string, id: string) => `/payroll-engine/slips/${kind}/${encodeURIComponent(id)}`

export const payrollEngineApi = {
  access: () => api.get<PayrollEngineAccess>('/payroll-engine/access'),
  summaryAcademy: (month: string, compare: string | null) => api.get<AcademySummary>('/payroll-engine/summary/academy', { month, ...(compare ? { compare } : {}) }),
  summaryDept: (dept: PayDept, month: string, compare: string | null) => api.get<DeptSummary>(`/payroll-engine/summary/${dept}`, { month, ...(compare ? { compare } : {}) }),
  rates: () => api.get<{ rates: AwardRates }>('/payroll-engine/settings'),
  setRates: (body: AwardRates) => api.put<{ rates: AwardRates }>('/payroll-engine/settings', body),
  crossSell: (staffId: string, month: string) => api.get<CrossSellList>('/payroll-engine/cross-sell', { staffId, month }),
  setCrossSell: (body: { subscriptionId: string; marked: boolean }) => api.put<{ ok: true }>('/payroll-engine/cross-sell', body),
  advances: (kind: string, id: string) => api.get<AdvanceList>('/payroll-engine/advances', { kind, id }),
  addAdvance: (body: AdvanceInput) => api.post<AdvanceList>('/payroll-engine/advances', body),
  setAdvanceInstallment: (id: string, installment: string) => api.patch<AdvanceList>(`/payroll-engine/advances/${encodeURIComponent(id)}`, { installment }),
  removeAdvance: (id: string) => api.delete<AdvanceList>(`/payroll-engine/advances/${encodeURIComponent(id)}`),
  dept: (dept: PayDept, month: string) => api.get<DeptList>(`/payroll-engine/departments/${dept}`, { month }),
  submit: (body: { month: string; departmentId?: string }) => api.post<{ departmentId: string; month: string; status: 'submitted' }>('/payroll-engine/submissions', body),
  withdraw: (departmentId: string, month: string) => api.delete<{ departmentId: string; month: string; status: 'open' }>(`/payroll-engine/submissions/${encodeURIComponent(departmentId)}`, { month }),
  approveDept: (dept: PayDept, body: { month: string; departmentId?: string }) => api.post<ApproveDeptResult>(`/payroll-engine/departments/${dept}/approve`, body),
  slip: (kind: PayeeKind, id: string, month: string) => api.get<SlipResult>(slipPath(kind, id), { month }),
  setKpi: (kind: PayeeKind, id: string, month: string, kpiHit: boolean) => api.put<SlipResult>(`${slipPath(kind, id)}/kpi`, { month, kpiHit }),
  addLine: (kind: PayeeKind, id: string, body: { month: string; kind: ItemKind; amount: string; reason?: string; name?: string; currency?: ItemCurrency }) => api.post<SlipResult>(`${slipPath(kind, id)}/lines`, body),
  setCounts: (kind: PayeeKind, id: string, body: { month: string; counts: Array<{ itemId: string; count: number }> }) => api.put<SlipResult>(`${slipPath(kind, id)}/counts`, body),
  returnSlip: (kind: PayeeKind, id: string, body: { month: string; note: string }) => api.post<SlipResult>(`${slipPath(kind, id)}/return`, body),
  returnDept: (dept: PayDept, body: { month: string; departmentId?: string; note: string }) => api.post<unknown>(`/payroll-engine/departments/${dept}/return`, body),
  items: (departmentId: string) => api.get<ItemsList>('/payroll-engine/items', { departmentId }),
  addItem: (body: { departmentId: string; name: string; kind: ItemKind; amount: string; currency: ItemCurrency }) => api.post<ItemsList>('/payroll-engine/items', body),
  changeItem: (id: string, body: { name?: string; kind?: ItemKind; amount?: string; currency?: ItemCurrency }) => api.put<ItemsList>(`/payroll-engine/items/${encodeURIComponent(id)}`, body),
  removeItem: (id: string) => api.delete<ItemsList>(`/payroll-engine/items/${encodeURIComponent(id)}`),
  rate: (month: string) => api.get<RateInfo>('/payroll-engine/rate', { month }),
  setRate: (body: { rate: string; month: string; note?: string }) => api.put<RateInfo>('/payroll-engine/rate', body),
  removeLine: (lineId: string) => api.delete<SlipResult>(`/payroll-engine/lines/${encodeURIComponent(lineId)}`),
  approve: (kind: PayeeKind, id: string, month: string) => api.post<SlipResult>(`${slipPath(kind, id)}/approve`, { month }),
  markPaid: (kind: PayeeKind, id: string, month: string) => api.post<SlipResult>(`${slipPath(kind, id)}/paid`, { month }),
  unapprove: (kind: PayeeKind, id: string, month: string, reason: string) => api.post<SlipResult>(`${slipPath(kind, id)}/unapprove`, { month, reason }),
  setPayee: (body: { kind: PayeeKind; id: string; dept?: PayDept; timeKind: TimeKind | null; currency?: string; base?: string; month?: string }) => api.put<{ ok: true }>('/payroll-engine/payees', body),
  nameRequests: (teacherId: string, month: string) => api.get<NameRequestList>('/payroll-engine/name-requests', { teacherId, month }),
  setNameRequest: (body: { teacherId: string; learnerId: string; requested: boolean }) => api.put<unknown>('/payroll-engine/name-requests', body),
  studentTiers: () => api.get<StudentTierSettings>('/payroll-engine/student-tiers'),
  setStudentTiers: (body: { minDays?: number; tiers?: Array<{ from: number; rateMinor: number }> }) => api.put<StudentTierSettings>('/payroll-engine/student-tiers', body),
  studentCount: (teacherId: string, month: string, courses?: string[]) =>
    api.get<StudentCountList>('/payroll-engine/student-count', { teacherId, month, ...(courses ? { courses: courses.join(',') } : {}) }),
  setCountSubject: (body: { teacherId: string; courseId: string; counted: boolean; month?: string }) => api.put<StudentCountList>('/payroll-engine/student-count/subject', body),
  adjustStudentCount: (body: { teacherId: string; learnerId: string; month: string; action: 'add' | 'remove' | 'clear'; reason?: string }) => api.put<StudentCountList>('/payroll-engine/student-count', body),
  openSend: (kind: PayeeKind, id: string, month: string) => api.post<{ conversationId: string; text: string }>(`${slipPath(kind, id)}/send/open`, { month }),
  send: (kind: PayeeKind, id: string, body: { month: string; attachment: UploadedPng; clientMessageId: string }) =>
    api.post<{ conversationId: string; messageId: string }>(`${slipPath(kind, id)}/send`, body),
}
