import type { Bilingual } from '@/features/admin/copy'
import type { MoneyLineKind, RateSource } from './api'

/** The Finance settings page's words, in both languages. Arabic is the primary voice. No accounting jargon. */
export const F = {
  title: { en: 'Finance settings', ar: 'إعدادات المالية' },
  subtitle: {
    en: 'How the academy’s internal books are set up. Only the super admin sees this page.',
    ar: 'كيف تُضبط الدفاتر الداخلية للأكاديمية. لا يراها إلا المدير العام.',
  },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  saved: { en: 'Saved.', ar: 'تم الحفظ.' },
  money: { en: 'Money in and out is counted in US dollars (USD).', ar: 'تُحسب الأموال الداخلة والخارجة بالدولار الأمريكي (USD).' },

  // errors
  errForbidden: { en: 'Only the super admin may change the accounts settings.', ar: 'تغيير إعدادات الحسابات للمدير العام فقط.' },
  errInvalid: { en: 'Something you entered is not valid. Check it and try again.', ar: 'هناك قيمة غير صحيحة. راجعها وحاول مرة أخرى.' },
  errClosed: { en: 'This month is locked and can no longer change. Use the next open month.', ar: 'هذا الشهر مقفل ولا يمكن تغييره. استخدم الشهر المفتوح التالي.' },
  errBooksLocked: {
    en: 'The books start date cannot change any more: entries already exist.',
    ar: 'لم يعد ممكنًا تغيير بداية الدفاتر: توجد قيود مسجلة بالفعل.',
  },

  // books start
  booksTitle: { en: 'Books start date', ar: 'بداية الدفاتر' },
  booksHelp: {
    en: 'Everything before this day is test data and never enters the books. It can only be changed until the first entry is made.',
    ar: 'كل ما قبل هذا اليوم بيانات تجريبية ولا يدخل الدفاتر أبدًا. لا يمكن تغييره إلا قبل تسجيل أول قيد.',
  },
  booksDate: { en: 'Start date', ar: 'تاريخ البداية' },
  booksNotSet: { en: 'Not set yet.', ar: 'لم يُحدد بعد.' },

  // lock
  lockTitle: { en: 'Month lock', ar: 'قفل الشهر' },
  lockHelp: {
    en: 'A locked month never changes; fixes go to the next open month. There is no way to unlock a month.',
    ar: 'الشهر المقفل لا يتغير أبدًا؛ تذهب التصحيحات إلى الشهر المفتوح التالي. لا توجد طريقة لفتح شهر مقفل.',
  },
  lockedList: { en: 'Locked months', ar: 'الأشهر المقفلة' },
  lockedNone: { en: 'No month is locked yet.', ar: 'لا يوجد شهر مقفل بعد.' },
  lockMonthLabel: { en: 'Month to lock', ar: 'الشهر المراد قفله' },
  lockButton: { en: 'Lock month', ar: 'قفل الشهر' },
  lockConfirmTitle: { en: 'Lock {month}?', ar: 'قفل {month}؟' },
  lockConfirmBody: {
    en: 'Once locked, {month} can never be changed or unlocked. Fixes will go to the next open month.',
    ar: 'بعد القفل لا يمكن تغيير {month} ولا فتحه أبدًا. ستذهب التصحيحات إلى الشهر المفتوح التالي.',
  },
  lockConfirm: { en: 'Lock for good', ar: 'قفل نهائيًا' },
  alreadyLocked: { en: 'This month is already locked.', ar: 'هذا الشهر مقفل بالفعل.' },

  // rates
  ratesTitle: { en: 'Exchange rates', ar: 'أسعار الصرف' },
  ratesHelp: {
    en: 'The Egyptian pound rate for each day, used to convert every amount into dollars. Set automatically; you can override a day by hand.',
    ar: 'سعر الجنيه المصري لكل يوم، وبيتحوّل بيه كل مبلغ إلى دولار. بيتحدد تلقائيًا، وتقدر تغيّره يدويًا ليوم معيّن.',
  },
  ratesReporting: { en: 'Reporting currency', ar: 'عملة التقارير' },
  ratesFixed: { en: 'Fixed rates (read only)', ar: 'أسعار ثابتة (للقراءة فقط)' },
  perUsd: { en: '{n} per 1 USD', ar: '{n} لكل 1 دولار' },
  egpToday: { en: 'Egyptian pound today', ar: 'الجنيه المصري اليوم' },
  egpNone: { en: 'No Egyptian pound rate yet.', ar: 'لا يوجد سعر للجنيه المصري بعد.' },
  egpSource: { en: 'Source: {source}', ar: 'المصدر: {source}' },
  overrideTitle: { en: 'Set a rate by hand for a day', ar: 'تحديد سعر يدويًا ليوم' },
  overrideDate: { en: 'Day', ar: 'اليوم' },
  overrideRate: { en: 'EGP per 1 USD', ar: 'جنيه لكل 1 دولار' },
  overrideNote: { en: 'Note (optional)', ar: 'ملاحظة (اختياري)' },
  overrideSave: { en: 'Save rate', ar: 'حفظ السعر' },
  historyTitle: { en: 'Recent Egyptian pound rates', ar: 'آخر أسعار الجنيه المصري' },
  historyNone: { en: 'No rates recorded yet.', ar: 'لا توجد أسعار مسجلة بعد.' },
  colDay: { en: 'Day', ar: 'اليوم' },
  colRate: { en: 'Rate', ar: 'السعر' },
  colSource: { en: 'Source', ar: 'المصدر' },
  manual: { en: 'Manual', ar: 'يدوي' },
  automatic: { en: 'Automatic', ar: 'تلقائي' },

  // money lines
  linesTitle: { en: 'Money lines', ar: 'بنود الأموال' },
  linesHelp: {
    en: 'The headings money is recorded under. Built-in lines cannot be switched off.',
    ar: 'العناوين التي تُسجَّل تحتها الأموال. البنود الأساسية لا يمكن إيقافها.',
  },
  linesNone: { en: 'No money lines.', ar: 'لا توجد بنود.' },
  lineActive: { en: 'Active', ar: 'مفعّل' },
  lineActiveFor: { en: 'Active: {name}', ar: 'مفعّل: {name}' },
  lineBuiltIn: { en: 'Built in', ar: 'أساسي' },
  lineEdit: { en: 'Edit names', ar: 'تعديل التسمية' },
  lineEditFor: { en: 'Edit names: {name}', ar: 'تعديل التسمية: {name}' },
  lineAdd: { en: 'Add money line', ar: 'إضافة بند' },
  lineKey: { en: 'Short code', ar: 'الرمز المختصر' },
  lineKeyHint: { en: 'Letters, numbers and underscores. It cannot change later.', ar: 'حروف وأرقام وشرطة سفلية. لا يمكن تغييره لاحقًا.' },
  lineNameAr: { en: 'Name in Arabic', ar: 'الاسم بالعربية' },
  lineNameEn: { en: 'Name in English', ar: 'الاسم بالإنجليزية' },
  lineKind: { en: 'Type', ar: 'النوع' },
  lineDepartment: { en: 'Department', ar: 'القسم' },
  lineRequired: { en: 'Fill in every field.', ar: 'املأ كل الحقول.' },

  // departments
  deptTitle: { en: 'Departments', ar: 'الأقسام' },
  deptHelp: { en: 'Fixed for now; shown for reference.', ar: 'ثابتة حاليًا؛ للعرض فقط.' },

  // approval limit
  limitTitle: { en: 'Approval limit', ar: 'حد الموافقة' },
  limitLabel: { en: 'Amount (USD)', ar: 'المبلغ (دولار)' },
  limitNote: { en: 'Not used yet.', ar: 'غير مستخدم بعد.' },
} satisfies Record<string, Bilingual>

export const KIND_LABEL: Record<MoneyLineKind, Bilingual> = {
  income: { en: 'Income (money in)', ar: 'دخل (أموال داخلة)' },
  expense: { en: 'Expense (money out)', ar: 'مصروف (أموال خارجة)' },
  asset: { en: 'Advance or asset', ar: 'سلفة أو أصل' },
  liability: { en: 'Owed to others', ar: 'مستحق للغير' },
  equity: { en: 'Owner’s funds', ar: 'أموال المالك' },
}

export const SOURCE_LABEL: Record<RateSource, Bilingual> = {
  manual: F.manual,
  open_exchange_rates: { en: 'Open Exchange Rates', ar: 'Open Exchange Rates' },
  open_er_api: { en: 'Open ER API', ar: 'Open ER API' },
  currency_api: { en: 'Currency API', ar: 'Currency API' },
}

export const ERROR_BY_CODE: Record<string, Bilingual> = {
  'COMM.FINANCE_FORBIDDEN': F.errForbidden,
  'COMM.FINANCE_INVALID': F.errInvalid,
  'COMM.FINANCE_CLOSED': F.errClosed,
}
