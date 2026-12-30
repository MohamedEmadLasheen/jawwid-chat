import { PrismaService } from '../../platform/prisma.service';
import { CommError, CommErrorCode } from '../../platform/errors';

/**
 * PD-99: the teaching subjects. The twelve below are built in (chat.teacher_subject is seeded from the same list by
 * chat.seed_teacher_subjects); staff can add more. A subject's key is what the links, the form rows (`teacher_<key>`) and
 * the applications hold; its Arabic and English names are what everyone reads, in every page and message.
 */
export interface SubjectName { key: string; nameAr: string; nameEn: string }
export interface SubjectRow extends SubjectName { sortOrder: number; builtin: boolean }

export const BUILTIN_SUBJECTS: readonly SubjectName[] = [
  { key: 'quran', nameAr: 'القرآن الكريم', nameEn: 'Holy Quran' },
  { key: 'arabic', nameAr: 'اللغة العربية', nameEn: 'Arabic Language' },
  { key: 'islamic_studies', nameAr: 'التربية الإسلامية', nameEn: 'Islamic Studies' },
  { key: 'math', nameAr: 'الرياضيات', nameEn: 'Mathematics' },
  { key: 'english', nameAr: 'اللغة الإنجليزية', nameEn: 'English Language' },
  { key: 'science', nameAr: 'العلوم', nameEn: 'Science' },
  { key: 'biology', nameAr: 'الأحياء', nameEn: 'Biology' },
  { key: 'chemistry', nameAr: 'الكيمياء', nameEn: 'Chemistry' },
  { key: 'physics', nameAr: 'الفيزياء', nameEn: 'Physics' },
  { key: 'geography', nameAr: 'الجغرافيا', nameEn: 'Geography' },
  { key: 'history', nameAr: 'التاريخ', nameEn: 'History' },
  { key: 'national_education', nameAr: 'التربية الوطنية', nameEn: 'National Education' },
];
export const BUILTIN_SUBJECT_KEYS: readonly string[] = BUILTIN_SUBJECTS.map((s) => s.key);

/** The subjects that ask "who do you prefer to teach?" (Arabs / non-Arabs / both). */
export const AUDIENCE_SUBJECTS: readonly string[] = ['quran', 'arabic', 'islamic_studies'];
export const TEACHING_AUDIENCES = ['arabs', 'non_arabs', 'both'] as const;
export type TeachingAudience = (typeof TEACHING_AUDIENCES)[number];
export const isTeachingAudience = (v: unknown): v is TeachingAudience => typeof v === 'string' && (TEACHING_AUDIENCES as readonly string[]).includes(v);
/** The answer's value in a ready link: /apply/subjects/<subject>/arabs and /non-arabs. */
export const AUDIENCE_LINK: Record<'arabs' | 'non_arabs', string> = { arabs: 'arabs', non_arabs: 'non-arabs' };

export const SUBJECT_KEY_RE = /^[a-z][a-z0-9_]{1,39}$/;

interface Raw { key: string; name_ar: string; name_en: string; sort_order: number; builtin: boolean }

/** The organization's subjects in order (seeds the twelve built-in ones the first time). */
export async function loadSubjects(prisma: PrismaService, org: string): Promise<SubjectRow[]> {
  let rows = await prisma.$queryRaw<Raw[]>`
    SELECT key, name_ar, name_en, sort_order::int AS sort_order, builtin FROM chat.teacher_subject WHERE organization_id = ${org}::uuid ORDER BY sort_order, key`;
  if (rows.length === 0) {
    await prisma.$executeRaw`SELECT chat.seed_teacher_subjects(${org}::uuid)`;
    rows = await prisma.$queryRaw<Raw[]>`
      SELECT key, name_ar, name_en, sort_order::int AS sort_order, builtin FROM chat.teacher_subject WHERE organization_id = ${org}::uuid ORDER BY sort_order, key`;
  }
  return rows.map((r) => ({ key: r.key, nameAr: r.name_ar, nameEn: r.name_en, sortOrder: r.sort_order, builtin: r.builtin }));
}

/** A request's subject: null when none was given, the key when it is one of the organization's, a validation error otherwise. */
export async function readSubjectKey(prisma: PrismaService, org: string, raw: unknown): Promise<string | null> {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw === 'string' && SUBJECT_KEY_RE.test(raw) && (await loadSubjects(prisma, org)).some((s) => s.key === raw)) return raw;
  throw new CommError(CommErrorCode.VALIDATION, 'مادة غير صحيحة', 400, { field: 'subject' });
}

export const nameOf = (subjects: readonly SubjectName[], key: string | null | undefined, lang: 'ar' | 'en'): string => {
  if (!key) return '';
  const s = subjects.find((x) => x.key === key);
  return s ? (lang === 'en' ? s.nameEn : s.nameAr) : key;
};

/** A subject key from the English name: "Quran Tajweed" -> quran_tajweed. Never empty, always a valid key. */
export function keyFromName(nameEn: string, taken: ReadonlySet<string>): string {
  let base = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
  if (!/^[a-z]/.test(base)) base = `subject_${base}`.replace(/_+$/, '');
  base = base.slice(0, 36).replace(/_+$/, '');
  if (base.length < 2) base = 'subject';
  let key = base;
  for (let i = 2; taken.has(key) || key === 'general'; i++) key = `${base}_${i}`;
  return key;
}

/** Adds a subject (Arabic name, English name) and gives it a form: a copy of the general form. Returns the key. */
export async function addSubject(prisma: PrismaService, org: string, body: Record<string, unknown>): Promise<string> {
  const read = (field: string): string => {
    const v = typeof body[field] === 'string' ? (body[field] as string).trim() : '';
    if (!v) throw new CommError(CommErrorCode.VALIDATION, 'مطلوب', 400, { field });
    if (v.length > 80) throw new CommError(CommErrorCode.VALIDATION, 'الحد الأقصى 80 حرفًا', 400, { field });
    return v;
  };
  const nameAr = read('nameAr');
  const nameEn = read('nameEn');
  const existing = await loadSubjects(prisma, org);
  const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
  if (existing.some((s) => same(s.nameAr, nameAr) || same(s.nameEn, nameEn))) {
    throw new CommError(CommErrorCode.TEACHER_APPLICATION_CONFLICT, 'هذه المادة موجودة بالفعل', 409, { field: 'nameAr' });
  }
  const key = keyFromName(nameEn, new Set(existing.map((s) => s.key)));
  const sort = Math.max(0, ...existing.map((s) => s.sortOrder)) + 10;
  await prisma.$executeRaw`
    INSERT INTO chat.teacher_subject (organization_id, key, name_ar, name_en, sort_order, builtin)
    VALUES (${org}::uuid, ${key}, ${nameAr}, ${nameEn}, ${sort}, false) ON CONFLICT (organization_id, key) DO NOTHING`;
  // The general form's subject choice and the new subject's own form (a copy of the general form) are made by the seeder.
  await prisma.$executeRaw`SELECT chat.seed_teacher_subject_forms(${org}::uuid)`;
  return key;
}
