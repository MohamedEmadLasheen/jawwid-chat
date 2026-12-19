import type { Pair } from './copy'

/** PD-85: the one subject a teacher teaches (the teacher file's `subject`); empty means not set, and is shown under "other", never guessed. */
export const TEACHER_SUBJECTS = ['quran', 'arabic', 'math', 'english', 'science', 'other'] as const
export type TeacherSubject = (typeof TEACHER_SUBJECTS)[number]

export const SUBJECT_LABEL: Record<TeacherSubject, Pair> = {
  quran: { en: 'Quran', ar: 'قرآن' },
  arabic: { en: 'Arabic', ar: 'عربي' },
  math: { en: 'Math', ar: 'ماث' },
  english: { en: 'English', ar: 'إنجليش' },
  science: { en: 'Science', ar: 'ساينس' },
  other: { en: 'Other', ar: 'أخرى' },
}

export const isSubject = (v: unknown): v is TeacherSubject => typeof v === 'string' && (TEACHER_SUBJECTS as readonly string[]).includes(v)

export const SUBJECT_COPY = {
  field: { en: 'Subject', ar: 'المادة' },
  none: { en: 'Not set', ar: 'غير محددة' },
} as const
