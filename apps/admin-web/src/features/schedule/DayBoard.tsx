import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import { ACADEMY_ZONE, DISPLAY_ZONES, academyWallClockToIso, clock12In, isoToAcademyWallClock, zoneShiftMinutes } from '@/core/time/academyTime'
import { Badge } from '@/shared/components/Badge'
import { Dialog } from '@/shared/components/Dialog'
import { Icon } from '@/shared/components/Icon'
import type { CalendarDay, CalendarLesson, CalendarTeacher, CalendarWindow } from './api'
import { moveBetweenBlocks } from './blockNav'
import { DAY_MIN, SLOTS, SLOT_MIN, columnLabel, displayMinute, freeSpans, groupTeachers, lessonSpan, outsideSpans, pct, slotLessons, spansOf } from './boardModel'
import { GROUP_LABEL, S, joinList, useScheduleText } from './copy'
import { dayOfLesson, laneMap, type Findings } from './issues'
import { LessonMarks, backLabel, lessonClasses, lessonLabel, lessonName } from './Timeline'
import { minuteOfDay } from './viewState'

/**
 * The day board (owner, 2026-12-19; replaces the desktop hour timeline and the phone agenda list): one academy day,
 * teachers as thin rows grouped full-time, part-time, hourly and unset, 24 hours across in half-hour columns.
 * One scroller holds both axes: the names stay at the start while the day scrolls sideways, and the time header
 * and the lesson-count strip stay on top while the rows scroll down. The same grid is drawn on a phone, only
 * smaller. Positions are minutes of the day, so a 5:15 start or a 40-minute lesson sits exactly where it is.
 *
 * Colours keep their meaning: a lesson is its supervisor's colour, free time inside working hours is red, outside
 * working hours is grey, leave is hatched, orange is a clash. A group's own very pale tint sits under all of them.
 * Placement uses logical properties, so dir="rtl" mirrors the whole board with no second layout. The display zone
 * only relabels the clock: nothing moves.
 */

export interface DayBoardProps {
  data: CalendarWindow
  day: string
  findings: Findings
  highlight: ReadonlySet<string>
  highlightTeacher: string | null
  /** The instant now. */
  now: string
  /** The day shown is today: the now line is drawn. */
  isToday: boolean
  /** The zone the clock is drawn in (display only). */
  zone: string
  detailed: boolean
  hideEmpty: boolean
  onLesson: (l: CalendarLesson) => void
}

type Tx = ReturnType<typeof useScheduleText>

function zoneName(zone: string, locale: 'ar' | 'en'): string {
  const z = DISPLAY_ZONES.find((d) => d.zone === zone)
  return z ? (locale === 'ar' ? z.ar : z.en) : zone
}

/** A lesson's spoken label, with the board's zone beside Cairo's when they differ. */
function boardLabel(l: CalendarLesson, tx: Tx, locale: 'ar' | 'en', zone: string, flags: { miss: boolean; clash: boolean; uncovered: boolean }): string {
  const base = lessonLabel(l, tx, locale, flags.miss, flags)
  if (zone === ACADEMY_ZONE) return base
  return joinList([base, `${clock12In(l.startsAt, zone, locale)} – ${clock12In(l.endsAt, zone, locale)} ${zoneName(zone, locale)}`], locale)
}

