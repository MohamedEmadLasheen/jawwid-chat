import { useMemo, useRef, useState } from 'react'
import { useI18n } from '@/core/i18n/I18nProvider'
import type { CalendarLesson, CalendarWindow } from './api'
import { S, WEEKDAYS, dayLabel, lessonsCount, useScheduleText } from './copy'
import { dayOfLesson } from './issues'
import { swatchClass } from './palette'
import { LessonMarks, backLabel, clockShort, lessonLabel, lessonName } from './Timeline'
import { daysOf, isoWeekday } from './viewState'

/** A day with more lessons than this shows the first ones and a button for the rest. */
const FIRST = 8

/**
 * The week on a phone (owner, 2026-12-15): a strip of the seven days (today ringed,
 * a count on days with lessons; a tap jumps to that day), then one short section
 * per day with the lessons as one-line rows (time, student) and an empty day folded
 * to a single thin line. The desktop board is untouched.
 */
export function PhoneWeek({ data, today, onLesson }: { data: CalendarWindow; today: string; onLesson: (l: CalendarLesson) => void }) {
  const tx = useScheduleText()
  const { locale } = useI18n()
  const days = useMemo(() => daysOf(data.from, data.to), [data.from, data.to])
  const byDay = useMemo(() => {
    const m = new Map<string, CalendarLesson[]>()
    for (const l of data.lessons) {
      // With a student or family filter, the teacher's other bookings are not this week's story.
      if (data.lessonFilter && !l.matches) continue
      const d = dayOfLesson(l)
      m.set(d, [...(m.get(d) ?? []), l])
    }
    for (const list of m.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    return m
  }, [data.lessons, data.lessonFilter])
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const [picked, setPicked] = useState<string | null>(null)
  const sections = useRef(new Map<string, HTMLElement>())
  const teacherOf = useMemo(() => new Map(data.teachers.map((t) => [t.id, t.name])), [data.teachers])

  const jump = (d: string) => {
    setPicked(d)
    if ((byDay.get(d)?.length ?? 0) > FIRST) setOpen(new Set([...open, d]))
    sections.current.get(d)?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }

  return (
    <div className="sc-pw">
      <div className="sc-pw__strip" role="group" aria-label={tx(S.weekDays)}>
        {days.map((d) => {
          const n = byDay.get(d)?.length ?? 0
          return (
            <button
              key={d}
              type="button"
              className={`sc-pw__day${d === today ? ' sc-pw__day--today' : ''}${n === 0 ? ' sc-pw__day--none' : ''}`}
              aria-current={d === today ? 'date' : undefined}
              aria-pressed={d === picked}
              aria-label={`${dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })}: ${n === 0 ? tx(S.noLessonsDay) : lessonsCount(n, locale)}`}
              onClick={() => jump(d)}
            >
              <span className="sc-pw__name">{tx(WEEKDAYS.find((w) => w.iso === isoWeekday(d))!.short)}</span>
              <span className="sc-pw__n">{Number(d.slice(8))}</span>
              <span className="sc-pw__count" aria-hidden="true">{n > 0 ? n : '·'}</span>
            </button>
          )
        })}
      </div>
      {days.map((d) => {
        const list = byDay.get(d) ?? []
        const heading = dayLabel(d, locale, { weekday: 'long', day: 'numeric', month: 'long' })
        const ref = (el: HTMLElement | null) => {
          if (el) sections.current.set(d, el)
          else sections.current.delete(d)
        }
        if (list.length === 0) {
          return (
            <section key={d} ref={ref} className={`sc-pw__empty${d === today ? ' sc-pw__empty--today' : ''}`} aria-label={heading}>
              <span>{heading}</span>
              <span className="sc-muted">{tx(S.noLessonsDay)}</span>
            </section>
          )
        }
        const all = open.has(d)
        const shown = all ? list : list.slice(0, FIRST)
        return (
          <section key={d} ref={ref} className="sc-pw__section" aria-label={heading}>
            <h3 className={`sc-pw__head${d === today ? ' sc-pw__head--today' : ''}`}>
              <span>{heading}</span>
              <span className="sc-pw__total">{lessonsCount(list.length, locale)}</span>
            </h3>
            <ul className="sc-pw__list">
              {shown.map((l) => (
                <li key={l.id}>
                  <button
                    type="button"
                    className={`sc-pw__row ${swatchClass(l.colorKey)} sc-chip--${l.status}${l.kind === 'makeup' ? ' sc-chip--makeup' : ''}`}
                    aria-label={lessonLabel(l, tx, locale, false)}
                    onClick={() => onLesson(l)}
                  >
                    <span className="sc-chip__time">{clockShort(l.startsAt)}</span>
                    <LessonMarks l={l} size={13} />
                    <bdi className="sc-pw__who">{lessonName(l, tx)}</bdi>
                    {backLabel(l, tx, locale) && <span className="sc-chip__back">{backLabel(l, tx, locale)}</span>}
                    {data.teachers.length > 1 && <bdi className="sc-pw__teacher">{teacherOf.get(l.teacherId) ?? ''}</bdi>}
                  </button>
                </li>
              ))}
            </ul>
            {list.length > FIRST && (
              <button type="button" className="sc-pw__more" aria-expanded={all} onClick={() => setOpen(all ? new Set([...open].filter((x) => x !== d)) : new Set([...open, d]))}>
                {all ? tx(S.showFewer) : tx(S.showAllN, { n: String(list.length) })}
              </button>
            )}
          </section>
        )
      })}
    </div>
  )
}
