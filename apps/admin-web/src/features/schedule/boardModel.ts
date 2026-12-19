import { hour12Label, wallClock12, type TimeLocale } from '@/core/time/academyTime'
import type { CalendarDay, CalendarLesson, CalendarTeacher, Category, Interval } from './api'
import { isLive } from './issues'
import { minuteOfDay } from './viewState'

/**
 * The day board's arithmetic, kept out of the component so every rule is unit-tested.
 *
 * The board is one academy day (Cairo midnight to midnight) as 48 half-hour columns. A position is a minute of
 * that day, so a lesson at 5:15 PM for 40 minutes sits exactly there, not snapped to a column. A display zone
 * only changes the labels: the lessons never move.
 */

export const DAY_MIN = 1440
export const SLOT_MIN = 30
export const SLOTS = DAY_MIN / SLOT_MIN
/** [from, to) in minutes of the academy day. */
export type Span = [number, number]

/** The order the board's groups read in. */
export const GROUP_ORDER: readonly Category[] = ['full_shift', 'part_shift', 'hourly', 'unset']

export function mergeSpans(spans: Span[]): Span[] {
  const sorted = spans.filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0])
  const out: Span[] = []
  for (const [a, b] of sorted) {
    const last = out[out.length - 1]
    if (last && a <= last[1]) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

/** What is left of `base` when `cut` is taken out of it. */
export function subtractSpans(base: Span[], cut: Span[]): Span[] {
  const holes = mergeSpans(cut)
  const out: Span[] = []
  for (const [a, b] of mergeSpans(base)) {
    let from = a
    for (const [x, y] of holes) {
      if (y <= from || x >= b) continue
      if (x > from) out.push([from, x])
      from = Math.max(from, y)
    }
    if (from < b) out.push([from, b])
  }
  return out
}

/** Server intervals as minutes of `day`, merged. */
export function spansOf(list: Interval[] | undefined, day: string): Span[] {
  return mergeSpans((list ?? []).map(([a, b]) => [minuteOfDay(a, day), minuteOfDay(b, day)] as Span))
}

/** A lesson as minutes of `day` (a lesson that straddles midnight is cut to the day). */
export function lessonSpan(l: { startsAt: string; endsAt: string }, day: string): Span {
  return [minuteOfDay(l.startsAt, day), minuteOfDay(l.endsAt, day)]
}

const WHOLE_DAY: Span[] = [[0, DAY_MIN]]

/**
 * Free time, the red (owner, 2026-12-19):
 *   hourly      the whole day, less what is booked, paused or on leave
 *   full / part the shift (the work pattern's windows; the default is written into the pattern when none is
 *               chosen), less the same -- the server's own `empty`
 *   unset       none: with no working hours there is nothing to call free
 */
export function freeSpans(category: Category, intervals: CalendarDay | undefined, lessons: CalendarLesson[], day: string): Span[] {
  if (category === 'unset') return []
  if (category !== 'hourly') return spansOf(intervals?.empty, day)
  const taken: Span[] = [
    ...lessons.filter((l) => l.status !== 'moved').map((l) => lessonSpan(l, day)),
    ...spansOf(intervals?.leave, day),
  ]
  return subtractSpans(WHOLE_DAY, taken)
}

/** The grey: time outside working hours. Hourly teachers have none (their whole day is bookable). */
export function outsideSpans(category: Category, intervals: CalendarDay | undefined, day: string): Span[] {
  if (category === 'hourly') return []
  if (category === 'unset') return subtractSpans(WHOLE_DAY, spansOf(intervals?.work, day))
  return subtractSpans(WHOLE_DAY, spansOf(intervals?.shift, day))
}

export interface Group {
  category: Category
  teachers: CalendarTeacher[]
}

/** Teachers grouped full-time, part-time, hourly, unset (by name inside a group); `hideEmpty` drops those with no lesson. */
export function groupTeachers(teachers: CalendarTeacher[], lessons: CalendarLesson[], hideEmpty: boolean): Group[] {
  const busy = new Set(lessons.filter((l) => l.status !== 'moved').map((l) => l.teacherId))
  return GROUP_ORDER.map((category) => ({
    category,
    teachers: teachers
      .filter((t) => (t.category ?? 'unset') === category && (!hideEmpty || busy.has(t.id)))
      .sort((a, b) => a.name.localeCompare(b.name)),
  })).filter((g) => g.teachers.length > 0)
}

/** The lessons that hold each half-hour column (an overlapping lesson counts in every column it touches). */
export function slotLessons(lessons: CalendarLesson[], day: string): CalendarLesson[][] {
  const out: CalendarLesson[][] = Array.from({ length: SLOTS }, () => [])
  for (const l of lessons) {
    if (!isLive(l)) continue
    const [a, b] = lessonSpan(l, day)
    if (b <= a) continue
    for (let i = Math.floor(a / SLOT_MIN); i * SLOT_MIN < b && i < SLOTS; i++) out[i]!.push(l)
  }
  return out
}

/** Minutes of the academy day -> a clock minute on the display zone's wall (0..1439). */
export function displayMinute(academyMinute: number, shift: number): number {
  return (((academyMinute + shift) % DAY_MIN) + DAY_MIN) % DAY_MIN
}

/** "1 PM" on the hour, "1:30" on the half; `null` when a compact board leaves the half unlabelled. */
export function columnLabel(academyMinute: number, shift: number, locale: TimeLocale, detailed: boolean): string | null {
  const m = displayMinute(academyMinute, shift)
  if (m % 60 === 0) return hour12Label(m / 60, locale)
  if (!detailed) return null
  const text = wallClock12(`${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`, locale)
  return text.replace(/[\s\u202f\u00a0]+\S+$/, '')
}

/** A position along the day, as a percentage of the track. */
export const pct = (minute: number) => `${(minute / DAY_MIN) * 100}%`
