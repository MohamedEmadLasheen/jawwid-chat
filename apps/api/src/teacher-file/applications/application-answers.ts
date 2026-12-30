import type { Subject } from './application-stages';
import { BUILTIN_SUBJECT_KEYS, isTeachingAudience, type TeachingAudience } from './application-subjects';

/**
 * PD-92: checks what an applicant sent against the form's CURRENT questions and builds the record that is stored with
 * the application. The record carries each question's label and kind, so editing or removing a question later never
 * changes an old application. Pure: no database.
 */
/** Questions that need more than zero: years with Gulf students are at least one (owner, 2026-12-29). */
export const MIN_NUMBER: Record<string, number> = { gulf_experience_years: 1 };
export const MIN_NUMBER_MESSAGE: Record<string, string> = {
  gulf_experience_years: 'نشترط خبرة سنة واحدة على الأقل مع الطلاب الخليجيين',
};

export const QUESTION_KINDS = ['text', 'textarea', 'number', 'choice', 'multichoice', 'yesno', 'files', 'video', 'audio'] as const;
export type QuestionKind = (typeof QUESTION_KINDS)[number];

export interface QuestionRow {
  id: string;
  key: string;
  step: number;
  kind: QuestionKind;
  labelAr: string;
  helpAr: string | null;
  labelEn?: string | null;
  helpEn?: string | null;
  options: Array<{ value: string; label: string }>;
  required: boolean;
  locked: boolean;
  sortOrder: number;
  /** PD-95: asked only when another answer equals a value (e.g. the AI example only if they use AI). Null = always asked. */
  condition?: QuestionCondition | null;
}

/** PD-99: `{key, equals}`, `{key, in: [...]}` (any of), or `{all: [...]}` (every one). */
export type QuestionCondition =
  | { key: string; equals: string | number | boolean }
  | { key: string; in: Array<string | number | boolean> }
  | { all: QuestionCondition[] };

export function conditionMet(c: QuestionCondition | null | undefined, answers: Record<string, unknown>): boolean {
  if (!c) return true;
  if ('all' in c) return c.all.every((x) => conditionMet(x, answers));
  if ('in' in c) return c.in.includes(answers[c.key] as string | number | boolean);
  return answers[c.key] === c.equals;
}

export interface UploadRef {
  id: string;
  kind: 'image' | 'file' | 'video' | 'audio';
  originalName: string | null;
  mimeType: string;
  byteSize: number;
}

export interface StoredAnswer {
  key: string;
  label: string;
  kind: QuestionKind;
  step: number;
  value: unknown;
  files?: Array<{ fileId: string; kind: string; name: string | null; mimeType: string; byteSize: number }>;
  links?: string[];
  /** PD-95: the wording of a choice answer, so a changed option list never changes an old application. */
  valueLabel?: string;
}

export const MAX_FILES_PER_QUESTION = 6;
export const MAX_LINKS_PER_QUESTION = 6;
const MAX_TEXT = 300;
const MAX_LONG = 2000;
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/;

export class AnswerError extends Error {
  constructor(public readonly field: string, message: string) {
    super(message);
  }
}

function text(q: QuestionRow, v: unknown, max: number): string {
  if (typeof v !== 'string') throw new AnswerError(q.key, 'اكتب الإجابة');
  const t = v.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  if (t.length > max) throw new AnswerError(q.key, 'الإجابة أطول من المسموح');
  return t;
}

export function normaliseEmail(v: string): string {
  return v.trim().toLowerCase();
}

export function normaliseWhatsapp(v: string): string {
  return v.replace(/[\s\-().]/g, '');
}

function link(q: QuestionRow, v: unknown): string {
  if (typeof v !== 'string') throw new AnswerError(q.key, 'الرابط غير صحيح');
  const t = v.trim();
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    throw new AnswerError(q.key, 'الرابط غير صحيح');
  }
  if ((u.protocol !== 'https:' && u.protocol !== 'http:') || t.length > 500) throw new AnswerError(q.key, 'الرابط غير صحيح');
  return u.toString();
}

/**
 * `answers`: { [question key]: value }. File questions take { uploadIds: string[], links: string[] }.
 * `uploads`: the ready draft uploads this applicant owns, by id.
 */
