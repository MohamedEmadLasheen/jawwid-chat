import type { CreatedStaffAccount, NewStaffAccount } from '@/features/staff-accounts/api'
import { api } from '@/core/api/client'

/**
 * PD-96 `/hiring-applications/*`: the staff wire contract of وظائف جَوِّد, mirrored from
 * apps/api/src/teacher-file/applications/hiring-application.service.ts. The page shows what `moves` and `can` say;
 * the server decides every request again.
 */
export type HStage = 'received' | 'practical_task' | 'first_interview' | 'second_interview' | 'training' | 'management_meeting' | 'probation' | 'contract' | 'rejected'
export const H_STAGES: readonly HStage[] = ['received', 'practical_task', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected']
export const H_STAGE_LABEL: Record<HStage, string> = {
  received: 'في انتظار المراجعة', practical_task: 'المهمة العملية', first_interview: 'الانترفيو الأول', second_interview: 'الانترفيو الثاني', training: 'تحت التدريب',
  management_meeting: 'لقاء الإدارة', probation: 'تحت الاختبار', contract: 'العقد', rejected: 'لم يتم القبول',
}

export interface HiringAccess { canView: boolean; canManage: boolean; role: string | null; departments: string[] }
export interface HiringRow {
  id: string; name: string; jobSlug: string; jobTitle: string; level: 'employee' | 'manager'; departmentKey: string; departmentLabel: string
  stage: HStage; stageLabel: string; interviewAt: string | null; interviewTimeZone: string | null; taskDueAt: string | null; submissions: number
  daysInProbation: number | null; inProbation: boolean; createdAt: string
}
export interface HiringList { items: HiringRow[]; counts: Record<string, number>; total: number; canManage: boolean }

export interface StoredFile { fileId: string; kind: string; name: string | null; mimeType: string; byteSize: number }
export interface StoredAnswer { key: string; label: string; kind: string; step: number; value: unknown; files?: StoredFile[]; links?: string[] }
export interface HiringMove { to: HStage; label: string; needsInterview: boolean; sendsTasks: boolean; isRejection: boolean; ownerOnly: boolean; skipsMeeting: boolean }
export interface TaskSubmissionView { id: string; text: string | null; links: string[]; late: boolean; at: string; files: Array<{ id: string; kind: string; name: string | null; mimeType: string; byteSize: number }> }
export interface SentTask { id: string; taskId: string | null; body: string; edited: boolean; dueAt: string; sentAt: string; submissions: TaskSubmissionView[] }
export interface TaskTemplate { id: string; title: string | null; body: string; seeded?: boolean }
export interface HiringDetail {
  id: string; name: string; email: string; whatsapp: string; country: string | null
  job: { slug: string; title: string; level: 'employee' | 'manager'; departmentKey: string; departmentLabel: string }
  stage: HStage; stageLabel: string; stageEnteredAt: string; createdAt: string
  /** PD-101: the staff account made for this applicant, or null. */
  accountStaffId?: string | null
  interview: { at: string; timeZone: string; meetingLink: string | null; display: string } | null
  daysInProbation: number | null
  rejection: { fromStage: string | null; at: string | null; visibleReason: string | null; internalReason: string | null } | null
  answers: StoredAnswer[]
  history: Array<{ id: string; kind: string; fromStage: HStage | null; toStage: HStage | null; by: string | null; body: string | null; at: string }>
  notes: Array<{ id: string; by: string | null; body: string; at: string }>
  message: { id: string; stage: HStage; body: string; edited: boolean; emailed: boolean; emailFailed: boolean; at: string; by: string | null } | null
  messageMissing: boolean
  outgoingText: string
  whatsappUrl: string
  trackingUrl: string | null
  moves: HiringMove[]
  taskDueAt: string | null
  tasks: SentTask[]
  taskTemplates: TaskTemplate[]
  evaluation: { opinion: string | null; opinionBy: string | null; opinionAt: string | null; trainingRating: number | null; trainingNote: string | null }
  meeting: { assigneeId: string | null; assigneeName: string | null; assignedAt: string | null; note: string | null; noteBy: string | null; noteAt: string | null; held: boolean; canAssign: boolean; canNote: boolean }
  can: { createAccounts?: boolean; move: boolean; manage: boolean; note: boolean; editMessage: boolean; evaluate: boolean; addTask: boolean }
  mailAvailable: boolean
}
export interface HiringMoveResult extends HiringDetail { emailed: boolean | null; account?: CreatedStaffAccount | null }
export interface HiringMoveBody {
  to: HStage; interviewAt?: string; timeZone?: string; meetingLink?: string; messageOverride?: string; visibleReason?: string; internalReason?: string
  sendEmail?: boolean; taskDueAt?: string; tasks?: Array<{ taskId?: string; body?: string }>
  /** PD-101: into training or probation, the employee's account made in the same step (role chosen here). */
  account?: Omit<NewStaffAccount, 'name' | 'email' | 'applicationId'>
}
export interface JobRow { id: string; slug: string; title: string; level: 'employee' | 'manager'; departmentKey: string; departmentLabel: string; open: boolean; tasks: number; openApplicants: number; path: string; url: string | null }
export interface DepartmentRow { key: string; label: string; core: boolean; departmentId: string | null; departmentName: string | null; managerName: string | null; handledBy: string }
export interface TaskRow { id: string; title: string | null; body: string; sortOrder?: number }
export type Audience = 'staff' | 'marketing' | 'manager'
export interface FormQuestion {
  id: string; key: string; step: number; kind: string; labelAr: string; helpAr: string | null; labelEn?: string | null; helpEn?: string | null; options: Array<{ value: string; label: string }>
  required: boolean; locked: boolean; sortOrder: number; condition?: unknown
}
export interface SavedText { key: string; label: string; hint?: string; body: string }

const base = '/hiring-applications'
export const hiringKeys = {
  all: ['hiring'] as const,
  access: ['hiring', 'access'] as const,
  list: (f: { stage: string; job: string; q: string }) => ['hiring', 'list', f.stage, f.job, f.q] as const,
  detail: (id: string) => ['hiring', 'detail', id] as const,
  jobs: ['hiring', 'jobs'] as const,
  departments: ['hiring', 'departments'] as const,
  tasks: (jobId: string) => ['hiring', 'tasks', jobId] as const,
  form: (a: string) => ['hiring', 'form', a] as const,
  texts: ['hiring', 'texts'] as const,
  assignees: ['hiring', 'assignees'] as const,
}

export const hiringApi = {
  access: () => api.get<HiringAccess>(`${base}/access`),
  list: (q: { stage?: string; job?: string; q?: string }) => api.get<HiringList>(base, q),
  detail: (id: string) => api.get<HiringDetail>(`${base}/${id}`),
  fileUrl: (id: string, fileId: string) => api.get<{ url: string; mimeType: string; name: string | null }>(`${base}/${id}/files/${fileId}/url`),
  addNote: (id: string, body: string) => api.post<HiringDetail>(`${base}/${id}/notes`, { body }),
  move: (id: string, body: HiringMoveBody) => api.post<HiringMoveResult>(`${base}/${id}/stage`, body),
  addTask: (id: string, body: { taskId?: string; body?: string; dueAt?: string }) => api.post<HiringDetail>(`${base}/${id}/tasks`, body),
  editMessage: (id: string, body: string, sendEmail: boolean) => api.put<HiringDetail>(`${base}/${id}/message`, { body, sendEmail }),
  resend: (id: string) => api.post<HiringDetail & { emailed: boolean }>(`${base}/${id}/message/send`),
  saveEvaluation: (id: string, b: { opinion?: string; trainingRating?: number | null; trainingNote?: string }) => api.put<HiringDetail>(`${base}/${id}/evaluation`, b),
  assignMeeting: (id: string, staffId: string | null) => api.put<HiringDetail>(`${base}/${id}/meeting/assignee`, { staffId }),
  meetingNote: (id: string, note: string) => api.put<HiringDetail>(`${base}/${id}/meeting/note`, { note }),
  assignees: () => api.get<{ items: Array<{ id: string; name: string; role: string }> }>(`${base}/meeting/assignees`),
  jobs: () => api.get<{ canManage: boolean; items: JobRow[] }>(`${base}/jobs`),
  setJobOpen: (jobId: string, open: boolean) => api.patch<{ canManage: boolean; items: JobRow[] }>(`${base}/jobs/${jobId}`, { open }),
  departments: () => api.get<{ items: DepartmentRow[]; departments: Array<{ id: string; name: string; kind: string }> }>(`${base}/departments`),
  linkDepartment: (key: string, departmentId: string | null) => api.put<unknown>(`${base}/departments/${key}`, { departmentId }),
  tasks: (jobId: string) => api.get<{ job: { id: string; title: string }; items: TaskRow[] }>(`${base}/jobs/${jobId}/tasks`),
  createTask: (jobId: string, b: { title?: string; body: string }) => api.post<{ items: TaskRow[] }>(`${base}/jobs/${jobId}/tasks`, b),
  updateTask: (taskId: string, b: { title?: string | null; body?: string }) => api.patch<unknown>(`${base}/tasks/${taskId}`, b),
  removeTask: (taskId: string) => api.delete<unknown>(`${base}/tasks/${taskId}`),
  form: (audience: Audience) => api.get<{ questions: FormQuestion[] }>(`${base}/form/questions`, { audience }),
  createQuestion: (audience: Audience, b: { kind: string; step: number; label: string; help?: string | null; required: boolean; options?: Array<{ value: string; label: string }> }) =>
    api.post<{ questions: FormQuestion[] }>(`${base}/form/questions?audience=${audience}`, b),
  updateQuestion: (id: string, b: { kind: string; step: number; label: string; help?: string | null; required: boolean; options?: Array<{ value: string; label: string }> }) =>
    api.patch<{ questions: FormQuestion[] }>(`${base}/form/questions/${id}`, b),
  removeQuestion: (id: string) => api.delete<{ questions: FormQuestion[] }>(`${base}/form/questions/${id}`),
  texts: () => api.get<{ texts: SavedText[] }>(`${base}/form/texts`),
  saveText: (key: string, body: string) => api.put<{ texts: SavedText[] }>(`${base}/form/texts/${encodeURIComponent(key)}`, { body }),
}
