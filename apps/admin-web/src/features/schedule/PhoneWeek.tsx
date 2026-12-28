import { useMemo, type CSSProperties } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { wallClock12 } from '@/core/time/academyTime'
import type { CalendarLesson, CalendarWindow, Interval } from './api'
import { S, WEEKDAYS, dayLabel, useScheduleText } from './copy'
import { dayOfLesson, type Findings } from './issues'
import { LessonMarks, DAY_HOUR_PX, backLabel, clockShort, hourRange, lessonClasses, groupOf, lessonLabel, lessonName, shortName } from './Timeline'
import { daysOf, isoWeekday, minuteOfDay } from './viewState'

/** One column is half an hour: the same width as on the desktop day (DAY_HOUR_PX is an hour). */
const SLOT_MIN = 30
const SLOT_PX = DAY_HOUR_PX / 2
/** The height of one lane of lessons inside a day's row. */
const LANE_PX = 64
/** The sticky day column. */
const HEAD_PX = 64

/**
 * The week on a phone (owner, 2026-12-17): the desktop day turned on its side and stacked. Days are rows
 * (all seven, scrolled down), half-hour times are columns across the top, and a lesson is a box that starts at
 * its time and is as wide as it is long. The day column stays put while the grid scrolls sideways and the
 * time header stays put while it scrolls down. Positions use inset-inline-start, so dir="rtl" mirrors the
 * whole grid (day column on the right, time running right to left) with no second layout. The desktop board
 * is untouched.
 */
