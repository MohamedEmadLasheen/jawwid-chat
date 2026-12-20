import { ApiError } from '@/core/api/errors'
import type { Pair } from '@/features/organization/copy'
import type { AccessState, ExceptionKind, LedgerRow, LockReason } from './api'

export { useCopy, type Pair } from '@/features/organization/copy'

/**
 * PD-30 copy, Arabic and English side by side. Wording rule: an exception is
 * the administration's; nothing here says the parent sees it (they never do).
 */
export const S = {
  title: { en: 'Subscription', ar: 'الاشتراك' },
  hint: {
    en: 'Lessons bought and used. When they run out, two grace lessons follow, then no new lessons are booked until a renewal is paid. The chat stays open.',
    ar: 'الحصص المشتراة والمستخدمة. عند نفادها تُتاح حصتا سماح، ثم لا تُحجز حصص جديدة حتى يُدفع التجديد. المحادثة تبقى مفتوحة.',
  },
  notEnforced: {
    en: 'The payment lock is switched off on this server: the state is shown, nothing is refused.',
    ar: 'قفل الدفع متوقف على هذا الخادم: تظهر الحالة ولا يُمنع شيء.',
  },
  current: { en: 'Current', ar: 'الاشتراك الحالي' },
  none: { en: 'No subscription recorded yet.', ar: 'لم يُسجَّل اشتراك بعد.' },
  included: { en: 'Lessons bought', ar: 'الحصص المشتراة' },
  used: { en: 'Used', ar: 'المستخدمة' },
  left: { en: 'Left', ar: 'المتبقية' },
  balance: { en: 'Balance', ar: 'الرصيد' },
  state: { en: 'State', ar: 'الحالة' },
  graceLeft: { en: '{n} grace lesson(s) left', ar: 'حصص السماح المتبقية: {n}' },
  heldNote: {
    en: 'Lessons that had not started are on hold ("Suspended — payment").',
    ar: 'الحصص التي لم تبدأ موقوفة ("موقوفة — الدفع").',
  },
  exceptedNote: { en: 'An exception lets this child go on.', ar: 'استثناء يسمح لهذا الطالب بالاستمرار.' },
  ledger: { en: 'Subscriptions', ar: 'الاشتراكات' },
  add: { en: 'Add subscription', ar: 'إضافة اشتراك' },
  void: { en: 'Void', ar: 'إلغاء' },
  voided: { en: 'Voided', ar: 'ملغى' },
  voidTitle: { en: 'Void this subscription', ar: 'إلغاء هذا الاشتراك' },
  lessons: { en: 'Lessons', ar: 'عدد الحصص' },
  lessonsHint: { en: 'How many lessons the package includes.', ar: 'عدد الحصص التي تشملها الباقة.' },
  addHint: {
    en: 'Lessons with no payment behind them. Paid lessons arrive by themselves (a paid link, an instalment plan). Starts from a week ago to a month ahead.',
    ar: 'حصص بلا دفعة مقابلة. الحصص المدفوعة تُضاف تلقائيًا (رابط مدفوع أو خطة أقساط). يبدأ من أسبوع مضى حتى شهر قادم.',
  },
  plan: { en: 'Plan', ar: 'المدة' },
  noPlan: { en: '—', ar: '—' },
  startsOn: { en: 'Starts on', ar: 'يبدأ في' },
  note: { en: 'Note (optional)', ar: 'ملاحظة (اختيارية)' },
  reason: { en: 'Reason', ar: 'السبب' },
  validUntil: { en: 'Valid until', ar: 'صالح حتى' },
  validUntilHint: { en: 'At most 90 days from today.', ar: '90 يومًا من اليوم كحد أقصى.' },
  kind: { en: 'Lets the child go on past', ar: 'يسمح بالاستمرار رغم' },
  exceptions: { en: 'Exceptions', ar: 'الاستثناءات' },
  exceptionsHint: {
    en: 'Only the Super Admin, the Operations Manager and the Sales Manager grant or revoke them. The parent never sees them.',
    ar: 'لا يمنحها أو يلغيها إلا المدير العام ومدير العمليات ومدير المبيعات. لا يراها ولي الأمر.',
  },
  noExceptions: { en: 'No exceptions.', ar: 'لا توجد استثناءات.' },
  grant: { en: 'Grant exception', ar: 'منح استثناء' },
  revoke: { en: 'Revoke', ar: 'إلغاء الاستثناء' },
  revokeTitle: { en: 'Revoke this exception', ar: 'إلغاء هذا الاستثناء' },
  active: { en: 'Active', ar: 'ساري' },
  ended: { en: 'Ended', ar: 'منتهٍ' },
  revoked: { en: 'Revoked', ar: 'أُلغي' },
  by: { en: 'by {name}', ar: 'بواسطة {name}' },
  renewalAsked: { en: 'Parent asked to renew', ar: 'طلب ولي الأمر التجديد' },
  required: { en: 'Required.', ar: 'مطلوب.' },
  invalidLessons: { en: 'A whole number from 1 to 1000.', ar: 'عدد صحيح من 1 إلى 1000.' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  // Renewal requests (Payments)
  renewalsTitle: { en: 'Renewal requests', ar: 'طلبات التجديد' },
  renewalsHint: {
    en: 'Parents of locked children with nothing to pay yet asked to renew (last 30 days). From the student, open the family’s Parent Profile and send the renewal link there.',
    ar: 'أولياء أمور أطفال موقوفين بلا مبلغ مستحق طلبوا التجديد (آخر 30 يومًا). من ملف الطالب افتح ملف ولي الأمر وأرسل منه رابط التجديد.',
  },
  noRenewals: { en: 'A renewal request appears here when a parent asks to renew.', ar: 'يظهر طلب التجديد هنا عندما يطلب ولي الأمر التجديد.' },
  noRenewalsHint: { en: 'It stays for 30 days, with the child it is for. None is open now.', ar: 'يبقى 30 يومًا مع اسم الطفل المعني. لا طلب مفتوح الآن.' },
  openParents: { en: 'Open Parents', ar: 'فتح أولياء الأمور' },
  openStudent: { en: 'Open student', ar: 'فتح ملف الطالب' },
  openStudentNamed: { en: 'Open the Student Profile of {name}', ar: 'فتح ملف الطالب {name}' },
  renewalsDenied: { en: 'You do not have access to renewal requests.', ar: 'لا تملك صلاحية عرض طلبات التجديد.' },
  renewed: { en: 'Renewed', ar: 'تم التجديد' },
  askedBy: { en: '{name} asked to renew', ar: 'طلب {name} التجديد' },
  waiting: { en: 'Waiting for a renewal link', ar: 'بانتظار رابط التجديد' },
  extraLessons: { en: 'Grant exceptional lessons', ar: 'منح حصص استثنائية' },
  extraLessonsCount: { en: 'Number of lessons', ar: 'عدد الحصص' },
  extraLessonsHint: {
    en: 'Reopens the group for this many more lessons, paid or not. After the report of the last one it locks again by itself.',
    ar: 'يعيد فتح المجموعة لهذا العدد من الحصص، سواء دُفع أم لا. وبعد تقرير آخر حصة منها تُقفل المجموعة تلقائيًا.',
  },
  extraLessonsLeft: { en: '{n} exceptional lesson(s) left for {name}', ar: 'متبقي {n} حصة استثنائية لـ {name}' },
  extraLessonsInvalid: { en: 'A whole number from 1 to 100.', ar: 'عدد صحيح من 1 إلى 100.' },
  // The chat banner (staff view)
  packageClosedBanner: {
    en: 'The package is finished. The group is locked: the parent sees only the renewal notice, the teacher cannot write, and no new lesson can be scheduled. It reopens when the package is renewed or exceptional lessons are granted.',
    ar: 'انتهت الباقة. المجموعة مقفلة: يرى ولي الأمر إشعار التجديد فقط، ولا يكتب المعلم، ولا يمكن جدولة حصة جديدة. وتُفتح عند تجديد الباقة أو منح حصص استثنائية.',
  },
  lockedBanner: {
    // PD-30 amendment, D-3 wording (owner, 2026-11-06).
    en: 'New lesson bookings are paused. Lessons already booked go ahead, and the chat stays open for everyone.',
    ar: 'حجز الحصص الجديدة متوقف مؤقتًا. الحصص المحجوزة مسبقًا تُقام في موعدها، والمحادثة تبقى مفتوحة للجميع.',
  },
}

export const STATE_LABEL: Record<AccessState, Pair> = {
  open: { en: 'Open', ar: 'نشط' },
  grace: { en: 'Grace lessons', ar: 'حصص سماح' },
  locked: { en: 'Locked', ar: 'موقوف' },
}

export const REASON_LABEL: Record<LockReason, Pair> = {
  balance: { en: 'lessons used up', ar: 'انتهت الحصص' },
  overdue: { en: 'instalment overdue', ar: 'قسط متأخر' },
}

export const KIND_LABEL: Record<ExceptionKind, Pair> = {
  balance: { en: 'Lessons used up', ar: 'انتهاء الحصص' },
  overdue: { en: 'An overdue instalment', ar: 'قسط متأخر' },
  both: { en: 'Both', ar: 'كلاهما' },
}

export const SOURCE_LABEL: Record<LedgerRow['source'], Pair> = {
  payment_request: { en: 'Paid link', ar: 'رابط مدفوع' },
  instalment_plan: { en: 'Instalment plan', ar: 'خطة أقساط' },
  staff: { en: 'Added by staff', ar: 'أضافه الموظف' },
  backfill: { en: 'Carried over (package)', ar: 'منقول (الباقة)' },
  carried_over: { en: 'Carried over (package)', ar: 'منقول (الباقة)' },
}

/** "3 months" / "٣ أشهر" -- PD-30 (3) shows it beside the lessons. */
export function monthsLabel(n: number, locale: 'ar' | 'en'): string {
  if (locale === 'en') return n === 1 ? '1 month' : `${n} months`
  if (n === 1) return 'شهر واحد'
  if (n === 2) return 'شهران'
  if (n >= 3 && n <= 10) return `${n} أشهر`
  return `${n} شهرًا`
}

export function lessonsLabel(n: number, locale: 'ar' | 'en'): string {
  if (locale === 'en') return n === 1 ? '1 lesson' : `${n} lessons`
  if (n === 1) return 'حصة واحدة'
  if (n === 2) return 'حصتان'
  if (n >= 3 && n <= 10) return `${n} حصص`
  return `${n} حصة`
}

/** PD-30 (3): "3 months — 24 lessons"; either half alone when the other is unknown. */
export function packageLabel(planMonths: number | null | undefined, lessons: number | null | undefined, locale: 'ar' | 'en'): string | null {
  const parts = [planMonths ? monthsLabel(planMonths, locale) : null, lessons ? lessonsLabel(lessons, locale) : null].filter(
    (x): x is string => x !== null,
  )
  return parts.length ? parts.join(' — ') : null
}

const BY_CODE: Record<string, Pair> = {
  'COMM.SUBSCRIPTION_DENIED': {
    en: 'Only the Super Admin, the Operations Manager and the Sales Manager grant or revoke exceptions.',
    ar: 'لا يمنح الاستثناءات أو يلغيها إلا المدير العام ومدير العمليات ومدير المبيعات.',
  },
  'COMM.SUBSCRIPTION_STATE': { en: 'This was already voided or revoked. Reload to see it.', ar: 'تم إلغاء هذا بالفعل. أعد التحميل لرؤيته.' },
  'COMM.BILLING_DENIED': { en: 'You may not see this child’s subscription.', ar: 'لا يمكنك رؤية اشتراك هذا الطالب.' },
}

export function describeError(error: unknown, locale: 'ar' | 'en'): string {
  const pick = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  if (error instanceof ApiError) {
    const known = error.code ? BY_CODE[error.code] : undefined
    if (known) return pick(known)
    return error.localized(locale)
  }
  return pick({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })
}

/** A reader the server refuses (not a billing reader, or out of scope): the section is simply not shown. */
export function isRefusal(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404)
}
