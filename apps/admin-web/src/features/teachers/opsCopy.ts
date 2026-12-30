import { ApiError } from '@/core/api/errors'
import type { Pair } from './copy'

/**
 * Copy for the supervisors' lesson operations, Arabic and English side by side.
 * Wording rule (the Organization page's): a button never promises more than the
 * server does -- "Excuse" changes one lesson's outcome; it does not refund
 * anything, and Core is told separately.
 */
export const O = {
  // Tabs
  tabNeedsAction: { en: 'Needs action', ar: 'بحاجة إلى إجراء' },
  tabSchedules: { en: 'Schedules', ar: 'الجداول' },
  tabStudents: { en: 'Students', ar: 'الطلاب' },

  // Needs action
  needsTitle: { en: 'Needs action', ar: 'بحاجة إلى إجراء' },
  needsSubtitle: {
    en: 'Waiting on a decision today. Each action is checked and recorded.',
    ar: 'بانتظار قرار اليوم. يُراجَع كل إجراء ويُسجَّل.',
  },
  allClear: { en: 'Nothing is waiting.', ar: 'لا شيء ينتظر.' },
  allClearHint: { en: 'Every lesson is closed and every request answered.', ar: 'كل الحصص مغلقة وكل الطلبات مُجاب عنها.' },
  overdue: { en: 'Reports overdue', ar: 'تقارير متأخرة' },
  overdueHint: { en: 'Ended more than a day ago with no outcome. Remind the teacher, or record what happened.', ar: 'انتهت منذ أكثر من يوم دون نتيجة. ذكّر المعلم أو سجّل ما حدث.' },
  awaiting: { en: 'Awaiting report', ar: 'بانتظار التقرير' },
  rulings: { en: 'Late apologies', ar: 'اعتذارات متأخرة' },
  rulingsHint: { en: 'The lesson counts for the teacher until you excuse it.', ar: 'تُحتسب الحصة للمعلم حتى تقبل الاعتذار.' },
  apologyRequests: { en: 'Apology requests', ar: 'طلبات الاعتذار' },
  apologyRequestsHint: { en: 'Nothing is counted and no make-up is created until you approve a request.', ar: 'لا يُحتسب شيء ولا تُنشأ حصة تعويضية إلا بعد موافقتك على الطلب.' },
  whyApologyStudent: { en: 'The family asks to excuse the lesson of {when}: “{reason}”', ar: 'تطلب الأسرة الاعتذار عن حصة {when}: «{reason}»' },
  whyApologyTeacher: { en: '{teacher} asks to be excused from the lesson of {when}: “{reason}”', ar: 'يطلب {teacher} الاعتذار عن حصة {when}: «{reason}»' },
  rejectRequest: { en: 'Reject', ar: 'رفض الطلب' },
  approveWarning: {
    en: 'Approving this makes it apology {n} of {max}: the lesson counts toward the package and will not be made up.',
    ar: 'الموافقة على هذا الطلب تجعله الاعتذار {n} من {max}: ستُحتسب الحصة من الباقة ولن تُعوَّض.',
  },
  approveOutlook: { en: 'Apology {n} of {max} this month; the lesson can be made up.', ar: 'الاعتذار {n} من {max} هذا الشهر؛ يمكن تعويض الحصة.' },
  makeups: { en: 'Make-ups not arranged', ar: 'حصص تعويضية لم تُرتّب' },
  makeupsHint: { en: 'The teacher did not give these lessons and no make-up was booked within a week.', ar: 'لم يقدّم المعلم هذه الحصص ولم تُحجز حصة تعويضية خلال أسبوع.' },
  requests: { en: 'Regular-time requests', ar: 'طلبات تغيير المواعيد' },
  returning: { en: 'Returning soon', ar: 'يعودون قريبًا' },
  // Why a row is in the inbox, as a sentence ({teacher}, {when} and {reason} are set in by the page).
  whyOverdue: { en: 'No report from {teacher} for the lesson of {when}', ar: 'لم يسجّل {teacher} ما حدث في حصة {when}' },
  whyAwaiting: { en: '{teacher}’s lesson of {when} has ended; the report is not in yet', ar: 'انتهت حصة {teacher} يوم {when} ولم يصل التقرير بعد' },
  whyRuling: { en: 'The family apologised after the start of the lesson of {when}: “{reason}”', ar: 'اعتذرت الأسرة بعد بدء حصة {when}: «{reason}»' },
  whyMakeup: { en: '{teacher} did not give the lesson of {when}, and no make-up was booked within a week', ar: 'لم يقدّم {teacher} حصة {when}، ولم تُحجز حصة تعويضية خلال أسبوع' },
  whyReturning: { en: 'The pause ends on {date}; lessons start again then.', ar: 'ينتهي الإيقاف في {date} وتعود الحصص بعده.' },
  withTeacher: { en: 'with {teacher}', ar: 'مع {teacher}' },
  inboxShow: { en: 'Show', ar: 'عرض' },
  inboxAll: { en: 'All', ar: 'الكل' },

  // Columns
  learner: { en: 'Student', ar: 'الطالب' },
  teacher: { en: 'Teacher', ar: 'المعلم' },
  when: { en: 'When', ar: 'الموعد' },
  reason: { en: 'Reason', ar: 'السبب' },
  note: { en: 'Note', ar: 'ملاحظة' },
  noteOptional: { en: 'Note (optional)', ar: 'ملاحظة (اختياري)' },
  requested: { en: 'Requested times', ar: 'المواعيد المطلوبة' },
  returnOn: { en: 'Returns on', ar: 'يعود في' },
  actions: { en: 'Actions', ar: 'الإجراءات' },

  // Lesson actions
  studentAbsent: { en: 'Student absent', ar: 'غياب الطالب' },
  teacherAbsent: { en: 'Teacher absent', ar: 'غياب المعلم' },
  cancel: { en: 'Cancel lesson', ar: 'إلغاء الحصة' },
  excuse: { en: 'Excuse', ar: 'قبول الاعتذار' },
  credit: { en: 'Count as absence', ar: 'احتسابها غيابًا' },
  resolve: { en: 'Record decision', ar: 'تسجيل القرار' },
  approve: { en: 'Approve', ar: 'اعتماد' },
  reject: { en: 'Reject', ar: 'رفض' },
  endPause: { en: 'End pause now', ar: 'إنهاء التوقف الآن' },
  extend: { en: 'Move return date', ar: 'تغيير تاريخ العودة' },
  action: { en: 'Action', ar: 'الإجراء' },
  makeupSubstitute: { en: 'A substitute teacher gives it', ar: 'يقدّمها معلم بديل' },
  makeupCredit: { en: 'Credit the family', ar: 'رصيد للأسرة' },
  makeupExtension: { en: 'Extend the package', ar: 'تمديد الباقة' },
  makeupWaived: { en: 'No make-up needed', ar: 'لا حاجة لحصة تعويضية' },

  // Schedules
  schedulesTitle: { en: 'Schedules', ar: 'الجداول' },
  schedulesSubtitle: {
    en: 'Lessons are created from regular times four weeks ahead.',
    ar: 'تُنشأ الحصص من المواعيد الثابتة قبل أربعة أسابيع.',
  },
  chooseTeacher: { en: 'Teacher', ar: 'المعلم' },
  pickTeacher: { en: 'Choose a teacher', ar: 'اختر معلمًا' },
  pickTeacherFirst: { en: 'Their working hours and students appear here.', ar: 'تظهر هنا ساعات عمله وطلابه.' },
  workingHours: { en: 'Working hours', ar: 'ساعات العمل' },
  timezone: { en: 'Time zone', ar: 'المنطقة الزمنية' },
  addWindow: { en: 'Add hours', ar: 'إضافة ساعات' },
  remove: { en: 'Remove', ar: 'حذف' },
  saveHours: { en: 'Save working hours', ar: 'حفظ ساعات العمل' },
  daysOff: { en: 'Days off', ar: 'الإجازات' },
  addDayOff: { en: 'Add day off', ar: 'إضافة إجازة' },
  noDaysOff: { en: 'No days off ahead.', ar: 'لا توجد إجازات قادمة.' },
  students: { en: 'Students', ar: 'الطلاب' },
  noStudents: { en: 'No students with this teacher.', ar: 'لا يوجد طلاب مع هذا المعلم.' },
  noTimesYet: { en: 'No regular times yet', ar: 'لا مواعيد ثابتة بعد' },
  regularTimes: { en: 'Regular times', ar: 'المواعيد الثابتة' },
  none: { en: 'None', ar: 'لا يوجد' },
  editTimes: { en: 'Edit times', ar: 'تعديل المواعيد' },
  addTime: { en: 'Add a time', ar: 'إضافة موعد' },
  effectiveFrom: { en: 'From (optional, default today)', ar: 'ابتداءً من (اختياري، اليوم افتراضيًا)' },
  saveTimes: { en: 'Save times', ar: 'حفظ المواعيد' },
  oneOff: { en: 'One-off lesson', ar: 'حصة منفردة' },
  startsAt: { en: 'Starts (Cairo time)', ar: 'تبدأ (بتوقيت القاهرة)' },
  minutes: { en: 'Minutes', ar: 'الدقائق' },
  transfer: { en: 'Transfer', ar: 'نقل' },
  toTeacher: { en: 'New teacher', ar: 'المعلم الجديد' },
  handover: { en: 'Handover note for the new teacher (optional)', ar: 'ملاحظات التسليم للمعلم الجديد (اختياري)' },
  internalNote: { en: 'Internal note (optional)', ar: 'ملاحظة داخلية (اختياري)' },
  suspend: { en: 'Pause or stop', ar: 'إيقاف' },
  kind: { en: 'Kind', ar: 'النوع' },
  temporary: { en: 'Pause until a date', ar: 'توقف مؤقت حتى تاريخ' },
  permanent: { en: 'Stop', ar: 'توقف نهائي' },
  paused: { en: 'Paused until {date}', ar: 'متوقف حتى {date}' },
  stopped: { en: 'Stopped', ar: 'متوقف نهائيًا' },
  noAvailabilityYet: { en: 'No working hours recorded yet: lessons cannot be given regular times.', ar: 'لم تُسجّل ساعات عمل بعد: لا يمكن تحديد مواعيد ثابتة.' },
  transferDone: { en: 'Transferred. {moved} lessons moved, {moved2} could not follow.', ar: 'تم النقل. انتقلت {moved} حصة، وتعذّر نقل {moved2}.' },
  clashOtherSubject: { en: "This time overlaps one of the student's other subjects. Choose another time.", ar: 'هذا الوقت يتداخل مع إحدى المواد الأخرى للطالب. اختر وقتًا آخر.' },
  transferTimesLost: { en: 'The new teacher is not free at the old times: set new regular times.', ar: 'المعلم الجديد غير متاح في المواعيد السابقة: حدّد مواعيد جديدة.' },

  // Students
  studentsTitle: { en: 'Paused and stopped students', ar: 'الطلاب المتوقفون' },
  studentsSubtitle: {
    en: 'A pause ends by itself on its return date; the family is told two days before.',
    ar: 'ينتهي الإيقاف المؤقت تلقائيًا في تاريخ العودة، وتُبلّغ الأسرة قبله بيومين.',
  },
  pausedList: { en: 'Paused', ar: 'متوقفون مؤقتًا' },
  stoppedList: { en: 'Stopped', ar: 'متوقفون نهائيًا' },
  family: { en: 'Family', ar: 'الأسرة' },
  since: { en: 'Since', ar: 'منذ' },
  package: { en: 'Package left', ar: 'المتبقي من الباقة' },
  packageUnknown: { en: 'Kept in Core', ar: 'في النظام الأساسي' },
  noneList: { en: 'Nobody here.', ar: 'لا أحد هنا.' },
  nonePaused: { en: 'No student is paused.', ar: 'لا طالب موقوف مؤقتًا.' },
  nonePausedHint: { en: 'A pause appears here with its return date.', ar: 'يظهر الإيقاف هنا مع تاريخ العودة.' },
  noneStopped: { en: 'No student has stopped.', ar: 'لا طالب متوقف نهائيًا.' },
  noneStoppedHint: { en: 'A stop appears here with its reason.', ar: 'يظهر التوقف هنا مع سببه.' },
  // Round 3: how near a return is, under its date; the family is told two days before.
  returnsToday: { en: 'Returns today', ar: 'يعود اليوم' },
  returnsTomorrow: { en: 'Tomorrow', ar: 'غدًا' },
  returnsTwo: { en: 'In 2 days', ar: 'بعد يومين' },
  returnsIn: { en: 'In {n} days', ar: 'بعد {n} أيام' },
  returnsInMany: { en: 'In {n} days', ar: 'بعد {n} يومًا' },
  noTeacherYet: { en: 'No teacher yet', ar: 'بلا معلم بعد' },
  endStop: { en: 'End the stop', ar: 'إلغاء التوقف النهائي' },

  // PD-31: weekly times
  weeklyTitle: { en: 'Weekly times — {name}', ar: 'المواعيد الأسبوعية — {name}' },
  weeklyHint: {
    en: 'Change one time, add or remove one; the others stay as they are. Only free times are offered.',
    ar: 'غيّر موعدًا أو أضف موعدًا أو احذفه؛ تبقى المواعيد الأخرى كما هي. لا تُعرض إلا الأوقات المتاحة.',
  },
  currentTimes: { en: 'Current weekly times', ar: 'المواعيد الأسبوعية الحالية' },
  noWeeklyTimes: { en: 'No weekly times yet.', ar: 'لا توجد مواعيد أسبوعية بعد.' },
  change: { en: 'Change', ar: 'تغيير' },
  undo: { en: 'Undo', ar: 'تراجع' },
  newTime: { en: 'New time', ar: 'الموعد الجديد' },
  pickReplacement: { en: 'Pick its new time', ar: 'اختر موعده الجديد' },
  pickNewTime: { en: 'Pick the new time', ar: 'اختر الموعد الجديد' },
  addedTime: { en: 'New weekly time', ar: 'موعد أسبوعي جديد' },
  removed: { en: 'Removed', ar: 'محذوف' },
  fromDate: { en: 'From', ar: 'ابتداءً من' },
  summary: { en: 'Summary', ar: 'الملخص' },
  noChange: { en: 'Nothing changed yet.', ar: 'لم يتغيّر شيء بعد.' },
  sumChanged: { en: '{from} → {to} from {date}', ar: '{from} ← {to} ابتداءً من {date}' },
  sumAdded: { en: '{to} added from {date}', ar: 'إضافة {to} ابتداءً من {date}' },
  sumRemoved: { en: '{from} removed from {date}', ar: 'حذف {from} ابتداءً من {date}' },
  sumUnchanged: { en: '{from} unchanged', ar: '{from} بلا تغيير' },
  sumSkipped: {
    en: 'No lesson at {time} on {dates}: the teacher already has another lesson then.',
    ar: 'لا حصة في {time} يوم {dates}: لدى المعلم حصة أخرى في ذلك الوقت.',
  },
  pickPending: { en: 'Pick a time for every changed or added row, or remove it.', ar: 'اختر وقتًا لكل موعد مُغيَّر أو مُضاف، أو احذفه.' },

  // PD-31: one-off lessons and moving lessons
  addLesson: { en: 'Add a lesson', ar: 'إضافة حصة' },
  addLessonTitle: { en: 'Add a lesson — {name}', ar: 'إضافة حصة — {name}' },
  addLessonHint: { en: "One extra lesson at one of the teacher's free times. Weekly times are not changed.", ar: 'حصة إضافية واحدة في أحد أوقات المعلم المتاحة. لا تتغيّر المواعيد الأسبوعية.' },
  freeTime: { en: 'Free time', ar: 'الوقت المتاح' },
  requestedWhy: { en: 'Why they are not set yet:', ar: 'سبب عدم تثبيتها بعد:' },
  requestedWaiting: {
    en: 'Times asked for at registration are saved and will be set as soon as the teacher has a free time for them: {times}.',
    ar: 'الأوقات المطلوبة عند التسجيل محفوظة وسيتم تثبيتها فور أن يتوفر لدى المعلم وقت خالٍ لها: {times}.',
  },
  noTimesNoTeacher: { en: 'This child has no teacher yet, so there are no times to offer. Assign a teacher first.', ar: 'ليس لهذا الطفل معلم بعد، فلا أوقات لعرضها. عيّن معلمًا أولًا.' },
  noTimesBookedUp: { en: 'This teacher is fully booked for the next two weeks. Next free times: {times}.', ar: 'هذا المعلم محجوز بالكامل خلال الأسبوعين القادمين. أقرب أوقات متاحة: {times}.' },
  noTimesOther: {
    en: 'This teacher has working hours but no free time in the next three months (days off, or a lesson length too long for any gap).',
    ar: 'لدى المعلم ساعات عمل لكن لا وقت متاح خلال ثلاثة أشهر (إجازات أو مدة أطول من أي فترة فارغة).',
  },
  addLessonSave: { en: 'Add the lesson', ar: 'إضافة الحصة' },
  lessons: { en: 'Lessons', ar: 'الحصص' },
  lessonsTitle: { en: 'Lessons — {name}', ar: 'الحصص — {name}' },
  lessonsHint: { en: 'The next four weeks. A lesson that has not started can be moved to a free time.', ar: 'الأسابيع الأربعة القادمة. يمكن نقل الحصة التي لم تبدأ إلى وقت متاح.' },
  noLessons: { en: 'No lessons in the next four weeks.', ar: 'لا توجد حصص في الأسابيع الأربعة القادمة.' },
  move: { en: 'Move', ar: 'نقل' },
  moveTitle: { en: 'Move the lesson — {name}', ar: 'نقل الحصة — {name}' },
  moveHint: { en: 'Only this lesson moves; weekly times stay. It is not an apology and counts against nobody.', ar: 'تنتقل هذه الحصة وحدها وتبقى المواعيد الأسبوعية. ليس اعتذارًا ولا يُحتسب على أحد.' },
  moveSave: { en: 'Move the lesson', ar: 'نقل الحصة' },
  backToLessons: { en: 'Back to the lessons', ar: 'العودة إلى الحصص' },
  movedToAt: { en: 'Moved to {when}', ar: 'نُقلت إلى {when}' },
  movedHere: { en: 'Moved here', ar: 'منقولة' },
  makeup: { en: 'Make-up', ar: 'تعويضية' },
  regular: { en: 'Regular', ar: 'أساسية' },
  trial: { en: 'Trial', ar: 'تجريبية' },
  statusUpcoming: { en: 'Upcoming', ar: 'قادمة' },
  statusClosed: { en: 'Closed', ar: 'مغلقة' },
  statusInProgress: { en: 'In progress', ar: 'جارية' },
  summaryMove: { en: '{from} → {to}', ar: '{from} ← {to}' },
  chooseTimeFirst: { en: 'Choose a free time.', ar: 'اختر وقتًا متاحًا.' },
  justTaken: { en: 'That time was just taken. The free times were refreshed: pick another.', ar: 'حُجز هذا الوقت للتو. حُدّثت الأوقات المتاحة: اختر وقتًا آخر.' },
  refusalStarted: { en: 'This lesson has started; it can no longer be moved.', ar: 'بدأت هذه الحصة؛ لا يمكن نقلها الآن.' },
  refusalNotMovable: { en: 'This lesson cannot be moved (it is closed, cancelled or already moved).', ar: 'لا يمكن نقل هذه الحصة (مغلقة أو ملغاة أو نُقلت من قبل).' },
  refusalFamilyMoved: { en: 'The family has already moved this lesson once.', ar: 'نقلت الأسرة هذه الحصة مرة من قبل.' },
  refusalFamilyLimit: { en: "The family has used this month's moves.", ar: 'استنفدت الأسرة مرات النقل لهذا الشهر.' },
  refusalTooLate: { en: 'Too close to the start to move.', ar: 'الوقت قريب جدًا من بداية الحصة للنقل.' },

  // PD-31: Needs action
  requestedByFamily: { en: 'Asked by the family ({name})', ar: 'بطلب من الأسرة ({name})' },
  requestedByTeacher: { en: 'Asked by the teacher ({name})', ar: 'بطلب من المعلم ({name})' },
  before: { en: 'Now', ar: 'الحالي' },
  after: { en: 'Requested', ar: 'المطلوب' },
  free: { en: 'free', ar: 'متاح' },
  notFree: { en: 'no longer free', ar: 'لم يعد متاحًا' },
  noLongerFree: {
    en: 'No longer free: a requested time was taken after the request. Reject it, or agree other times with the family.',
    ar: 'لم يعد متاحًا: حُجز أحد المواعيد بعد الطلب. ارفضه، أو اتفق مع الأسرة على مواعيد أخرى.',
  },
  blocked: { en: 'Weekly lessons not scheduled', ar: 'حصص أسبوعية لم تُجدول' },
  blockedHint: {
    en: 'The teacher already had another lesson at these weekly times, so these lessons were not created. Schedule each at another time, or dismiss it.',
    ar: 'كان لدى المعلم حصة أخرى في هذه المواعيد الأسبوعية، فلم تُنشأ هذه الحصص. جدول كلًّا منها في وقت آخر أو تجاهله.',
  },
  blockedBy: { en: 'Blocked by a {kind} lesson at {time}', ar: 'تعارضت مع حصة {kind} في {time}' },
  blockedTeacherChanged: {
    en: 'Could not move with the change of teacher — the new teacher is busy then',
    ar: 'لم تنتقل مع تغيير المعلم — المعلم الجديد مشغول في هذا الوقت',
  },
  scheduleElsewhere: { en: 'Schedule at another time', ar: 'جدولة في وقت آخر' },
  scheduleElsewhereTitle: { en: 'Schedule — {name}', ar: 'جدولة — {name}' },
  dismiss: { en: 'Dismiss', ar: 'تجاهل' },
  scheduleSave: { en: 'Schedule the lesson', ar: 'جدولة الحصة' },

  // PD-31: changing the teacher
  changeTeacher: { en: 'Change teacher', ar: 'تغيير المعلم' },
  assignTeacher: { en: 'Assign teacher', ar: 'تعيين معلم' },
  setTimes: { en: 'Set times', ar: 'تحديد المواعيد' },
  changeTeacherTitle: { en: 'Change teacher — {name}', ar: 'تغيير المعلم — {name}' },
  changeTeacherHint: {
    en: 'Past lessons and reports stay with the current teacher. Future lessons and weekly times move to the new one, in one step.',
    ar: 'تبقى الحصص السابقة وتقاريرها مع المعلم الحالي. تنتقل الحصص القادمة والمواعيد الأسبوعية إلى المعلم الجديد دفعة واحدة.',
  },
  currentTeacher: { en: 'Current teacher', ar: 'المعلم الحالي' },
  leaveDayNote: { en: 'The teacher is on leave this day.', ar: 'المعلم في إجازة هذا اليوم.' },
  leaveOnDates: { en: 'leave on {dates}', ar: 'إجازة في {dates}' },
  leaveOnDatesNote: { en: 'The teacher is on leave on {dates}. This does not stop the move.', ar: 'المعلم في إجازة في {dates}. هذا لا يمنع النقل.' },
  onLeaveUntil: { en: 'on leave until {date}', ar: 'في إجازة حتى {date}' },
  suspendedUntil: { en: 'suspended until {date}', ar: 'موقوف حتى {date}' },
  inactiveTeacher: { en: 'inactive', ar: 'غير نشط' },
  isCurrent: { en: 'current teacher', ar: 'المعلم الحالي' },
  whichReplaced: { en: 'Which teacher is being replaced?', ar: 'أي معلم سيُستبدل؟' },
  whichReplacedHint: { en: 'This group has children with more than one teacher. Only the children of the teacher you pick move.', ar: 'في هذه المجموعة أطفال لدى أكثر من معلم. ينتقل أطفال المعلم الذي تختاره فقط.' },
  previewTitle: { en: 'The new teacher at these times', ar: 'المعلم الجديد في هذه المواعيد' },
  slotFree: { en: 'free', ar: 'متاح' },
  slotBusy: { en: 'busy — pick another time', ar: 'مشغول — اختر وقتًا آخر' },
  slotZoneShift: {
    en: 'cannot be kept: the two time zones change their clocks on different days — pick another time',
    ar: 'لا يمكن الإبقاء عليه: المنطقتان الزمنيتان تغيّران التوقيت في أيام مختلفة — اختر وقتًا آخر',
  },
  futureLessons: { en: '{n} future lessons follow', ar: 'تنتقل {n} حصة قادمة' },
  unmovableTitle: { en: 'These lessons cannot follow (the new teacher is busy then):', ar: 'لا يمكن نقل هذه الحصص (المعلم الجديد مشغول وقتها):' },
  resolveBusy: { en: 'Pick a free time for every busy weekly time first.', ar: 'اختر وقتًا متاحًا لكل موعد أسبوعي مشغول أولًا.' },
  chooseNewTeacher: { en: 'Choose the new teacher.', ar: 'اختر المعلم الجديد.' },
  chooseReplaced: { en: 'Choose which teacher is being replaced.', ar: 'اختر المعلم الذي سيُستبدل.' },
  confirmChange: { en: 'Change teacher', ar: 'تغيير المعلم' },
  sumTeacher: { en: '{name}: {from} → {to}', ar: '{name}: {from} ← {to}' },
  sumKept: { en: '{time} kept', ar: '{time} كما هو' },
  noTeacher: { en: 'no teacher', ar: 'بلا معلم' },
  groupChanged: { en: 'Teacher changed for {n} children.', ar: 'تم تغيير المعلم لـ {n} من الأطفال.' },
  timesNotFree: {
    en: 'The new teacher is no longer free at one of these times. The preview was refreshed: check it again.',
    ar: 'لم يعد المعلم الجديد متاحًا في أحد هذه المواعيد. حُدّثت المعاينة: راجعها مرة أخرى.',
  },
  lockedRefusal: { en: 'Lessons are paused for payment; nothing can be changed until it is settled.', ar: 'الحصص متوقفة بسبب الدفع؛ لا يمكن تغيير شيء حتى تتم التسوية.' },

  // Dialog
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  required: { en: 'Required', ar: 'مطلوب' },
  done: { en: 'Done', ar: 'تم' },
} satisfies Record<string, Pair>

