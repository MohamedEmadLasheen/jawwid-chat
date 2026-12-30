/**
 * PD-92: the public application API. No sign-in: no token store, no refresh, no cookies. The form token the server
 * issues stands in for a session (apps/api teacher-application-public.service.ts).
 */
import { getApplyLang } from './lang'

const BASE_URL: string = (import.meta.env?.VITE_API_BASE_URL as string | undefined) ?? '/api/v1'

export type QuestionKind = 'text' | 'textarea' | 'number' | 'choice' | 'multichoice' | 'yesno' | 'files' | 'video' | 'audio'

/** PD-99: `{key, equals}`, `{key, in}` (any of) or `{all}` (every one). */
export type Condition =
  | { key: string; equals: string | number | boolean }
  | { key: string; in: Array<string | number | boolean> }
  | { all: Condition[] }

export interface Question {
  id: string
  key: string
  step: number
  kind: QuestionKind
  label: string
  help: string | null
  options: Array<{ value: string; label: string }>
  required: boolean
  locked: boolean
  /** PD-96: asked only when another answer equals a value. */
  condition?: Condition | null
}

export interface UploadLimits {
  image: { mimes: string[]; maxBytes: number }
  file: { mimes: string[]; maxBytes: number }
  video: { mimes: string[]; maxBytes: number }
  audio?: { mimes: string[]; maxBytes: number }
  maxFilesPerQuestion: number
}

export interface FormDefinition {
  formToken: string
  minFillMs: number
  steps: Array<{ step: number; title: string }>
  questions: Question[]
  limits: UploadLimits
  /** PD-96: set for a staff job's form. A closed job answers `closed` with a message and no questions. */
  job?: JobSummary | null
  /** PD-98: set on a subject's own link; the subject is already chosen and not asked. */
  subject?: { value: string; label: string } | null
  closed?: boolean
  closedMessage?: string
}

export interface JobSummary {
  slug: string
  title: string
  department: string
  departmentLabel: string
  level: 'employee' | 'manager'
  open: boolean
}

export interface UploadGrant {
  uploadId: string
  uploadUrl: string
  method: string
  headers: Record<string, string>
  expiresAt: string
}

export interface TaskSubmission {
  id: string
  text: string | null
  links: string[]
  files: Array<{ id: string; kind: string; name: string | null; mimeType: string; byteSize: number }>
  late: boolean
  at: string
}

export interface StatusTask {
  id: string
  body: string
  dueAt: string
  overdue: boolean
  canSubmit: boolean
  submissions: TaskSubmission[]
}

export interface StatusView {
  kind?: 'teacher' | 'hiring'
  jobTitle?: string | null
  tasks?: StatusTask[]
  limits?: UploadLimits | null
  name: string
  subject: string | null
  /** PD-99: the subject's name in the page's language (the same one the admin pages use). */
  subjectName?: string | null
  submittedAt: string
  stage: string
  stageLabel: string
  rejected: boolean
  stages: Array<{ key: string; label: string; state: 'done' | 'current' | 'upcoming'; reachedAt: string | null }>
  message: { body: string; at: string } | null
  interview: { at: string; timeZone: string; meetingLink: string | null } | null
  trialInstructions: string | null
  visibleReason: string | null
}

