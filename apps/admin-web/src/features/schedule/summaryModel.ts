import { isoToAcademyWallClock } from '@/core/time/academyTime'
import type { CalendarDay, CalendarLesson, CalendarTeacher, CalendarWindow, Supervisor } from './api'
import { SLOT_MIN } from './boardModel'
import { notTaught } from './copy'

/**
 * The day summary's arithmetic (owner, 2026-12-19), kept out of the panel so every number is unit-tested.
 *
 * It reads the lessons the schedule already loaded for the view (so it follows the day or week and every filter) and
 * invents nothing: a lesson's state is its existing outcome (held, apologies, absences, cancelled...) or else its
 * calendar status (active, trial); who it belongs to is the teacher and the supervisor whose color it wears.
 *
 * What counts: a lesson that is in the calendar for this slot -- status active or trial. A lesson paused or moved
 * away holds no time in the day and is told apart, never added. When a lesson filter is on, a lesson that does not
 * match it is out of scope, as it is on the board.
 */

/** Outcomes whose time is not delivered, on top of the outcomes nobody teaches (copy.ts `notTaught`). */
const NOT_DELIVERED: ReadonlySet<string> = new Set(['rescheduled', 'suspended'])

const minutesOf = (l: { startsAt: string; endsAt: string }) => Math.max(0, Math.round((Date.parse(l.endsAt) - Date.parse(l.startsAt)) / 60000))

export const inScope = (l: CalendarLesson, lessonFilter: boolean) => !(lessonFilter && !l.matches)
const counts = (l: CalendarLesson) => l.status === 'active' || l.status === 'trial'

/** Whether the lesson's time is not given: nobody teaches it, or it moved or stopped. */
export function undelivered(l: CalendarLesson): boolean {
  return notTaught(l) || (!l.anonymous && !!l.outcome && NOT_DELIVERED.has(l.outcome))
}

/** A state in the breakdown: an outcome key, else the calendar status. */
export type StateKey = { kind: 'outcome'; key: string } | { kind: 'status'; key: 'active' | 'trial' }

export const stateOf = (l: CalendarLesson): StateKey =>
  !l.anonymous && l.outcome ? { kind: 'outcome', key: l.outcome } : { kind: 'status', key: l.status === 'trial' ? 'trial' : 'active' }

export interface Load {
  lessons: number
  minutes: number
}

export interface PersonLoad extends Load {
  id: string
  name: string
  /** Supervisors only: the color they wear; `null` for lessons with no supervisor. */
  colorKey: string | null
}

export interface SlotPeak {
  date: string
  /** Minute of the academy day the half hour starts. */
  minute: number
  lessons: number
}

export interface DaySummary {
  lessons: number
  minutes: number
  /** Minutes actually given: the total less apologies, absences and cancellations. */
  deliveredMinutes: number
  states: Array<{ state: StateKey; lessons: number }>
  makeup: number
  /** Lessons in the range that are paused or moved away: told apart, not in the total. */
  heldBack: number
  supervisors: PersonLoad[]
  teachers: PersonLoad[]
  peak: SlotPeak | null
  /** Teachers with working time in the range, and how many of those have no lesson. */
  working: number
  workingIdle: number
  /** Only for the day view of today: lessons already over and lessons still to come. */
  passed: number | null
  upcoming: number | null
}

const byBusiest = (a: Load & { name: string }, b: Load & { name: string }) =>
  b.minutes - a.minutes || b.lessons - a.lessons || a.name.localeCompare(b.name)