export function PhoneWeek({ data, findings, today, onLesson }: { data: CalendarWindow; findings: Findings; today: string; onLesson: (l: CalendarLesson) => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const days = useMemo(() => daysOf(data.from, data.to), [data.from, data.to])
  const { lo, hi } = useMemo(() => hourRange(data.days, data.lessons), [data.days, data.lessons])
  const slots = Math.max(1, Math.round((hi - lo) / SLOT_MIN))
  const teacherOf = useMemo(() => new Map(data.teachers.map((t) => [t.id, t.name])), [data.teachers])

  const byDay = useMemo(() => {
    const m = new Map<string, CalendarLesson[]>()
    for (const l of data.lessons) {
      // With a student or family filter, the teacher's other bookings are not this week's story.
      if (data.lessonFilter && !l.matches) continue
      const d = dayOfLesson(l)
      m.set(d, [...(m.get(d) ?? []), l])
    }
    for (const list of m.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt) || a.endsAt.localeCompare(b.endsAt))
    return m
  }, [data.lessons, data.lessonFilter])

  // The server's empty stretches, as one set of bands per day.
  const freeByDay = useMemo(() => {
    const m = new Map<string, Array<[number, number]>>()
    for (const d of data.days) {
      for (const [a, b] of [...d.empty, ...d.free] as Interval[]) {
        const list = m.get(d.day) ?? []
        list.push([minuteOfDay(a, d.day), minuteOfDay(b, d.day)])
        m.set(d.day, list)
      }
    }
    for (const [d, list] of m) m.set(d, mergeSpans(list))
    return m
  }, [data.days])

  const px = (minute: number) => ((minute - lo) / SLOT_MIN) * SLOT_PX
  const grid = { '--pwg-slot': `${SLOT_PX}px`, '--pwg-head': `${HEAD_PX}px`, '--pwg-w': `${slots * SLOT_PX}px` } as CSSProperties
  const slotLabels = Array.from({ length: slots }, (_, i) => clockParts(lo + i * SLOT_MIN, locale))

  return (
    <div className="sc-pwg">
      <div className="sc-pwg__grid" role="table" aria-label={tx(S.weekDays)} style={grid}>
        <div className="sc-pwg__row sc-pwg__row--axis" role="row">
          <div className="sc-pwg__corner" role="columnheader">
            <span className="sr-only">{tx(S.weekDays)}</span>
          </div>
          <div className="sc-pwg__axis" role="presentation">
            {slotLabels.map((t, i) => (
              <span key={i} role="columnheader" className={`sc-pwg__tick${t.minute === '00' ? ' sc-pwg__tick--hour' : ''}`}>
                <bdi className="sc-pwg__time">{t.clock}</bdi>
                {(t.minute === '00' || i === 0) && <bdi className="sc-pwg__period" aria-hidden="true">{t.period}</bdi>}
              </span>
            ))}
          </div>
        </div>
        {days.map((d) => {
          const list = byDay.get(d) ?? []
          const heading = dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })
          const lanes = layLanes(list)
          const laneCount = list.length > 0 ? Math.max(...lanes.values()) + 1 : 1
          const isToday = d === today
          const w = WEEKDAYS.find((x) => x.iso === isoWeekday(d))!
          return (
            <div key={d} className={`sc-pwg__row${isToday ? ' sc-pwg__row--today' : ''}`} role="row" aria-label={heading} data-day={d}>
              <div className="sc-pwg__day" role="rowheader" aria-current={isToday ? 'date' : undefined} title={heading}>
                <span className="sc-pwg__dayname" aria-hidden="true">{tx(w.short)}</span>
                <span className="sc-pwg__daynum" aria-hidden="true">{Number(d.slice(8))}</span>
                <span className="sr-only">{heading}{isToday ? `, ${tx(S.todayMark)}` : ''}</span>
              </div>
              <div className="sc-pwg__track" role="cell" style={{ blockSize: `${laneCount * LANE_PX}px` }}>
                {(freeByDay.get(d) ?? []).map(([a, b]) => {
                  const from = Math.max(lo, a)
                  const to = Math.min(hi, b)
                  return to > from ? <span key={`${a}-${b}`} className="sc-empty sc-pwg__free" style={{ insetInlineStart: `${px(from)}px`, inlineSize: `${px(to) - px(from)}px` }} aria-hidden="true" /> : null
                })}
                {list.length === 0 && <span className="sc-pwg__none">{tx(S.noLessonsDay)}</span>}
                {list.map((l) => {
                  const a = Math.max(lo, minuteOfDay(l.startsAt, d))
                  const b = Math.min(hi, minuteOfDay(l.endsAt, d))
                  if (b <= a) return null
                  const clash = findings.clashing.has(l.id)
                  const uncovered = findings.uncovered.has(l.id)
                  // The teacher's name is on the box (owner, 2026-12-17), so it is always in the spoken label too.
                  const teacher = teacherOf.get(l.teacherId)
                  const label = [lessonLabel(l, tx, locale, false, { clash, uncovered }), teacher].filter(Boolean).join(', ')
                  const box: CSSProperties = {
                    insetInlineStart: `${px(a)}px`,
                    inlineSize: `${px(b) - px(a)}px`,
                    insetBlockStart: `${(lanes.get(l.id) ?? 0) * LANE_PX + 4}px`,
                    blockSize: `${LANE_PX - 8}px`,
                  }
                  return (
                    <button
                      key={l.id}
                      type="button"
                      className={`${lessonClasses(l, { miss: false, past: false, clash, uncovered })}${l.anonymous ? ' sc-lesson--anon' : ''} sc-pwg__lesson`}
                      style={box}
                      title={label}
                      aria-label={label}
                      data-lesson={l.id}
                      onClick={() => onLesson(l)}
                    >
                      {/* Another supervisor's child: time and colour only, never a name. */}
                      {!l.anonymous && (
                        <span className="sc-lesson__name">
                          <bdi className="sc-lesson__full">{lessonName(l, tx, locale)}</bdi>
                          <bdi className="sc-lesson__short" aria-hidden="true">{groupOf(l) ? `${shortName(groupOf(l)!.name)} ${groupOf(l)!.count}` : shortName(lessonName(l, tx, locale))}</bdi>
                        </span>
                      )}
                      <span className="sc-lesson__line">
                        <LessonMarks l={l} size={12} />
                        <span className="sc-lesson__time">{clockShort(l.startsAt)}</span>
                        {backLabel(l, tx, locale) && <span className="sc-lesson__back" aria-hidden="true">{backLabel(l, tx, locale)}</span>}
                      </span>
                      {teacher && (
                        <span className="sc-lesson__teacher" data-testid="pwg-teacher">
                          <bdi className="sc-lesson__full">{teacher}</bdi>
                          <bdi className="sc-lesson__short" aria-hidden="true">{shortName(teacher)}</bdi>
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** "3:30" and "PM": the parts of a half-hour on the academy's wall clock, for a column head. */
function clockParts(minute: number, locale: 'ar' | 'en'): { clock: string; period: string; minute: string } {
  const hh = String(Math.floor(minute / 60) % 24).padStart(2, '0')
  const mm = String(minute % 60).padStart(2, '0')
  const text = wallClock12(`${hh}:${mm}`, locale)
  const m = /^(.*?)[\s\u202f\u00a0]+(\S+)$/.exec(text)
  return { clock: m ? m[1]! : text, period: m ? m[2]! : '', minute: mm }
}

function mergeSpans(spans: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...spans].sort((x, y) => x[0] - y[0])
  const out: Array<[number, number]> = []
  for (const [a, b] of sorted) {
    const last = out[out.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** Lessons that overlap stack in lanes inside the day's row (greedy, by start): the lane index of each lesson. */
function layLanes(list: CalendarLesson[]): Map<string, number> {
  const ends: string[] = []
  const out = new Map<string, number>()
  for (const l of list) {
    let lane = ends.findIndex((e) => e <= l.startsAt)
    if (lane === -1) lane = ends.length
    ends[lane] = l.endsAt
    out.set(l.id, lane)
  }
  return out
}
