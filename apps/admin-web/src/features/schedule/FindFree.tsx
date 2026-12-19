import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { wallClock12 } from '@/core/time/academyTime'
import { Dialog } from '@/shared/components/Dialog'
import { QueryBoundary } from '@/shared/components/States'
import { calendarApi, calendarKeys, type FindFreeResult, type FoundTeacher } from './api'
import { CATEGORY_LABEL, S, WEEKDAYS, dayLabel, joinList, useScheduleText } from './copy'

/**
 * "Find a free teacher": the days, a start time and a lesson length in, the teachers who can take that weekly
 * lesson out. Free is the server's own definition (GET /calendar/find-free: inside the working hours, and no
 * lesson or pause over any of it; leave is only noted) on every chosen day for each of the next four weeks. Teachers
 * free on all the days come first; those free on only some are listed after, with the days they are free.
 */

const LENGTHS = [30, 45, 60]

function endOf(start: string, minutes: number): string {
  const total = Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5)) + minutes
  return `${String(Math.floor(total / 60) % 24).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function FindFreeDialog({ onClose }: { onClose: () => void }) {
  const tx = useScheduleText()
  const [days, setDays] = useState<number[]>([])
  const [start, setStart] = useState('15:00')
  const [minutes, setMinutes] = useState('30')
  const [asked, setAsked] = useState<Record<string, string> | null>(null)

  const minutesOk = /^\d{1,3}$/.test(minutes) && Number(minutes) >= 10 && Number(minutes) <= 240
  const ready = days.length > 0 && /^\d{2}:\d{2}$/.test(start) && minutesOk
  const result = useQuery({
    queryKey: [...calendarKeys.all, 'find-free', asked],
    queryFn: () => calendarApi.findFree(asked as Record<string, string>),
    enabled: asked !== null,
    staleTime: 0,
    gcTime: 0,
  })
  const toggle = (iso: number) => setDays((d) => (d.includes(iso) ? d.filter((x) => x !== iso) : [...d, iso]))
  const search = () => {
    if (!ready) return
    setAsked({ weekdays: [...days].sort((a, b) => a - b).join(','), start, minutes })
  }

  return (
    <Dialog title={tx(S.findTitle)} variant="sheet" onClose={onClose}>
      <form
        className="sc-find"
        onSubmit={(e) => {
          e.preventDefault()
          search()
        }}
      >
        <fieldset className="sc-find__days">
          <legend className="field__label">{tx(S.findDays)}</legend>
          <div className="sc-find__chips" role="group" aria-label={tx(S.findDays)}>
            {WEEKDAYS.map((w) => (
              <button key={w.iso} type="button" className="sc-find__day" aria-pressed={days.includes(w.iso)} aria-label={tx(w.label)} title={tx(w.label)} onClick={() => toggle(w.iso)}>
                {tx(w.short)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="sc-find__row">
          <label className="field">
            <span className="field__label">{tx(S.findStart)}</span>
            <input className="input" type="time" step={300} value={start} onChange={(e) => setStart(e.target.value)} required />
          </label>
          <label className="field">
            <span className="field__label">{tx(S.findLength)}</span>
            <input className="input" type="number" inputMode="numeric" min={10} max={240} step={5} value={minutes} onChange={(e) => setMinutes(e.target.value)} required />
          </label>
        </div>
        <div className="sc-find__chips" role="group" aria-label={tx(S.findLength)}>
          {LENGTHS.map((m) => (
            <button key={m} type="button" className="sc-find__len" aria-pressed={minutes === String(m)} onClick={() => setMinutes(String(m))}>
              {tx(S.findMinutes, { n: String(m) })}
            </button>
          ))}
        </div>
        <button type="submit" className="btn btn--primary sc-find__go" disabled={!ready}>
          {tx(S.findGo)}
        </button>
      </form>
      {asked && (
        <div className="sc-find__results" aria-live="polite">
          <QueryBoundary isLoading={result.isLoading} error={result.error} onRetry={() => void result.refetch()}>
            {result.data && <FindResults data={result.data} onPick={onClose} />}
          </QueryBoundary>
        </div>
      )}
    </Dialog>
  )
}

function FindResults({ data, onPick }: { data: FindFreeResult; onPick: () => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const all = data.teachers.filter((t) => t.freeAll)
  const some = data.teachers.filter((t) => !t.freeAll)
  const slot = `${wallClock12(data.start, locale)} – ${wallClock12(endOf(data.start, data.minutes), locale)}`
  const dayNames = (isos: number[]) => joinList(isos.map((i) => tx(WEEKDAYS.find((w) => w.iso === i)!.short)), locale)
  const first = Object.values(data.occurrences).flat().sort()[0] ?? ''
  if (data.teachers.length === 0) return <p className="sc-hint" role="status">{tx(S.findNone)}</p>

  const row = (t: FoundTeacher) => {
    const freeDay = Object.entries(data.occurrences).filter(([wd]) => t.freeWeekdays.includes(Number(wd))).flatMap(([, d]) => d).sort()[0] ?? first
    const busyDays = data.weekdays.filter((d) => !t.freeWeekdays.includes(d))
    // A few busy dates are named; many are said as the weekdays they fall on.
    const busy =
      t.busyDates.length > 0 && t.busyDates.length <= 4
        ? joinList(t.busyDates.map((d) => dayLabel(d, locale, { day: 'numeric', month: 'short' })), locale)
        : dayNames(busyDays)
    return (
      <li key={t.id} className="sc-find__item">
        <div className="sc-find__who">
          <strong dir="auto">{t.name}</strong>
          <span className="sc-find__cat">{tx(CATEGORY_LABEL[t.category as keyof typeof CATEGORY_LABEL] ?? CATEGORY_LABEL.unset)}</span>
        </div>
        <div className="sc-find__slot">
          <span className="sc-find__free">
            {t.freeWeekdays.length > 0 ? `${dayNames(t.freeWeekdays)} · ${slot}` : `${slot} · ${tx(S.findMost, { n: String(t.freeCount), total: String(t.total) })}`}
          </span>
          {!t.freeAll && <span className="sc-find__busy">{tx(S.findBusy, { days: busy })}</span>}
          {(t.leaveDates?.length ?? 0) > 0 && (
            <span className="sc-find__busy" data-testid="leave-note">
              {tx(S.findLeave, { days: joinList(t.leaveDates!.map((d) => dayLabel(d, locale, { day: 'numeric', month: 'short' })), locale) })}
            </span>
          )}
        </div>
        <Link className="btn btn--sm" to={`/schedule?view=week&date=${freeDay}&teacherIds=${encodeURIComponent(t.id)}`} onClick={onPick}>
          {tx(S.findOpen)}
        </Link>
      </li>
    )
  }
  return (
    <>
      <p className="sc-hint">
        {tx(S.findWindow, { from: dayLabel(first, locale, { day: 'numeric', month: 'short' }), weeks: String(data.weeks) })}
      </p>
      <section aria-label={tx(S.findAll)}>
        <h3 className="sc-find__title">{tx(S.findAll)} <span className="sc-find__count">{all.length}</span></h3>
        {all.length === 0 ? <p className="sc-hint">{tx(S.findNoneAll)}</p> : <ul className="sc-find__list">{all.map(row)}</ul>}
      </section>
      {some.length > 0 && (
        <section aria-label={tx(S.findSome)}>
          <h3 className="sc-find__title">{tx(S.findSome)} <span className="sc-find__count">{some.length}</span></h3>
          <ul className="sc-find__list">{some.map(row)}</ul>
        </section>
      )}
    </>
  )
}
