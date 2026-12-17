import { useI18n } from '@/core/i18n/I18nProvider'

/** One tap switches the language. It shows the language you would switch to: "EN" in Arabic, "ع" in English. */
export function LanguageButton({ className = 'tool-btn' }: { className?: string }) {
  const { t, locale, setLocale } = useI18n()
  const label = t('shell.switchLanguageLabel')
  return (
    <button
      type="button"
      className={`${className} tool-btn--lang`}
      onClick={() => setLocale(locale === 'ar' ? 'en' : 'ar')}
      title={label}
      aria-label={label}
      lang={locale === 'ar' ? 'en' : 'ar'}
    >
      <span aria-hidden="true">{locale === 'ar' ? 'EN' : 'ع'}</span>
    </button>
  )
}
