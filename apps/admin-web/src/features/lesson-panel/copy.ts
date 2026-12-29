import { ApiError } from '@/core/api/errors'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { AbsenceBasis, CountingAction, PanelState } from './api'

export interface Pair {
  en: string
  ar: string
}

export function usePanelCopy() {
  const { locale, number } = useI18n()
  return {
    locale,
    number,
    tx: (p: Pair | undefined, values?: Record<string, string | number>) => {
      const text = p ? (locale === 'ar' ? p.ar : p.en) : ''
      return values ? text.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? '')) : text
    },
  }
}

/** PD-63 stage 4 copy. Arabic is the academy's first language; English mirrors it. */
export const P = {
  title: { en: 'Lessons and package', ar: 'الحصص والباقة' },
  pauseButton: { en: 'Pause the package', ar: 'إيقاف الباقة مؤقتًا' },
  pauseTitle: { en: 'Pause the package', ar: 'إيقاف الباقة مؤقتًا' },
  pauseHint: {
    en: 'No lesson is used while it lasts, no report is due, and the group stays open. The family sees one line in the group.',
    ar: 'لا تُحتسب أي حصة خلالها، ولا يُطلب تقرير، وتبقى المجموعة مفتوحة. تظهر للأسرة رسالة واحدة في المجموعة.',
  },
  pauseFrom: { en: 'From', ar: 'من' },
  pauseUntil: { en: 'Back on', ar: 'العودة في' },
  pauseReason: { en: 'Why', ar: 'السبب' },
  pauseSave: { en: 'Pause', ar: 'إيقاف مؤقت' },
  pauseDatesInvalid: { en: 'Choose a return date after the start date.', ar: 'اختر تاريخ عودة بعد تاريخ البدء.' },
  pauseActive: { en: 'Paused from {from} until {to}', ar: 'موقوفة من {from} حتى {to}' },
  pauseUpcoming: { en: 'Will be paused from {from} until {to}', ar: 'ستُوقف من {from} حتى {to}' },
  pauseMove: { en: 'Move the return date', ar: 'تغيير تاريخ العودة' },
  pauseEnd: { en: 'End the pause now', ar: 'إنهاء الإيقاف الآن' },
  pausedDays: { en: 'Paused days', ar: 'أيام الإيقاف' },
  windowWithPauses: { en: 'Window, with the pauses', ar: 'المدة مع الإيقاف' },
  finished: { en: 'Package finished: waiting for renewal', ar: 'انتهت الباقة: بانتظار التجديد' },
  finishedClosed: { en: 'The parent can read the group but not write until it is renewed.', ar: 'يقرأ ولي الأمر المجموعة ولا يكتب فيها حتى يتم التجديد.' },
  loading: { en: 'Loading the lessons…', ar: 'جارٍ تحميل الحصص…' },
  packageTitle: { en: 'Package', ar: 'الباقة' },
  total: { en: 'Lessons in the package', ar: 'حصص الباقة' },
  used: { en: 'Used', ar: 'المستهلكة' },
  remaining: { en: 'Remaining', ar: 'المتبقية' },
  subjectLabel: { en: 'Subject', ar: 'المادة' },
  window: { en: 'Package window', ar: 'مدة الباقة' },
  windowRange: { en: 'from {from} to {to}', ar: 'من {from} إلى {to}' },
  windowOpen: { en: 'from {from}', ar: 'من {from}' },
  noPackage: { en: 'No package has been recorded for this child yet.', ar: 'لم تُسجَّل باقة لهذا الطفل بعد.' },
  noPackageHint: {
    en: 'Lessons are counted against a package. Add one from the child\'s subscription.',
    ar: 'تُحتسب الحصص من باقة الطفل. أضِف باقة من اشتراك الطفل.',
  },
  noLessons: { en: 'There are no lessons to show yet.', ar: 'لا توجد حصص لعرضها بعد.' },
  lessons: { en: 'Lessons', ar: 'الحصص' },
  apologiesHeader: { en: 'Apologies this month: {n} of {max}', ar: 'الاعتذارات هذا الشهر: {n} من {max}' },
  apologyRow: { en: 'Apology {n} of {max}', ar: 'الاعتذار {n} من {max}' },
  movedFrom: { en: 'Moved from {when}', ar: 'اتنقلت من {when}' },
  reason: { en: 'Reason', ar: 'السبب' },
  decision: { en: 'Supervisor\'s decision', ar: 'قرار المشرف' },
  makeupKind: { en: 'Make-up', ar: 'تعويضية' },
  readOnly: { en: 'You can read this, but not change it.', ar: 'يمكنك الاطلاع على هذا دون تعديله.' },
  retry: { en: 'Try again', ar: 'أعد المحاولة' },
  loadFailed: { en: 'The lessons could not be loaded.', ar: 'تعذّر تحميل الحصص.' },

  // PD-79: change a lesson's length.
  lengthButton: { en: 'Change lesson length', ar: 'تغيير مدة الحصة' },
  lengthUndo: { en: 'Undo the length change', ar: 'التراجع عن تغيير المدة' },
  lengthUndoConfirm: { en: 'Undo', ar: 'تراجع' },
  lengthUndoHintMerge: {
    en: 'The lesson goes back to one lesson and the lesson that was merged returns to the schedule.',
    ar: 'هترجع الحصة حصة واحدة، والحصة اللي اتدمجت هترجع للجدول.',
  },
  lengthUndoHintExtend: { en: 'The original length is restored.', ar: 'هترجع المدة الأصلية.' },
  lengthTitle: { en: 'Change lesson length', ar: 'تغيير مدة الحصة' },
  lengthIntro: {
    en: 'Payment is handled separately: settle it before extending the time.',
    ar: 'الدفع بيتم بشكل منفصل: خلّص الدفع قبل زيادة الوقت.',
  },
  lengthMerge: { en: 'Merge with the next lesson', ar: 'دمج مع الحصة الجاية' },
  lengthMergeLine: {
    en: 'Two lessons will be taken from the package, and the next lesson will be removed from the schedule.',
    ar: 'هيتخصم حصتين من الباقة، والحصة الجاية هتتشال من الجدول',
  },
  lengthMergeNext: { en: 'Next lesson: {when}', ar: 'الحصة الجاية: {when}' },
  lengthMergeNone: { en: 'This student has no next lesson to merge with.', ar: 'مفيش حصة جاية للطالب تتدمج معاها.' },
  lengthMergeOutside: { en: 'The next lesson is outside this package.', ar: 'الحصة الجاية خارج الباقة دي.' },
  lengthMergeRequest: { en: 'The next lesson has an apology request waiting: decide it first.', ar: 'الحصة الجاية عليها طلب اعتذار منتظر: اتخذ قراره الأول.' },
  lengthExtend: { en: 'Extend the time', ar: 'زيادة الوقت' },
  lengthExtendLine: {
    en: 'One lesson will be taken from the package, and the teacher will be credited with the new time.',
    ar: 'هيتخصم حصة واحدة، والمعلم هيتحسبله الوقت الجديد',
  },
  lengthMinutes: { en: 'New length (minutes)', ar: 'المدة الجديدة (بالدقائق)' },
  lengthMinutesInvalid: { en: 'Enter a whole number of minutes from {min} to {max}.', ar: 'اكتب عدد دقائق صحيح من {min} إلى {max}.' },
  lengthMinutesSame: { en: 'That is the lesson\'s length already.', ar: 'دي مدة الحصة الحالية.' },
  lengthScopeThis: { en: 'This lesson only', ar: 'الحصة دي بس' },
  lengthScopeRest: { en: 'All the remaining lessons in the package', ar: 'كل الحصص الباقية في الباقة' },
  lengthScopeRestCount: { en: '{n} more lessons', ar: '{n} حصص كمان' },
  lengthConfirm: { en: 'Change the length', ar: 'تغيير المدة' },
  lengthMarkerMinutes: { en: '{n} min', ar: '{n} دقيقة' },
  lengthTwoLessons: { en: 'Counts as 2 lessons', ar: 'حصتين' },
  lengthMergedAway: { en: 'The lesson of {when} was merged into this one', ar: 'حصة {when} اتدمجت في دي' },

  // The three actions.
  count: { en: 'Count it', ar: 'احتساب الحصة' },
  notCount: { en: 'Do not count it', ar: 'عدم الاحتساب' },
  rewrite: { en: 'Write the report again', ar: 'إعادة كتابة التقرير' },
  actionTitle: {
    count: { en: 'Count this lesson', ar: 'احتساب هذه الحصة' },
    not_count: { en: 'Do not count this lesson', ar: 'عدم احتساب هذه الحصة' },
    rewrite: { en: 'Ask for the report again', ar: 'طلب إعادة كتابة التقرير' },
  } satisfies Record<CountingAction, Pair>,
  actionHint: {
    count: { en: 'One lesson is taken from the package. The group is told, with the reason.', ar: 'تُخصم حصة واحدة من الباقة، وتُبلَّغ المجموعة بالسبب.' },
    not_count: { en: 'One lesson goes back to the package; nothing is deleted. The group is told, with the reason.', ar: 'تعود حصة واحدة إلى الباقة ولا يُحذف شيء، وتُبلَّغ المجموعة بالسبب.' },
    rewrite: { en: 'The teacher is asked to write the report again. Counting does not change until you decide it.', ar: 'يُطلب من المعلم كتابة التقرير من جديد. ولا يتغيّر الاحتساب حتى تقرّره.' },
  } satisfies Record<CountingAction, Pair>,
  reasonLabel: { en: 'Reason', ar: 'السبب' },
  reasonRequired: { en: 'Choose a reason.', ar: 'اختر سببًا.' },
  noteLabel: { en: 'Details', ar: 'التفاصيل' },
  noteRequired: { en: 'This reason needs a few words.', ar: 'هذا السبب يحتاج إلى بضع كلمات.' },
  noteFamily: { en: 'The family reads the reason and these words on the group card.', ar: 'تقرأ الأسرة السبب وهذه الكلمات على بطاقة المجموعة.' },
  noteTeacher: { en: 'The teacher reads these words.', ar: 'يقرأ المعلم هذه الكلمات.' },
  confirm: { en: 'Confirm', ar: 'تأكيد' },
  working: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  reasonsFailed: { en: 'The reasons could not be loaded.', ar: 'تعذّر تحميل الأسباب.' },

  // The states a lesson can be in.
  state: {
    upcoming: { en: 'Upcoming', ar: 'قادمة' },
    waiting_report: { en: 'Waiting for a report', ar: 'بانتظار التقرير' },
    counted: { en: 'Counted', ar: 'محتسبة' },
    not_counted: { en: 'Not counted', ar: 'غير محتسبة' },
    returned: { en: 'Returned to the package', ar: 'أُعيدت إلى الباقة' },
    makeup_owed: { en: 'Make-up owed', ar: 'تعويض مستحق' },
    made_up: { en: 'Made up', ar: 'عُوِّضت' },
    paused: { en: 'Paused', ar: 'متوقفة مؤقتًا' },
    moved: { en: 'Moved', ar: 'نُقلت' },
    cancelled: { en: 'Cancelled', ar: 'ملغاة' },
    voided: { en: 'Removed from the record', ar: 'محذوفة من السجل' },
  } satisfies Record<PanelState, Pair>,

  // Why an absence is the kind it is, in plain words.
  basis: {
    unapologised: { en: 'No apology: the student did not come', ar: 'غياب بلا اعتذار' },
    apology_within_allowance: { en: 'Apology within the month\'s allowance: made up', ar: 'اعتذار ضمن الحد الشهري: تُعوَّض' },
    apology_over_allowance: { en: 'Apology over the month\'s allowance: counted, no make-up', ar: 'اعتذار فوق الحد الشهري: تُحتسب ولا تُعوَّض' },
    teacher_apology: { en: 'The teacher\'s absence: never counted, made up', ar: 'غياب المعلم: لا تُحتسب وتُعوَّض' },
    paused: { en: 'Paused: not counted', ar: 'متوقفة: لا تُحتسب' },
  } satisfies Record<AbsenceBasis, Pair>,

  // The cross-student page.
  pageTitle: { en: 'Packages and lessons', ar: 'الباقات والحصص' },
  pageSubtitle: {
    en: 'Every child with a package: lessons left, this month\'s apologies, and what is waiting on someone.',
    ar: 'كل طفل لديه باقة: الحصص المتبقية، واعتذارات هذا الشهر، وما ينتظر إجراءً من أحد.',
  },
  search: { en: 'Search by child', ar: 'ابحث باسم الطفل' },
  filter: { en: 'State', ar: 'الحالة' },
  filterAll: { en: 'All', ar: 'الكل' },
  filterAttention: { en: 'Needs attention', ar: 'يحتاج متابعة' },
  filterOut: { en: 'Out of lessons', ar: 'نفدت حصصها' },
  filterAllowance: { en: 'Apology allowance used', ar: 'استنفد الاعتذارات' },
  colChild: { en: 'Child', ar: 'الطفل' },
  colRemaining: { en: 'Lessons left', ar: 'الحصص المتبقية' },
  colApologies: { en: 'Apologies this month', ar: 'اعتذارات الشهر' },
  colWaiting: { en: 'Waiting', ar: 'ينتظر' },
  nothingWaiting: { en: 'Nothing waiting', ar: 'لا شيء ينتظر' },
  waitNoReport: { en: 'No report: {n}', ar: 'بلا تقرير: {n}' },
  waitPending: { en: 'Decision pending: {n}', ar: 'قرار معلّق: {n}' },
  waitOwed: { en: 'Make-up owed: {n}', ar: 'تعويض مستحق: {n}' },
  ofTotal: { en: '{used} of {max}', ar: '{used} من {max}' },
  noneMatch: { en: 'No children match.', ar: 'لا يوجد أطفال مطابقون.' },
  noneMatchHint: { en: 'Clear the search or the state to widen the list.', ar: 'امسح البحث أو الحالة لتوسيع القائمة.' },
  noChildren: { en: 'No child with a package is in your care yet.', ar: 'لا يوجد طفل لديه باقة ضمن مسؤوليتك بعد.' },
  openGroup: { en: 'Open the child\'s file', ar: 'فتح ملف الطفل' },
  linkToPage: { en: 'Packages and lessons', ar: 'الباقات والحصص' },
} satisfies Record<string, Pair | Record<string, Pair>>

