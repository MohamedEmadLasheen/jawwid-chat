import { useMemo, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { academyWallClockToIso, clock12In } from '@/core/time/academyTime'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import type { CalendarWindow, Supervisor } from './api'
import { OUTCOME_LABEL, S, STATUS_LABEL, dayLabel, lessonsCount, useScheduleText } from './copy'
import { swatchClass } from './palette'
import { hoursOf, summarize, type PersonLoad, type StateKey } from './summaryModel'

/**
 * The day summary (owner, 2026-12-19): what the day holds at a glance -- lessons and hours, their states, who carries
 * the load (supervisors, teachers), and a few extras. It reads the lessons already loaded, so it follows the day (or
 * week) and every filter; see summaryModel.ts for what counts.
 */

const TOP = 5

export function DaySummaryButton({ onClick }: { onClick: () => void }) {
  const tx = useScheduleText()
  return (
    <button type="button" className="btn btn--sm btn--primary sc-db-tool" aria-haspopup="dialog" onClick={onClick}>
      <Icon name="chartPie" size={16} />
      {tx(S.daySummary)}
    </button>
  )
}

export function DaySummaryDialog({
  data,
  supervisors,
  zone,
  now,
  isToday,
  onClose,
}: {
  data: CalendarWindow
  supervisors: Supervisor[]
  /** The board's display zone, for the busiest half hour's clock. */
  zone: string
  now: string
  isToday: boolean
  onClose: () => void
}) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const [allTeachers, setAllTeachers] = useState(false)
  const sum = useMemo(() => summarize(data, supervisors, now, isToday), [data, supervisors, now, isToday])
  const oneDay = sumDays(data) <= 1
  const hours = (m: number) => tx(S.sumHoursUnit, { n: hoursOf(m) })
  const stateLabel = (st: StateKey) => tx(st.kind === 'outcome' ? (OUTCOME_LABEL[st.key] ?? { en: st.key, ar: st.key }) : st.key === 'trial' ? STATUS_LABEL.trial : S.sumStateActive)

  const peakTime = sum.peak
    ? (() => {
        const iso = academyWallClockToIso(sum.peak.date, `${String(Math.floor(sum.peak.minute / 60)).padStart(2, '0')}:${String(sum.peak.minute % 60).padStart(2, '0')}`)
        const clock = iso ? clock12In(iso, zone, locale) : ''
        return oneDay ? clock : `${dayLabel(sum.peak.date, locale, { weekday: 'short', day: 'numeric', month: 'short' })} ${clock}`
      })()
    : null

  const rows = (list: PersonLoad[], supervisorsList: boolean, max: number) => {
    const top = list[0]?.minutes || 1
    return (
      <ul className="sc-sum__list">
        {list.slice(0, max).map((p) => (
          <li key={p.id || 'none'} className="sc-sum__row">
            <span className="sc-sum__who">
              {supervisorsList && <span className={`sc-dot ${swatchClass(p.colorKey)}`} aria-hidden="true" />}
              <span className="sc-sum__name" dir="auto">{p.name || tx(S.sumNoSupervisor)}</span>
            </span>
            <span className="sc-sum__nums">
              <strong>{p.lessons}</strong>
              <span>{hours(p.minutes)}</span>
            </span>
            <span className="sc-sum__bar" aria-hidden="true"><span style={{ inlineSize: `${Math.max(4, (p.minutes / top) * 100)}%` }} /></span>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Dialog title={tx(oneDay ? S.summaryTitleDay : S.summaryTitleRange)} variant="sheet" onClose={onClose}>
      <div className="sc-sum">
        <p className="sc-hint">{tx(S.sumScope)}</p>
        {sum.lessons === 0 ? (
          <p className="sc-hint" role="status">{tx(S.sumEmpty)}</p>
        ) : (
          <>
            <dl className="sc-sum__totals">
              <div>
                <dt>{tx(S.sumLessons)}</dt>
                <dd data-testid="sum-lessons">{sum.lessons}</dd>
              </div>
              <div>
                <dt>{tx(S.sumHours)}</dt>
                <dd data-testid="sum-hours">{hours(sum.minutes)}</dd>
              </div>
              <div title={tx(S.sumDeliveredHint)}>
                <dt>{tx(S.sumDelivered)}</dt>
                <dd data-testid="sum-delivered">{hours(sum.deliveredMinutes)}</dd>
              </div>
            </dl>

            <section className="sc-sum__sec" aria-label={tx(S.sumStates)}>
              <h3 className="sc-sum__h">{tx(S.sumStates)}</h3>
              <ul className="sc-sum__states">
                {sum.states.map((s) => (
                  <li key={`${s.state.kind}:${s.state.key}`} className="sc-sum__state">
                    <span>{stateLabel(s.state)}</span>
                    <strong>{s.lessons}</strong>
                  </li>
                ))}
              </ul>
              {sum.makeup > 0 && <p className="sc-hint">{tx(S.sumMakeup)}: {sum.makeup}</p>}
              {sum.heldBack > 0 && <p className="sc-hint">{tx(S.sumHeldBack, { n: String(sum.heldBack) })}</p>}
            </section>

            {sum.supervisors.length > 0 && (
              <section className="sc-sum__sec" aria-label={tx(S.sumSupervisors)}>
                <h3 className="sc-sum__h">{tx(S.sumSupervisors)} <span className="sc-sum__sub">{tx(S.sumBusiestFirst)}</span></h3>
                {rows(sum.supervisors, true, sum.supervisors.length)}
              </section>
            )}

            <section className="sc-sum__sec" aria-label={tx(S.sumTeachers)}>
              <h3 className="sc-sum__h">{tx(S.sumTeachers)} <span className="sc-sum__sub">{tx(S.sumBusiestFirst)}</span></h3>
              {rows(sum.teachers, false, allTeachers ? sum.teachers.length : TOP)}
              {sum.teachers.length > TOP && (
                <button type="button" className="btn btn--sm sc-sum__more" aria-expanded={allTeachers} onClick={() => setAllTeachers((v) => !v)}>
                  {allTeachers ? tx(S.sumShowLess) : tx(S.sumShowAll, { n: String(sum.teachers.length) })}
                </button>
              )}
            </section>

            <section className="sc-sum__sec" aria-label={tx(S.sumMore)}>
              <h3 className="sc-sum__h">{tx(S.sumMore)}</h3>
              <dl className="sc-sum__facts">
                {sum.peak && peakTime && (
                  <div>
                    <dt>{tx(S.sumPeak)}</dt>
                    <dd>{tx(S.sumPeakValue, { time: peakTime, n: lessonsCount(sum.peak.lessons, locale) })}</dd>
                  </div>
                )}
                <div>
                  <dt>{tx(S.sumWorking)}</dt>
                  <dd>{tx(S.sumWorkingValue, { n: String(sum.working), idle: String(sum.workingIdle) })}</dd>
                </div>
                {sum.passed !== null && sum.upcoming !== null && (
                  <div>
                    <dt>{tx(S.sumPassed)}</dt>
                    <dd>{tx(S.sumPassedValue, { done: String(sum.passed), left: String(sum.upcoming) })}</dd>
                  </div>
                )}
              </dl>
            </section>
          </>
        )}
      </div>
    </Dialog>
  )
}

/** How many academy days the window spans (a day view is one). */
function sumDays(data: CalendarWindow): number {
  return Math.round((Date.parse(`${data.to}T00:00:00Z`) - Date.parse(`${data.from}T00:00:00Z`)) / 86400000)
}
