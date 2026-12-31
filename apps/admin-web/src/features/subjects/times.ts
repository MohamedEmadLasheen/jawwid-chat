import type { StudentSubject } from './api'

export interface TimeClash {
  time: string
  other: StudentSubject
  otherTime: string
}

const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

/**
 * PD-102: the new weekly times of a subject against the current times of the student's OTHER subjects (the primary one included):
 * one student cannot be in two lessons at once. The server says the same at save time; this tells staff before they press Save.
 */
export function clashWithOthers(
  rows: Array<{ weekday: number; time: string }>,
  minutes: number,
  subjects: readonly StudentSubject[],
  ownId: string | null,
): TimeClash | null {
  for (const r of rows) {
    const a = minuteOf(r.time)
    for (const s of subjects) {
      if (!s.isPrimary && s.id === ownId) continue
      const len = s.durationMinutes ?? 30
      for (const x of s.times ?? []) {
        const b = minuteOf(x.time)
        if (x.weekday === r.weekday && a < b + len && b < a + minutes) return { time: r.time, other: s, otherTime: x.time }
      }
    }
  }
  return null
}
