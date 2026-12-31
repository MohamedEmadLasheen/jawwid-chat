import { useCopy as useCopyBase, type Pair } from '@/features/organization/copy'

export { type Pair }
export const useCopy = useCopyBase

/** PD-97: several subjects per private student. Arabic first, English beside it. */
export const B = {
  title: { en: 'Subjects', ar: 'المواد' },
  hint: {
    en: 'Each subject has its own course, teacher, package and lessons. The first one is the student’s main subject.',
    ar: 'لكل مادة مقررها ومعلمها وباقتها وحصصها. المادة الأولى هي المادة الأساسية للطالب.',
  },
  primary: { en: 'Main', ar: 'أساسية' },
  course: { en: 'Course', ar: 'المقرر' },
  teacher: { en: 'Teacher', ar: 'المعلم' },
  supervisor: { en: 'Supervisor', ar: 'المشرف' },
  noSupervisor: { en: 'Same as the student’s supervisor', ar: 'نفس مشرف الطالب' },
  package: { en: 'Package', ar: 'الباقة' },
  packageCounter: { en: '{used} used of {included} · {left} left', ar: 'المستخدمة {used} من {included} · المتبقية {left}' },
  noPackage: { en: 'No package yet', ar: 'لا توجد باقة بعد' },
  stateOpen: { en: 'Open', ar: 'مفتوحة' },
  stateClosed: { en: 'Stopped, waiting for renewal', ar: 'متوقفة لحين التجديد' },
  stateNone: { en: 'No package', ar: 'بلا باقة' },
  extrasLeft: { en: '{n} extra lesson(s) left', ar: 'حصص استثنائية متبقية: {n}' },
  add: { en: 'Add subject', ar: 'إضافة مادة' },
  addPackage: { en: 'Add package', ar: 'إضافة باقة' },
  grantExtra: { en: 'Extra lessons', ar: 'حصص استثنائية' },
  change: { en: 'Change teacher / supervisor', ar: 'تغيير المعلم / المشرف' },
  choose: { en: 'Choose…', ar: 'اختر…' },
  sameChat: { en: 'Use the student’s current chat (same teacher)', ar: 'استخدام محادثة الطالب الحالية (نفس المعلم)' },
  sameChatHint: {
    en: 'Only for the student’s own teacher. Otherwise the subject gets its own chat.',
    ar: 'لمعلم الطالب نفسه فقط. وإلا تُنشأ للمادة محادثتها الخاصة.',
  },
  lessons: { en: 'Lessons', ar: 'عدد الحصص' },
  planMonths: { en: 'Plan (months)', ar: 'مدة الباقة (أشهر)' },
  noPlan: { en: 'No plan', ar: 'بلا مدة' },
  startsOn: { en: 'Starts on', ar: 'تبدأ في' },
  note: { en: 'Note', ar: 'ملاحظة' },
  reason: { en: 'Reason', ar: 'السبب' },
  required: { en: 'Required.', ar: 'مطلوب.' },
  invalidLessons: { en: 'Enter a whole number from 1 to 1000.', ar: 'أدخل عددًا صحيحًا من 1 إلى 1000.' },
  invalidExtra: { en: 'Enter a whole number from 1 to 100.', ar: 'أدخل عددًا صحيحًا من 1 إلى 100.' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  addTitle: { en: 'Add a subject', ar: 'إضافة مادة' },
  packageTitle: { en: 'Add a package to {name}', ar: 'إضافة باقة إلى {name}' },
  extraTitle: { en: 'Extra lessons for {name}', ar: 'حصص استثنائية لمادة {name}' },
  changeTitle: { en: 'Change {name}', ar: 'تغيير مادة {name}' },
  keep: { en: 'Keep as is', ar: 'بدون تغيير' },
  clearSupervisor: { en: 'Back to the student’s supervisor', ar: 'العودة إلى مشرف الطالب' },
  subjectPicker: { en: 'Subject', ar: 'المادة' },
  noCourse: { en: 'Main subject', ar: 'المادة الأساسية' },
  subjectPrimary: { en: '{course} (main)', ar: '{course} (أساسية)' },
  weeklyTimes: { en: 'Weekly times', ar: 'المواعيد الأسبوعية' },
  noTimes: { en: 'No weekly times: no lessons are being made for this subject.', ar: 'لا مواعيد أسبوعية: لا تُنشأ حصص لهذه المادة.' },
  setTimes: { en: 'Set the times', ar: 'تحديد المواعيد' },
  timesHint: {
    en: 'The lessons, the group and the teacher’s reports follow these days and hours. A package is not saved without at least one.',
    ar: 'الحصص والمجموعة وتقارير المعلم تتبع هذه الأيام والساعات. لا تُحفظ الباقة بدون موعد واحد على الأقل.',
  },
  noTimesYet: { en: 'This subject has no weekly times yet. Add them with the package.', ar: 'هذه المادة بلا مواعيد أسبوعية بعد. أضفها مع الباقة.' },
  clash: {
    en: '{mine} at {time} clashes with {other} at {otherTime}: a student cannot have two lessons at once.',
    ar: 'موعد «{mine}» الساعة {time} يتعارض مع «{other}» الساعة {otherTime}: لا يمكن للطالب حضور حصتين في وقت واحد.',
  },
  loadFailed: { en: 'Could not load the subjects.', ar: 'تعذّر تحميل المواد.' },
  failed: { en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' },
} satisfies Record<string, Pair>

/** "Ahmad — Tajweed": a name with its subject, only when the payload carries one. */
export function withSubject(name: string, subject: { name: string } | null | undefined): string {
  return subject?.name ? `${name} — ${subject.name}` : name
}

/** A subject's course name; a neutral label when the student has no enrolment course (the API sends `course: null`). */
export function courseName(subject: { course: { name: string } | null }, noCourse: string): string {
  return subject.course?.name ?? noCourse
}