export function DayBoard({ data, day, findings, highlight, highlightTeacher, now, isToday, zone, detailed, hideEmpty, onLesson }: DayBoardProps) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const shift = useMemo(() => zoneShiftMinutes(zone, day), [zone, day])
  const intervals = useMemo(() => new Map<string, CalendarDay>(data.days.filter((d) => d.day === day).map((d) => [d.teacherId, d])), [data.days, day])
  const lessonsBy = useMemo(() => {
    const m = new Map<string, CalendarLesson[]>()
    for (const l of data.lessons) {
      if (dayOfLesson(l) !== day) continue
      const list = m.get(l.teacherId)
      if (list) list.push(l)
      else m.set(l.teacherId, [l])
    }
    return m
  }, [data.lessons, day])
  const dayLessons = useMemo(() => [...lessonsBy.values()].flat(), [lessonsBy])
  const groups = useMemo(() => groupTeachers(data.teachers, dayLessons, hideEmpty), [data.teachers, dayLessons, hideEmpty])
  const perSlot = useMemo(() => slotLessons(dayLessons, day), [dayLessons, day])
  const teacherNames = useMemo(() => new Map(data.teachers.map((t) => [t.id, t.name])), [data.teachers])
  const nowMin = isToday ? minuteOfDay(now, day) : null
  const [slot, setSlot] = useState<number | null>(null)

  // Open on the clock time of now (on any day), a whole column or so past the sticky names.
  const root = useRef<HTMLDivElement>(null)
  const anchor = useRef<HTMLSpanElement>(null)
  const anchorMin = Math.max(0, Math.floor((minuteOfDay(now, isToday ? day : isoToAcademyWallClock(now).date) - 60) / SLOT_MIN) * SLOT_MIN)
  useLayoutEffect(() => {
    const el = anchor.current
    const scroller = root.current
    if (!el || !scroller || typeof scroller.scrollBy !== 'function') return
    const head = scroller.querySelector<HTMLElement>('.sc-db__head')
    const a = el.getBoundingClientRect()
    const s = scroller.getBoundingClientRect()
    const rtl = getComputedStyle(scroller).direction === 'rtl'
    const headW = head?.getBoundingClientRect().width ?? 0
    const delta = rtl ? -(s.right - headW - a.right) : a.left - (s.left + headW)
    scroller.scrollBy({ left: delta })
    // Only when the day or the zoom changes: a re-read keeps where the person scrolled to.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [day, detailed, groups.length === 0])

  const cols = Array.from({ length: SLOTS }, (_, i) => i * SLOT_MIN)
  const timeAt = (m: number) => clock12In(minuteIso(day, m), zone, locale)
  const slotList = slot !== null ? perSlot[slot] ?? [] : []

  return (
    <div
      ref={root}
      className={`sc-db${detailed ? ' sc-db--detailed' : ' sc-db--compact'}${highlight.size > 0 ? ' has-hl' : ''}`}
      data-testid="day-board"
      onKeyDown={moveBetweenBlocks}
    >
      <div className="sc-db__grid" role="table" aria-label={tx(S.boardLabel)}>
        <div className="sc-db__row sc-db__row--axis" role="row">
          <div className="sc-db__head sc-db__corner" role="columnheader">{tx(S.boardCorner)}</div>
          <div className="sc-db__axis" role="presentation">
            {cols.map((m, i) => {
              const label = columnLabel(m, shift, locale, detailed)
              const dm = displayMinute(m, shift)
              return (
                <span key={m} role="columnheader" className={`sc-db__tick${dm % 60 === 0 ? ' sc-db__tick--hour' : ''}${dm === 0 && i > 0 ? ' sc-db__tick--midnight' : ''}`} data-minute={m} aria-label={label ?? undefined}>
                  {label && <bdi>{label}</bdi>}
                </span>
              )
            })}
            <span ref={anchor} className="sc-db__anchor" style={{ insetInlineStart: pct(anchorMin) }} aria-hidden="true" />
            {nowMin !== null && (
              <span className="sc-db__now-label" style={{ insetInlineStart: pct(nowMin) }}>
                <span className="sr-only">{tx(S.nowLine)} </span>
                <bdi>{clock12In(now, zone, locale)}</bdi>
              </span>
            )}
          </div>
        </div>

        <div className="sc-db__row sc-db__row--counts" role="row">
          <div className="sc-db__head sc-db__counts-head" role="rowheader">{tx(S.boardCount)}</div>
          <div className="sc-db__counts" role="presentation">
            {cols.map((m, i) => {
              const n = perSlot[i]?.length ?? 0
              const time = timeAt(m)
              return (
                <button
                  key={m}
                  type="button"
                  className={`sc-db__count${n === 0 ? ' sc-db__count--zero' : ''}`}
                  style={{ '--db-heat': Math.min(1, n / 8) } as CSSProperties}
                  disabled={n === 0}
                  aria-label={n === 0 ? tx(S.boardCountNone, { time }) : tx(S.boardCountAt, { n, time })}
                  onClick={() => setSlot(i)}
                >
                  {n > 0 ? n : ''}
                </button>
              )
            })}
          </div>
        </div>

        {groups.map((g) => (
          <div key={g.category} className={`sc-db__group sc-db__tint--${g.category}`} role="rowgroup">
            <div className="sc-db__group-row" role="row">
              <div className="sc-db__group-label" role="rowheader">
                <span>{tx(GROUP_LABEL[g.category])}</span>
                <span className="sc-db__group-n">{g.teachers.length}</span>
              </div>
            </div>
            {g.teachers.map((t) => (
              <TeacherRow
                key={t.id}
                t={t}
                day={day}
                zone={zone}
                intervals={intervals.get(t.id)}
                lessons={lessonsBy.get(t.id) ?? []}
                row={rowIndex(groups, t.id)}
                lessonFilter={data.lessonFilter}
                findings={findings}
                highlight={highlight}
                lit={highlightTeacher === t.id}
                now={now}
                onLesson={onLesson}
              />
            ))}
          </div>
        ))}
        {nowMin !== null && <span className="sc-db__now" style={{ '--db-now': nowMin / DAY_MIN } as CSSProperties} aria-hidden="true" />}
      </div>
      {groups.length === 0 && <p className="sc-hint sc-db__none">{tx(S.noTeachers)}</p>}

      {slot !== null && (
        <Dialog title={tx(S.boardCountTitle, { time: timeAt(slot * SLOT_MIN) })} variant="sheet" onClose={() => setSlot(null)}>
          <ul className="sc-db__list">
            {slotList.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  className="sc-db__list-item"
                  onClick={() => {
                    setSlot(null)
                    onLesson(l)
                  }}
                >
                  <strong dir="auto">{lessonName(l, tx, locale)}</strong>
                  <span dir="auto">{teacherNames.get(l.teacherId) ?? ''}</span>
                  <span className="sc-db__list-time">{clock12In(l.startsAt, zone, locale)} – {clock12In(l.endsAt, zone, locale)}</span>
                </button>
              </li>
            ))}
          </ul>
        </Dialog>
      )}
    </div>
  )
}

