import { useId } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { SearchableSelect } from '@/shared/components/SearchableSelect'
import { WEEKDAY } from '@/features/trials/copy'
import { RS, useRs } from './copy'
import './subjects-editor.css'

export type TimeRow = { weekday: string; time: string }
export const emptyTimeRow = (): TimeRow => ({ weekday: '', time: '' })
const filled = (v: string) => v.trim() !== ''
/** HH:MM on a 5-minute step, as the server wants (a lesson starts at :00, :05, :10 ...). */
const validTime = (v: string) => /^([01]\d|2[0-3]):[0-5][05]$/.test(v)

/** Rows with a day or an hour typed; a row with only one of them is wrong. A subject needs at least one complete row. */
export function timesProblems(rows: TimeRow[]): { missing: boolean; bad: number[] } {
  const bad: number[] = []
  rows.forEach((x, j) => {
    if (!filled(x.weekday) || !validTime(x.time)) bad.push(j)
  })
  const typed = rows.filter((x) => filled(x.weekday) || filled(x.time))
  return { missing: typed.length === 0, bad: bad.filter((j) => filled(rows[j]!.weekday) || filled(rows[j]!.time)) }
}

export function toTimes(rows: TimeRow[]): Array<{ weekday: number; time: string }> {
  return rows.filter((x) => filled(x.weekday) && validTime(x.time)).map((x) => ({ weekday: Number(x.weekday), time: x.time }))
}

/**
 * The weekly days and hours of ONE subject, and the length of a lesson -- the times the group opens and closes on and the lessons
 * are made at (PD-102). The same rows the registration form uses (`rs__slot`).
 */
export function WeeklyTimesFields({
  rows,
  onChange,
  duration,
  onDuration,
  missing,
  badRows,
}: {
  rows: TimeRow[]
  onChange: (next: TimeRow[]) => void
  duration: string
  onDuration: (v: string) => void
  missing: boolean
  badRows: number[]
}) {
  const { locale } = useI18n()
  const t = useRs()
  const uid = useId()
  const set = (j: number, patch: Partial<TimeRow>) => onChange(rows.map((y, i) => (i === j ? { ...y, ...patch } : y)))
  return (
    <div className="rs__times" role="group" aria-label={t(RS.schedule)}>
      <span className="field__label">{t(RS.schedule)}</span>
      {rows.map((x, j) => (
        <div className="rs__slot" key={j}>
          <SearchableSelect className="select" aria-label={t(RS.weekday)} value={x.weekday} aria-invalid={badRows.includes(j)} onValueChange={(v) => set(j, { weekday: v })}>
            <option value="">{t(RS.weekday)}</option>
            {[6, 7, 1, 2, 3, 4, 5].map((d) => (
              <option key={d} value={d}>{locale === 'ar' ? WEEKDAY[d]!.ar : WEEKDAY[d]!.en}</option>
            ))}
          </SearchableSelect>
          <input className="input" type="time" step={300} dir="ltr" aria-label={t(RS.time)} value={x.time} aria-invalid={badRows.includes(j)} onChange={(e) => set(j, { time: e.target.value })} />
          {rows.length > 1 && (
            <button type="button" className="btn btn--sm btn--ghost" onClick={() => onChange(rows.filter((_, i) => i !== j))}>{t(RS.removeTime)}</button>
          )}
        </div>
      ))}
      {rows.length < 14 && (
        <button type="button" className="btn btn--sm" onClick={() => onChange([...rows, { weekday: '', time: rows.at(-1)?.time ?? '' }])}>{t(RS.addTime)}</button>
      )}
      {(missing || badRows.length > 0) && <span className="field__error" role="alert">{t(RS.timesRequired)}</span>}
      <div className="field">
        <label className="field__label" htmlFor={`${uid}-len`}>{t(RS.lessonLength)}</label>
        <input id={`${uid}-len`} className="input" type="number" inputMode="numeric" dir="ltr" min={15} max={240} step={5} value={duration} onChange={(e) => onDuration(e.target.value)} />
      </div>
    </div>
  )
}
