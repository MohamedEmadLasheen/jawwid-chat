import { ApiError } from '@/core/api/errors'
import type { Pair } from '@/features/organization/copy'
import type { CountForms } from '@/features/instalments/copy'
import { PhotoError } from '@/features/profile/photo'
import type { PaymentMethod, TimelineStatus } from './api'
import { PhotoUploadError } from './hooks'

export { useCopy, type Pair } from '@/features/organization/copy'

/**
 * PD-17 copy, Arabic and English side by side. Wording rule: the Parent
 * Profile is the administration's; nothing on it says a teacher or the parent
 * sees it, and the internal note says it is internal.
 */
export const P = {
  // The parents list
  parentsTitle: { en: 'Parents', ar: 'أولياء الأمور' },
  parentsSubtitle: {
    en: 'Contacts, children and payments. Teachers never see any of it.',
    ar: 'بيانات التواصل والأطفال والمدفوعات. لا يرى المعلمون شيئًا منها.',
  },
  search: { en: 'Search a parent or a family', ar: 'ابحث عن ولي أمر أو أسرة' },
  parent: { en: 'Parent', ar: 'ولي الأمر' },
  family: { en: 'Family', ar: 'الأسرة' },
  children: { en: 'Children', ar: 'الأطفال' },
  noParents: { en: 'No parents to show.', ar: 'لا يوجد أولياء أمور لعرضهم.' },
  noParentsHint: { en: 'The parents of the families you look after appear here.', ar: 'يظهر هنا أولياء أمور الأسر التي تتابعها.' },
  noParentsFiltered: { en: 'Nothing matches this search and these filters. Clear one to widen the list.', ar: 'لا شيء يطابق البحث والتصفية. أزل أحدهما لتوسيع القائمة.' },
  // PD-44: the subscription filter (a child's PD-30 state)
  subscriptionFilter: { en: 'Subscription', ar: 'الاشتراك' },
  allParents: { en: 'All', ar: 'الكل' },
  accessLocked: { en: 'Locked subscription', ar: 'اشتراك مقفل' },
  accessGrace: { en: 'Grace period', ar: 'فترة سماح' },
  truncated: { en: 'Showing the first 200. Search to narrow the list.', ar: 'تُعرض أول 200 نتيجة. ابحث لتضييق القائمة.' },
  open: { en: 'Open', ar: 'فتح' },
  back: { en: '← Parents', ar: '→ أولياء الأمور' },

  // The Parent Profile
  adminOnly: { en: 'Administration only', ar: 'للإدارة فقط' },
  contactInfo: { en: 'Contact information', ar: 'بيانات التواصل' },
  fullName: { en: 'Full name', ar: 'الاسم الكامل' },
  phone: { en: 'Phone number', ar: 'رقم الهاتف' },
  email: { en: 'Email address', ar: 'البريد الإلكتروني' },
  childrenCount: { en: 'Number of children', ar: 'عدد الأطفال' },
  country: { en: 'Country', ar: 'الدولة' },
  // PD-45: the location (country and first-level subdivision), the old note, and the clocks
  location: { en: 'Location', ar: 'الموقع' },
  missingLocation: { en: 'Missing location', ar: 'بلا موقع' },
  oldNote: { en: 'Old note', ar: 'ملاحظة قديمة' },
  oldNoteIs: { en: 'Old note: {text}', ar: 'ملاحظة قديمة: {text}' },
  setByParent: { en: 'Set by the parent on {date}', ar: 'حدّده ولي الأمر في {date}' },
  suggestChip: { en: 'The number starts with +{code}: {country}?', ar: 'الرقم يبدأ بـ ‎+{code}: {country}؟' },
  useSuggestion: { en: 'Use', ar: 'استخدام' },
  dismissSuggestion: { en: 'Dismiss', ar: 'تجاهل' },
  timeZone: { en: 'Time zone', ar: 'المنطقة الزمنية' },
  zoneEstimate: { en: '≈ {city} time (from location)', ar: '≈ توقيت {city} (حسب الموقع)' },
  zoneHint: { en: 'Location: {country} · App clock: {city}', ar: 'الموقع: {country} · ساعة التطبيق: {city}' },
  notRecorded: { en: 'Not recorded', ar: 'غير مسجّل' },
  edit: { en: 'Edit', ar: 'تعديل' },
  editContact: { en: 'Edit contact information', ar: 'تعديل بيانات التواصل' },
  nameHint: { en: 'The name shown in every chat, everywhere.', ar: 'الاسم الظاهر في كل المحادثات.' },
  phoneHint: { en: 'With the country code, e.g. +971 50 123 4567.', ar: 'مع رمز الدولة، مثل ‎+971 50 123 4567.' },
  about: { en: 'About this parent', ar: 'نبذة عن ولي الأمر' },
  aboutHint: {
    en: 'Internal. The parent never sees it, nor do teachers.',
    ar: 'داخلية. لا يراها ولي الأمر ولا المعلمون.',
  },
  noNote: { en: 'No note yet.', ar: 'لا توجد نبذة بعد.' },
  editNote: { en: 'Edit the note', ar: 'تعديل النبذة' },
  noChildren: { en: 'No children in this family.', ar: 'لا يوجد أطفال في هذه الأسرة.' },
  viewProfile: { en: 'View profile', ar: 'عرض الملف' },
  lastEdit: { en: 'Last edited {date}', ar: 'آخر تعديل {date}' },
  inactive: { en: 'Inactive', ar: 'غير نشط' },

  // Photo
  // The same words as a staff member's own photo control.
  photoChoose: { en: 'Choose a photo', ar: 'اختر صورة' },
  photoReplace: { en: 'Replace photo', ar: 'استبدال الصورة' },
  photoUse: { en: 'Use this photo', ar: 'استخدام هذه الصورة' },
  photoUploading: { en: 'Uploading…', ar: 'جارٍ الرفع…' },
  photoRemove: { en: 'Remove photo', ar: 'إزالة الصورة' },
  photoPreview: { en: 'New photo preview', ar: 'معاينة الصورة الجديدة' },
  photoHint: { en: 'JPEG, PNG or WebP. It replaces the photo in every chat.', ar: 'JPEG أو PNG أو WebP. تحل محل الصورة في كل المحادثات.' },
  photoSaved: { en: 'Photo saved.', ar: 'تم حفظ الصورة.' },
  photoRemoved: { en: 'Photo removed.', ar: 'تمت إزالة الصورة.' },

  // Payments
  payments: { en: 'Payment information', ar: 'بيانات الدفع' },
  paymentsHint: {
    en: 'Recorded by Operations and Sales. The parent sees their own payments; teachers never see any of it.',
    ar: 'يسجّلها قسما العمليات والمبيعات. يرى ولي الأمر مدفوعاته، ولا يرى المعلمون شيئًا منها.',
  },
  subscription: { en: 'Current subscription', ar: 'الاشتراك الحالي' },
  noPlan: { en: 'No plan recorded', ar: 'لا توجد باقة مسجّلة' },
  method: { en: 'Payment method', ar: 'طريقة الدفع' },
  currency: { en: 'Currency', ar: 'العملة' },
  editPayments: { en: 'Edit subscription and payment method', ar: 'تعديل الاشتراك وطريقة الدفع' },
  plan: { en: 'Plan', ar: 'الباقة' },
  none: { en: 'None', ar: 'بدون' },
  timeline: { en: 'Payment timeline', ar: 'سجل المدفوعات' },
  timelineHint: {
    en: 'A payment is recorded once. A mistake is voided with a reason, never edited or deleted.',
    ar: 'تُسجَّل الدفعة مرة واحدة. يُلغى الخطأ مع ذكر السبب، دون تعديل أو حذف.',
  },
  noInstalments: { en: 'No instalments yet.', ar: 'لا توجد أقساط بعد.' },
  addInstalments: { en: 'Add instalments', ar: 'إضافة أقساط' },
  paid: { en: 'Paid', ar: 'مدفوع' },
  outstanding: { en: 'Outstanding', ar: 'متبقٍ' },
  overdue: { en: 'of which overdue', ar: 'منها متأخر' },
  dueOn: { en: 'Due {date}', ar: 'يستحق {date}' },
  paidOnBy: { en: 'Paid {date} by {method}, recorded by {name}', ar: 'دُفع في {date}، {method}، وسجّله {name}' },
  paidOnByStripe: { en: 'Paid {date} by {method}, confirmed by Stripe', ar: 'دُفع في {date}، {method}، وأكّده Stripe' },
  reference: { en: 'Reference', ar: 'المرجع' },
  voidedBy: { en: 'Voided by {name}: {reason}', ar: 'ألغاه {name}: {reason}' },
  forChild: { en: 'For {name}', ar: 'عن {name}' },
  forFamily: { en: 'For the family', ar: 'عن الأسرة' },
  dueForChild: { en: 'Due {date} for {name}', ar: 'يستحق {date} عن {name}' },
  dueForFamily: { en: 'Due {date} for the family', ar: 'يستحق {date} عن الأسرة' },
  recordPayment: { en: 'Record payment', ar: 'تسجيل دفعة' },
  void: { en: 'Void', ar: 'إلغاء' },

  // Dialogs
  newTitle: { en: 'Add instalments', ar: 'إضافة أقساط' },
  label: { en: 'Label', ar: 'الوصف' },
  labelHint: { en: 'What it is for, e.g. "Autumn term".', ar: 'عن ماذا، مثل «الفصل الأول».' },
  amount: { en: 'Amount of each instalment', ar: 'مبلغ كل قسط' },
  firstDue: { en: 'First due date', ar: 'تاريخ أول استحقاق' },
  count: { en: 'Number of instalments', ar: 'عدد الأقساط' },
  every: { en: 'Every (months)', ar: 'كل (أشهر)' },
  child: { en: 'For', ar: 'عن' },
  wholeFamily: { en: 'The whole family', ar: 'الأسرة كلها' },
  create: { en: 'Add', ar: 'إضافة' },
  payTitle: { en: 'Record a payment: {label}', ar: 'تسجيل دفعة: {label}' },
  paidOn: { en: 'Paid on', ar: 'تاريخ الدفع' },
  referenceHint: { en: 'Optional: a transfer or invoice number.', ar: 'اختياري: رقم التحويل أو الفاتورة.' },
  payOnce: {
    en: 'A recorded payment cannot be changed. If it is wrong, void the instalment and add it again.',
    ar: 'لا يمكن تغيير الدفعة بعد تسجيلها. إن كانت خطأ فألغِ القسط وأضفه من جديد.',
  },
  voidTitle: { en: 'Void: {label}', ar: 'إلغاء: {label}' },
  voidHint: {
    en: 'Voiding is final. The instalment stays in the timeline, marked voided, with your reason.',
    ar: 'الإلغاء نهائي. يبقى القسط في السجل مُعلَّمًا بأنه ملغى، مع السبب الذي تذكره.',
  },
  reason: { en: 'Reason', ar: 'السبب' },
  reasonRequired: { en: 'Say why.', ar: 'اذكر السبب.' },
  required: { en: 'Required.', ar: 'مطلوب.' },
  invalidAmount: { en: 'Enter an amount above zero.', ar: 'أدخل مبلغًا أكبر من صفر.' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  cancel: { en: 'Cancel', ar: 'إلغاء الأمر' },

  // PD-27: a custom schedule, partial payments
  scheduleMode: { en: 'Schedule', ar: 'الجدول' },
  equalMode: { en: 'Equal instalments', ar: 'أقساط متساوية' },
  customMode: { en: 'Custom schedule', ar: 'جدول مخصص' },
  rowAmount: { en: 'Amount {n}', ar: 'المبلغ {n}' },
  rowDue: { en: 'Due date {n}', ar: 'تاريخ الاستحقاق {n}' },
  addRow: { en: 'Add a row', ar: 'إضافة صف' },
  removeRow: { en: 'Remove row {n}', ar: 'حذف الصف {n}' },
  scheduleTotal: { en: 'Total: {amount}', ar: 'الإجمالي: {amount}' },
  scheduleMax: { en: 'At most 24 instalments.', ar: '24 قسطًا كحد أقصى.' },
  wholeRemaining: { en: 'Records the whole remaining amount: {amount}.', ar: 'يسجّل كامل المبلغ المتبقي: {amount}.' },

  // The Student Profile
  studentEyebrow: { en: 'Student profile', ar: 'ملف الطالب' },
  studentInfo: { en: 'Student', ar: 'الطالب' },
  name: { en: 'Name', ar: 'الاسم' },
  age: { en: 'Age', ar: 'العمر' },
  years: { en: '{n} years', ar: '{n} سنة' },
  birthDate: { en: 'Date of birth', ar: 'تاريخ الميلاد' },
  joinedOn: { en: 'Joined Jawwid on', ar: 'تاريخ الانضمام لجَوِّد' },
  joinedNote: { en: 'No anniversary greeting is sent until this date is entered.', ar: 'لا تُرسَل تهنئة الذكرى السنوية حتى يُدخَل هذا التاريخ.' },
  editDates: { en: 'Edit dates', ar: 'تعديل التواريخ' },
  editDatesTitle: { en: 'Edit dates', ar: 'تعديل التواريخ' },
  clearDate: { en: 'Clear', ar: 'مسح' },
  joinedFuture: { en: 'The joining day cannot be in the future.', ar: 'لا يمكن أن يكون تاريخ الانضمام في المستقبل.' },
  birthFuture: { en: 'The date of birth cannot be in the future.', ar: 'لا يمكن أن يكون تاريخ الميلاد في المستقبل.' },
  datesNoChange: { en: 'Nothing has changed.', ar: 'لم يتغيّر شيء.' },
  course: { en: 'Enrolled course', ar: 'الدورة المسجّل بها' },
  teacher: { en: 'Assigned teacher', ar: 'المعلم المسؤول' },
  schedule: { en: 'Class schedule', ar: 'جدول الحصص' },
  timesWaiting: { en: 'Asked for at registration, not set yet:', ar: 'طُلبت عند التسجيل ولم تُضبط بعد:' },
  noSchedule: { en: 'No regular lesson times yet', ar: 'لا توجد مواعيد ثابتة للحصص بعد' },
  minutes: { en: '{n} min', ar: '{n} دقيقة' },
  familyLocal: { en: "family's time: {time}", ar: 'بتوقيت الأسرة: {time}' },
  familyLocalEstimate: { en: "family's time ≈ {time} (from location)", ar: 'بتوقيت الأسرة ≈ {time} (حسب الموقع)' },
  notSet: { en: 'Not set', ar: 'غير محدد' },
  parents: { en: 'Parents', ar: 'أولياء الأمور' },
  parentsHint: {
    en: 'Opens for the administration that looks after this family.',
    ar: 'يُفتح للإدارة المسؤولة عن هذه الأسرة.',
  },

  // The file's bar: its index and its actions
  fileIndex: { en: 'Sections', ar: 'الأقسام' },
  ixChildren: { en: 'Children', ar: 'الأطفال' },
  ixPackage: { en: 'Package', ar: 'الباقة' },
  ixInstalments: { en: 'Instalments', ar: 'الأقساط' },
  ixRequests: { en: 'Requests', ar: 'الطلبات' },
  ixReceived: { en: 'Received', ar: 'المستلمة' },
  ixInvoices: { en: 'Invoices', ar: 'الفواتير' },
  ixReceipts: { en: 'Receipts', ar: 'الإيصالات' },
  chat: { en: 'Chat', ar: 'محادثة' },
  call: { en: 'Call', ar: 'اتصال' },
  overdueShort: { en: 'Overdue', ar: 'متأخر' },
  photo: { en: 'Photo', ar: 'الصورة' },
  activity: { en: 'Activity', ar: 'النشاط' },
  // {lessons} is the counted noun, worded by the subscriptions copy (حصتان، 3 حصص، 24 حصة).
  lessonsUsed: { en: '{used} of {lessons}', ar: '{used} من {lessons}' },
  // A subscription with nothing holding it back: the word the Students list uses.
  subscriptionOpen: { en: 'Active', ar: 'نشط' },
  lessonsLeft: { en: '{n} left', ar: 'المتبقي {n}' },
  subscriptionState: { en: 'Subscription', ar: 'الاشتراك' },
  details: { en: 'Details', ar: 'البيانات' },
  weekly: { en: 'Weekly times', ar: 'المواعيد الأسبوعية' },

  // The record: a masthead, tabs, and what waits now
  tabOverview: { en: 'Overview', ar: 'نظرة عامة' },
  tabMoney: { en: 'Money', ar: 'المدفوعات' },
  tabHistory: { en: 'History', ar: 'السجل' },
  tabSchedule: { en: 'Schedule', ar: 'الجدول' },
  more: { en: 'More actions: {name}', ar: 'إجراءات أخرى: {name}' },
  openRequests: { en: 'Open requests', ar: 'طلبات مفتوحة' },
  overdueOf: { en: 'Overdue {amount}', ar: 'متأخر {amount}' },
  attention: { en: 'Needs attention now', ar: 'يحتاج متابعة الآن' },
  calmFamily: { en: 'Nothing is waiting on this family.', ar: 'لا شيء ينتظر هذه الأسرة.' },
  calmStudent: { en: 'Nothing is waiting on this student.', ar: 'لا شيء ينتظر هذا الطالب.' },
  openRequest: { en: 'Open request', ar: 'طلب مفتوح' },
  view: { en: 'View', ar: 'عرض' },
  comingUp: { en: 'Coming up', ar: 'القادم' },
  allInstalments: { en: 'All instalments', ar: 'كل الأقساط' },
  openFile: { en: 'Open file', ar: 'فتح الملف' },
  totals: { en: 'Totals', ar: 'الإجماليات' },
  nextLesson: { en: 'Next lesson', ar: 'الحصة القادمة' },
  noTeacherYet: { en: 'No teacher assigned yet', ar: 'لم يُعيَّن معلم بعد' },
  seeSubscription: { en: 'Open subscription', ar: 'فتح الاشتراك' },
  seeSchedule: { en: 'Open schedule', ar: 'فتح الجدول' },
  nextOn: { en: 'Next: {when}', ar: 'القادمة: {when}' },
  lessonsLeftWord: { en: 'Lessons left', ar: 'الحصص المتبقية' },
  lessonsUsedWord: { en: 'Lessons used', ar: 'الحصص المستخدمة' },
  results: { en: 'Results', ar: 'النتائج' },

  // The record's head (V3): one sentence, the highlights, one callout
  lineFamily: { en: 'Parent in {family}', ar: 'ولي أمر في {family}' },
  lineFollowedBy: { en: ', followed by {name}', ar: '، ويتابعها {name}' },
  lineNoSupervisor: { en: ', with no Operations supervisor yet', ar: '، ولا مشرف عمليات لها بعد' },
  hlNextInstalment: { en: 'Next instalment', ar: 'القسط القادم' },
  hlNoneScheduled: { en: 'None scheduled', ar: 'لا شيء مجدول' },
  hlLastContact: { en: 'Last contact', ar: 'آخر تواصل' },
  hlNoChat: { en: 'No chat yet', ar: 'لا محادثة بعد' },
  hlSignIn: { en: 'Sign-in', ar: 'تسجيل الدخول' },
  hlSignedIn: { en: 'E-mail set', ar: 'بريد مسجّل' },
  hlNoSignIn: { en: 'Not set up', ar: 'لم يُعدّ بعد' },
  hlNothingDue: { en: 'Nothing due', ar: 'لا شيء مستحق' },
  calloutLate: { en: '{amount} overdue across {what}.', ar: 'متأخر على الأسرة {amount} في {what}.' },
  calloutLateOne: { en: '{amount} overdue on one instalment.', ar: 'متأخر على الأسرة {amount} في قسط واحد.' },
  calloutOldest: { en: 'The oldest, {label}, is {late}.', ar: 'أقدمها {label}، {late}.' },
  calloutOnly: { en: '{label}, {late}.', ar: '{label}، {late}.' },
  calloutLocked: { en: 'The subscription is locked: lessons stop until the family pays.', ar: 'الاشتراك مقفل: تتوقف الحصص حتى تسدد الأسرة.' },
  calloutGrace: { en: 'The subscription is in its grace period.', ar: 'الاشتراك في فترة السماح.' },
  calloutGraceBody: { en: 'Lessons stop when it ends unless the family pays.', ar: 'تتوقف الحصص عند انتهائها ما لم تسدد الأسرة.' },
  calloutReceipts: { en: 'A receipt the family uploaded waits to be checked.', ar: 'إيصال رفعته الأسرة ينتظر المراجعة.' },
  calloutReceiptsMany: { en: '{n} receipts the family uploaded wait to be checked.', ar: '{n} إيصالات رفعتها الأسرة تنتظر المراجعة.' },
  calloutNoSupervisor: { en: 'No Operations supervisor follows this family yet.', ar: 'لا يتابع هذه الأسرة مشرف عمليات بعد.' },
  assignSupervisor: { en: 'Assign a supervisor', ar: 'إسناد مشرف' },
  sendLink: { en: 'Send a payment link', ar: 'إرسال رابط دفع' },
  requestPayment: { en: 'Request payment', ar: 'طلب دفعة' },
  inactiveWord: { en: 'Inactive', ar: 'غير نشط' },
  studentsTitle: { en: 'Students', ar: 'الطلاب' },
  listCount: { en: '{n} shown', ar: 'المعروض {n}' },
  noContact: { en: 'No phone, e-mail or country recorded yet.', ar: 'لم يُسجَّل هاتف أو بريد أو دولة بعد.' },
  lineStudent: { en: 'Student', ar: 'طالب' },
  lineStudentIn: { en: 'Student in {family}', ar: 'طالب في {family}' },
  lineTaughtBy: { en: 'taught by {name}', ar: 'ومعلمه {name}' },
  lineNoTeacher: { en: 'no teacher yet', ar: 'ولا معلم له بعد' },
  hlNoLesson: { en: 'None booked', ar: 'لا حصة محجوزة' },
  hlUsed: { en: '{n} used', ar: 'استُخدم {n}' },
  stCalloutLocked: { en: 'The subscription is locked: no lessons until it is settled.', ar: 'الاشتراك مقفل: لا حصص حتى تتم تسويته.' },
  stCalloutGrace: { en: 'The subscription is on its grace lessons.', ar: 'الاشتراك في حصص السماح.' },
  stCalloutWhy: { en: 'Because: {why}.', ar: 'السبب: {why}.' },
} satisfies Record<string, Pair>

/** Counted nouns, worded the way Arabic counts them (one, two, 3 to 10, 11 and up). */
export const CHILDREN_COUNT: CountForms = {
  en: ['{n} child', '{n} children'],
  ar: ['طفل واحد', 'طفلان', '{n} أطفال', '{n} طفلًا'],
}
export const PARENTS_COUNT: CountForms = {
  en: ['{n} parent', '{n} parents'],
  ar: ['ولي أمر واحد', 'وليا أمر', '{n} أولياء أمور', '{n} وليّ أمر'],
}

export const METHOD_LABEL: Record<PaymentMethod, Pair> = {
  invoice: { en: 'Invoice', ar: 'فاتورة' },
  bank_transfer: { en: 'Bank transfer', ar: 'تحويل بنكي' },
}

export const TIMELINE_STATUS: Record<TimelineStatus, Pair> = {
  overdue: { en: 'Overdue', ar: 'متأخر' },
  due: { en: 'Due today', ar: 'مستحق اليوم' },
  upcoming: { en: 'Upcoming', ar: 'قادم' },
  paid: { en: 'Paid', ar: 'مدفوع' },
  voided: { en: 'Voided', ar: 'ملغى' },
}

/**
 * "3-month plan" / "باقة 3 أشهر": Arabic counts months by number (شهر واحد،
 * شهرين، 3–10 أشهر، 11+ شهرًا), so the plan is worded here, not by a template.
 */
export function planLabel(n: number, locale: 'ar' | 'en'): string {
  if (locale === 'en') return `${n}-month plan`
  if (n === 1) return 'باقة شهر واحد'
  if (n === 2) return 'باقة شهرين'
  if (n >= 3 && n <= 10) return `باقة ${n} أشهر`
  return `باقة ${n} شهرًا`
}

/**
 * An amount as a ledger shows it: the figure and its currency apart, so the
 * figure can be set in display numerals and the currency small beside it.
 */
export function moneyParts(amountMinor: number, currency: string, locale: 'ar' | 'en'): { amount: string; unit: string } {
  const tag = locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB'
  try {
    const fmt = new Intl.NumberFormat(tag, { style: 'currency', currency })
    const digits = fmt.resolvedOptions().maximumFractionDigits ?? 2
    const parts = fmt.formatToParts(amountMinor / 10 ** digits)
    const unit = parts.find((p) => p.type === 'currency')?.value ?? currency
    const amount = parts
      .filter((p) => p.type !== 'currency')
      .map((p) => p.value)
      .join('')
      // What is left around the figure once the currency is lifted out: spaces and direction marks.
      .replace(/^[\s\u200e\u200f\u061c]+|[\s\u200e\u200f\u061c]+$/g, '')
    return { amount, unit }
  } catch {
    return { amount: (amountMinor / 100).toFixed(2), unit: currency }
  }
}

/** The plans the server accepts (chat.family.subscription_plan_months). */
export const PLAN_MONTHS = [1, 3, 6, 12] as const

/** How many decimals a currency's minor unit has (AED 2, KWD 3, JPY 0). */
export function minorDigits(currency: string): number {
  try {
    return new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2
  } catch {
    return 2
  }
}

/** "1,250.50" in a currency -> minor units, or null when it is not a positive amount. */
export function toMinor(input: string, currency: string): number | null {
  const v = Number(input.replace(/[\s,٬]/g, '').replace('٫', '.'))
  if (!Number.isFinite(v) || v <= 0) return null
  return Math.round(v * 10 ** minorDigits(currency))
}

const BY_CODE: Record<string, Pair> = {
  'COMM.PARENT_PROFILE_DENIED': {
    en: 'Parent profiles are for the Operations and Sales departments and the super admin; contact details are edited by Operations.',
    ar: 'ملفات أولياء الأمور لقسمي العمليات والمبيعات والمدير العام، وتعدّل بيانات التواصل من قسم العمليات.',
  },
  'COMM.PARENT_PROFILE_NOT_FOUND': { en: 'This parent was not found, or is not one you look after.', ar: 'ولي الأمر غير موجود، أو ليس ممن تتابعهم.' },
  'COMM.BILLING_DENIED': {
    en: 'Payments are for the Operations and Sales departments and the super admin.',
    ar: 'المدفوعات لقسمي العمليات والمبيعات والمدير العام فقط.',
  },
  'COMM.BILLING_NOT_FOUND': { en: 'Not found.', ar: 'غير موجود.' },
  'COMM.BILLING_STATE': {
    en: 'This was already paid, voided, cancelled or expired. Reload to see it.',
    ar: 'تم دفع هذا أو إلغاؤه أو انتهى بالفعل. أعد التحميل لرؤيته.',
  },
  'COMM.LESSON_NOT_FOUND': {
    en: 'This student was not found, or is not one you may open.',
    ar: 'الطالب غير موجود، أو ليس ممن يمكنك فتح ملفهم.',
  },
  'COMM.LESSON_DENIED': { en: 'You may not open this student’s profile.', ar: 'لا يمكنك فتح ملف هذا الطالب.' },
  'COMM.PROFILE_PHOTO_INVALID': {
    en: 'That image was not accepted. Use a JPEG, PNG or WebP photo.',
    ar: 'لم تُقبل الصورة. استخدم صورة JPEG أو PNG أو WebP.',
  },
}

const PHOTO_PROBLEM: Record<string, Pair> = {
  type: { en: 'Choose a JPEG, PNG or WebP image.', ar: 'اختر صورة JPEG أو PNG أو WebP.' },
  too_big: { en: 'That image is too large (10 MB at most).', ar: 'الصورة كبيرة جدًا (10 ميغابايت كحد أقصى).' },
  too_small: { en: 'That image is too small.', ar: 'الصورة صغيرة جدًا.' },
  unreadable: { en: 'That file could not be read as an image.', ar: 'تعذّرت قراءة الملف كصورة.' },
}

export function describeError(error: unknown, locale: 'ar' | 'en'): string {
  const pick = (p: Pair) => (locale === 'ar' ? p.ar : p.en)
  if (error instanceof PhotoError) return pick(PHOTO_PROBLEM[error.problem] ?? PHOTO_PROBLEM.unreadable!)
  if (error instanceof PhotoUploadError) {
    return pick({ en: 'The photo could not be uploaded. Try again.', ar: 'تعذّر رفع الصورة. حاول مرة أخرى.' })
  }
  if (error instanceof ApiError) {
    const known = error.code ? BY_CODE[error.code] : undefined
    if (known) return pick(known)
    return error.localized(locale)
  }
  return pick({ en: 'Something went wrong. Try again.', ar: 'حدث خطأ. حاول مرة أخرى.' })
}

export function isProfileRefusal(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404)
}
