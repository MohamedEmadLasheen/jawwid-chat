import type { Bilingual } from '@/features/admin/copy'
import type { IconName } from '@/shared/components/Icon'

/**
 * The Settings page (الإعدادات): one standalone page in the main menu, five sections, each for ONE thing.
 * A section exists only because a real, working setting sits in it. Nothing about one person's pay (salary, payout method,
 * advances) and nothing about payroll at all is here: the default deductions stay on /payroll/settings.
 */
export type SettingsSectionKey = 'app-update' | 'app-top-bars' | 'finance' | 'payments' | 'contact-shield' | 'greetings'

export interface SettingsSection {
  key: SettingsSectionKey
  icon: IconName
  label: Bilingual
  /** One line: what this section is for. */
  purpose: Bilingual
  /** Super admin only (the server decides again on every request). The others are for whoever the server lets change it. */
  superAdminOnly: boolean
}

export const SETTINGS_PATH = '/settings'
export const settingsSectionPath = (key: SettingsSectionKey) => `${SETTINGS_PATH}/${key}`

export const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  {
    key: 'app-update',
    icon: 'device',
    label: { en: 'App update settings', ar: 'إعدادات تحديث التطبيق' },
    purpose: {
      en: 'The latest version in the iPhone and Android stores, and whether the update is normal or required.',
      ar: 'آخر نسخة على متجر آيفون وأندرويد، وهل التحديث عادي أو ضروري.',
    },
    superAdminOnly: true,
  },
  {
    key: 'app-top-bars',
    icon: 'notifications',
    label: { en: 'App top bars', ar: 'أشرطة أعلى التطبيق' },
    purpose: {
      en: 'The hiring-stage bar for new teachers and employees, and the celebration when their contract is done.',
      ar: 'شريط مرحلة التعيين للمعلمين والموظفين الجدد، وشاشة التهنئة لما العقد يتم.',
    },
    superAdminOnly: true,
  },
  {
    key: 'finance',
    icon: 'finance',
    label: { en: 'Finance settings', ar: 'إعدادات المالية' },
    purpose: {
      en: 'When the books start, locked months, exchange rates and money lines.',
      ar: 'بداية الدفاتر، وقفل الشهر، وأسعار الصرف، وبنود الأموال.',
    },
    superAdminOnly: true,
  },
  {
    key: 'payments',
    icon: 'card',
    label: { en: 'Payment settings', ar: 'إعدادات المدفوعات' },
    purpose: {
      en: 'Card payments, the bank account, who issues invoices, and payment reminders.',
      ar: 'الدفع بالبطاقة، والحساب البنكي، وجهة إصدار الفواتير، وتذكيرات الدفع.',
    },
    superAdminOnly: false,
  },
  {
    key: 'contact-shield',
    icon: 'shield',
    label: { en: 'Contact protection and lesson link', ar: 'حماية التواصل ورابط الحصة' },
    purpose: {
      en: 'Holds messages with phone numbers or emails, and the one lesson link everyone may send.',
      ar: 'منع الأرقام والإيميلات في الرسائل، ورابط الحصة الوحيد المسموح للجميع.',
    },
    superAdminOnly: true,
  },
  {
    key: 'greetings',
    icon: 'grants',
    label: { en: 'Greetings settings', ar: 'إعدادات التهاني' },
    purpose: {
      en: 'Turn the automatic birthday and join greetings on or off, and edit their texts.',
      ar: 'تشغيل أو إيقاف تهنئة الميلاد والانضمام التلقائية، وتعديل نصوصها.',
    },
    superAdminOnly: true,
  },
]

export function findSettingsSection(key: string | undefined): SettingsSection | undefined {
  return SETTINGS_SECTIONS.find((s) => s.key === key)
}
