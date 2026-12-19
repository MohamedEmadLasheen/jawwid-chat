import { useI18n } from '@/core/i18n/I18nProvider'
import { moneyParts } from '@/features/instalments/copy'
import type { MoneyText } from './slipRows'

/** An amount as one piece of text, for a sentence or the image: "1,234.50 EGP". */
export function useMoneyText(): MoneyText {
  const { locale } = useI18n()
  return (minor, currency) => {
    const { number, unit } = moneyParts(minor, currency, locale)
    return `${number} ${unit}`
  }
}

export function useDateText(): (iso: string | null) => string {
  const { locale } = useI18n()
  return (iso) => (iso ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-EG-u-nu-latn' : 'en-GB', { dateStyle: 'medium' }).format(new Date(iso)) : '')
}
