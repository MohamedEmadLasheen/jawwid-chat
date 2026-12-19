import type { Pair } from './copy'

/** PD-73 "Delete account completely": Arabic and English side by side. */
export const P = {
  action: { en: 'Delete account completely', ar: 'حذف الحساب نهائيًا' },
  title: { en: 'Delete {name} completely', ar: 'حذف {name} نهائيًا' },
  warn: {
    en: 'This deletes the account and the family\'s personal data, for good. It cannot be undone. Records about teachers and lessons are kept (see below). It is meant for test accounts.',
    ar: 'سيُحذف الحساب والبيانات الشخصية للأسرة حذفًا نهائيًا، ولا يمكن التراجع. تبقى السجلات المتعلقة بالمعلمين والحصص (انظر أدناه). هذا الإجراء مخصص لحسابات التجربة.',
  },
  loading: { en: 'Counting everything that is linked…', ar: 'جارٍ حساب كل ما يرتبط بالحساب…' },
  willDelete: { en: 'What will be deleted', ar: 'ما سيُحذف' },
  keptHead: { en: 'Teacher records that will be kept', ar: 'سجلات المعلمين التي ستبقى' },
  keptTotal: { en: 'Teacher records kept: {n}', ar: 'سجلات المعلمين المحفوظة: {n}' },
  keptNote: {
    en: 'These belong to the teacher, not to the account. They stay on the teacher\'s file and statistics, and the person is shown as a deleted account (حساب محذوف). Their name, photo and contact details are removed.',
    ar: 'هذه السجلات تخص المعلم لا الحساب. تبقى في ملف المعلم وإحصاءاته، ويظهر صاحبها كحساب محذوف. تُحذف أسماؤهم وصورهم وبيانات التواصل.',
  },
  other: { en: 'Other linked records', ar: 'سجلات أخرى مرتبطة' },
  invoices: { en: 'Invoices', ar: 'الفواتير' },
  instalments: { en: 'Instalments', ar: 'الأقساط' },
  payments: { en: 'Payments', ar: 'المدفوعات' },
  paidOf: { en: '{paid} marked paid', ar: '{paid} مسدّد' },
  blockedHead: { en: 'It cannot be deleted yet', ar: 'لا يمكن الحذف بعد' },
  warningsHead: { en: 'Also affected', ar: 'يتأثر أيضًا' },
  typeName: { en: 'Type the name to confirm: {name}', ar: 'اكتب الاسم للتأكيد: {name}' },
  reason: { en: 'Reason', ar: 'السبب' },
  confirm: { en: 'Delete completely', ar: 'حذف نهائيًا' },
  done: { en: '{name} was deleted completely.', ar: 'تم حذف {name} نهائيًا.' },
  close: { en: 'Close', ar: 'إغلاق' },
  previewFailed: { en: 'Could not read what is linked. Try again.', ar: 'تعذّرت قراءة ما يرتبط بالحساب. حاول مرة أخرى.' },
  // A card payment is real money taken online: never deleted from here.
  live_card_payment: {
    en: 'A real online card payment: {amount} on {date}, card ending {last4}. It is never deleted from here.',
    ar: 'دفعة حقيقية بالبطاقة عبر الإنترنت: {amount} بتاريخ {date}، البطاقة المنتهية بـ {last4}. لا تُحذف من هنا أبدًا.',
  },
  family_shared: {
    en: 'This parent shares the family with another parent. Remove them from it first.',
    ar: 'يشارك ولي الأمر هذا الأسرة مع ولي أمر آخر. أزِله منها أولًا.',
  },
  department_manager: { en: 'Runs a department. Hand it over first.', ar: 'يدير قسمًا. سلّم القسم أولًا.' },
  supervised_children: { en: 'Supervises children. Move them to another supervisor first.', ar: 'يشرف على أطفال. انقلهم إلى مشرف آخر أولًا.' },
  supervised_teachers: { en: 'Supervises teachers. Move them first.', ar: 'يشرف على معلمين. انقلهم أولًا.' },
  sales_owned_families: { en: 'Owns families as Sales. Hand them over first.', ar: 'مسؤول مبيعات عن أسر. سلّمها أولًا.' },
  backup_links: { en: 'Has substitute links in force. End them first.', ar: 'له روابط بديل سارية. أنهِها أولًا.' },
  cannot_detach: { en: 'A record elsewhere depends on this person and cannot be released: {table}.', ar: 'هناك سجل آخر يعتمد على هذا الشخص ولا يمكن فكّه: {table}.' },
  still_referenced: { en: 'Records of other people still depend on this account: {detail}', ar: 'ما زالت سجلات أشخاص آخرين تعتمد على هذا الحساب: {detail}' },
  students_left_without_teacher: { en: '{n} student(s) will be left without a teacher.', ar: 'سيبقى {n} طالب بلا معلم.' },
  lessons_of_other_students: { en: '{n} lesson(s) of students who stay will be deleted.', ar: 'سيُحذف {n} حصة لطلاب سيبقون.' },
  busy: { en: 'The system is busy. Try again in a moment.', ar: 'النظام مشغول. حاول بعد لحظات.' },
} satisfies Record<string, Pair>

