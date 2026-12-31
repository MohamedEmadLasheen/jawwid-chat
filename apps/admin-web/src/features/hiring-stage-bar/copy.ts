import type { Bilingual } from '@/features/admin/copy'
import type { Audience, BarStage, BarType } from './api'

/** The top-of-app bars card's words, in both languages. Arabic is the primary voice; the academy is always written جَوِّد. */
export const H = {
  title: { en: 'Top of the app: hiring stage bars', ar: 'أعلى التطبيق: شريط مرحلة التعيين' },
  help: {
    en: 'A thin bar tells a new teacher or employee which hiring stage they are in, and a celebration shows once when their contract is done. Changes reach apps that are already installed, soon after the app opens or comes back to the front, with no new version.',
    ar: 'شريط رفيع يوضّح للمعلم أو الموظف الجديد هو في أي مرحلة تعيين، وشاشة تهنئة تظهر مرة واحدة لما العقد يتم. التغييرات بتوصل التطبيقات المثبّتة بعد فتح التطبيق أو رجوعه للواجهة بوقت قصير، من غير نسخة جديدة.',
  },
  safe: {
    en: 'Hiding a bar changes only what the app shows. It never changes the person’s real stage, their emails or their tracking page.',
    ar: 'إخفاء الشريط بيغيّر اللي بيظهر في التطبيق فقط. مش بيغيّر مرحلة الشخص الحقيقية ولا الإيميلات ولا صفحة المتابعة.',
  },
  masterTitle: { en: 'Show the stage bars', ar: 'إظهار أشرطة المرحلة' },
  masterOn: { en: 'On: people see the bar that matches their stage.', ar: 'شغّال: كل واحد بيشوف الشريط اللي يناسب مرحلته.' },
  masterOff: { en: 'Off: no stage bar shows to anyone, whatever the switches below say.', ar: 'مقفول: ولا شريط بيظهر لأي حد، مهما كانت مفاتيح تحت.' },
  masterNote: { en: 'The celebration screen has its own switch below.', ar: 'شاشة التهنئة ليها مفتاحها الخاص تحت.' },
  audiences: { en: 'Who it is for', ar: 'لمن' },
  teacher: { en: 'Teachers', ar: 'المعلمون' },
  employee: { en: 'Employees', ar: 'الموظفون' },
  employeeNote: {
    en: 'Shown only to a new employee whose account was made from their hiring application (the button on the applicant’s page). Employees who already work here have no application, so they never see it.',
    ar: 'بيظهر بس للموظف الجديد اللي اتعمله حساب من طلب التوظيف بتاعه (زرار «إنشاء حساب للموظف» في صفحة المتقدم). الموظفين اللي شغالين معانا بالفعل مالهمش طلب، فمش هيشوفوه أبدًا.',
  },
  training: { en: 'Training bar', ar: 'شريط التدريب' },
  probation: { en: 'Probation bar', ar: 'شريط الاختبار' },
  celebration: { en: 'Celebration screen', ar: 'شاشة التهنئة' },
  celebrationHelp: {
    en: 'Shown once to the person when the contract stage is reached, with one button to continue. Never to people whose contract was done long before.',
    ar: 'بتظهر مرة واحدة للشخص لما يوصل مرحلة العقد، وفيها زر واحد للمتابعة. مش بتظهر أبدًا لمن تم عقده من زمان.',
  },
  show: { en: 'Show', ar: 'إظهار' },
  type: { en: 'Type', ar: 'النوع' },
  typeNormal: { en: 'Normal', ar: 'عادي' },
  typeImportant: { en: 'Important', ar: 'مهم' },
  typeNormalHelp: { en: 'The person can close it with an X; it stays closed until their stage changes.', ar: 'الشخص يقدر يقفله بعلامة X، ويفضل مقفول لحد ما تتغير مرحلته.' },
  typeImportantHelp: { en: 'It stays on screen with no X.', ar: 'بيفضل ظاهر من غير X.' },
  textAr: { en: 'Arabic text', ar: 'النص بالعربي' },
  textEn: { en: 'English text', ar: 'النص بالإنجليزي' },
  titleAr: { en: 'Arabic title', ar: 'العنوان بالعربي' },
  titleEn: { en: 'English title', ar: 'العنوان بالإنجليزي' },
  restore: { en: 'Restore the original text', ar: 'استرجاع النص الأصلي' },
  preview: { en: 'Preview', ar: 'معاينة' },
  previewAr: { en: 'Arabic', ar: 'عربي' },
  previewEn: { en: 'English', ar: 'إنجليزي' },
  celebrationButton: { en: 'Continue', ar: 'متابعة' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  saved: { en: 'Saved. Apps pick it up soon after they open or come back to the front.', ar: 'تم الحفظ. التطبيقات هتلتقطه بعد فتحها أو رجوعها للواجهة بوقت قصير.' },
  discard: { en: 'Discard changes', ar: 'تجاهل التغييرات' },
  unsaved: { en: 'You have changes that are not saved yet.', ar: 'عندك تغييرات لسه ما اتحفظتش.' },
  loadFailed: { en: 'Could not load these settings.', ar: 'تعذّر تحميل هذه الإعدادات.' },
  textEmpty: { en: 'This text cannot be empty.', ar: 'النص ده لا يمكن يكون فاضي.' },
  textLong: { en: 'At most {max} characters.', ar: 'الحد الأقصى {max} حرفًا.' },
  errForbidden: { en: 'Only the super admin may change this.', ar: 'هذا الإعداد للمدير العام فقط.' },
  errInvalid: { en: 'A text or a switch is not valid. The academy is always written جَوِّد.', ar: 'نص أو مفتاح غير صحيح. اسم الأكاديمية دائمًا يُكتب جَوِّد.' },
} satisfies Record<string, Bilingual>

export const AUDIENCE_LABEL: Record<Audience, Bilingual> = { teacher: H.teacher, employee: H.employee }
export const STAGE_LABEL: Record<BarStage, Bilingual> = { training: H.training, probation: H.probation }
export const TYPE_LABEL: Record<BarType, Bilingual> = { normal: H.typeNormal, important: H.typeImportant }

export const ERROR_BY_CODE: Record<string, Bilingual> = {
  'COMM.HIRING_STAGE_FORBIDDEN': H.errForbidden,
  'COMM.HIRING_STAGE_INVALID': H.errInvalid,
}