export function buildAnswers(
  questions: readonly QuestionRow[],
  answers: Record<string, unknown>,
  uploads: ReadonlyMap<string, UploadRef>,
  /** 'hiring' (PD-95): there is no teaching subject; the core subject stays null. */
  circle: 'teacher' | 'hiring' = 'teacher',
  /** PD-99: the organization's subject keys (the built-in ones when not given). */
  subjects: readonly string[] = BUILTIN_SUBJECT_KEYS,
): { stored: StoredAnswer[]; usedUploadIds: string[]; core: { name: string; email: string; whatsapp: string; subject: Subject | null; country: string | null; experienceYears: number | null; audience: TeachingAudience | null } } {
  const stored: StoredAnswer[] = [];
  const used: string[] = [];
  const core = { name: '', email: '', whatsapp: '', subject: (circle === 'teacher' ? 'quran' : null) as Subject | null, country: null as string | null, experienceYears: null as number | null, audience: null as TeachingAudience | null };
  const errors: AnswerError[] = [];

  for (const q of [...questions].sort((a, b) => a.step - b.step || a.sortOrder - b.sortOrder)) {
    try {
      if (!conditionMet(q.condition, answers)) continue; // not asked: whatever was sent for it is ignored
      const raw = answers[q.key];
      const empty =
        raw === undefined || raw === null || raw === '' ||
        (Array.isArray(raw) && raw.length === 0) ||
        ((q.kind === 'files' || q.kind === 'video' || q.kind === 'audio') && typeof raw === 'object' && !Array.isArray(raw) &&
          !((raw as { uploadIds?: unknown[] }).uploadIds?.length) && !((raw as { links?: unknown[] }).links?.length));
      if (empty) {
        if (q.required) throw new AnswerError(q.key, 'هذا الحقل مطلوب');
        continue;
      }
      const entry: StoredAnswer = { key: q.key, label: q.labelAr, kind: q.kind, step: q.step, value: null };
      switch (q.kind) {
        case 'text':
          entry.value = text(q, raw, MAX_TEXT);
          break;
        case 'textarea':
          entry.value = text(q, raw, MAX_LONG);
          break;
        case 'number': {
          const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
          if (!Number.isFinite(n) || n < 0 || n > 1000) throw new AnswerError(q.key, 'اكتب رقمًا صحيحًا');
          if (n < (MIN_NUMBER[q.key] ?? 0)) throw new AnswerError(q.key, MIN_NUMBER_MESSAGE[q.key]);
          entry.value = n;
          break;
        }
        case 'yesno':
          if (typeof raw !== 'boolean') throw new AnswerError(q.key, 'اختر نعم أو لا');
          entry.value = raw;
          break;
        case 'choice': {
          const v = typeof raw === 'string' ? raw : '';
          const hit = q.options.find((o) => o.value === v);
          if (!hit) throw new AnswerError(q.key, 'اختر من القائمة');
          entry.value = hit.value;
          (entry as { valueLabel?: string }).valueLabel = hit.label;
          break;
        }
        case 'multichoice': {
          if (!Array.isArray(raw)) throw new AnswerError(q.key, 'اختر من القائمة');
          const picked = [...new Set(raw.map(String))];
          if (picked.some((v) => !q.options.some((o) => o.value === v))) throw new AnswerError(q.key, 'اختر من القائمة');
          entry.value = picked;
          break;
        }
        case 'files':
        case 'video':
        case 'audio': {
          const o = (raw ?? {}) as { uploadIds?: unknown; links?: unknown };
          const ids = Array.isArray(o.uploadIds) ? [...new Set(o.uploadIds.map(String))] : [];
          const links = Array.isArray(o.links) ? o.links.map((l) => link(q, l)) : [];
          const single = q.kind === 'video' || q.kind === 'audio';
          const maxFiles = single ? 1 : MAX_FILES_PER_QUESTION;
          const maxLinks = q.kind === 'audio' ? 0 : q.kind === 'video' ? 1 : MAX_LINKS_PER_QUESTION;
          if (ids.length > maxFiles || links.length > maxLinks) throw new AnswerError(q.key, 'عدد الملفات أكبر من المسموح');
          entry.files = ids.map((id) => {
            const u = uploads.get(id);
            if (!u) throw new AnswerError(q.key, 'الملف لم يكتمل رفعه');
            if (!UPLOADS_FOR[q.kind as 'files' | 'video' | 'audio'].includes(u.kind)) throw new AnswerError(q.key, 'نوع الملف غير مناسب');
            used.push(id);
            return { fileId: id, kind: u.kind, name: u.originalName, mimeType: u.mimeType, byteSize: u.byteSize };
          });
          entry.links = links;
          entry.value = { files: entry.files.length, links: links.length };
          if (!entry.files.length && !links.length) throw new AnswerError(q.key, 'هذا الحقل مطلوب');
          break;
        }
      }
      // the four core fields
      if (q.key === 'name') core.name = String(entry.value);
      if (q.key === 'email') {
        const e = normaliseEmail(String(entry.value));
        if (!EMAIL.test(e)) throw new AnswerError(q.key, 'البريد الإلكتروني غير صحيح');
        core.email = e;
        entry.value = e;
      }
      if (q.key === 'whatsapp') {
        const w = normaliseWhatsapp(String(entry.value));
        if (!/^\+?\d{7,15}$/.test(w)) throw new AnswerError(q.key, 'رقم الواتساب غير صحيح');
        core.whatsapp = w;
        entry.value = w;
      }
      if (q.key === 'subject' && circle === 'teacher') {
        if (!subjects.includes(entry.value as Subject)) throw new AnswerError(q.key, 'اختر المادة');
        core.subject = entry.value as Subject;
      }
      if (q.key === 'audience_pref' && circle === 'teacher' && isTeachingAudience(entry.value)) core.audience = entry.value;
      if (q.key === 'country') core.country = String(entry.value);
      if (q.key === 'experience_years') core.experienceYears = Number(entry.value);
      stored.push(entry);
    } catch (e) {
      if (e instanceof AnswerError) errors.push(e);
      else throw e;
    }
  }
  if (errors.length) {
    const first = errors[0]!;
    throw Object.assign(new AnswerError(first.field, first.message), { all: errors.map((x) => ({ field: x.field, message: x.message })) });
  }
  return { stored, usedUploadIds: used, core };
}

