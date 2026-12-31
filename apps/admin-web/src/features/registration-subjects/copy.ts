import type { Pair } from '@/features/teachers/copy'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { Clash } from './model'

/** PD-97 (registration): Arabic first, English beside it. */
export const RS = {
  addSubject: { en: 'Add a subject', ar: 'إضافة مادة' },
  firstSubject: { en: 'First subject', ar: 'المادة الأولى' },
  subject: { en: 'Subject', ar: 'المادة' },
  removeSubject: { en: 'Remove this subject', ar: 'حذف هذه المادة' },
  subjectName: { en: 'Subject (course)', ar: 'اسم المادة' },
  teacher: { en: 'Teacher of this subject', ar: 'معلم هذه المادة' },
  supervisor: { en: 'Supervisor of this subject', ar: 'مشرف هذه المادة' },
  sameSupervisor: { en: 'Same as the first subject', ar: 'نفس مشرف المادة الأولى' },
  lessons: { en: 'Lessons in the package', ar: 'عدد الحصص في الباقة' },
  packagePrice: { en: 'Package price', ar: 'سعر الباقة' },
  schedule: { en: 'Lesson times', ar: 'مواعيد الحصص' },
  weekday: { en: 'Day', ar: 'اليوم' },
  time: { en: 'Time', ar: 'الساعة' },
  addTime: { en: 'Add a day', ar: 'إضافة يوم' },
  removeTime: { en: 'Remove', ar: 'حذف' },
  timesRequired: { en: 'Add at least one weekly day and hour: the lessons, the group and the reports follow them.', ar: 'أضف يومًا وساعة واحدة على الأقل كل أسبوع: الحصص والمجموعة والتقارير تتبعها.' },
  lessonLength: { en: 'Lesson length (minutes)', ar: 'مدة الحصة (بالدقائق)' },
  total: { en: 'Total of all the packages', ar: 'إجمالي كل الباقات' },
  hint: {
    en: 'Each subject has its own teacher, package and times. A subject with the same teacher as the first shares its chat; otherwise it gets its own chat.',
    ar: 'لكل مادة معلمها وباقتها ومواعيدها. المادة التي معلمها نفس معلم المادة الأولى تشترك في نفس المحادثة، وغير ذلك تأخذ محادثة خاصة بها.',
  },
  required: { en: 'Required', ar: 'مطلوب' },
  // Payment
  payTitle: { en: 'Record the payment', ar: 'تسجيل الدفع' },
  payButton: { en: 'Record the payment', ar: 'تسجيل الدفع' },
  payHint: {
    en: 'Pay all the subjects together or each one separately. The payment is split across the packages, so each package shows what was paid for it.',
    ar: 'ادفع كل المواد معًا أو كل مادة على حدة. تُوزَّع الدفعة على الباقات فتظهر لكل باقة قيمة ما دُفع عنها.',
  },
  together: { en: 'One payment for all', ar: 'دفعة واحدة للكل' },
  separate: { en: 'Each subject on its own', ar: 'كل مادة على حدة' },
  student: { en: 'Student', ar: 'الطالب' },
  price: { en: 'Price', ar: 'السعر' },
  paidSoFar: { en: 'Paid so far', ar: 'المدفوع سابقًا' },
  owed: { en: 'Still owed', ar: 'المتبقي' },
  thisPayment: { en: 'This payment', ar: 'هذه الدفعة' },
  totalReceived: { en: 'Amount received', ar: 'المبلغ المستلم' },
  paidOn: { en: 'Paid on', ar: 'تاريخ الدفع' },
  reference: { en: 'Reference (optional)', ar: 'مرجع التحويل (اختياري)' },
  split: { en: 'Split across the packages', ar: 'التوزيع على الباقات' },
  splitAuto: { en: 'Fill in order', ar: 'وزّع بالترتيب' },
  splitOff: { en: 'The parts do not add up to the amount received.', ar: 'مجموع الأجزاء لا يساوي المبلغ المستلم.' },
  save: { en: 'Save the payment', ar: 'حفظ الدفعة' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  saved: { en: 'The payment is recorded.', ar: 'تم تسجيل الدفعة.' },
  firstPackage: { en: 'First subject', ar: 'المادة الأولى' },
  paidFull: { en: 'Paid', ar: 'مدفوعة' },
  partial: { en: 'Partly paid', ar: 'مدفوعة جزئيًا' },
  unpaid: { en: 'Not paid', ar: 'غير مدفوعة' },
  close: { en: 'Close', ar: 'إغلاق' },
  nothingOwed: { en: 'Everything is paid.', ar: 'كل شيء مدفوع.' },
  subjectsAdded: {
    en: 'Subjects registered with the student:',
    ar: 'المواد المسجلة مع الطالب:',
  },
} satisfies Record<string, Pair>

export function useRs(): (p: Pair) => string {
  const { locale } = useI18n()
  return (p) => (locale === 'ar' ? p.ar : p.en)
}

export function clashText(c: Clash, locale: 'ar' | 'en'): string {
  if (c.kind === 'same-course') {
    return locale === 'ar' ? `الطالب مسجَّل في «${c.course}» أكثر من مرة. لكل مادة اسم مختلف.` : `The student is registered in "${c.course}" more than once. Each subject needs a different name.`
  }
  return locale === 'ar'
    ? `موعد «${c.a}» الساعة ${c.time} يتعارض مع موعد «${c.b}»: لا يمكن للطالب حضور حصتين في وقت واحد.`
    : `The time of "${c.a}" at ${c.time} clashes with "${c.b}": a student cannot have two lessons at once.`
}
