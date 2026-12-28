import { useLayoutEffect, useMemo, useRef, type CSSProperties } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { CalendarLesson, CalendarSummary, CalendarWindow } from './api'
import { S, WEEKDAYS, dayLabel, hoursOf, joinList, lessonsCount, percentOf, useScheduleText, type Pair } from './copy'
import { ISSUE_ORDER, dayOfLesson, minutesBetween, minutesOf, type Findings, type IssueKind } from './issues'
import { LessonMarks, TeacherHead, isGroupLesson, backLabel, clockShort, lessonLabel, lessonName, lessonsByTeacherDay } from './Timeline'
import { swatchClass } from './palette'
import { daysOf, isoWeekday } from './viewState'

/**
 * The week and the month as boards: teachers down, days across (with the page:
 * right to left in Arabic). A week cell is one teacher's day as load against
 * working hours ("6 of 8 h") with a weak bar, and a mark only where something
 * needs a person; a day nobody works folds to a narrow column; today's column
 * carries the gold mark. A cell opens that teacher's day. The month is the
 * same language at a glance: a heat of how full each day is.
 */

export const MARK: Record<IssueKind, Pair> = {
  conflict: S.markConflict,
  absent: S.markAbsent,
  payment: S.markPayment,
  outside: S.markOutside,
}

