import type { CountedNoun } from '@/core/i18n/counts'
import { ApiError } from '@/core/api/errors'
import type { Pair } from '@/features/organization/copy'

export { useCopy, type Pair } from '@/features/organization/copy'

/**
 * Teacher File copy, Arabic and English side by side. Wording rule: a label
 * never promises more than the server does. Salary, schedule and workload are
 * named as "not here yet", never shown as zero.
 */
/** What a refused deletion names: each thing a teacher still has open (the server's `detail.blocked`). */
export const ERASE_BLOCKED: Record<string, Pair> = {
  future_lessons: { en: 'lessons ahead', ar: 'حصص قادمة' },
  assigned_learners: { en: 'students assigned', ar: 'طلاب مسندون إليه' },
  open_payroll: { en: 'payroll open', ar: 'رواتب مفتوحة' },
}

export const T = {
  title: { en: 'Teachers', ar: 'المعلمون' },
  subtitle: {
    en: 'For administration only: parents and teachers never see a teacher’s file.',
    ar: 'للإدارة فقط: لا يرى أولياء الأمور ولا المعلمون ملف المعلم.',
  },
  search: { en: 'Search a teacher', ar: 'ابحث عن معلم' },
  count: { en: '{n} teachers', ar: '{n} معلمًا' },
  filesTitle: { en: 'Teacher files', ar: 'ملفات المعلمين' },
  // The roster
  rosterTeachers: { en: 'Teachers', ar: 'المعلمون' },
  rosterAll: { en: 'All', ar: 'الكل' },
  oneOpenComplaint: { en: 'An open complaint', ar: 'شكوى مفتوحة' },
  nOpenComplaints: { en: '{n} open complaints', ar: 'شكاوى مفتوحة: {n}' },
  rowSupervisedBy: { en: 'Supervisor:', ar: 'المشرف:' },
  openFile: { en: 'Open file', ar: 'فتح الملف' },
  rowStats: { en: 'This month’s statistics', ar: 'إحصائيات هذا الشهر' },
  rowSchedule: { en: 'Schedule', ar: 'الجدول' },
  moreFor: { en: 'More actions: {name}', ar: 'إجراءات أخرى: {name}' },
  // The file, as a record with tabs
  fileSections: { en: 'Parts of the file', ar: 'أقسام الملف' },
  tabOverview: { en: 'Overview', ar: 'نظرة عامة' },
  tabStudents: { en: 'Students', ar: 'الطلاب' },
  tabPay: { en: 'Pay', ar: 'الأجر' },
  tabLeave: { en: 'Leave', ar: 'الإجازات' },
  tabEvaluations: { en: 'Evaluations', ar: 'التقييمات' },
  tabRecords: { en: 'Records', ar: 'السجلات' },
  finishSetup: { en: 'Finish set-up', ar: 'إكمال التجهيز' },
  stepsLeftLabel: { en: 'Set-up steps left', ar: 'خطوات التجهيز المتبقية' },
  escalate: { en: 'Escalate', ar: 'تصعيد' },
  noTeachers: { en: 'No teacher matches.', ar: 'لا معلم يطابق.' },
  noTeachersHint: { en: 'Clear the search or the filters to see every teacher.', ar: 'امسح البحث أو عوامل التصفية لعرض كل المعلمين.' },
  name: { en: 'Teacher', ar: 'المعلم' },
  students: { en: 'Students', ar: 'الطلاب' },
  openComplaints: { en: 'Open complaints', ar: 'شكاوى مفتوحة' },
  status: { en: 'Status', ar: 'الحالة' },
  active: { en: 'Active', ar: 'نشط' },
  inactive: { en: 'Left', ar: 'غادر' },
  open: { en: 'Open file', ar: 'فتح الملف' },
  back: { en: 'All teachers', ar: 'كل المعلمين' },

  // Sections
  personal: { en: 'Personal information', ar: 'البيانات الشخصية' },
  fullName: { en: 'Full name', ar: 'الاسم الكامل' },
  phone: { en: 'Phone number', ar: 'رقم الهاتف' },
  email: { en: 'Email address', ar: 'البريد الإلكتروني' },
  joinedOn: { en: 'Joining date', ar: 'تاريخ الانضمام' },
  teachingMarket: { en: 'Teaching market', ar: 'سوق التدريس' },
  notRecorded: { en: 'Not recorded', ar: 'غير مسجّل' },
  lastEdit: { en: 'Last changed by {name}, {date}', ar: 'آخر تعديل: {name}، {date}' },
  lastEditBy: { en: 'Last changed by ', ar: 'آخر تعديل: ' },
  edit: { en: 'Edit', ar: 'تعديل' },
  editPersonal: { en: 'Edit personal information', ar: 'تعديل البيانات الشخصية' },
  personalHint: {
    en: 'Leave a field empty to clear it. The audit trail records which fields changed, never their values.',
    ar: 'اترك الحقل فارغًا لمسحه. يسجّل سجل التدقيق الحقول التي تغيّرت دون قيمها.',
  },

  assigned: { en: 'Assigned students', ar: 'الطلاب المسندون' },
  assignedHint: {
    en: 'From the academy’s assignment of each child to a teacher.',
    ar: 'من إسناد الأكاديمية كل طالب إلى معلمه.',
  },
  noStudents: { en: 'No students are assigned to this teacher.', ar: 'لا يوجد طلاب مسندون لهذا المعلم.' },
  child: { en: 'Student', ar: 'الطالب' },
  level: { en: 'Level', ar: 'المستوى' },
  family: { en: 'Family', ar: 'الأسرة' },
  supervisor: { en: 'Supervisor', ar: 'المشرف' },
  none: { en: '—', ar: '—' },

  complaints: { en: 'Complaints', ar: 'الشكاوى' },
  noComplaints: { en: 'No complaints recorded.', ar: 'لا توجد شكاوى مسجّلة.' },
  addComplaint: { en: 'Record a complaint', ar: 'تسجيل شكوى' },
  resolve: { en: 'Resolve', ar: 'معالجة' },
  resolveTitle: { en: 'Resolve the complaint', ar: 'معالجة الشكوى' },
  resolved: { en: 'Resolved', ar: 'تمت المعالجة' },
  unresolved: { en: 'Open', ar: 'مفتوحة' },
  fromConversation: { en: 'Linked to a conversation', ar: 'مرتبطة بمحادثة' },
  // PD-26
  fromParent: { en: 'From a parent', ar: 'من ولي أمر' },
  fromManagement: { en: 'From management', ar: 'من الإدارة' },
  source: { en: 'Source', ar: 'المصدر' },
  sourceParent: { en: 'A parent', ar: 'ولي أمر' },
  sourceManagement: { en: 'Management', ar: 'الإدارة' },
  // PD-26 amendment: Operations names the family chat a parent's complaint came from.
  familyChat: { en: 'Family chat it came from', ar: 'محادثة الأسرة التي وردت منها' },
  chooseFamilyChat: { en: 'Choose the family', ar: 'اختر الأسرة' },
  handler: { en: 'Supervisor handling it', ar: 'المشرف المسؤول' },
  handlerMe: { en: 'Me', ar: 'أنا' },
  handledBy: { en: 'Handled by {name}', ar: 'يتابعها {name}' },
  statusOpen: { en: 'Open', ar: 'مفتوحة' },
  statusUpheld: { en: 'Upheld — awaiting a decision', ar: 'ثبتت — بانتظار القرار' },
  statusActioned: { en: 'Action taken', ar: 'اتُّخذ إجراء' },
  statusResolved: { en: 'Resolved', ar: 'تمت المعالجة' },
  actionTaken: { en: 'Action taken: {d}', ar: 'الإجراء: {d}' },
  uphold: { en: 'Uphold and act', ar: 'إثبات واتخاذ إجراء' },
  upholdTitle: { en: 'Uphold the complaint', ar: 'إثبات الشكوى' },
  upholdHint: {
    en: 'The complaint joins this month’s discipline ladder for the teacher, like an absence or lateness. Decide the action on it from Supervision › Absences or Complaints; it is recorded here.',
    ar: 'تُضاف الشكوى إلى سُلّم الانضباط لهذا الشهر للمعلم، مثل الغياب أو التأخير. يُتخذ القرار عليها من الإشراف › الغياب أو الشكاوى، ويُسجَّل هنا.',
  },
  decideAction: { en: 'Decide the action', ar: 'اتخاذ القرار' },
  followUp: { en: 'Add a follow-up', ar: 'إضافة متابعة' },
  followUpTitle: { en: 'Follow-up note', ar: 'ملاحظة متابعة' },
  followUps: { en: 'Follow-ups', ar: 'المتابعات' },
  chooseTeacher: { en: 'Choose a teacher', ar: 'اختر معلمًا' },
  onLeaveUntil: { en: 'On leave until {date}', ar: 'في إجازة حتى {date}' },
  suspendedUntil: { en: 'Suspended until {date}', ar: 'موقوف حتى {date}' },
  offUntil: { en: 'Day off until {date}', ar: 'يوم إجازة حتى {date}' },

  monthly: { en: 'Monthly performance', ar: 'الأداء الشهري' },
  noMonthly: { en: 'No monthly comments yet.', ar: 'لا توجد تعليقات شهرية بعد.' },
  addMonthly: { en: 'Write a monthly comment', ar: 'كتابة تعليق شهري' },
  month: { en: 'Month', ar: 'الشهر' },
  earlierVersions: { en: '{n} earlier version(s)', ar: 'نسخ سابقة: {n}' },
  monthlyHint: {
    en: 'Writing again for the same month replaces the comment shown; earlier versions are kept.',
    ar: 'الكتابة مرة أخرى للشهر نفسه تستبدل التعليق المعروض، وتُحفظ النسخ السابقة.',
  },

  daysOff: { en: 'Days off', ar: 'أيام الإجازة' },
  daysOffHint: {
    en: 'Extra days off recorded by supervision. The regular weekly day off arrives with the schedule.',
    ar: 'أيام الإجازة الإضافية التي يسجّلها الإشراف. الإجازة الأسبوعية الثابتة تأتي مع الجدول.',
  },
  noDaysOff: { en: 'No extra days off recorded.', ar: 'لا توجد أيام إجازة إضافية مسجّلة.' },
  addDayOff: { en: 'Record a day off', ar: 'تسجيل يوم إجازة' },
  cancel: { en: 'Cancel day off', ar: 'إلغاء الإجازة' },
  cancelTitle: { en: 'Cancel the day off on {date}', ar: 'إلغاء إجازة يوم {date}' },
  cancelled: { en: 'Cancelled', ar: 'ملغاة' },
  day: { en: 'Day', ar: 'اليوم' },

  // Schedule and KPIs (PD-11, read from the Schedules and Statistics routes)
  schedule: { en: 'Schedule', ar: 'الجدول' },
  editSchedule: { en: 'Edit in Schedules', ar: 'التعديل في الجداول' },
  workingHours: { en: 'Working hours', ar: 'ساعات العمل' },
  noWorkingHours: { en: 'No working hours set yet.', ar: 'لم تُحدَّد ساعات العمل بعد.' },
  timesIn: { en: 'Times in {zone}', ar: 'الأوقات بتوقيت {zone}' },
  nextLessons: { en: 'Lessons in the next {n} days', ar: 'الحصص في الأيام الـ{n} القادمة' },
  noLessons: { en: 'No lessons in the next {n} days.', ar: 'لا توجد حصص في الأيام الـ{n} القادمة.' },
  lessonWhen: { en: 'When', ar: 'الموعد' },
  lessonLength: { en: 'Length', ar: 'المدة' },
  lessonKind: { en: 'Type', ar: 'النوع' },
  regular: { en: 'Regular', ar: 'أساسية' },
  makeup: { en: 'Make-up', ar: 'تعويضية' },
  minutesShort: { en: '{m} min', ar: '{m} دقيقة' },
  kpis: { en: 'Key indicators', ar: 'المؤشرات الرئيسية' },
  kpiHeld: { en: 'Lessons held', ar: 'الحصص المنعقدة' },
  kpiAttendance: { en: 'Student attendance', ar: 'حضور الطلاب' },
  kpiReliability: { en: 'Teacher reliability', ar: 'التزام المعلم' },
  kpiReportsOnTime: { en: 'Reports on time', ar: 'التقارير في موعدها' },
  kpiReplies: { en: 'Family replies', ar: 'الرد على رسائل الأسر' },
  kpiRepliesHint: { en: 'of {n} messages', ar: 'من {n} رسالة' },
  kpiWorkload: { en: 'Scheduled hours', ar: 'الساعات المجدولة' },
  kpiWorkloadHint: { en: 'of {h} available', ar: 'من {h} متاحة' },
  kpiTrials: { en: 'Trial conversion', ar: 'تحويل الحصص التجريبية' },
  fullStats: { en: 'Full statistics for this month', ar: 'الإحصائيات الكاملة لهذا الشهر' },
  comments: { en: 'Supervisor comments', ar: 'تعليقات المشرف' },

  // The record's head: who, in one sentence; six highlights; one callout.
  idActiveSince: { en: 'Active since {date}', ar: 'نشط منذ {date}' },
  idActive: { en: 'Active', ar: 'نشط' },
  idInSetup: { en: 'Being set up', ar: 'قيد التجهيز' },
  hlMissing: { en: 'Missing reports', ar: 'تقارير مفقودة' },
  hlLateWritten: { en: '{n} written late', ar: '{n} كُتبت متأخرة' },
  calloutMissingWho: { en: 'Lessons of {names}.', ar: 'حصص {names}.' },
  idLeft: { en: 'Left the academy', ar: 'غادر الأكاديمية' },
  idLeftOn: { en: 'Left the academy on {date}', ar: 'غادر الأكاديمية في {date}' },
  idSupervisedBy: { en: 'supervised by {name}', ar: 'يشرف عليه {name}' },
  idNoSupervisor: { en: 'no supervisor yet', ar: 'بلا مشرف بعد' },
  idNotSignedIn: { en: 'has not signed in yet', ar: 'لم يسجّل الدخول بعد' },
  idNoSignIn: { en: 'has no sign-in', ar: 'بلا حساب دخول' },
  idSignInSuspended: { en: 'sign-in suspended', ar: 'الدخول موقوف' },
  highlights: { en: 'At a glance, this month', ar: 'لمحة عن هذا الشهر' },
  hlStudents: { en: 'Students', ar: 'الطلاب' },
  hlLessons: { en: 'Lessons this month', ar: 'حصص هذا الشهر' },
  hlLessonsOf: { en: 'of {n} scheduled', ar: 'من {n} مجدولة' },
  hlLate: { en: 'Late reports', ar: 'تقارير متأخرة' },
  hlLateMissing: { en: '{n} with no report', ar: 'منها {n} بلا تقرير' },
  hlLateNone: { en: 'all on time', ar: 'كلها في موعدها' },
  hlAttendance: { en: 'Student attendance', ar: 'حضور الطلاب' },
  hlReliability: { en: 'Reliability', ar: 'الالتزام' },
  hlReliabilityNote: { en: 'lessons not lost by the teacher', ar: 'حصص لم يُضِعها المعلم' },
  hlSetup: { en: 'Set-up steps left', ar: 'خطوات التجهيز المتبقية' },
  hlSetupOf: { en: 'of {n}', ar: 'من {n}' },
  noRate: { en: 'No lessons yet', ar: 'لا حصص بعد' },
  calloutSetupTitle: { en: 'Set-up is not finished', ar: 'لم يكتمل تجهيز الملف' },
  calloutSetupBody: { en: 'Still to do: {steps}.', ar: 'المتبقي: {steps}.' },
  calloutSetupMore: { en: '{steps} and {n} more', ar: '{steps} و{n} أخرى' },
  calloutMissingTitle: { en: '{n} lessons this month have no report', ar: '{n} حصص هذا الشهر بلا تقرير' },
  calloutMissingOne: { en: 'One lesson this month has no report', ar: 'حصة واحدة هذا الشهر بلا تقرير' },
  calloutMissingBody: {
    en: 'A report is missing once its lesson ended more than the grace period ago. Ask the teacher, or record what happened.',
    ar: 'يُعدّ التقرير مفقودًا إذا انتهت الحصة وتجاوزت مهلة الكتابة. اطلبه من المعلم أو سجّل ما حدث.',
  },
  calloutMissingAction: { en: 'See the lessons', ar: 'عرض الحصص' },
  calloutComplaintsTitle: { en: '{n} open complaints', ar: 'شكاوى مفتوحة: {n}' },
  calloutComplaintsOne: { en: 'One open complaint', ar: 'شكوى واحدة مفتوحة' },
  calloutComplaintsBody: { en: 'Resolve it, or uphold it to act on the teacher.', ar: 'عالجها، أو أثبتها لاتخاذ إجراء.' },
  calloutComplaintsAction: { en: 'Open the complaints', ar: 'فتح الشكاوى' },
  todoSignedIn: { en: 'first sign-in', ar: 'أول تسجيل دخول' },
  todoSupervisor: { en: 'a supervisor', ar: 'تعيين مشرف' },
  todoContact: { en: 'contact details', ar: 'بيانات التواصل' },
  todoPayTerms: { en: 'pay terms', ar: 'شروط الأجر' },
  todoPayoutAccount: { en: 'payout account', ar: 'حساب الصرف' },
  todoLeaveAllowance: { en: 'leave allowance', ar: 'رصيد الإجازات' },
  todoShift: { en: 'shift category', ar: 'فئة الدوام' },
  todoAvailability: { en: 'availability', ar: 'أوقات الإتاحة' },
  todoProfile: { en: 'profile', ar: 'الملف التعريفي' },
  calloutLeftBody: { en: 'The file is kept for the record. Reactivating gives the teacher their sign-in back.', ar: 'يبقى الملف للسجل. إعادة التفعيل تعيد للمعلم حساب الدخول.' },


  // Forms
  details: { en: 'Details', ar: 'التفاصيل' },
  resolution: { en: 'How it was resolved', ar: 'كيف عولجت' },
  reason: { en: 'Reason for the change', ar: 'سبب التغيير' },
  required: { en: 'Required.', ar: 'مطلوب.' },
  invalidEmail: { en: 'Enter an e-mail address, like name@example.com.', ar: 'أدخل بريدًا إلكترونيًا صحيحًا، مثل name@example.com.' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  by: { en: '{name}, {date}', ar: '{name}، {date}' },

  // Supervision timeline (PD-11's query over existing records)
  timeline: { en: 'Supervision timeline', ar: 'سجل الإشراف' },
  timelineHint: {
    en: 'Everything about this teacher in one line, newest first: notes, bonuses, complaints, monthly comments, rulings, lessons not given, transfers and days off. Nothing here is typed twice.',
    ar: 'كل ما يخص هذا المعلم في تسلسل واحد، الأحدث أولًا: الملاحظات والمكافآت والشكاوى والتعليقات الشهرية والقرارات والحصص التي لم تُعطَ والنقل وأيام الإجازة. لا يُكتب شيء هنا مرتين.',
  },
  noTimeline: { en: 'Nothing on the timeline yet.', ar: 'لا شيء في السجل بعد.' },
  addNote: { en: 'Add a note', ar: 'إضافة ملاحظة' },
  note: { en: 'Note', ar: 'ملاحظة' },
  recordBonus: { en: 'Record a bonus', ar: 'تسجيل مكافأة' },
  bonusReason: { en: 'Why the bonus', ar: 'سبب المكافأة' },
  bonusHint: {
    en: 'The teacher sees the reason in their supervision chat. The super admin sets the amount in the Bonus history, never here.',
    ar: 'يرى المعلم السبب في محادثة الإشراف. يحدّد المدير العام المبلغ في سجل المكافآت، وليس هنا.',
  },
  filterAll: { en: 'All', ar: 'الكل' },
  filterRecognition: { en: 'Notes & bonuses', ar: 'ملاحظات ومكافآت' },
  filterConcerns: { en: 'Complaints', ar: 'الشكاوى' },
  filterLessons: { en: 'Lessons', ar: 'الحصص' },
  filterMoves: { en: 'Transfers & days off', ar: 'النقل والإجازات' },
  tBonus: { en: 'Bonus', ar: 'مكافأة' },
  tComplaint: { en: 'Complaint', ar: 'شكوى' },
  tResolution: { en: 'Complaint resolved', ar: 'معالجة شكوى' },
  tFollowUp: { en: 'Complaint follow-up', ar: 'متابعة شكوى' },
  tMonthly: { en: 'Monthly comment', ar: 'تعليق شهري' },
  tNote: { en: 'Note', ar: 'ملاحظة' },
  tLateApology: { en: 'Late apology ruled', ar: 'قرار في اعتذار متأخر' },
  tMakeup: { en: 'Make-up follow-up', ar: 'متابعة حصة تعويضية' },
  tTeacherApology: { en: 'Teacher apologised', ar: 'اعتذر المعلم' },
  tTeacherNoShow: { en: 'Teacher absent', ar: 'غياب المعلم' },
  tTransferIn: { en: 'Student transferred in', ar: 'نُقل إليه طالب' },
  tTransferOut: { en: 'Student transferred out', ar: 'نُقل منه طالب' },
  tDayOff: { en: 'Day off', ar: 'يوم إجازة' },
  tOther: { en: 'Record', ar: 'سجل' },
  lessonOf: { en: '{name}, {date}', ar: '{name}، {date}' },

  // PD-43: adding a teacher
  addTeacher: { en: 'Add teacher', ar: 'إضافة معلم' },
  signInEmail: { en: 'Sign-in e-mail', ar: 'بريد الدخول' },
  signInHint: {
    en: 'The teacher signs in with this address, and the first sign-in code is e-mailed to it.',
    ar: 'يدخل المعلم بهذا العنوان، ويُرسل إليه رمز الدخول الأول.',
  },
  phoneOptional: { en: 'Phone (optional)', ar: 'الهاتف (اختياري)' },
  joinedOnOptional: { en: 'Joining date (optional)', ar: 'تاريخ الانضمام (اختياري)' },
  me: { en: 'Me', ar: 'أنا' },
  noSupervisorYet: { en: 'No supervisor yet', ar: 'بدون مشرف حاليًا' },
  unsupervisedNote: {
    en: 'Until a supervisor is set, the Teachers Manager is responsible for this teacher.',
    ar: 'إلى أن يُعيَّن مشرف، يتولى مدير قسم المعلمين مسؤولية هذا المعلم.',
  },
  selfNoneNote: {
    en: 'The Teachers Manager will cover this teacher until a supervisor is set. With strict scope on, you will no longer see this teacher once added.',
    ar: 'سيتولى مدير قسم المعلمين هذا المعلم إلى أن يُعيَّن مشرف. وعند تفعيل النطاق الصارم لن ترى هذا المعلم بعد إضافته.',
  },
  add: { en: 'Add', ar: 'إضافة' },
  adding: { en: 'Adding…', ar: 'جارٍ الإضافة…' },
  firstLoginTitle: { en: 'First sign-in code', ar: 'رمز الدخول الأول' },
  firstLoginHint: {
    en: 'Give this code to the teacher. It works once, for 72 hours, and is not shown again.',
    ar: 'سلّم هذا الرمز للمعلم. يعمل مرة واحدة لمدة 72 ساعة، ولن يُعرض مرة أخرى.',
  },
  signInLabel: { en: 'Sign-in', ar: 'اسم الدخول' },
  codeLabel: { en: 'Code', ar: 'الرمز' },
  validUntil: { en: 'Valid until {when}', ar: 'صالح حتى {when}' },
  emailedTo: { en: 'It was also e-mailed to the sign-in address.', ar: 'وأُرسل أيضًا إلى بريد الدخول.' },
  notEmailed: { en: 'It was not e-mailed: hand it to the teacher yourself.', ar: 'لم يُرسل بالبريد: سلّمه للمعلم بنفسك.' },
  done: { en: 'Done', ar: 'تم' },
  alreadyTeacher: { en: 'This person is already a teacher here.', ar: 'هذا الشخص معلم هنا بالفعل.' },
  notSignedInYet: { en: 'Not signed in yet', ar: 'لم يسجّل الدخول بعد' },
  signInSuspended: { en: 'Sign-in suspended', ar: 'الدخول موقوف' },
  noSignIn: { en: 'No sign-in', ar: 'بلا حساب دخول' },
  sendNewCode: { en: 'Send a new first sign-in code', ar: 'إرسال رمز دخول أول جديد' },
  giveSignIn: { en: 'Give sign-in', ar: 'منح حساب دخول' },
  giveSignInHint: {
    en: 'This teacher has no sign-in yet. Their students and history stay as they are.',
    ar: 'ليس لهذا المعلم حساب دخول بعد. يبقى طلابه وسجله كما هم.',
  },
  sending: { en: 'Sending…', ar: 'جارٍ الإرسال…' },
  codeEmailed: { en: 'A new code was e-mailed to the teacher.', ar: 'أُرسل رمز جديد إلى بريد المعلم.' },
  codeAlreadyIssued: {
    en: 'This teacher was already added, and their first sign-in code was given then (valid until {when}). If it is lost, send a new code from the Teacher File.',
    ar: 'أُضيف هذا المعلم من قبل، وأُعطي رمز تسجيل الدخول الأول حينها (صالح حتى {when}). إن ضاع، أرسل رمزًا جديدًا من ملف المعلم.',
  },
  codeNotEmailedAskManager: {
    en: 'The code could not be e-mailed. Ask the Teachers Manager to send it.',
    ar: 'تعذّر إرسال الرمز بالبريد. اطلب من مدير قسم المعلمين إرساله.',
  },

  // PD-56 O-3: the teacher asked to delete their account (deleted by the deadline whatever happens)
  deletionRequested: { en: 'Deletion requested', ar: 'طُلب حذف الحساب' },
  deletionRequestedBody: {
    en: 'This teacher asked on {requested} to delete their account. Close their lessons and payroll: the account is deleted automatically on {deadline}.',
    ar: 'طلب هذا المعلم في {requested} حذف حسابه. أغلق حصصه ورواتبه، فالحساب يُحذف تلقائيًا في {deadline}.',
  },
  deletionStillOpen: { en: 'Still open: {items}.', ar: 'ما زال مفتوحًا: {items}.' },
  deletionLessonsAhead: { en: '{n} lessons ahead', ar: 'حصص قادمة: {n}' },
  deletionStudentsAssigned: { en: '{n} students assigned', ar: 'طلاب مسندون: {n}' },
  deletionPayrollOpen: { en: 'payroll of this or last month', ar: 'رواتب هذا الشهر أو الشهر الماضي' },
  deletionNothingOpen: { en: 'Nothing is open any more.', ar: 'لم يعد شيء مفتوحًا.' },
  eraseTeacher: { en: 'Delete account (erase personal data)', ar: 'حذف الحساب وإخفاء البيانات' },
  eraseTeacherTitle: { en: 'Delete {name}’s account', ar: 'حذف حساب {name}' },
  eraseTeacherHint: {
    en: 'Their name, e-mail, phone, password, photo and profile are erased and they show as “Deleted user”. Payments, lessons already held and records stay. This cannot be undone.',
    ar: 'يُمسح الاسم والبريد والهاتف وكلمة المرور والصورة والملف الشخصي، ويظهر باسم «مستخدم محذوف». تبقى المدفوعات والحصص السابقة والسجلات. لا يمكن التراجع.',
  },
  eraseTeacherBlocked: {
    en: 'It cannot be deleted while work is open: {items}. Hand it over first.',
    ar: 'لا يمكن الحذف والعمل مفتوح: {items}. سلّمه أولًا.',
  },
  closeAndDelete: { en: 'Close and delete account', ar: 'إغلاق الحساب وحذفه' },
  closeAndDeleteTitle: { en: 'Close and delete {name}’s account', ar: 'إغلاق حساب {name} وحذفه' },
  closeAndDeleteHint: {
    en: 'The account is deleted now, as the teacher asked: their name becomes “Deleted user”, their sign-in, contact details, profile and payout account go, and every session ends. Payroll rows, payments and the history are kept. This cannot be undone.',
    ar: 'يُحذف الحساب الآن كما طلب المعلم: يصير اسمه «مستخدم محذوف»، ويُحذف حساب دخوله وبيانات تواصله وملفه المهني وحساب صرف مستحقاته، وتنتهي كل جلساته. وتبقى سجلات الرواتب والمدفوعات والسجل. لا يمكن التراجع عن ذلك.',
  },
  closeAndDeleteLeft: {
    en: 'Still on this teacher: lessons ahead stay on “Deleted user” and students stay assigned until you move them. You will get a task to do so.',
    ar: 'ما زال على هذا المعلم: تبقى الحصص القادمة باسم «مستخدم محذوف» ويبقى الطلاب مسندين حتى تنقلهم، وستصلك مهمة بذلك.',
  },
  closeAndDeleteConfirm: { en: 'I understand that this deletes the account and cannot be undone', ar: 'أفهم أن هذا يحذف الحساب ولا يمكن التراجع عنه' },
  closingAndDeleting: { en: 'Deleting…', ar: 'جارٍ الحذف…' },
  deletionNoLongerPending: { en: 'This request is no longer pending. Reload the file.', ar: 'لم يعد هذا الطلب معلّقًا. أعد تحميل الملف.' },

  // PD-43 PR-1b: offboarding, reactivation and the set-up checklist
  offboard: { en: 'Offboard', ar: 'إنهاء العمل' },
  offboardTitle: { en: 'Offboard {name}', ar: 'إنهاء عمل {name}' },
  offboardHint: {
    en: 'The teacher and their sign-in are closed and every session ends. Nothing is deleted: the file and its history stay.',
    ar: 'يُغلق ملف المعلم وحساب دخوله وتنتهي كل جلساته. لا يُحذف شيء: يبقى الملف وسجله.',
  },
  offboarding: { en: 'Offboarding…', ar: 'جارٍ إنهاء العمل…' },
  loadingPreview: { en: 'Checking students and lessons…', ar: 'جارٍ التحقق من الطلاب والحصص…' },
  moveStudentsFirst: { en: 'Move these students to other teachers first.', ar: 'انقل هؤلاء الطلاب إلى معلمين آخرين أولًا.' },
  studentsStillAssigned: { en: 'Students still assigned', ar: 'طلاب ما زالوا مسندين' },
  lessonsAhead: { en: 'Lessons ahead', ar: 'الحصص القادمة' },
  nothingAhead: { en: 'No students and no lessons ahead.', ar: 'لا طلاب ولا حصص قادمة.' },
  lessonTrial: { en: 'Trial', ar: 'حصة تجريبية' },
  lessonMakeup: { en: 'Make-up', ar: 'حصة تعويضية' },
  lessonRegular: { en: 'Lesson', ar: 'حصة' },
  confirmCancelOne: { en: 'Cancel this lesson. The family is told in its chat.', ar: 'ألغِ هذه الحصة. تُبلَّغ الأسرة في محادثتها.' },
  confirmCancelMany: { en: 'Cancel these {n} lessons. Each family is told in its chat.', ar: 'ألغِ هذه الحصص ({n}). تُبلَّغ كل أسرة في محادثتها.' },
  reasonShort: { en: 'Reason', ar: 'السبب' },
  notCancelled: {
    en: 'Some lessons could not be cancelled, so the teacher was not offboarded.',
    ar: 'تعذّر إلغاء بعض الحصص، فلم يُنهَ عمل المعلم.',
  },
  hasOpenLessons: { en: 'This teacher has lessons ahead. Confirm their cancellation.', ar: 'لهذا المعلم حصص قادمة. أكّد إلغاءها.' },
  hasStudents: { en: 'Move this teacher’s students to other teachers first.', ar: 'انقل طلاب هذا المعلم إلى معلمين آخرين أولًا.' },
  alreadyLeft: { en: 'This teacher has already left.', ar: 'غادر هذا المعلم بالفعل.' },
  reactivate: { en: 'Reactivate', ar: 'إعادة التفعيل' },
  reactivateTitle: { en: 'Reactivate {name}', ar: 'إعادة تفعيل {name}' },
  reactivateHint: {
    en: 'The same teacher comes back, with no supervisor. A new first sign-in code is e-mailed and shown to you once; the old password does not come back.',
    ar: 'يعود المعلم نفسه بلا مشرف. يُرسل رمز دخول أول جديد بالبريد ويظهر لك مرة واحدة، ولا تعود كلمة المرور القديمة.',
  },
  reactivating: { en: 'Reactivating…', ar: 'جارٍ إعادة التفعيل…' },
  alreadyActive: { en: 'This teacher is already active.', ar: 'هذا المعلم نشط بالفعل.' },
  reactivatedNoSignIn: {
    en: 'Reactivated. This teacher has no sign-in yet: use Give sign-in.',
    ar: 'أُعيد التفعيل. ليس لهذا المعلم حساب دخول بعد: استخدم «منح حساب دخول».',
  },
  setupTitle: { en: 'Set-up checklist', ar: 'قائمة التجهيز' },
  stepsLeft: { en: '{steps} left', ar: 'متبقٍ {steps}' },
  oneStepLeft: { en: 'One step left', ar: 'متبقٍ خطوة واحدة' },
  stepNotDone: { en: 'Not done', ar: 'لم يكتمل' },
  stepSignedIn: { en: 'Signed in', ar: 'سجّل الدخول' },
  stepSupervisor: { en: 'Supervisor', ar: 'المشرف' },
  stepContact: { en: 'Contact details', ar: 'بيانات التواصل' },
  stepPayTerms: { en: 'Pay terms', ar: 'شروط الأجر' },
  stepPayoutAccount: { en: 'Payout account', ar: 'حساب الصرف' },
  stepLeaveAllowance: { en: 'Leave allowance for this year', ar: 'رصيد الإجازات لهذا العام' },
  stepShift: { en: 'Shift category', ar: 'فئة الدوام' },
  stepAvailability: { en: 'Availability', ar: 'أوقات الإتاحة' },
  stepProfile: { en: 'Profile', ar: 'الملف التعريفي' },
  stepSupervisorPick: { en: 'Assign a supervisor', ar: 'تعيين مشرف' },
  stepSupervisorAsk: { en: 'The Teachers manager assigns the supervisor', ar: 'مدير المعلمين هو من يعيّن المشرف' },
  stepGoEdit: { en: 'Edit details', ar: 'تعديل البيانات' },
  stepGoPay: { en: 'Open pay details', ar: 'فتح بيانات الأجر' },
  stepGoLeave: { en: 'Open Leave', ar: 'فتح الإجازات' },
  stepGoHours: { en: 'Set working hours', ar: 'تحديد ساعات العمل' },
  stepGoSchedule: { en: 'Open Schedule', ar: 'فتح الجدول' },
  stepSignedInHow: { en: 'Done when the teacher signs in with the first-login code (⋯ menu)', ar: 'يكتمل حين تسجّل المعلمة الدخول برمز أول دخول (قائمة ⋯)' },
  stepProfileHow: { en: 'The teacher fills this in the Jawwid app', ar: 'تملؤه المعلمة في تطبيق جواد' },
  payMismatch: {
    en: 'The pay type does not match the shift category (hourly pay goes with an hourly category).',
    ar: 'نوع الأجر لا يطابق فئة الدوام (الأجر بالساعة يطابق فئة الساعة).',
  },
  setupIncomplete: { en: 'Setup incomplete', ar: 'التجهيز غير مكتمل' },
  /** Round 3: the roster tag says how much is left, not only that something is. */
  setupLeft: { en: 'Setup incomplete: {steps} left', ar: 'التجهيز غير مكتمل: بقي {steps}' },
  setupIncompleteOnly: { en: 'Setup incomplete only', ar: 'غير المكتمل فقط' },
  // PD-43 §3.7: teachers no supervisor holds; the Teachers Manager covers them
  noSupervisorBadge: { en: 'No supervisor', ar: 'بلا مشرف' },
  unsupervisedOnly: { en: 'Unsupervised only', ar: 'بلا مشرف فقط' },
  unsupervisedCount: { en: '{n} unsupervised', ar: '{n} بلا مشرف' },
  assignSupervisor: { en: 'Assign supervisor', ar: 'تعيين مشرف' },
  // PD-43 §3.4: the same name as an active teacher -- a warning, never a refusal
  similarName: { en: 'Possibly already added:', ar: 'ربما أُضيف من قبل:' },
  addAnyway: { en: 'Add anyway', ar: 'أضف على أي حال' },

  // PD-43 §3.3: change the sign-in e-mail
  changeSignIn: { en: 'Change sign-in e-mail', ar: 'تغيير بريد الدخول' },
  newSignInEmail: { en: 'New sign-in e-mail', ar: 'بريد الدخول الجديد' },
  change: { en: 'Change', ar: 'تغيير' },
  changing: { en: 'Changing…', ar: 'جارٍ التغيير…' },
  changeSignInWaitingHint: {
    en: 'The code already sent stops working; a new one goes to the new address.',
    ar: 'يتوقف الرمز المرسل سابقًا؛ ويُرسل رمز جديد إلى البريد الجديد.',
  },
  changeSignInActiveHint: {
    en: 'Every session ends; the teacher signs in again with the new address and the same password.',
    ar: 'تنتهي كل الجلسات؛ ويسجّل المعلم الدخول من جديد بالبريد الجديد وكلمة المرور نفسها.',
  },
  signInChanged: { en: 'Changed. The teacher signs in with {email} from now on.', ar: 'تم التغيير. يسجّل المعلم الدخول بـ {email} من الآن.' },

  // PD-43: the teacher's and their login's history
  historyTitle: { en: 'Sign-in and status history', ar: 'سجل الدخول والحالة' },
  historyEmpty: { en: 'Nothing recorded yet.', ar: 'لا يوجد شيء مسجّل بعد.' },
  historyByTeacher: { en: 'By the teacher', ar: 'بواسطة المعلم' },
  historyAutomatic: { en: 'Automatic', ar: 'تلقائي' },
  historySupervisorChanged: { en: 'Supervisor changed: {from} → {to}', ar: 'تغيير المشرف: {from} ← {to}' },
  historyNone: { en: 'none', ar: 'لا أحد' },
} satisfies Record<string, Pair>

/** PD-43: each history action in words; an unknown one is shown as it is. */
export const HISTORY_ACTION: Record<string, Pair> = {
  'teacher.created': { en: 'Added', ar: 'أُضيف' },
  'teacher.sign_in_given': { en: 'Sign-in given', ar: 'مُنح حساب دخول' },
  'teacher.sign_in_changed': { en: 'Sign-in e-mail changed', ar: 'تغيّر بريد الدخول' },
  'teacher_supervisor.unassigned': { en: 'Supervisor removed', ar: 'أُزيل المشرف' },
  'teacher.offboarded': { en: 'Offboarded', ar: 'انتهى عمله' },
  'teacher.reactivated': { en: 'Reactivated', ar: 'أُعيد تفعيله' },
  'account.first_login_code_issued': { en: 'First sign-in code sent', ar: 'أُرسل رمز الدخول الأول' },
  'account.activated': { en: 'Signed in for the first time', ar: 'سجّل الدخول لأول مرة' },
  'account.password_reset_issued': { en: 'Password reset code sent', ar: 'أُرسل رمز إعادة تعيين كلمة المرور' },
  'account.password_reset_completed': { en: 'Password reset', ar: 'أُعيد تعيين كلمة المرور' },
  'account.suspended': { en: 'Sign-in suspended', ar: 'أُوقف الدخول' },
  'account.reactivated': { en: 'Sign-in reactivated', ar: 'أُعيد تفعيل الدخول' },
}

const BY_CODE: Record<string, Pair> = {
  'COMM.LESSON_DENIED': {
    en: 'Notes and bonuses are recorded by the Teachers department and the super admin.',
    ar: 'تسجّل الملاحظات والمكافآت من قسم المعلمين والمدير العام فقط.',
  },
  'COMM.SUPERVISION_NOT_FOUND': {
    en: 'This teacher is no longer active, so they have no supervision chat to receive a bonus in.',
    ar: 'هذا المعلم لم يعد نشطًا، فلا توجد له محادثة إشراف لاستلام المكافأة.',
  },
  'COMM.TEACHER_FILE_DENIED': {
    en: 'Teacher Files are for the Teachers department and the super admin.',
    ar: 'ملفات المعلمين لقسم المعلمين والمدير العام فقط.',
  },
  'COMM.TEACHER_FILE_NOT_FOUND': { en: 'This teacher was not found.', ar: 'لم يُعثر على هذا المعلم.' },
  'COMM.TEACHER_ONBOARDING_DENIED': {
    en: 'Teachers are added by the Teachers department and the super admin; a supervisor names only themselves.',
    ar: 'يضيف المعلمين قسمُ المعلمين والمدير العام، ولا يسمّي المشرف إلا نفسه.',
  },
  'COMM.TEACHER_EMAIL_UNAVAILABLE': {
    en: 'These details can’t be used for a new teacher. Use another e-mail or phone, or ask the Teachers Manager.',
    ar: 'لا يمكن استخدام هذه البيانات لمعلم جديد. استخدم بريدًا أو هاتفًا آخر، أو اسأل مدير قسم المعلمين.',
  },
  'COMM.TEACHER_ALREADY_SIGNED_IN': {
    en: 'This teacher has already signed in. Reset their password instead.',
    ar: 'سجّل هذا المعلم الدخول من قبل. أعد تعيين كلمة مروره بدلًا من ذلك.',
  },
  'COMM.TEACHER_HAS_SIGN_IN': {
    en: 'This teacher already has a sign-in. Send a new first sign-in code, or reset their password.',
    ar: 'لهذا المعلم حساب دخول بالفعل. أرسل رمز دخول أول جديدًا أو أعد تعيين كلمة المرور.',
  },
  'COMM.TEACHER_SIGN_IN_SUSPENDED': {
    en: 'This teacher’s sign-in is suspended. Reactivate it first.',
    ar: 'دخول هذا المعلم موقوف. أعد تفعيله أولًا.',
  },
  'COMM.TEACHER_ONBOARDING_BUSY': { en: 'The system was busy and nothing was saved. Try again.', ar: 'كان النظام مشغولًا ولم يُحفظ شيء. حاول مرة أخرى.' },
  'COMM.TEACHER_ALREADY_ADDED': { en: 'This person is already a teacher here.', ar: 'هذا الشخص معلم هنا بالفعل.' },
  'COMM.TEACHER_CONTACT_TAKEN': {
    en: 'This phone or e-mail is already on a teacher’s file.',
    ar: 'هذا الهاتف أو البريد مسجّل في ملف معلم آخر.',
  },
  'COMM.TEACHER_FILE_CONFLICT': {
    en: 'Already recorded: this entry has a resolution or cancellation, or that day off exists.',
    ar: 'مسجّل مسبقًا: لهذا البند معالجة أو إلغاء، أو يوم الإجازة موجود.',
  },
}

export function describeError(error: unknown, locale: 'ar' | 'en'): string {
  const pick = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  if (error instanceof ApiError) {
    const mapped = BY_CODE[error.code]
    if (mapped) return pick(mapped)
    // TEACHER-001: the server names the field in English ("email: must be an e-mail address").
    if (error.code === 'COMMON.VALIDATION' && /^email:/.test(error.messageEn)) return pick(T.invalidEmail)
    return error.localized(locale)
  }
  return pick({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })
}

/** "10 معلمين", "11 معلمًا": the noun agrees with its number (core/i18n/counts). */
export const TEACHERS: CountedNoun = {
  en: { one: 'teacher', other: 'teachers' },
  ar: { one: 'معلم واحد', two: 'معلمان', few: 'معلمين', many: 'معلمًا' },
}