/** The records that stay, named for people (a table not listed is counted by its own name). */
export const KEPT_LABEL: Record<string, Pair> = {
  lesson: { en: 'Lessons', ar: 'الحصص' },
  lesson_report: { en: 'Lesson reports', ar: 'تقارير الحصص' },
  lesson_report_revision: { en: 'Report revisions', ar: 'تعديلات التقارير' },
  lesson_count_decision: { en: 'Lesson count decisions', ar: 'قرارات احتساب الحصص' },
  lesson_ruling: { en: 'Lesson rulings', ar: 'قرارات الحصص' },
  lesson_correction: { en: 'Lesson corrections', ar: 'تصحيحات الحصص' },
  report_correction_request: { en: 'Report correction requests', ar: 'طلبات تصحيح التقارير' },
  apology_request: { en: 'Apology requests', ar: 'طلبات الاعتذار' },
  teacher_violation: { en: 'Violations', ar: 'المخالفات' },
  teacher_supervision_entry: { en: 'Complaints, notes and supervision entries', ar: 'الشكاوى والملاحظات وسجلات الإشراف' },
  parent_feedback: { en: 'Parents\' complaints, praise and suggestions', ar: 'شكاوى أولياء الأمور وثناؤهم ومقترحاتهم' },
}

/** Known tables, named for people. Everything else is counted as "other linked records". */
export const TABLE_LABEL: Record<string, Pair> = {
  account: { en: 'Sign-in account', ar: 'حساب الدخول' },
  contact: { en: 'Parent profile', ar: 'ملف ولي الأمر' },
  family: { en: 'Family', ar: 'الأسرة' },
  learner: { en: 'Children', ar: 'الأطفال' },
  teacher: { en: 'Teacher profile', ar: 'ملف المعلم' },
  staff: { en: 'Staff profile', ar: 'ملف الموظف' },
  learner_subscription: { en: 'Packages', ar: 'الباقات' },
  subscription: { en: 'Subscriptions', ar: 'الاشتراكات' },
  lesson: { en: 'Lessons', ar: 'الحصص' },
  learner_schedule_slot: { en: 'Weekly schedule slots', ar: 'مواعيد الجدول الأسبوعي' },
  lesson_report: { en: 'Lesson sheets', ar: 'تقارير الحصص' },
  payment: { en: 'Payments', ar: 'المدفوعات' },
  payment_receipt: { en: 'Receipts', ar: 'الإيصالات' },
  invoice: { en: 'Invoices', ar: 'الفواتير' },
  family_instalment: { en: 'Instalments', ar: 'الأقساط' },
  conversation: { en: 'Chats', ar: 'المحادثات' },
  conversation_member: { en: 'Group chat seats', ar: 'العضويات في المحادثات' },
  message: { en: 'Messages', ar: 'الرسائل' },
  device_token: { en: 'Push tokens', ar: 'رموز الإشعارات' },
  session: { en: 'Sign-in sessions', ar: 'جلسات الدخول' },
  device: { en: 'Devices', ar: 'الأجهزة' },
  notification: { en: 'Notifications', ar: 'الإشعارات' },
}