/** The row's index across every group, for moving between rows with the arrow keys. */
function rowIndex(groups: ReturnType<typeof groupTeachers>, id: string): number {
  let n = 0
  for (const g of groups) for (const t of g.teachers) {
    if (t.id === id) return n
    n++
  }
  return n
}

/** The instant of a minute of the academy day (for a column's label). */
function minuteIso(day: string, minute: number): string {
  const hh = String(Math.floor(minute / 60) % 24).padStart(2, '0')
  const mm = String(minute % 60).padStart(2, '0')
  return academyWallClockToIso(day, `${hh}:${mm}`) ?? new Date().toISOString()
}

function TeacherRow({
  t, day, zone, intervals, lessons, row, lessonFilter, findings, highlight, lit, now, onLesson,
}: {
  t: CalendarTeacher
  day: string
  zone: string
  intervals: CalendarDay | undefined
  lessons: CalendarLesson[]
  row: number
  lessonFilter: boolean
  findings: Findings
  highlight: ReadonlySet<string>
  lit: boolean
  now: string
  onLesson: (l: CalendarLesson) => void
}) {
  const tx = useScheduleText()
  const { locale, number } = useI18n()
  const category = t.category ?? 'unset'
  const lanes = useMemo(() => laneMap(lessons), [lessons])
  const rows = useMemo(() => Math.max(1, ...[...lanes.values()].map((v) => v.of)), [lanes])
  const free = useMemo(() => freeSpans(category, intervals, lessons, day), [category, intervals, lessons, day])
  const grey = useMemo(() => outsideSpans(category, intervals, day), [category, intervals, day])
  const leave = useMemo(() => spansOf(intervals?.leave, day), [intervals, day])
  const onLeave = leave.length > 0
  const uncovered = lessons.filter((l) => findings.uncovered.has(l.id)).length
  const nowMs = Date.parse(now)
  const band = (spans: Array<[number, number]>, cls: string, label?: string) =>
    spans.map(([a, b]) => (
      <span key={`${cls}-${a}`} className={cls} style={{ insetInlineStart: pct(a), inlineSize: pct(b - a) }} title={label} aria-hidden={label ? undefined : true}>
      </span>
    ))

  return (
    <div
      className={`sc-db__row sc-db__tint--${category}${lit ? ' is-hl' : ''}`}
      role="row"
      aria-label={t.name}
      data-teacher={t.id}
      data-category={category}
      style={{ '--db-lanes': rows } as CSSProperties}
    >
      <div className="sc-db__head" role="rowheader">
        <span className="sc-db__name" dir="auto" title={t.name}>{t.name}</span>
        {onLeave && <Badge tone="neutral">{tx(S.onLeave)}</Badge>}
        {category === 'unset' && (
          <span className="sc-db__nohours" role="note" title={tx(S.noHoursWarn)}>
            <Icon name="alert" size={13} />
            <span className="sr-only">{tx(S.noHoursWarn)}</span>
          </span>
        )}
        {uncovered > 0 && <span className="count count--urgent" title={tx(S.withoutTeacher, { n: number(uncovered) })}>{number(uncovered)}</span>}
      </div>
      <div className="sc-db__track" role="cell">
        {band(grey, 'sc-band sc-band--off')}
        {band(leave, 'sc-band sc-band--leave')}
        {band(free, 'sc-empty sc-db__free', `${tx(S.availableSlot)}`)}
        {lessons.map((l) => {
          const [a, b] = lessonSpan(l, day)
          if (b <= a) return null
          const lane = lanes.get(l.id) ?? { lane: 0, of: 1 }
          const miss = lessonFilter && !l.matches
          const clash = findings.clashing.has(l.id)
          const unc = findings.uncovered.has(l.id)
          const past = Date.parse(l.endsAt) <= nowMs
          const label = boardLabel(l, tx, locale, zone, { miss, clash, uncovered: unc })
          const box: CSSProperties = {
            insetInlineStart: pct(a),
            inlineSize: pct(b - a),
            insetBlockStart: `calc(${(lane.lane / rows) * 100}% + 2px)`,
            blockSize: `calc(${100 / rows}% - 4px)`,
          }
          const back = backLabel(l, tx, locale)
          return (
            <button
              key={l.id}
              type="button"
              className={`${lessonClasses(l, { miss, past, clash, uncovered: unc })} sc-db__lesson${l.anonymous ? ' sc-lesson--anon' : ''}${highlight.has(l.id) ? ' is-hl' : ''}`}
              style={box}
              title={back ? `${label}, ${back}` : label}
              aria-label={label}
              data-nav=""
              data-row={row}
              data-lesson={l.id}
              data-start={a}
              data-end={b}
              onClick={() => onLesson(l)}
            >
              <LessonMarks l={l} size={11} />
              {!l.anonymous && <span className="sc-lesson__name"><bdi>{lessonName(l, tx, locale)}</bdi></span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
