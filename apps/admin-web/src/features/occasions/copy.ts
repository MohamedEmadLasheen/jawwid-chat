import type { Bilingual } from '@/features/admin/copy'
import type { OccasionKind } from './api'

/** The Occasions page's words, in both languages. Arabic is the primary voice. */
export const O = {
  title: { en: 'Occasions', ar: 'المناسبات' },
  subtitle: {
    en: 'Birthdays and joining days of staff, teachers, parents and students, and who should not be greeted. Private: only the super admin and managers see this page.',
    ar: 'أعياد الميلاد وأيام الانضمام للموظفين والمعلمين وأولياء الأمور والطلاب، ومن لا يُرسل له تهنئة. خاصة: لا يراها إلا المدير العام والمديرون.',
  },
  kindFilter: { en: 'Who', ar: 'من' },
  allKinds: { en: 'Everyone', ar: 'الجميع' },
  search: { en: 'Search by name', ar: 'ابحث بالاسم' },
  offOnly: { en: 'Greetings off only', ar: 'التهنئة متوقفة فقط' },
  name: { en: 'Name', ar: 'الاسم' },
  kind: { en: 'Type', ar: 'النوع' },
  birthday: { en: 'Birthday', ar: 'عيد الميلاد' },
  joined: { en: 'Joined', ar: 'الانضمام' },
  status: { en: 'Greetings', ar: 'التهنئة' },
  noBirthday: { en: 'Not set', ar: 'غير محدد' },
  inactive: { en: 'Inactive', ar: 'غير نشط' },
  greetingsOnPerson: { en: 'Greetings off: this person', ar: 'التهنئة متوقفة: هذا الشخص' },
  greetingsOnFamily: { en: 'Greetings off: the family', ar: 'التهنئة متوقفة: العائلة' },
  greetingsOn: { en: 'On', ar: 'مفعلة' },
  none: { en: 'Nobody matches.', ar: 'لا يوجد أحد مطابق.' },
  noneHint: { en: 'Clear the search or a filter to widen the list.', ar: 'امسح البحث أو أحد عوامل التصفية لتوسيع القائمة.' },
  loadMore: { en: 'Load more', ar: 'عرض المزيد' },
  loading: { en: 'Loading…', ar: 'جارٍ التحميل…' },
  forbidden: { en: 'Only the super admin and managers may open this page.', ar: 'هذه الصفحة للمدير العام والمديرين فقط.' },
  edit: { en: 'Edit {name}', ar: 'تعديل {name}' },

  // editor
  editTitle: { en: 'Occasions: {name}', ar: 'المناسبات: {name}' },
  birthTitle: { en: 'Birthday', ar: 'عيد الميلاد' },
  month: { en: 'Month', ar: 'الشهر' },
  noMonth: { en: 'No birthday', ar: 'بلا عيد ميلاد' },
  day: { en: 'Day', ar: 'اليوم' },
  year: { en: 'Year (optional)', ar: 'السنة (اختياري)' },
  joinedOn: { en: 'Joining day', ar: 'يوم الانضمام' },
  joinedDefault: { en: 'The day the record was created.', ar: 'يوم إنشاء السجل.' },
  joinedBackfill: { en: 'Filled in from the records the academy already had.', ar: 'مأخوذ من السجلات التي كانت لدى الأكاديمية.' },
  joinedAdmin: { en: 'Set by a manager.', ar: 'حدده أحد المديرين.' },
  birthFromProfile: { en: 'From the profile.', ar: 'من الملف الشخصي.' },
  birthInEnrolment: {
    en: 'This birth date lives in the student’s details. Change it there; it cannot be edited here.',
    ar: 'تاريخ الميلاد هذا محفوظ في بيانات الطالب. غيّره هناك؛ لا يمكن تعديله من هنا.',
  },
  greetings: { en: 'Greetings', ar: 'التهنئة' },
  skipPerson: { en: 'Do not greet this person', ar: 'لا تهنّئ هذا الشخص' },
  skipFamily: { en: 'Do not greet this family', ar: 'لا تهنّئ هذه العائلة' },
  skipFamilyHint: { en: 'Applies to everyone in the family.', ar: 'ينطبق على كل أفراد العائلة.' },
  reason: { en: 'Reason (optional)', ar: 'السبب (اختياري)' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  nothingChanged: { en: 'Nothing has changed.', ar: 'لم يتغير شيء.' },
  pairError: { en: 'Choose both the month and the day, or neither.', ar: 'اختر الشهر واليوم معًا، أو اتركهما فارغين.' },
  dayError: { en: 'Enter a day from 1 to 31.', ar: 'أدخل يومًا من 1 إلى 31.' },
  yearError: { en: 'Enter a valid year, or leave it empty.', ar: 'أدخل سنة صحيحة، أو اتركها فارغة.' },
  yearNeedsDate: { en: 'A year needs a month and a day.', ar: 'السنة تحتاج إلى شهر ويوم.' },
  joinedError: { en: 'Choose a valid day.', ar: 'اختر يومًا صحيحًا.' },
  failed: { en: 'Could not save. Try again.', ar: 'تعذّر الحفظ. حاول مرة أخرى.' },
  notFound: { en: 'This person is no longer in the list.', ar: 'هذا الشخص لم يعد في القائمة.' },

  // greetings section
  gTitle: { en: 'Greetings', ar: 'التهنئات' },
  gIntro: {
    en: 'Each person is greeted in their own morning, at their local time. You can switch a person or a family off in the list below.',
    ar: 'تصل التهنئة لكل شخص في صباحه حسب توقيته المحلي. يمكنك إيقاف التهنئة لشخص أو لعائلة من القائمة أدناه.',
  },
  gSwitch: { en: 'Automatic greetings', ar: 'التهنئة التلقائية' },
  gStateOn: { en: 'On', ar: 'مفعّلة' },
  gStateOff: { en: 'Off', ar: 'متوقفة' },
  gOffNote: {
    en: 'Nothing is being sent until you turn this on.',
    ar: 'لا يُرسل شيء إلى أن تفعّل هذا الخيار.',
  },
  gReadOnly: {
    en: 'Only the super admin can change the switch or the texts. You can read them here.',
    ar: 'المدير العام وحده يستطيع تغيير المفتاح أو النصوص. يمكنك الاطلاع عليها هنا.',
  },
  gConfirmTitle: { en: 'Turn on automatic greetings?', ar: 'تفعيل التهنئة التلقائية؟' },
  gConfirmBody: {
    en: 'Greetings will go out every morning, at each person’s local time, to everyone who is not switched off.',
    ar: 'ستُرسل التهنئات كل صباح في التوقيت المحلي لكل شخص، لكل من لم تُوقف تهنئته.',
  },
  gConfirmYes: { en: 'Turn on', ar: 'تفعيل' },
  gTexts: { en: 'Greeting texts', ar: 'نصوص التهنئة' },
  gBirthday: { en: 'Birthday', ar: 'عيد الميلاد' },
  gAnniversary: { en: 'Anniversary', ar: 'ذكرى الانضمام' },
  gArabic: { en: 'Arabic', ar: 'العربية' },
  gEnglish: { en: 'English', ar: 'الإنجليزية' },
  gFieldTitle: { en: 'Title', ar: 'العنوان' },
  gFieldBody: { en: 'Message', ar: 'الرسالة' },
  gPlaceholders: { en: 'Tap to insert:', ar: 'اضغط للإدراج:' },
  gInsert: { en: 'Insert {placeholder}', ar: 'إدراج {placeholder}' },
  gPreview: { en: 'Preview', ar: 'معاينة' },
  gVersion: { en: 'Version {n}', ar: 'الإصدار {n}' },
  gSaved: { en: 'Saved.', ar: 'تم الحفظ.' },
  gLoadFailed: { en: 'Could not load the greetings settings.', ar: 'تعذّر تحميل إعدادات التهنئة.' },
  gExpand: { en: 'Show', ar: 'عرض' },
  gCollapse: { en: 'Hide', ar: 'إخفاء' },
  gSaveFor: { en: 'Save {which}', ar: 'حفظ {which}' },
} satisfies Record<string, Bilingual>

export const TEMPLATE_LABEL: Record<string, Bilingual> = {
  occasion_birthday: { en: 'Birthday', ar: 'عيد الميلاد' },
  occasion_anniversary: { en: 'Anniversary', ar: 'ذكرى الانضمام' },
}

/** Sample values for the live preview. The academy's Arabic name carries its diacritics. */
export const SAMPLE: Record<'ar' | 'en', Record<string, string>> = {
  ar: { name: 'أحمد', sender: 'جَوِّد', duration: 'سنة كاملة', years: '1' },
  en: { name: 'Sam', sender: 'Jawwid', duration: 'a full year', years: '1' },
}

export function fillPlaceholders(text: string, locale: 'ar' | 'en'): string {
  const v = SAMPLE[locale]
  return text.replace(/\{(\w+)\}/g, (m, k: string) => v[k] ?? m)
}

export const KIND_ONE: Record<OccasionKind, Bilingual> = {
  staff: { en: 'Staff', ar: 'موظف' },
  teacher: { en: 'Teacher', ar: 'معلم' },
  contact: { en: 'Parent', ar: 'ولي أمر' },
  learner: { en: 'Student', ar: 'طالب' },
}

export const KIND_MANY: Record<OccasionKind, Bilingual> = {
  staff: { en: 'Staff', ar: 'الموظفون' },
  teacher: { en: 'Teachers', ar: 'المعلمون' },
  contact: { en: 'Parents', ar: 'أولياء الأمور' },
  learner: { en: 'Students', ar: 'الطلاب' },
}

export const MONTHS: readonly Bilingual[] = [
  { en: 'January', ar: 'يناير' },
  { en: 'February', ar: 'فبراير' },
  { en: 'March', ar: 'مارس' },
  { en: 'April', ar: 'أبريل' },
  { en: 'May', ar: 'مايو' },
  { en: 'June', ar: 'يونيو' },
  { en: 'July', ar: 'يوليو' },
  { en: 'August', ar: 'أغسطس' },
  { en: 'September', ar: 'سبتمبر' },
  { en: 'October', ar: 'أكتوبر' },
  { en: 'November', ar: 'نوفمبر' },
  { en: 'December', ar: 'ديسمبر' },
]

const SHORT_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩'

function digits(n: number | string, locale: 'ar' | 'en'): string {
  const s = String(n)
  return locale === 'ar' ? s.replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)]!) : s
}

/** "21 Jun" / "٢١ يونيو", with the year ("21 Jun 1990") when given. */
export function formatBirthday(b: { month: number; day: number; year: number | null }, locale: 'ar' | 'en', withYear: boolean): string {
  const month = locale === 'ar' ? MONTHS[b.month - 1]?.ar : SHORT_EN[b.month - 1]
  const base = `${digits(b.day, locale)} ${month ?? ''}`
  return withYear && b.year ? `${base} ${digits(b.year, locale)}` : base
}

/** A joining day 'YYYY-MM-DD' as "21 Jun 2026" / "٢١ يونيو ٢٠٢٦". */
export function formatJoined(iso: string, locale: 'ar' | 'en'): string {
  const [y, m, d] = iso.split('-').map(Number)
  if (!y || !m || !d) return iso
  return formatBirthday({ month: m, day: d, year: y }, locale, true)
}
