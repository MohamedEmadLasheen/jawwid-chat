import { useCallback } from 'react'
import { countLabel } from '@/core/i18n/counts'
import { useI18n } from '@/core/i18n/I18nProvider'
import { CLASSES, HOURS_LONG } from './copy'

/** Counted phrases in the reader's language: "4 classes", "2 hours" (scheduled length, never rounded to whole). */
export function useCounts() {
  const { locale, number } = useI18n()
  const hours = useCallback(
    (minutes: number) => {
      const h = Math.round((minutes / 60) * 10) / 10
      return countLabel(h, number(h), HOURS_LONG, locale)
    },
    [locale, number],
  )
  /** The compact figure of a table cell: "12.5". */
  const hoursFigure = useCallback((minutes: number) => number(Math.round((minutes / 60) * 10) / 10), [number])
  const classes = useCallback((n: number) => countLabel(n, number(n), CLASSES, locale), [locale, number])
  const minutesText = useCallback((m: number) => (locale === 'ar' ? `${number(m)} دقيقة` : `${number(m)} min`), [locale, number])
  return { hours, hoursFigure, classes, minutesText, number }
}
