import { api } from '@/core/api/client'

/**
 * `/teacher-applications/*` -- the PD-92 staff wire contract, mirrored from
 * apps/api/src/teacher-file/applications/teacher-application.service.ts. The page only shows
 * what `moves` and `can` say; the server decides every request again.
 */

// PD-96: `management_meeting` (لقاء الإدارة) is an optional stage of the teachers' circle, chosen per teacher.
export type Stage = 'received' | 'first_interview' | 'second_interview' | 'training' | 'management_meeting' | 'probation' | 'contract' | 'rejected'
export const STAGES: readonly Stage[] = ['received', 'first_interview', 'second_interview', 'training', 'management_meeting', 'probation', 'contract', 'rejected']
export const TRACK: readonly Stage[] = ['received', 'first_interview', 'second_interview', 'training', 'probation', 'contract']
/** PD-99: a subject is a key of the organization's subjects (twelve built in, staff can add more); the server sends its names. */
export type SubjectKey = string
export type TeachingAudience = 'arabs' | 'non_arabs' | 'both'
export interface SubjectName { ar: string; en: string }
export interface SubjectOption { key: string; nameAr: string; nameEn: string }

export interface ApplicantAccess {
  canView: boolean
  canManage: boolean
  role: string | null
}

export interface ApplicantRow {
  id: string
  name: string
  subject: string
  subjectName: SubjectName
  /** Arabs / non-Arabs / both (Quran, Arabic, Islamic Studies); null for the others and for older applications. */
  teachingAudience: TeachingAudience | null
  experienceYears: number | null
  hasVideo: boolean
  stage: Stage
  stageLabel: string
  interviewAt: string | null
  interviewTimeZone: string | null
  daysInProbation: number | null
  inProbation: boolean
  hasAccount: boolean
  createdAt: string
}

export interface ApplicantList {
  items: ApplicantRow[]
  counts: Record<string, number>
  total: number
  canManage: boolean
  subjects: SubjectOption[]
}

export interface StoredFile {
  fileId: string
  kind: string
  name: string | null
  mimeType: string
  byteSize: number
}

export type QuestionKind = 'text' | 'textarea' | 'number' | 'choice' | 'multichoice' | 'yesno' | 'files' | 'video' | 'audio'

export interface StoredAnswer {
  key: string
  label: string
  kind: QuestionKind
  step: number
  value: unknown
  files?: StoredFile[]
  links?: string[]
}

export interface ApplicantMove {
  to: Stage
  label: string
  needsInterview: boolean
  createsAccount: boolean
  isRejection: boolean
  needsDisableChoice: boolean
  managerOnly: boolean
}

export interface HistoryEvent {
  id: string
  kind: string
  fromStage: Stage | null
  toStage: Stage | null
  by: string | null
  body: string | null
  at: string
}

export interface ApplicantNote {
  id: string
  by: string | null
  body: string
  at: string
}

export interface CurrentMessage {
  id: string
  stage: Stage
  body: string
  edited: boolean
  emailed: boolean
  emailFailed: boolean
  at: string
  by: string | null
}

export interface ApplicantDetail {
  id: string
  name: string
  email: string
  whatsapp: string
  subject: SubjectKey
  subjectName: SubjectName
  teachingAudience: TeachingAudience | null
  country: string | null
  experienceYears: number | null
  stage: Stage
  stageLabel: string
  stageEnteredAt: string
  createdAt: string
  interview: { at: string; timeZone: string; meetingLink: string | null; display: string } | null
  teacherId: string | null
  hasAccount: boolean
  disablePending: boolean
  daysInProbation: number | null
  rejection: { fromStage: string | null; at: string | null; visibleReason: string | null; internalReason: string | null } | null
  answers: StoredAnswer[]
  files: Array<{ id: string; questionKey: string; kind: string; mimeType: string; byteSize: number; name: string | null }>
  history: HistoryEvent[]
  notes: ApplicantNote[]
  message: CurrentMessage | null
  sentMessages: Array<{ id: string; stage: Stage; edited: boolean; emailed: boolean; at: string; by: string | null }>
  outgoingText: string
  whatsappUrl: string
  trackingUrl: string | null
  moves: ApplicantMove[]
  can: { move: boolean; manage: boolean; note: boolean; editMessage: boolean }
  evaluation?: { opinion: string | null; trainingRating: number | null; trainingNote: string | null }
  meeting?: { assigneeId: string | null; assigneeName: string | null; note: string | null; held: boolean; canAssign: boolean; canNote: boolean }
  mailAvailable: boolean
}

/** The answer of a move: the new view, whether the e-mail went, and the account (its first-login code is shown once). */
export interface MoveResult extends ApplicantDetail {
  emailed: boolean | null
  account: { teacherId: string; signIn: string; firstLogin?: { code?: string; expiresAt: string; emailed: boolean; alreadyIssued?: boolean } } | null
}

export interface MoveBody {
  to: Stage
  interviewAt?: string
  timeZone?: string
  meetingLink?: string
  messageOverride?: string
  visibleReason?: string
  internalReason?: string
  disableAccount?: boolean
  sendEmail?: boolean
}