function DayHead({ day, today, narrow, onOpen }: { day: string; today: string; narrow: boolean; onOpen: () => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const w = WEEKDAYS.find((x) => x.iso === isoWeekday(day))!
  const isToday = day === today
  return (
    <div role="columnheader" className={`sc-dayhead${isToday ? ' sc-dayhead--today' : ''}${narrow ? ' sc-dayhead--narrow' : ''}`}>
      <button
        type="button"
        className="sc-dayhead__button"
        title={narrow ? tx(S.noWorkingHours) : undefined}
        aria-label={`${tx(S.openDay, { teacher: tx(S.allTeachers), day: dayLabel(day, locale, { weekday: 'long', day: 'numeric', month: 'long' }) })}${isToday ? `, ${tx(S.todayMark)}` : ''}`}
        onClick={onOpen}
      >
        <span className="sc-dayhead__name">{tx(w.short)}</span>
        <span className="sc-dayhead__n">{Number(day.slice(8))}</span>
      </button>
    </div>
  )
}

export function WeekBoard({
  data,
  findings,
  today,
  highlightTeacher,
  onOpenDay,
  onLesson,
}: {
  data: CalendarWindow
  findings: Findings
  today: string
  highlightTeacher: string | null
  onOpenDay: (day: string, teacherId?: string) => void
  onLesson: (lesson: CalendarLesson) => void
}) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const week = daysOf(data.from, data.to)
  const intervals = useMemo(() => new Map(data.days.map((d) => [`${d.teacherId}|${d.day}`, d])), [data.days])
  const lessons = useMemo(() => lessonsByTeacherDay(data.lessons), [data.lessons])
  // A day nobody works (the academy's Friday) folds to a narrow column.
  const working = useMemo(
    () => week.map((d) => data.days.some((x) => x.day === d && x.shift.length + x.work.length > 0) || data.lessons.some((l) => dayOfLesson(l) === d)),
    [week, data.days, data.lessons],
  )
  // Widths come from the board's own room (schedule.css: --sc-day-min, --sc-off-w), so a board beside an open sidebar still shows the whole week.
  const columns = { '--sc-cols': working.map((w) => (w ? 'minmax(var(--sc-day-min, 86px), 1fr)' : 'var(--sc-off-w, 64px)')).join(' ') } as CSSProperties
  const h = (m: number) => hoursOf(m, locale)
  // Where the board is wider than its room (a narrow window, the sidebar open), today stays in view.
  const grid = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    grid.current?.querySelector<HTMLElement>('.sc-dayhead--today')?.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
  }, [data.from])

  return (
    <div className="sc-grid sc-grid--week" role="table" aria-label={tx(S.title)} style={columns} ref={grid}>
      <div className="sc-row sc-row--axis" role="row">
        <div className="sc-row__head" role="columnheader">
          <span>{tx(S.teacher)}</span>
          <span className="sc-row__head-end">{tx(S.colUsed)}</span>
        </div>
        {week.map((d, i) => (
          <DayHead key={d} day={d} today={today} narrow={!working[i]} onOpen={() => onOpenDay(d)} />
        ))}
      </div>
      {data.teachers.map((t, row) => {
        // Lessons outside working hours on most days are one fact about the teacher, said once.
        const outsideDays = week.filter((d) => findings.byCell.get(`${t.id}|${d}`)?.has('outside')).length
        const chronic = outsideDays >= 3
        return (
        <div key={t.id} className={`sc-row${highlightTeacher === t.id ? ' is-hl' : ''}`} role="row" aria-label={t.name} data-teacher={t.id}>
          <TeacherHead t={t} outsideDays={chronic ? outsideDays : 0} />
          {week.map((d, i) => {
            const k = `${t.id}|${d}`
            const iv = intervals.get(k)
            const mine: CalendarLesson[] = lessons.get(k) ?? []
            const work = minutesOf(iv?.shift) + minutesOf(iv?.work)
            const leave = minutesOf(iv?.leave)
            const base = Math.max(0, work - leave)
            // Booked: time reserved for a student, whatever happened later (PD-38); moved and paused lessons hold none.
            const booked = mine.filter((l) => l.status !== 'moved' && l.status !== 'paused').reduce((n, l) => n + minutesBetween(l.startsAt, l.endsAt), 0)
            const marks = findings.byCell.get(k)
            const mark = ISSUE_ORDER.find((kind) => marks?.has(kind) && !(chronic && kind === 'outside'))
            const free = minutesOf(iv?.empty) + minutesOf(iv?.free)
            const fullLeave = leave > 0 && leave >= work
            if (work === 0 && mine.length === 0) {
              return <div key={d} role="cell" className={`sc-cell sc-cell--off${!working[i] ? ' sc-cell--narrow' : ''}`} />
            }
            const day = dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })
            const facts = joinList(
              [
                base > 0 ? `${h(booked)} ${tx(S.ofHours, { base: h(base) })}` : tx(S.hours, { h: h(booked) }),
                lessonsCount(mine.length, locale),
                ...ISSUE_ORDER.filter((kind) => marks?.has(kind)).map((kind) => tx(MARK[kind])),
              ],
              locale,
            )
            const load = base > 0 ? Math.min(1, booked / base) : 0
            // Nothing booked and nothing to flag: a quiet blank, not a column of "0 h" (owner, 2026-11-28).
            // It still opens the day, and its facts stay in its name and tooltip.
            const empty = booked === 0 && !mark && !fullLeave && free === 0
            return (
              <div key={d} role="cell" className="sc-cellwrap">
                {/* The lessons themselves: who and when, each one tappable (owner, 2026-12-14). The hours stay below as a small total. */}
                {mine.length > 0 && (
                  <ul className="sc-wk">
                    {[...mine].sort((a, b) => a.startsAt.localeCompare(b.startsAt)).map((l) => (
                      <li key={l.id}>
                        <button
                          type="button"
                          className={`sc-chip ${isGroupLesson(l) ? 'sc-c-group sc-chip--group' : swatchClass(l.colorKey)} sc-chip--${l.status}${l.matches ? '' : ' sc-chip--other'}${l.kind === 'makeup' ? ' sc-chip--makeup' : ''}`}
                          aria-label={lessonLabel(l, tx, locale, !l.matches)}
                          title={lessonLabel(l, tx, locale, !l.matches)}
                          onClick={() => onLesson(l)}
                        >
                          <span className="sc-chip__time">{clockShort(l.startsAt)}</span>
                          <LessonMarks l={l} size={11} />
                          <bdi className="sc-chip__name">{lessonName(l, tx, locale)}</bdi>
                          {backLabel(l, tx, locale) && <span className="sc-chip__back">{backLabel(l, tx, locale)}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                <button
                  type="button"
                  className={`sc-cell${fullLeave ? ' sc-cell--leave' : ''}${d === today ? ' sc-cell--today' : ''}${empty ? ' sc-cell--empty' : ''}`}
                  aria-label={`${tx(S.openDay, { teacher: t.name, day })}: ${facts}`}
                  title={facts}
                  data-nav=""
                  data-row={row}
                  onClick={() => onOpenDay(d, t.id)}
                >
                  {!empty && (
                    <>
                      {booked > 0 && (
                        <span className="sc-cell__figure">
                          <span className="sc-cell__n">{h(booked)}</span>
                          <span className="sc-cell__of">{tx(S.hours, { h: '' }).trim()}</span>
                        </span>
                      )}
                      {/* The working day as a bar: booked in blue, what is left in solid red (free time). */}
                      {base > 0 && (
                        <span className="sc-cell__bar" aria-hidden="true">
                          <span className="sc-cell__booked" style={{ inlineSize: `${load * 100}%` }} />
                          {free > 0 && <span className="sc-cell__free" style={{ inlineSize: `${Math.min(100 - load * 100, (free / base) * 100)}%` }} />}
                        </span>
                      )}
                      {free > 0 && <span className="sc-cell__freeword">{tx(S.freeOf, { h: h(free) })}</span>}
                    </>
                  )}
                  {mark && <span className={`sc-mark sc-mark--${mark}`}>{tx(MARK[mark])}</span>}
                </button>
              </div>
            )
          })}
        </div>
        )
      })}
    </div>
  )
}

/**
 * A day's colour step, from the free time inside working hours: 0 none, 4 nearly all of it free (solid red).
 * Owner, 2026-12-15: red is free time, in the month too.
 */
function heat(cell: { shiftMinutes: number; workMinutes: number; leaveMinutes: number; emptyMinutes: number; freeMinutes: number }): number {
  const capacity = Math.max(0, (cell.shiftMinutes > 0 ? cell.shiftMinutes : cell.workMinutes) - cell.leaveMinutes)
  const free = cell.emptyMinutes + cell.freeMinutes
  if (capacity === 0 || free <= 0) return 0
  return Math.min(4, Math.max(1, Math.ceil((free / capacity) * 4)))
}

export function MonthView({ data, today, onOpenDay }: { data: CalendarSummary; today: string; onOpenDay: (day: string, teacherId: string) => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  // The month opens with today in view.
  const todayHead = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    todayHead.current?.scrollIntoView?.({ inline: 'center', block: 'nearest' })
  }, [data.from])
  const month = daysOf(data.from, data.to)
  const cells = useMemo(() => new Map(data.cells.map((c) => [`${c.teacherId}|${c.day}`, c])), [data.cells])
  // Lessons after hours on most of the month's days are one fact about the teacher, said once.
  const chronicOutside = useMemo(() => {
    const days = new Map<string, number>()
    for (const c of data.cells) if (c.outsideMinutes > 0) days.set(c.teacherId, (days.get(c.teacherId) ?? 0) + 1)
    return new Map([...days].filter(([, n]) => n >= 5))
  }, [data.cells])
  const working = useMemo(
    () => month.map((d) => data.cells.some((c) => c.day === d && (c.shiftMinutes > 0 || c.workMinutes > 0 || c.lessons > 0))),
    [month, data.cells],
  )
  const columns = { '--sc-cols': working.map((w) => (w ? 'minmax(24px, 1fr)' : '20px')).join(' ') } as CSSProperties
  return (
    <div className="sc-grid sc-grid--month" role="table" aria-label={tx(S.title)} style={columns}>
      <div className="sc-row sc-row--axis" role="row">
        <div className="sc-row__head" role="columnheader">
          <span>{tx(S.teacher)}</span>
          <span className="sc-row__head-end">{tx(S.colUsed)}</span>
        </div>
        {month.map((d, i) => (
          <div
            key={d}
            role="columnheader"
            ref={d === today ? todayHead : undefined}
            className={`sc-dayhead sc-dayhead--month${d === today ? ' sc-dayhead--today' : ''}${working[i] ? '' : ' sc-dayhead--off'}`}
            title={dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })}
          >
            <span className="sc-dayhead__n">{Number(d.slice(8))}</span>
          </div>
        ))}
      </div>
      {data.teachers.map((t, row) => (
        <div key={t.id} className="sc-row" role="row" aria-label={t.name}>
          <TeacherHead t={t} outsideDays={chronicOutside.get(t.id) ?? 0} />
          {month.map((d, i) => {
            const c = cells.get(`${t.id}|${d}`)
            if (!c || (!working[i] && c.lessons === 0)) return <div key={d} role="cell" className={`sc-heat sc-heat--none${working[i] ? '' : ' sc-heat--narrow'}`} />
            const shift = c.shiftMinutes > 0
            const day = dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })
            const figure = shift ? percentOf(c.utilization, locale) : c.lessons > 0 ? String(c.lessons) : ''
            const summary = joinList([
              day,
              shift ? `${tx(S.utilization)} ${percentOf(c.utilization, locale)}` : null,
              c.emptyMinutes + c.freeMinutes > 0 ? `${tx(S.emptyHours)} ${tx(S.hours, { h: hoursOf(c.emptyMinutes + c.freeMinutes, locale) })}` : null,
              c.leaveMinutes > 0 ? tx(S.leaveHours) : null,
              c.outsideMinutes > 0 ? tx(S.outsideShift) : null,
              lessonsCount(c.lessons, locale),
            ].filter((x): x is string => !!x), locale)
            const off = c.shiftMinutes === 0 && c.workMinutes === 0 && c.lessons === 0
            const cls = [
              'sc-heat',
              `sc-heat--${off ? 'off' : heat(c)}`,
              c.inShiftLeaveMinutes > 0 && c.inShiftLeaveMinutes >= c.shiftMinutes ? 'sc-heat--leave' : '',
              c.emptyMinutes > 0 ? 'sc-heat--has-empty' : '',
              c.outsideMinutes > 0 && !chronicOutside.has(t.id) ? 'sc-heat--outside' : '',
              // A whole day of leave that still holds lessons: they need a substitute.
              c.shiftMinutes > 0 && c.inShiftLeaveMinutes >= c.shiftMinutes && c.lessons > 0 ? 'sc-heat--uncovered' : '',
              data.lessonFilter && c.matching > 0 ? 'sc-heat--match' : '',
              d === today ? 'sc-heat--today' : '',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <div key={d} role="cell">
                <button
                  type="button"
                  className={cls}
                  title={summary}
                  aria-label={`${tx(S.openDay, { teacher: t.name, day })}: ${summary}`}
                  data-nav=""
                  data-row={row}
                  onClick={() => onOpenDay(d, t.id)}
                >
                  {/* The heat is the reading; the figure is for a reader and the tooltip. */}
                  <span className="sr-only">{figure}</span>
                </button>
              </div>
            )
          })}
        </div>
      ))}
    </div>
  )
}