/** Upload limits shared by the form and the API. */
export const UPLOAD_LIMITS = {
  image: { mimes: ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'], maxBytes: 10 * 1024 * 1024 },
  file: { mimes: ['application/pdf'], maxBytes: 15 * 1024 * 1024 },
  video: { mimes: ['video/mp4', 'video/quicktime', 'video/webm'], maxBytes: 200 * 1024 * 1024 },
  // PD-95: a voice recorded in the browser (Safari: audio/mp4, Chrome and Firefox: audio/webm or audio/ogg) or uploaded.
  audio: { mimes: ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/aac', 'audio/mpeg', 'audio/wav', 'audio/x-wav'], maxBytes: 25 * 1024 * 1024 },
} as const;
export type UploadKind = keyof typeof UPLOAD_LIMITS;

/** Which stored file kinds a question kind accepts. */
export const UPLOADS_FOR: Record<'files' | 'video' | 'audio', readonly UploadKind[]> = {
  files: ['image', 'file'],
  video: ['video'],
  audio: ['audio'],
};

export function uploadKindOf(mime: string): UploadKind | null {
  for (const k of ['image', 'file', 'video', 'audio'] as const) if ((UPLOAD_LIMITS[k].mimes as readonly string[]).includes(mime)) return k;
  return null;
}

/** What the first bytes of the stored object must look like (the declared type is never trusted). */
export function sniffMatches(kind: UploadKind, head: Buffer): boolean {
  if (kind === 'file') return head.subarray(0, 5).toString('latin1') === '%PDF-';
  if (kind === 'image') {
    if (head[0] === 0xff && head[1] === 0xd8) return true; // jpeg
    if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return true; // png
    if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WEBP') return true;
    return head.subarray(4, 8).toString('latin1') === 'ftyp'; // heic / heif
  }
  const ftyp = head.subarray(4, 8).toString('latin1') === 'ftyp';
  const ebml = head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  if (kind === 'audio') {
    const ogg = head.subarray(0, 4).toString('latin1') === 'OggS';
    const id3 = head.subarray(0, 3).toString('latin1') === 'ID3';
    const frame = head[0] === 0xff && ((head[1] ?? 0) & 0xe0) === 0xe0; // mp3 / adts aac
    const wav = head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(8, 12).toString('latin1') === 'WAVE';
    return ftyp || ebml || ogg || id3 || frame || wav;
  }
  // video: mp4 / mov (ftyp) or webm (EBML)
  return ftyp || ebml;
}
