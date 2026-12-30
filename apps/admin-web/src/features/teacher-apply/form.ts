import { COPY } from './copy'
import type { Condition, Question, UploadLimits } from './api'

export interface UploadItem {
  id: string
  name: string
  size: number
  status: 'uploading' | 'done' | 'error'
  /** 0..1 while uploading */
  progress: number
  uploadId?: string
  error?: string
  /** A local blob url so the applicant can listen to a recording before sending (never saved). */
  previewUrl?: string
}
export interface FileAnswer {
  items: UploadItem[]
  links: string[]
  /** A link typed but not yet added. */
  draft: string
}
export type Answer = string | boolean | string[] | FileAnswer | undefined
export type Answers = Record<string, Answer>
export type Errors = Record<string, string>

export const isFileKind = (q: Question) => q.kind === 'files' || q.kind === 'video' || q.kind === 'audio'

/** PD-96: a conditional question ("which tools?") exists only while its trigger answer matches. */
export function isVisible(q: Question, answers: Answers): boolean {
  return conditionMet(q.condition, answers)
}
/** PD-99: a condition is `{key, equals}`, `{key, in: [...]}` or `{all: [...]}` (the same rule the server applies). */
export function conditionMet(c: Condition | null | undefined, answers: Answers): boolean {
  if (!c) return true
  if ('all' in c) return c.all.every((x) => conditionMet(x, answers))
  const a = answers[c.key]
  if ('in' in c) return c.in.some((v) => v === a)
  return a === c.equals
}
export const emptyFileAnswer = (): FileAnswer => ({ items: [], links: [], draft: '' })
export const asFile = (a: Answer): FileAnswer => (a && typeof a === 'object' && !Array.isArray(a) ? a : emptyFileAnswer())

/** Western digits for phone, number and e-mail fields typed on an Arabic keyboard. */
export function westernDigits(v: string): string {
  return v
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
}

/** "youtube.com/x" is accepted as https://youtube.com/x. Returns null when it is not a web link. */
export function normaliseLink(raw: string): string | null {
  const t = raw.trim()
  if (!t) return null
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(t) ? t : `https://${t}`
  try {
    const u = new URL(withScheme)
    if ((u.protocol !== 'https:' && u.protocol !== 'http:') || !u.hostname.includes('.') || t.length > 500) return null
    return u.toString()
  } catch {
    return null
  }
}

export function isEmpty(q: Question, a: Answer): boolean {
  if (isFileKind(q)) {
    const f = asFile(a)
    return !f.items.some((i) => i.status === 'done') && f.links.length === 0 && !normaliseLink(f.draft)
  }
  if (q.kind === 'yesno') return typeof a !== 'boolean'
  if (q.kind === 'multichoice') return !Array.isArray(a) || a.length === 0
  return typeof a !== 'string' || a.trim() === ''
}

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/

/** What a person can be told before the request leaves. The server checks everything again. */
export function validateStep(questions: Question[], answers: Answers, step: number): Errors {
  const errors: Errors = {}
  for (const q of questions.filter((x) => x.step === step && isVisible(x, answers))) {
    const a = answers[q.key]
    if (isFileKind(q)) {
      const f = asFile(a)
      if (f.items.some((i) => i.status === 'uploading')) errors[q.key] = COPY.waitUploads
      else if (f.items.some((i) => i.status === 'error')) errors[q.key] = COPY.failedUploads
      else if (f.draft.trim() && !normaliseLink(f.draft)) errors[q.key] = COPY.invalidLink
      else if (q.required && isEmpty(q, a)) errors[q.key] = COPY.required
      continue
    }
    if (isEmpty(q, a)) {
      if (q.required) errors[q.key] = q.kind === 'choice' || q.kind === 'multichoice' || q.kind === 'yesno' ? COPY.pickOne : COPY.required
      continue
    }
    if (q.key === 'email' && !EMAIL.test(String(a).trim().toLowerCase())) errors[q.key] = COPY.invalidEmail
    else if (q.key === 'whatsapp' && !/^\+?\d{7,15}$/.test(westernDigits(String(a)).replace(/[\s\-().]/g, ''))) errors[q.key] = COPY.invalidWhatsapp
    else if (q.kind === 'number') {
      const n = Number(westernDigits(String(a)).trim())
      if (!Number.isFinite(n) || n < 0 || n > 1000) errors[q.key] = COPY.invalidNumber
      else if (q.key === 'gulf_experience_years' && n < 1) errors[q.key] = COPY.gulfMinimum
    }
  }
  return errors
}