export const WEEKDAY: Record<number, Pair> = {
  1: { en: 'Monday', ar: 'الإثنين' },
  2: { en: 'Tuesday', ar: 'الثلاثاء' },
  3: { en: 'Wednesday', ar: 'الأربعاء' },
  4: { en: 'Thursday', ar: 'الخميس' },
  5: { en: 'Friday', ar: 'الجمعة' },
  6: { en: 'Saturday', ar: 'السبت' },
  7: { en: 'Sunday', ar: 'الأحد' },
}

export const TRANSFER_REASON: Record<string, Pair> = {
  family_request: { en: 'The family asked', ar: 'طلب الأسرة' },
  teacher_request: { en: 'The teacher asked', ar: 'طلب المعلم' },
  schedule_fit: { en: 'Better times', ar: 'مواعيد أنسب' },
  level_fit: { en: 'Better level fit', ar: 'مستوى أنسب' },
  quality: { en: 'Quality', ar: 'الجودة' },
  teacher_leaving: { en: 'The teacher is leaving', ar: 'مغادرة المعلم' },
  other: { en: 'Other', ar: 'أخرى' },
}

export const SUSPENSION_REASON: Record<string, Pair> = {
  travel: { en: 'Travel', ar: 'سفر' },
  exams: { en: 'Exams', ar: 'امتحانات' },
  health: { en: 'Health', ar: 'صحة' },
  holiday: { en: 'Holiday', ar: 'إجازة' },
  financial: { en: 'Financial', ar: 'مادي' },
  schedule: { en: 'No suitable times', ar: 'لا مواعيد مناسبة' },
  quality: { en: 'Quality', ar: 'الجودة' },
  finished: { en: 'Finished their goal', ar: 'أنهى هدفه' },
  moved_elsewhere: { en: 'Moved elsewhere', ar: 'انتقل إلى جهة أخرى' },
  teacher_emergency: { en: 'Teacher emergency', ar: 'ظرف طارئ للمعلم' },
  other: { en: 'Other', ar: 'أخرى' },
}

