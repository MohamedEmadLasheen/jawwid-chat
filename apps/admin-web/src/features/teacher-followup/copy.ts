import type { CountedNoun } from '@/core/i18n/counts'
import type { Pair } from '@/features/organization/copy'
import type { ItemSection, Outcome } from './types'

export { useCopy, type Pair } from '@/features/organization/copy'

/** Teacher follow-up copy, Arabic first, English beside it. No "cancelled" anywhere. */
export const F = {
  tabSummary: { ar: 'ملخص الشهر', en: 'Month summary' },
  tabFollowup: { ar: 'المتابعة', en: 'Follow-up' },
  month: { ar: 'الشهر', en: 'Month' },
  hoursShort: { ar: '{n} س', en: '{n} h' },
  hoursNote: { ar: 'الساعات = المدة المجدولة (النهاية ناقص البداية)', en: 'Hours = scheduled length (end minus start)' },
  timezoneNote: { ar: 'بتوقيت القاهرة', en: 'Cairo time' },
  teacher: { ar: 'المعلم', en: 'Teacher' },
  totals: { ar: 'الإجمالي', en: 'Total' },
  summaryLabel: { ar: 'ملخص الشهر لكل المعلمين', en: 'Month summary for all teachers' },
  none: { ar: 'لا شيء', en: 'None' },
  groupLessons: { ar: 'الحصص', en: 'Lessons' },
  groupTrials: { ar: 'التجريبية', en: 'Trials' },
  groupExcuses: { ar: 'الأعذار والتعويض والغياب', en: 'Excuses, make-ups and absences' },
  groupAttendance: { ar: 'الحضور', en: 'Attendance' },
  groupComplaints: { ar: 'الشكاوى والمنح', en: 'Complaints and grants' },
  academy: { ar: 'إجمالي الأكاديمية', en: 'Academy total' },
  teachersCount: { ar: '{n} معلم', en: '{n} teachers' },
  teacherSingle: { ar: 'معلم واحد', en: '1 teacher' },
  excusedLine: { ar: 'اعتذار {n} · تعويضية {m}', en: 'Excused {n} · made up {m}' },
  noExcusesLine: { ar: 'بلا اعتذارات', en: 'No excuses' },
  trialLine: { ar: 'تجريبية {n} (اشترك {m})', en: 'Trials {n} ({m} subscribed)' },
  barLegend: { ar: 'الشريط: مكتملة · اعتذار الطالب · غياب الطالب واعتذار المعلم · غياب المعلم وبلا تقرير', en: 'Bar: completed · student apology · student no-show and teacher apology · teacher no-show and no report' },
  openDetails: { ar: 'تفاصيل {name}', en: 'Details of {name}' },
  attention: { ar: 'يحتاج متابعة', en: 'Needs attention' },
  zero: { ar: 'صفر', en: 'zero' },
  backToAll: { ar: 'كل المعلمين', en: 'All teachers' },
  oneTeacherLabel: { ar: 'شهر {name}', en: "{name}'s month" },
  oneUpcoming: { ar: 'حصة قادمة', en: 'upcoming' },
  oneCompleted: { ar: 'حصة مكتملة', en: 'completed' },
  oneHours: { ar: 'ساعة', en: 'hours' },
  madeUpOf: { ar: '{m} من {n} اتعوّضت فعلاً', en: '{m} of {n} made up' },
  madeUpOn: { ar: 'اتعوّضت يوم {d}', en: 'made up on {d}' },
  hiddenLines: { ar: '+ {n} لا تظهر لك (محسوبة في الرقم فقط)', en: '+ {n} you cannot see (counted in the number only)' },
  erasedStudent: { ar: 'طالب محذوف', en: 'Erased student' },
  noLines: { ar: 'لا شيء هذا الشهر', en: 'Nothing this month' },
  oneTeacherLoadFailed: { ar: 'تعذّر تحميل بيانات المعلم.', en: "Could not load this teacher's month." },
  noRows: { ar: 'لا يوجد معلمون في هذا الشهر.', en: 'No teachers this month.' },
  noSource: { ar: 'لا يوجد مصدر لهذا السجل بعد.', en: 'No record source yet.' },
  deletedAccount: { ar: 'حساب محذوف', en: 'Deleted account' },
  by: { ar: 'بواسطة', en: 'By' },
  date: { ar: 'التاريخ', en: 'Date' },
  what: { ar: 'التفاصيل', en: 'Details' },
  status: { ar: 'الحالة', en: 'Status' },
  author: { ar: 'سجّله', en: 'Recorded by' },
  lessonsByOutcome: { ar: 'الحصص حسب النتيجة', en: 'Lessons by outcome' },
  totalLine: { ar: 'الإجمالي: {classes}، {hours}', en: 'Total: {classes}, {hours}' },
  lengthLine: { ar: '{minutes}: {classes}، الإجمالي {hours}', en: '{minutes}: {classes}, total {hours}' },
  openFile: { ar: 'فتح ملف {name}', en: 'Open the file of {name}' },
  loadFailed: { ar: 'تعذّر تحميل المتابعة.', en: 'Could not load the follow-up.' },
  // The Accounts area's moved Pay page.
  tabTeacherPay: { ar: 'أجور المعلمين', en: 'Teacher pay' },
  // Finance > Payroll (المرتبات): its tab strip and its settings tab.
  payrollTitle: { ar: 'المرتبات', en: 'Payroll' },
  payrollTabsLabel: { ar: 'أقسام المرتبات', en: 'Payroll sections' },
  tabPayrollSettings: { ar: 'الإعدادات', en: 'Settings' },
  payTitle: { ar: 'أجر المعلم', en: 'Teacher pay' },
  payPick: { ar: 'اختر معلمًا لعرض أجره', en: 'Choose a teacher to see their pay' },
  payTeacher: { ar: 'المعلم', en: 'Teacher' },
  payDenied: { ar: 'أجور المعلمين للمدير العام ومدير المعلمين فقط.', en: 'Teacher pay is for the super admin and the Teachers manager only.' },
} satisfies Record<string, Pair>

