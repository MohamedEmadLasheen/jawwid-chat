import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useI18n } from '@/core/i18n/I18nProvider'
import { DISPLAY_ZONES, wallClock12, zoneShiftMinutes } from '@/core/time/academyTime'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import { QueryBoundary } from '@/shared/components/States'
import { calendarApi, calendarKeys } from './api'
import { DAY_MIN } from './boardModel'
import { CATEGORY_LABEL, S, WEEKDAYS, dayLabel, useScheduleText } from './copy'
import { isoWeekday } from './viewState'

/**
 * The day board's tools (owner, 2026-12-19): hide teachers with no lessons, zoom (compact or detailed), the clock's
 * zone (display only) and "who is free at": a start time and a length in, the teachers free for all of it out, by
 * the server's own find-free. The lesson-count strip is part of the board itself.
 */

export function BoardTools({
  hideEmpty,
  onHideEmpty,
  detailed,
  onDetailed,
  zone,
  onZone,
  day,
  now,
  onPick,
}: {
  hideEmpty: boolean
  onHideEmpty: (v: boolean) => void
  detailed: boolean
  onDetailed: (v: boolean) => void
  zone: string
  onZone: (zone: string) => void
  day: string
  now: string
  onPick: (teacherId: string) => void
}) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const [open, setOpen] = useState(false)
  return (
    <div className="sc-db-tools" role="toolbar" aria-label={tx(S.boardTools)}>
      <button type="button" className="btn btn--sm sc-db-tool" aria-pressed={hideEmpty} title={tx(S.hideEmpty)} onClick={() => onHideEmpty(!hideEmpty)}>
        <Icon name="rows" size={16} />
        {tx(S.hideEmptyShort)}
      </button>
      <div className="switch sc-views sc-db-zoom" role="group" aria-label={tx(S.zoom)}>
        <button type="button" className="sc-view" aria-pressed={!detailed} onClick={() => onDetailed(false)}>{tx(S.zoomCompact)}</button>
        <button type="button" className="sc-view" aria-pressed={detailed} onClick={() => onDetailed(true)}>{tx(S.zoomDetailed)}</button>
      </div>
      <label className="sc-db-zone" title={tx(S.zoneDisplayOnly)}>
        <span className="sr-only">{tx(S.zoneLabel)}</span>
        <Icon name="clock" size={16} />
        <select className="input sc-db-zone__select" aria-label={tx(S.zoneLabel)} value={zone} onChange={(e) => onZone(e.target.value)}>
          {DISPLAY_ZONES.map((z) => (
            <option key={z.zone} value={z.zone}>{locale === 'ar' ? z.ar : z.en}</option>
          ))}
        </select>
      </label>
      <button type="button" className="btn btn--sm btn--primary sc-db-tool" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <Icon name="search" size={16} />
        {tx(S.whoFree)}
      </button>
      {open && <WhoFreeDialog day={day} zone={zone} now={now} onClose={() => setOpen(false)} onPick={(id) => { setOpen(false); onPick(id) }} />}
    </div>
  )
}

const LENGTHS = [30, 45, 60]

/** "HH:MM" of a display-zone time, as the academy's minute of the day (the board shows one academy day). */
export function toAcademyMinute(hhmm: string, shift: number): number {
  const t = Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5))
  return (((t - shift) % DAY_MIN) + DAY_MIN) % DAY_MIN
}

/** Minutes since midnight of an instant on a zone's wall clock. */
function wallMinutes(iso: string, zone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso))
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
  return (n('hour') % 24) * 60 + n('minute')
}

const clockOf = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`

function WhoFreeDialog({ day, zone, now, onClose, onPick }: { day: string; zone: string; now: string; onClose: () => void; onPick: (id: string) => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const shift = useMemo(() => zoneShiftMinutes(zone, day), [zone, day])
  const zoneName = (() => {
    const z = DISPLAY_ZONES.find((d) => d.zone === zone)
    return z ? (locale === 'ar' ? z.ar : z.en) : zone
  })()
  // The next half hour on the board's clock.
  const [start, setStart] = useState(() => clockOf(Math.min(1410, Math.ceil((wallMinutes(now, zone) + 1) / 30) * 30) % DAY_MIN))
  const [minutes, setMinutes] = useState('30')
  const [asked, setAsked] = useState<Record<string, string> | null>(null)
  const minutesOk = /^\d{1,3}$/.test(minutes) && Number(minutes) >= 10 && Number(minutes) <= 240
  const academyMin = /^\d{2}:\d{2}$/.test(start) ? toAcademyMinute(start, shift) : null
  const ready = academyMin !== null && minutesOk && academyMin + Number(minutes) <= DAY_MIN
  const weekday = isoWeekday(day)
  const result = useQuery({
    queryKey: [...calendarKeys.all, 'find-free', asked],
    queryFn: () => calendarApi.findFree(asked as Record<string, string>),
    enabled: asked !== null,
    staleTime: 0,
    gcTime: 0,
  })
  const search = () => {
    if (!ready || academyMin === null) return
    setAsked({ weekdays: String(weekday), start: clockOf(academyMin), minutes, weeks: '1' })
  }
  const date = result.data?.occurrences[String(weekday)]?.[0]
  const free = (result.data?.teachers ?? []).filter((t) => t.freeAll)
  const dayName = tx(WEEKDAYS.find((w) => w.iso === weekday)!.label)

  return (
    <Dialog title={tx(S.whoFreeTitle)} variant="sheet" onClose={onClose}>
      <form className="sc-find" onSubmit={(e) => { e.preventDefault(); search() }}>
        <p className="sc-hint">{tx(S.whoFreeHint, { zone: zoneName })}</p>
        <div className="sc-find__row">
          <label className="field">
            <span className="field__label">{tx(S.findStart)}</span>
            <input className="input" type="time" step={900} value={start} onChange={(e) => setStart(e.target.value)} required />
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
        <button type="submit" className="btn btn--primary sc-find__go" disabled={!ready}>{tx(S.whoFreeGo)}</button>
      </form>
      {asked && (
        <div className="sc-find__results" aria-live="polite">
          <QueryBoundary isLoading={result.isLoading} error={result.error} onRetry={() => void result.refetch()}>
            {result.data && (
              <>
                {date && date !== day && <p className="sc-hint">{tx(S.whoFreeNext, { day: dayName, date: dayLabel(date, locale, { day: 'numeric', month: 'short' }) })}</p>}
                {free.length === 0 ? (
                  <p className="sc-hint" role="status">{tx(S.whoFreeNone)}</p>
                ) : (
                  <ul className="sc-find__list">
                    {free.map((t) => (
                      <li key={t.id} className="sc-find__item">
                        <div className="sc-find__who">
                          <strong dir="auto">{t.name}</strong>
                          <span className="sc-find__cat">{tx(CATEGORY_LABEL[t.category])}</span>
                        </div>
                        <div className="sc-find__slot">
                          <span className="sc-find__free">{wallClock12(start, locale)}</span>
                        </div>
                        <button type="button" className="btn btn--sm" onClick={() => onPick(t.id)}>{tx(S.whoFreeShow)}</button>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </QueryBoundary>
        </div>
      )}
    </Dialog>
  )
}