export class ApplyError extends Error {
  readonly status: number
  readonly code: string
  readonly detail: Record<string, unknown>
  constructor(status: number, message: string, code = '', detail: Record<string, unknown> = {}) {
    super(message)
    this.name = 'ApplyError'
    this.status = status
    this.code = code
    this.detail = detail
  }
  /** The form token expired: fetch a new one and keep the answers. */
  get expired(): boolean {
    return this.detail.expired === true
  }
  get network(): boolean {
    return this.status === 0
  }
  /** Per-field messages from a 400 (`detail.fields`, else the first `detail.field`). */
  get fields(): Array<{ field: string; message: string }> {
    const list = this.detail.fields
    if (Array.isArray(list) && list.length) {
      return list.filter((f): f is { field: string; message: string } => !!f && typeof (f as { field?: unknown }).field === 'string')
    }
    return typeof this.detail.field === 'string' ? [{ field: this.detail.field, message: this.message }] : []
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      method,
      credentials: 'omit',
      headers: {
        Accept: 'application/json',
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(getApplyLang() === 'en' ? { 'Accept-Language': 'en' } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  } catch {
    throw new ApplyError(0, '')
  }
  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const err = (payload as { error?: { code?: unknown; message?: unknown; detail?: unknown } } | null)?.error ?? {}
    const detail = err.detail && typeof err.detail === 'object' ? (err.detail as Record<string, unknown>) : {}
    throw new ApplyError(response.status, typeof err.message === 'string' ? err.message : '', typeof err.code === 'string' ? err.code : '', detail)
  }
  return payload as T
}

/** The language the server should write the questions, job names and stage names in (Arabic is the default). */
const langQuery = () => (getApplyLang() === 'en' ? 'lang=en' : '')

/** A server-written message is Arabic; in English the page shows its own English line instead. */
export const serverText = (e: { message: string }, fallback: string): string => (e.message || fallback)

export const fetchForm = (job?: string, subject?: string) =>
  call<FormDefinition>('GET', `/apply/form?${[job ? `job=${encodeURIComponent(job)}` : '', subject ? `subject=${encodeURIComponent(subject)}` : '', langQuery()].filter(Boolean).join('&')}`.replace(/\?$/, ''))

export const fetchJobs = () => call<{ jobs: JobSummary[] }>('GET', `/apply/jobs${langQuery() ? `?${langQuery()}` : ''}`)

export const mintUpload = (input: { formToken: string; job?: string; subject?: string; questionKey: string; fileName: string; mimeType: string; byteSize: number }) =>
  call<UploadGrant>('POST', '/apply/uploads', input)

export const completeUpload = (uploadId: string, formToken: string, job?: string, subject?: string) =>
  call<{ ok: boolean }>('POST', `/apply/uploads/${encodeURIComponent(uploadId)}/complete`, { formToken, ...(job ? { job } : {}), ...(subject ? { subject } : {}) })

export const deleteUpload = (uploadId: string, formToken: string) =>
  call<{ ok: boolean }>('DELETE', `/apply/uploads/${encodeURIComponent(uploadId)}?formToken=${encodeURIComponent(formToken)}`)

export const submitApplication = (input: { formToken: string; job?: string; subject?: string; website: string; answers: Record<string, unknown> }) =>
  call<{ ok: boolean; trackingToken: string; trackingPath: string | null }>('POST', '/apply', input)

export const fetchStatus = (token: string) => call<StatusView>('GET', `/apply/status/${encodeURIComponent(token)}${langQuery() ? `?${langQuery()}` : ''}`)

/** PUTs the bytes straight to storage with XMLHttpRequest, because only XHR reports upload progress. */
export function putFile(grant: UploadGrant, file: File, onProgress: (fraction: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(grant.method || 'PUT', grant.uploadUrl)
    for (const [k, v] of Object.entries(grant.headers ?? {})) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(e.loaded / e.total)
    }
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApplyError(xhr.status, '')))
    xhr.onerror = () => reject(new ApplyError(0, ''))
    xhr.onabort = () => reject(new ApplyError(0, ''))
    xhr.send(file)
  })
}

// ---- PD-96: the practical task answers on the tracking page (the tracking token is the credential) -------------------------
export const mintTaskUpload = (token: string, input: { fileName: string; mimeType: string; byteSize: number }) =>
  call<UploadGrant>('POST', `/apply/status/${encodeURIComponent(token)}/uploads`, input)

export const completeTaskUpload = (token: string, uploadId: string) =>
  call<{ ok: boolean }>('POST', `/apply/status/${encodeURIComponent(token)}/uploads/${encodeURIComponent(uploadId)}/complete`, {})

export const submitTask = (token: string, taskId: string, input: { text: string; links: string[]; uploadIds: string[] }) =>
  call<StatusView>('POST', `/apply/status/${encodeURIComponent(token)}/tasks/${encodeURIComponent(taskId)}/submissions`, input)