export function summarize(
  data: Pick<CalendarWindow, 'lessons' | 'teachers' | 'days' | 'lessonFilter'>,
  supervisors: Supervisor[],
  now: string,
  /** The day view of today: only then are lessons told as passed and still to come. */
  isToday: boolean,
): DaySummary {
  const inRange = data.lessons.filter((l) => inScope(l, data.lessonFilter))
  const live = inRange.filter(counts)
  const teacherName = new Map(data.teachers.map((t) => [t.id, t.name]))

  const states = new Map<string, { state: StateKey; lessons: number }>()
  const perTeacher = new Map<string, Load>()
  const perSupervisor = new Map<string, Load>()
  const slots = new Map<string, SlotPeak>()
  let minutes = 0
  let delivered = 0
  let makeup = 0
  let passed = 0
  let upcoming = 0
  const nowMs = Date.parse(now)

  const bump = (m: Map<string, Load>, key: string, mins: number) => {
    const cur = m.get(key) ?? { lessons: 0, minutes: 0 }
    cur.lessons += 1
    cur.minutes += mins
    m.set(key, cur)
  }
  const supervisorOf = (key: string | null) => (key === null ? undefined : supervisors.find((s) => s.colorKey === key))

  for (const l of live) {
    const mins = minutesOf(l)
    minutes += mins
    if (!undelivered(l)) delivered += mins
    if (l.kind === 'makeup') makeup += 1
    const st = stateOf(l)
    const sk = `${st.kind}:${st.key}`
    const cur = states.get(sk) ?? { state: st, lessons: 0 }
    cur.lessons += 1
    states.set(sk, cur)
    bump(perTeacher, l.teacherId, mins)
    bump(perSupervisor, supervisorOf(l.colorKey)?.id ?? '', mins)
    if (Date.parse(l.endsAt) <= nowMs) passed += 1
    else upcoming += 1
    // Every half hour the lesson touches, on its own date.
    const start = isoToAcademyWallClock(l.startsAt)
    const end = isoToAcademyWallClock(l.endsAt)
    const a = Number(start.time.slice(0, 2)) * 60 + Number(start.time.slice(3, 5))
    const b = end.date > start.date ? 1440 : Number(end.time.slice(0, 2)) * 60 + Number(end.time.slice(3, 5))
    for (let m = Math.floor(a / SLOT_MIN) * SLOT_MIN; m < b; m += SLOT_MIN) {
      const k = `${start.date}|${m}`
      const slot = slots.get(k) ?? { date: start.date, minute: m, lessons: 0 }
      slot.lessons += 1
      slots.set(k, slot)
    }
  }

  const people = (m: Map<string, Load>, name: (id: string) => string, color: (id: string) => string | null): PersonLoad[] =>
    [...m.entries()].map(([id, v]) => ({ id, name: name(id), colorKey: color(id), ...v })).sort(byBusiest)

  const peak = [...slots.values()].sort((x, y) => y.lessons - x.lessons || x.date.localeCompare(y.date) || x.minute - y.minute)[0] ?? null

  const workingIds = new Set<string>()
  for (const d of data.days as CalendarDay[]) if (d.work.length > 0) workingIds.add(d.teacherId)
  const workingIdle = [...workingIds].filter((id) => !perTeacher.has(id)).length

  return {
    lessons: live.length,
    minutes,
    deliveredMinutes: delivered,
    states: [...states.values()].sort((x, y) => y.lessons - x.lessons),
    makeup,
    heldBack: inRange.length - live.length,
    supervisors: people(perSupervisor, (id) => supervisors.find((s) => s.id === id)?.name ?? '', (id) => supervisors.find((s) => s.id === id)?.colorKey ?? null),
    teachers: people(perTeacher, (id) => teacherName.get(id) ?? (data.teachers as CalendarTeacher[]).find((t) => t.id === id)?.name ?? '', () => null),
    peak,
    working: workingIds.size,
    workingIdle,
    passed: isToday ? passed : null,
    upcoming: isToday ? upcoming : null,
  }
}

/** Minutes as hours for a person: 600 -> "10", 90 -> "1.5", 45 -> "0.75". */
export function hoursOf(minutes: number): string {
  const h = Math.round((minutes / 60) * 100) / 100
  return String(h)
}