/** The server's refusal in the operator's language: the lesson codes named, anything else as the server said it. */
export function describeOpsError(error: unknown, locale: 'ar' | 'en'): string {
  const pick = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'COMM.LESSON_TEACHER_BUSY': {
        // The server names the lesson that closes the time: say which, on the academy's clock.
        const d = error.detail as { startsAt?: string; endsAt?: string } | undefined
        const at = (iso: string) => new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso))
        return d?.startsAt && d.endsAt
          ? pick({
              en: `The teacher already has a lesson from ${at(d.startsAt)} to ${at(d.endsAt)}. Choose a time that does not overlap it.`,
              ar: `لدى المعلم حصة من ${at(d.startsAt)} إلى ${at(d.endsAt)}. اختر وقتًا لا يتداخل معها.`,
            })
          : pick({ en: 'The teacher already has a lesson at that time.', ar: 'لدى المعلم حصة في هذا الوقت.' })
      }
      case 'COMM.LESSON_DENIED':
        return pick({ en: 'This belongs to the Teachers department.', ar: 'هذا من صلاحيات قسم المعلمين.' })
      case 'COMM.LESSON_NOT_FOUND':
        return pick({ en: 'Not found — it may have been changed. Refresh.', ar: 'غير موجود — ربما تغيّر. حدّث الصفحة.' })
      default:
        // PD-31 / PD-30: two refusals carry a code word, not a sentence.
        if (error.messageEn === 'locked') return pick(O.lockedRefusal)
        if (error.messageEn === 'times_not_free') return pick(O.timesNotFree)
        // PD-97: the time is free for the teacher but overlaps the student's other subject.
        if (error.messageEn?.includes('clashes with another subject')) return pick(O.clashOtherSubject)
        // LESSON_STATE and validation carry the server's own precise reason.
        return error.localized(locale)
    }
  }
  return pick({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })
}

