import { useMemo } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { CalendarSummary } from './api'
import { S, dayLabel, hoursOf, useScheduleText } from './copy'
import { daysOf } from './viewState'

/** The month on a phone: one row per day with its totals across the teachers shown; a day opens it. */
export function MonthAgenda({ data, onOpenDay }: { data: CalendarSummary; onOpenDay: (day: string) => void }) {
  const tx = useScheduleText()
  const { locale, number } = useI18n()
  const totals = useMemo(() => {
    const out = new Map<string, { lessons: number; empty: number }>()
    for (const c of data.cells) {
      const t = out.get(c.day) ?? { lessons: 0, empty: 0 }
      out.set(c.day, { lessons: t.lessons + c.lessons, empty: t.empty + c.emptyMinutes })
    }
    return out
  }, [data.cells])
  return (
    <ul className="sc-agenda sc-agenda__list">
      {daysOf(data.from, data.to).map((day) => {
        const t = totals.get(day) ?? { lessons: 0, empty: 0 }
        return (
          <li key={day}>
            <button type="button" className={`sc-agenda__item sc-agenda__month${t.empty > 0 ? ' sc-agenda__month--empty' : ''}`} onClick={() => onOpenDay(day)}>
              <span className="sc-agenda__name">{dayLabel(day, locale, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
              <span className="sc-agenda__status">
                {tx(S.dayTotals, { lessons: number(t.lessons), empty: tx(S.hours, { h: hoursOf(t.empty, locale) }) })}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