export const COLUMN: Record<
  'completed' | 'upcoming' | 'trials' | 'trialsSubscribed' | 'studentApology' | 'studentApologyMadeUp' | 'teacherApology' | 'studentNoShow' | 'teacherNoShow' | 'noReport' | 'lateness' | 'leaves' | 'complaints' | 'praise',
  Pair
> = {
  completed: { ar: 'المكتملة (العدد · الساعات)', en: 'Completed (count · hours)' },
  upcoming: { ar: 'القادمة', en: 'Upcoming' },
  trials: { ar: 'التجريبية', en: 'Trials' },
  trialsSubscribed: { ar: 'الحصص التجريبية اللي الطالب اشترك فيها', en: 'Trial lessons the student subscribed after' },
  studentApology: { ar: 'اعتذار الطالب', en: 'Student apology' },
  studentApologyMadeUp: { ar: 'الحصص التعويضية', en: 'Make-up lessons' },
  teacherApology: { ar: 'اعتذار المعلم', en: 'Teacher apology' },
  studentNoShow: { ar: 'غياب الطالب', en: 'Student no-show' },
  teacherNoShow: { ar: 'غياب المعلم', en: 'Teacher no-show' },
  noReport: { ar: 'حصص ماضية بلا تقرير (ليست مكتملة)', en: 'Past lessons with no report (not completed)' },
  lateness: { ar: 'التأخير', en: 'Lateness' },
  leaves: { ar: 'الإجازات', en: 'Leaves' },
  complaints: { ar: 'الشكاوى', en: 'Complaints' },
  praise: { ar: 'الثناء', en: 'Praise' },
}

export const OUTCOME_LABEL: Record<Outcome, Pair> = {
  completed: { ar: 'مكتملة', en: 'Completed' },
  upcoming: { ar: 'قادمة', en: 'Upcoming' },
  trials: { ar: 'تجريبية', en: 'Trials' },
  studentApology: { ar: 'اعتذار الطالب', en: 'Student apology' },
  teacherApology: { ar: 'اعتذار المعلم', en: 'Teacher apology' },
  studentNoShow: { ar: 'غياب الطالب', en: 'Student no-show' },
  teacherNoShow: { ar: 'غياب المعلم', en: 'Teacher no-show' },
  noReport: { ar: 'ماضية بلا تقرير (ليست مكتملة)', en: 'Past, no report (not completed)' },
}

export const SECTION_LABEL: Record<ItemSection, Pair> = {
  lateness: { ar: 'التأخير', en: 'Lateness' },
  apologies: { ar: 'الاعتذارات', en: 'Apologies' },
  leaves: { ar: 'الإجازات', en: 'Leaves' },
  complaints: { ar: 'الشكاوى', en: 'Complaints' },
  praise: { ar: 'الثناء', en: 'Praise' },
  certificates: { ar: 'الشهادات', en: 'Certificates' },
}

export const CLASSES: CountedNoun = {
  en: { one: 'class', other: 'classes' },
  ar: { one: 'حصة واحدة', two: 'حصتان', few: 'حصص', many: 'حصة' },
}

export const HOURS_LONG: CountedNoun = {
  en: { one: 'hour', other: 'hours' },
  ar: { one: 'ساعة واحدة', two: 'ساعتان', few: 'ساعات', many: 'ساعة' },
}

/** What a listed record is, by the server's stable code. An unknown code is shown as it is. */
export const ITEM_LABEL: Record<string, Pair> = {
  late: { ar: 'تأخير', en: 'Late' },
  leave: { ar: 'إجازة', en: 'Leave' },
  leave_unpaid: { ar: 'إجازة بدون أجر', en: 'Unpaid leave' },
  complaint: { ar: 'شكوى', en: 'Complaint' },
  praise_parent: { ar: 'ثناء من ولي أمر', en: 'Parent praise' },
  testimonial: { ar: 'شهادة تقدير', en: 'Testimonial' },
  certificate: { ar: 'شهادة شكر', en: 'Certificate' },
  student_apology: { ar: 'اعتذار الطالب', en: 'Student apology' },
  teacher_apology: { ar: 'اعتذار المعلم', en: 'Teacher apology' },
}
export const ITEM_STATUS: Record<string, Pair> = {
  open: { ar: 'مفتوح', en: 'Open' },
  received: { ar: 'مستلم', en: 'Received' },
  warning: { ar: 'إنذار', en: 'Warning' },
  deduction_1: { ar: 'خصم ١', en: 'Deduction 1' },
  deduction_2: { ar: 'خصم ٢', en: 'Deduction 2' },
  temporary_suspension: { ar: 'إيقاف مؤقت', en: 'Temporary suspension' },
  permanent_suspension: { ar: 'إيقاف دائم', en: 'Permanent suspension' },
  excused: { ar: 'معذور', en: 'Excused' },
}
