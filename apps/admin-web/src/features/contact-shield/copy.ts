import type { Bilingual } from '@/features/admin/copy'
import type { ShieldMode } from './api'

/** PD-79: the settings card's words. Arabic first. */
export const CS = {
  title: { en: 'Contact data protection', ar: 'حماية بيانات التواصل' },
  help: {
    en: 'Stops phone numbers, e-mails, app handles and outside links from leaving Jawwid Chat.',
    ar: 'تمنع خروج أرقام الهواتف والبريد الإلكتروني وحسابات التطبيقات والروابط الخارجية من محادثات جَوِّد.',
  },
  mode: { en: 'Mode', ar: 'الوضع' },
  allowlistTitle: { en: 'Allowed contacts', ar: 'جهات التواصل المسموح بها' },
  allowlistHelp: { en: 'These are never held.', ar: 'هذه لا تُحجز أبدًا.' },
  emails: { en: 'E-mail addresses', ar: 'عناوين البريد الإلكتروني' },
  phones: { en: 'Phone numbers', ar: 'أرقام الهواتف' },
  addEmail: { en: 'Add an e-mail address', ar: 'أضف بريدًا إلكترونيًا' },
  addPhone: { en: 'Add a phone number', ar: 'أضف رقم هاتف' },
  add: { en: 'Add', ar: 'إضافة' },
  remove: { en: 'Remove', ar: 'حذف' },
  none: { en: 'None yet.', ar: 'لا يوجد بعد.' },
  lessonLink: { en: 'Lesson link', ar: 'رابط الحصة' },
  lessonLinkHelp: {
    en: 'The one link everyone may send. Each chat can have its own.',
    ar: 'الرابط الوحيد المسموح للجميع بإرساله. ويمكن لكل محادثة أن يكون لها رابطها الخاص.',
  },
  badEmail: { en: 'Enter a valid e-mail address.', ar: 'اكتب بريدًا إلكترونيًا صحيحًا.' },
  badPhone: { en: 'Enter a valid phone number.', ar: 'اكتب رقم هاتف صحيحًا.' },
  badLink: { en: 'Enter a valid link starting with https://', ar: 'اكتب رابطًا صحيحًا يبدأ بـ https://' },
  save: { en: 'Save', ar: 'حفظ' },
  saving: { en: 'Saving…', ar: 'جارٍ الحفظ…' },
  saved: { en: 'Saved.', ar: 'تم الحفظ.' },
  failed: { en: 'Could not save. Try again.', ar: 'تعذّر الحفظ. حاول مرة أخرى.' },
  loadFailed: { en: 'Could not load the settings.', ar: 'تعذّر تحميل الإعدادات.' },
} satisfies Record<string, Bilingual>

export const MODE: Record<ShieldMode, { label: Bilingual; hint: Bilingual }> = {
  off: {
    label: { en: 'Off', ar: 'متوقف' },
    hint: { en: 'Nothing is checked; chats work as before.', ar: 'لا يُفحص شيء، وتعمل المحادثات كما كانت.' },
  },
  monitor: {
    label: { en: 'Monitor', ar: 'مراقبة' },
    hint: {
      en: 'Messages are checked and logged, but always delivered.',
      ar: 'تُفحص الرسائل وتُسجَّل، لكنها تصل دائمًا.',
    },
  },
  enforce: {
    label: { en: 'Enforce', ar: 'تطبيق' },
    hint: {
      en: 'A message with contact data is held until management decides.',
      ar: 'الرسالة التي فيها بيانات تواصل تُحجز حتى تقرر الإدارة.',
    },
  },
}
