import type { Bilingual } from '@/features/admin/copy'

/** The two optional dates on every person form, in both languages. Arabic is the primary voice. */
export const D = {
  birthDate: { en: 'Date of birth', ar: 'تاريخ الميلاد' },
  joinedOn: { en: 'Joining date', ar: 'تاريخ الانضمام' },
  hint: {
    en: 'Optional. Greetings are sent only for a date that is entered.',
    ar: 'اختياري. لا تُرسل التهنئة إلا لمن أُدخل تاريخه.',
  },
  futureError: { en: 'Choose a day that is not in the future.', ar: 'اختر يومًا ليس في المستقبل.' },
  invalidError: { en: 'Choose a valid day.', ar: 'اختر يومًا صحيحًا.' },
  editButton: { en: 'Birth and joining dates', ar: 'تاريخ الميلاد والانضمام' },
  editTitle: { en: 'Birth and joining dates: {name}', ar: 'تاريخ الميلاد والانضمام: {name}' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  loading: { en: 'Loading…', ar: 'جارٍ التحميل…' },
  birthYearMissing: {
    en: 'Only the day and month are stored for this person. Enter the full date to complete it.',
    ar: 'المحفوظ لهذا الشخص اليوم والشهر فقط. أدخل التاريخ كاملًا لإتمامه.',
  },
  failed: { en: 'Could not save. Try again.', ar: 'تعذّر الحفظ. حاول مرة أخرى.' },
} satisfies Record<string, Bilingual>