/**
 * A calendar day the server sends as YYYY-MM-DD, in the reader's language. Read
 * as UTC so no reader's time zone can move it to the day before.
 */
/** A few leave dates for a note: the first four, then "…". */
export function leaveList(days: string[], locale: 'ar' | 'en'): string {
  const shown = days.slice(0, 4).map((d) => formatDay(d, locale))
  return days.length > 4 ? `${shown.join(locale === 'ar' ? '، ' : ', ')}…` : shown.join(locale === 'ar' ? '، ' : ', ')
}

export function formatDay(day: string, locale: 'ar' | 'en'): string {
  const d = new Date(`${day}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return day
  // Arabic month names with Western digits (the rationale's RTL rule): "29 نوفمبر 2026", never "2026/11/29".
  return locale === 'ar'
    ? new Intl.DateTimeFormat('ar-EG-u-nu-latn', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(d)
    : new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(d)
}

/** "from → to" in the reading direction: in Arabic the arrow points left, to the new value. */
export function arrow(locale: 'ar' | 'en'): string {
  return locale === 'ar' ? ' ← ' : ' → '
}

/** "{name}" placeholders filled in. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m))
}

/** A lesson length, "30 min" / "30 دقيقة". */
export function formatMinutes(n: number, locale: 'ar' | 'en'): string {
  return locale === 'ar' ? `${new Intl.NumberFormat('ar-EG-u-nu-latn').format(n)} دقيقة` : `${n} min`
}

/** The sentence for an empty picker, from the server's reason; null when the server gave none (the picker's default shows). */
export function noTimesText(
  reason: string | null | undefined,
  later: readonly string[] | undefined,
  tx: (p: { en: string; ar: string }) => string,
  timeLabel: (iso: string) => string,
): string | undefined {
  switch (reason) {
    case 'no_teacher': return tx(O.noTimesNoTeacher)
    case 'booked_up': return tx(O.noTimesBookedUp).replace('{times}', (later ?? []).map(timeLabel).join(' · '))
    case 'no_free_time': return tx(O.noTimesOther)
    default: return undefined
  }
}
