import type { Bilingual } from '@/features/admin/copy'
import type { UpdatePlatform, UpdateType } from './api'

/** The app-update card's words, in both languages. Arabic is the primary voice. */
export const U = {
  title: { en: 'App update notice', ar: 'تنبيه تحديث التطبيق' },
  help: {
    en: 'Tell people a newer version is live in the store. Leave the version empty for no notice. Changes reach the apps without a new build and can be switched back at any time.',
    ar: 'نبّه المستخدمين بوجود نسخة أحدث على المتجر. اترك رقم النسخة فارغًا لإيقاف التنبيه. يصل التغيير إلى التطبيقات دون نسخة جديدة، ويمكن التراجع عنه في أي وقت.',
  },
  storeHint: {
    en: 'Save the number only after that version can be downloaded from the store. Saved too early, people tap Update and find nothing new.',
    ar: 'احفظ الرقم بعد ما النسخة تبقى متاحة للتحميل من المتجر فعلًا. لو حفظته قبل كده، الناس هتدوس «حدّث» ومش هتلاقي نسخة جديدة.',
  },
  versionLabel: { en: 'Latest version in the store', ar: 'آخر نسخة على المتجر' },
  versionHint: { en: 'For example 1.0.3', ar: 'مثال: 1.0.3' },
  typeLabel: { en: 'Type', ar: 'النوع' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  saved: { en: 'Saved.', ar: 'تم الحفظ.' },
  errVersion: { en: 'Enter a version like 1.0.3, or leave it empty.', ar: 'اكتب رقم نسخة مثل 1.0.3، أو اتركه فارغًا.' },
  errForbidden: { en: 'Only the super admin may change this.', ar: 'هذا الإعداد للمدير العام فقط.' },
  errInvalid: { en: 'The version or the type is not valid.', ar: 'رقم النسخة أو النوع غير صحيح.' },
  confirmTitle: { en: 'Make this update required?', ar: 'جعل التحديث ضروريًا؟' },
  confirmBody: {
    en: 'Everyone on {platform} with an older version than {version} will see a full screen and must update to continue.',
    ar: 'كل من يستخدم {platform} بنسخة أقدم من {version} ستظهر له شاشة كاملة، ويجب أن يحدّث التطبيق ليكمل.',
  },
  confirm: { en: 'Yes, make it required', ar: 'نعم، اجعله ضروريًا' },
  cancel: { en: 'Cancel', ar: 'إلغاء' },
} satisfies Record<string, Bilingual>

export const PLATFORM_LABEL: Record<UpdatePlatform, Bilingual> = {
  ios: { en: 'iPhone', ar: 'آيفون' },
  android: { en: 'Android', ar: 'أندرويد' },
}

export const TYPE_LABEL: Record<UpdateType, Bilingual> = {
  normal: { en: 'Normal', ar: 'عادي' },
  required: { en: 'Required', ar: 'ضروري' },
}

export const ERROR_BY_CODE: Record<string, Bilingual> = {
  'COMM.APP_UPDATE_FORBIDDEN': U.errForbidden,
  'COMM.APP_UPDATE_INVALID': U.errInvalid,
}