/** `answers` of POST /apply: only what was answered; file questions as { uploadIds, links }. */
export function buildPayload(questions: Question[], answers: Answers): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const q of questions) {
    if (!isVisible(q, answers)) continue
    const a = answers[q.key]
    if (isFileKind(q)) {
      const f = asFile(a)
      const links = [...f.links]
      const extra = normaliseLink(f.draft)
      if (extra && !links.includes(extra)) links.push(extra)
      const uploadIds = f.items.filter((i) => i.status === 'done' && i.uploadId).map((i) => i.uploadId as string)
      if (uploadIds.length || links.length) out[q.key] = { uploadIds, links }
      continue
    }
    if (isEmpty(q, a)) continue
    if (q.kind === 'yesno' || q.kind === 'multichoice') out[q.key] = a
    else if (q.kind === 'number') out[q.key] = Number(westernDigits(String(a)).trim())
    else if (q.key === 'whatsapp') out[q.key] = westernDigits(String(a)).trim()
    else out[q.key] = String(a).trim()
  }
  return out
}

// ---- upload type/size, checked in the browser before anything is sent ----------------------------------------

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  pdf: 'application/pdf', mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', aac: 'audio/aac', ogg: 'audio/ogg', wav: 'audio/wav',
}

/** The browser leaves `type` empty for some files (HEIC on desktop); the extension fills the gap. */
export function mimeOf(file: File): string {
  const t = (file.type || '').toLowerCase()
  if (t) return t
  return EXT_MIME[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? ''
}

export function checkFile(q: Question, file: File, limits: UploadLimits): string | null {
  const mime = mimeOf(file)
  const kinds = q.kind === 'video' ? (['video'] as const) : q.kind === 'audio' ? (['audio'] as const) : (['image', 'file'] as const)
  const kind = kinds.find((k) => limits[k]?.mimes.includes(mime))
  if (!kind) return COPY.files.typeNotAllowed
  if (file.size <= 0) return COPY.files.typeNotAllowed
  if (file.size > (limits[kind]?.maxBytes ?? 0)) return COPY.files.tooBig(Math.round((limits[kind]?.maxBytes ?? 0) / 1048576))
  return null
}

export function formatSize(bytes: number): string {
  if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// ---- the draft kept in this tab (never file contents) --------------------------------------------------------

/** One saved draft per job (the teachers' form has none): a half-written designer form never leaks into another job's. */
let jobScope = ''
export const setDraftScope = (job: string | undefined, subject?: string) => { jobScope = job ? `.${job}` : subject ? `.subject-${subject}` : '' }
const draftKey = () => `jawwid.apply.draft.v1${jobScope}`
const doneKey = () => `jawwid.apply.done.v1${jobScope}`

export interface Draft {
  step: number
  answers: Answers
  formToken: string | null
  tokenAt: number | null
}

export function saveDraft(d: Draft): void {
  const answers: Answers = {}
  for (const [k, a] of Object.entries(d.answers)) {
    if (a && typeof a === 'object' && !Array.isArray(a)) {
      answers[k] = { ...a, items: a.items.filter((i) => i.status === 'done').map(({ previewUrl: _p, ...i }) => ({ ...i, progress: 1 })) }
    } else answers[k] = a
  }
  try {
    sessionStorage.setItem(draftKey(), JSON.stringify({ ...d, answers }))
  } catch {
    // Storage blocked or full: the in-memory answers still stand.
  }
}

export function loadDraft(): Draft | null {
  try {
    const raw = sessionStorage.getItem(draftKey())
    if (!raw) return null
    const d = JSON.parse(raw) as Draft
    if (!d || typeof d !== 'object' || typeof d.answers !== 'object' || d.answers === null) return null
    return { step: Number(d.step) || 1, answers: d.answers, formToken: d.formToken ?? null, tokenAt: d.tokenAt ?? null }
  } catch {
    return null
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(draftKey())
  } catch {
    // nothing to clear
  }
}

export const saveDone = (path: string) => {
  try {
    sessionStorage.setItem(doneKey(), path)
  } catch {
    // ignore
  }
}
export const loadDone = (): string | null => {
  try {
    return sessionStorage.getItem(doneKey())
  } catch {
    return null
  }
}