export interface QuestionOption {
  value: string
  label: string
}

export interface FormQuestion {
  id: string
  key: string
  step: number
  kind: QuestionKind
  labelAr: string
  helpAr: string | null
  labelEn?: string | null
  helpEn?: string | null
  options: QuestionOption[]
  required: boolean
  locked: boolean
  sortOrder: number
}

export interface QuestionBody {
  kind: QuestionKind
  step: number
  label: string
  help?: string | null
  labelEn?: string | null
  helpEn?: string | null
  required: boolean
  options?: Array<{ value: string; label: string }>
}

export interface SavedText {
  key: string
  label: string
  hint?: string
  body: string
}

const base = '/teacher-applications'

export const applicantKeys = {
  access: ['teacher-applications', 'access'] as const,
  list: (stage: string, subject: string, audience: string, q: string) => ['teacher-applications', 'list', stage, subject, audience, q] as const,
  all: ['teacher-applications'] as const,
  detail: (id: string) => ['teacher-applications', 'detail', id] as const,
  form: (subject?: string) => ['teacher-applications', 'form', subject ?? 'general'] as const,
  subjectForms: ['teacher-applications', 'form-subjects'] as const,
  texts: ['teacher-applications', 'texts'] as const,
  byTeacher: (teacherId: string) => ['teacher-applications', 'by-teacher', teacherId] as const,
}

/** PD-98: one subject's own form; without it, the general teachers' form. */
const subjectQuery = (subject?: string) => (subject ? `?subject=${encodeURIComponent(subject)}` : '')

export interface AudienceLink { audience: 'arabs' | 'non_arabs'; path: string; url: string | null }
export interface SubjectFormRow {
  subject: string; nameAr: string; nameEn: string; builtin: boolean; path: string; url: string | null; questionCount: number
  /** Quran, Arabic and Islamic Studies: the same form with Arabs / non-Arabs already chosen. */
  audienceLinks: AudienceLink[]
}
export interface SubjectForms { subjects: SubjectFormRow[]; general: { path: string; url: string | null } }

export const applicantApi = {
  access: () => api.get<ApplicantAccess>(`${base}/access`),
  list: (q: { stage?: string; subject?: string; audience?: string; q?: string }) => api.get<ApplicantList>(base, q),
  detail: (id: string) => api.get<ApplicantDetail>(`${base}/${id}`),
  fileUrl: (id: string, fileId: string) => api.get<{ url: string; mimeType: string; name: string | null; expiresInSeconds: number }>(`${base}/${id}/files/${fileId}/url`),
  addNote: (id: string, body: string) => api.post<ApplicantDetail>(`${base}/${id}/notes`, { body }),
  move: (id: string, body: MoveBody) => api.post<MoveResult>(`${base}/${id}/stage`, body),
  editMessage: (id: string, body: string, sendEmail: boolean) => api.put<ApplicantDetail>(`${base}/${id}/message`, { body, sendEmail }),
  resend: (id: string) => api.post<ApplicantDetail & { emailed: boolean }>(`${base}/${id}/message/send`),
  assignMeeting: (id: string, staffId: string | null) => api.put<ApplicantDetail>(`${base}/${id}/meeting/assignee`, { staffId }),
  meetingNote: (id: string, note: string) => api.put<ApplicantDetail>(`${base}/${id}/meeting/note`, { note }),
  assignees: () => api.get<{ items: Array<{ id: string; name: string; role: string }> }>(`${base}/meeting/assignees`),
  disable: (id: string) => api.post<ApplicantDetail>(`${base}/${id}/disable-account`),
  byTeacher: (teacherId: string) => api.get<{ id: string }>(`${base}/by-teacher/${teacherId}`),
  form: (subject?: string) => api.get<{ questions: FormQuestion[] }>(`${base}/form/questions${subjectQuery(subject)}`),
  subjectForms: () => api.get<SubjectForms>(`${base}/form/subjects`),
  createSubject: (b: { nameAr: string; nameEn: string }) => api.post<SubjectForms>(`${base}/form/subjects`, b),
  createQuestion: (b: QuestionBody, subject?: string) => api.post<{ questions: FormQuestion[] }>(`${base}/form/questions${subjectQuery(subject)}`, b),
  updateQuestion: (id: string, b: QuestionBody) => api.patch<{ questions: FormQuestion[] }>(`${base}/form/questions/${id}`, b),
  removeQuestion: (id: string) => api.delete<{ questions: FormQuestion[] }>(`${base}/form/questions/${id}`),
  reorder: (order: Array<{ id: string; step: number }>, subject?: string) => api.post<{ questions: FormQuestion[] }>(`${base}/form/questions/reorder${subjectQuery(subject)}`, { order }),
  texts: () => api.get<{ texts: SavedText[] }>(`${base}/form/texts`),
  saveText: (key: string, body: string) => api.put<{ texts: SavedText[] }>(`${base}/form/texts/${encodeURIComponent(key)}`, { body }),
}