/**
 * What a refused or failed action says, in the reader's language. The server answers in English and by code; an Arabic reader
 * is never shown English, a code or a stack. The 409 answers the counting route gives are named; anything else reads by its
 * code or its status.
 */
const ERROR_BY_TEXT: Array<[RegExp, Pair]> = [
  [/already counts/i, { en: 'This lesson already counts.', ar: 'هذه الحصة محتسبة بالفعل.' }],
  [/does not count/i, { en: 'This lesson is already not counted.', ar: 'هذه الحصة غير محتسبة بالفعل.' }],
  [/no report yet/i, { en: 'This lesson has no report yet, so there is nothing to count.', ar: 'لا يوجد تقرير لهذه الحصة بعد، فلا شيء يُحتسب.' }],
  [/teacher.s absence never counts/i, { en: 'A teacher\'s absence never counts toward a package.', ar: 'غياب المعلم لا يُحتسب أبدًا من باقة الطالب.' }],
  [/not counted either way/i, { en: 'This lesson is not counted either way.', ar: 'هذه الحصة لا تدخل في الاحتساب أصلًا.' }],
  [/already has a length change/i, { en: 'This lesson already has a length change: undo it first.', ar: 'الحصة دي عليها تغيير مدة بالفعل: تراجع عنه الأول.' }],
  [/no next scheduled lesson/i, { en: 'The student has no next lesson to merge with.', ar: 'مفيش حصة جاية للطالب تتدمج معاها.' }],
  [/not in the same package/i, { en: 'The next lesson is not in the same package.', ar: 'الحصة الجاية مش في نفس الباقة.' }],
  [/apology request waiting/i, { en: 'The next lesson has an apology request waiting: decide it first.', ar: 'الحصة الجاية عليها طلب اعتذار منتظر: اتخذ قراره الأول.' }],
  [/no package to apply/i, { en: 'The student has no package to apply this to.', ar: 'الطالب ماله باقة نطبّق عليها.' }],
  [/already has this length/i, { en: 'The lesson already has this length.', ar: 'الحصة مدتها كده بالفعل.' }],
  [/teacher already has a lesson/i, { en: 'The teacher has another lesson in that time.', ar: 'المعلم عنده حصة تانية في الوقت ده.' }],
  [/no length change to undo/i, { en: 'This lesson has no length change to undo.', ar: 'الحصة دي مفيهاش تغيير مدة للتراجع عنه.' }],
  [/cannot be put back/i, { en: 'The merged lesson cannot be put back: it changed meanwhile.', ar: 'مش ممكن نرجّع الحصة اللي اتدمجت: اتغيرت في الأثناء.' }],
  [/does not change length|only a student.s regular/i, { en: 'This lesson\'s length cannot be changed.', ar: 'مدة الحصة دي مينفعش تتغير.' }],
  [/regular or make-up lesson/i, { en: 'Only a regular or make-up lesson counts toward a package.', ar: 'تُحتسب من الباقة الحصص العادية والتعويضية فقط.' }],
]
const ERROR_BY_CODE: Record<string, Pair> = {
  'COMM.LESSON_DENIED': { en: 'You may not change how this lesson counts.', ar: 'لا يحق لك تغيير احتساب هذه الحصة.' },
  'COMM.LESSON_NOT_FOUND': { en: 'This lesson is no longer available.', ar: 'هذه الحصة لم تعد متاحة.' },
  'COMM.LESSON_STATE': { en: 'This lesson is not in a state that allows that now.', ar: 'حالة هذه الحصة لا تسمح بذلك الآن.' },
  'COMMON.VALIDATION': { en: 'Check the reason and the words, then try again.', ar: 'راجع السبب والتفاصيل ثم أعد المحاولة.' },
}
const GENERIC: Pair = { en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' }

export function panelErrorText(error: unknown, locale: string): string {
  const ar = locale === 'ar'
  const pick = (p: Pair) => (ar ? p.ar : p.en)
  if (!(error instanceof ApiError)) return pick(GENERIC)
  for (const [re, words] of ERROR_BY_TEXT) if (re.test(error.messageEn)) return pick(words)
  const byCode = ERROR_BY_CODE[error.code]
  if (byCode) return pick(byCode)
  if (error.isForbidden) return pick(ERROR_BY_CODE['COMM.LESSON_DENIED']!)
  if (error.isNotFound) return pick(ERROR_BY_CODE['COMM.LESSON_NOT_FOUND']!)
  if (error.isConflict) return pick(ERROR_BY_CODE['COMM.LESSON_STATE']!)
  return ar ? GENERIC.ar : error.messageEn || GENERIC.en
}
