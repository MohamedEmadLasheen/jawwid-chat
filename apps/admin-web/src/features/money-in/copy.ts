import type { Pair } from '@/features/organization/copy'

export { useCopy, type Pair } from '@/features/organization/copy'

export const M = {
  title: { en: 'Supervisor month', ar: 'حصيلة المشرفات' },
  tabs: { en: 'Money in views', ar: 'أقسام الفلوس الداخلة' },
  listTab: { en: 'All payments', ar: 'كل الدفعات' },
  supervisorsTab: { en: 'Supervisors', ar: 'المشرفات' },
  breakdownTab: { en: 'Customer breakdown', ar: 'تقسيم العملاء' },
  month: { en: 'Month', ar: 'الشهر' },
  department: { en: 'Department', ar: 'القسم' },
  method: { en: 'Method', ar: 'الطريقة' },
  currency: { en: 'Currency', ar: 'العملة' },
  anyDepartment: { en: 'All departments', ar: 'كل الأقسام' },
  anyMethod: { en: 'All methods', ar: 'كل الطرق' },
  anyCurrency: { en: 'All currencies', ar: 'كل العملات' },
  sales: { en: 'Sales', ar: 'المبيعات' },
  operations: { en: 'Operations', ar: 'العمليات' },
  stripe: { en: 'Stripe', ar: 'Stripe' },
  bank: { en: 'Bank transfer', ar: 'تحويل بنكي' },
  cash: { en: 'Cash', ar: 'نقدًا' },
  invoice: { en: 'Invoice', ar: 'فاتورة' },
  booksNotStarted: {
    en: 'The books have not started yet. Payments are shown, but nothing is posted to the accounts.',
    ar: 'لم تبدأ الدفاتر بعد. تظهر المدفوعات، لكن لا شيء يُرحَّل إلى الحسابات حتى الآن.',
  },
  empty: { en: 'No money came in for this selection.', ar: 'لا توجد مبالغ داخلة لهذا الاختيار.' },
  family: { en: 'Family', ar: 'الأسرة' },
  noFamily: { en: 'Not matched to a family', ar: 'غير مرتبطة بأسرة' },
  date: { en: 'Date', ar: 'التاريخ' },
  amount: { en: 'Amount', ar: 'المبلغ' },
  usd: { en: 'In USD', ar: 'بالدولار' },
  state: { en: 'Status', ar: 'الحالة' },
  actions: { en: 'Actions', ar: 'الإجراءات' },
  refunded: { en: 'Refunded {amount}', ar: 'مُسترد {amount}' },
  voided: { en: 'Void', ar: 'ملغاة' },
  posted: { en: 'Posted', ar: 'مُرحَّلة' },
  notPosted: { en: 'Not posted', ar: 'غير مُرحَّلة' },
  fee: { en: 'Fee {amount}', ar: 'رسوم {amount}' },
  rate: { en: 'Rate {rate} per USD', ar: 'السعر {rate} لكل دولار' },
  totals: { en: 'Totals in USD', ar: 'الإجماليات بالدولار' },
  total: { en: 'Total', ar: 'الإجمالي' },
  payments: { en: '{n} payments', ar: '{n} دفعة' },

  changeTag: { en: 'Change tag', ar: 'تغيير القسم' },
  changeTagFor: { en: 'Change the department of {name}', ar: 'تغيير قسم {name}' },
  newDepartment: { en: 'Department', ar: 'القسم' },
  reason: { en: 'Reason', ar: 'السبب' },
  reasonRequired: { en: 'A reason is required.', ar: 'السبب مطلوب.' },
  save: { en: 'Save', ar: 'حفظ' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  tagReason: { en: 'Retagged: {reason}', ar: 'سبب التغيير: {reason}' },

  needsMatching: { en: 'Needs matching', ar: 'تحتاج إلى ربط' },
  needsMatchingHint: {
    en: 'Stripe charges that no family claims yet. Match each to a family, or ignore it with a reason.',
    ar: 'مدفوعات Stripe لا تخص أسرة بعد. اربط كل واحدة بأسرة أو تجاهلها مع ذكر السبب.',
  },
  payer: { en: 'Payer', ar: 'الدافع' },
  customer: { en: 'Stripe customer', ar: 'عميل Stripe' },
  searchFamily: { en: 'Search a family', ar: 'ابحث عن أسرة' },
  searchFamilyFor: { en: 'Search a family for {amount}', ar: 'ابحث عن أسرة لمبلغ {amount}' },
  noFamilies: { en: 'No family found.', ar: 'لم يُعثر على أسرة.' },
  match: { en: 'Match', ar: 'ربط' },
  matchTo: { en: 'Match to {name}', ar: 'ربط بـ {name}' },
  ignore: { en: 'Ignore', ar: 'تجاهل' },
  ignoreTitle: { en: 'Ignore this charge', ar: 'تجاهل هذه الدفعة' },
  ignoreConfirm: { en: 'Ignore charge', ar: 'تجاهل الدفعة' },

  // Customer breakdown
  breakdownIntro: {
    en: 'How the month’s families split, each family counted once, by what they paid.',
    ar: 'كيف تتوزع أسر الشهر، تُحسب كل أسرة مرة واحدة بحسب ما دفعته.',
  },
  families: { en: 'Families', ar: 'الأسر' },
  share: { en: 'Share of revenue', ar: 'نسبة الإيراد' },
  byAmount: { en: 'By monthly amount (AED)', ar: 'حسب المبلغ الشهري (درهم)' },
  byPackage: { en: 'By package length', ar: 'حسب مدة الباقة' },
  byChildren: { en: 'By number of children', ar: 'حسب عدد الأبناء' },
  breakdownTotal: { en: '{families} families, {usd} in total', ar: '{families} أسرة، بإجمالي {usd}' },
  breakdownEmpty: { en: 'No paying families this month.', ar: 'لا توجد أسر دافعة هذا الشهر.' },
  months1: { en: '1 month', ar: 'شهر واحد' },
  months3: { en: '3 months', ar: '3 أشهر' },
  months6: { en: '6 months', ar: '6 أشهر' },
  monthsOther: { en: 'Other', ar: 'أخرى' },
  child1: { en: '1 child', ar: 'طفل واحد' },
  child2: { en: '2 children', ar: 'طفلان' },
  child3: { en: '3 children', ar: '3 أطفال' },
  child4: { en: '4 or more', ar: '4 أو أكثر' },
  childUnknown: { en: 'Not known', ar: 'غير معروف' },
  editBands: { en: 'Edit bands', ar: 'تعديل الشرائح' },
  bandsTitle: { en: 'Amount bands (AED)', ar: 'شرائح المبلغ (درهم)' },
  bandsHint: {
    en: 'Lower bounds, ascending, separated by commas. One to six whole numbers above zero. The first band is everything below the first number.',
    ar: 'الحدود الدنيا مرتبة تصاعديًا ومفصولة بفواصل: من عدد واحد إلى ستة أعداد صحيحة أكبر من الصفر. الشريحة الأولى هي كل ما دون الرقم الأول.',
  },
  bandsInvalid: {
    en: 'Enter 1 to 6 whole numbers above zero, each larger than the one before.',
    ar: 'أدخل من 1 إلى 6 أعداد صحيحة أكبر من الصفر، كل عدد أكبر من السابق.',
  },
  bandsLabel: { en: 'Bands', ar: 'الشرائح' },
} satisfies Record<string, Pair>

/** "< 200", "200–299", "500+" -- labelled from the lower bounds the server sends. */
export function bandLabels(bands: readonly number[], keys: readonly string[]): string[] {
  return keys.map((_, i) => {
    if (i === 0) return `< ${bands[0] ?? ''}`
    const lo = bands[i - 1]!
    const next = bands[i]
    return next === undefined ? `${lo}+` : `${lo}–${next - 1}`
  })
}

export const PACKAGE_KEYS: Record<string, Pair> = { '1': M.months1, '3': M.months3, '6': M.months6, other: M.monthsOther }
export const CHILDREN_KEYS: Record<string, Pair> = { '1': M.child1, '2': M.child2, '3': M.child3, '4+': M.child4, unknown: M.childUnknown }
