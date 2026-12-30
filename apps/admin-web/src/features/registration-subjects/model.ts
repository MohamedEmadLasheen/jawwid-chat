/**
 * PD-97 (registration): the extra subjects a NEW private student is registered with, as typed in the form. Strings while typed;
 * `toSubjectInput` turns them into the request. The server validates again and has the last word.
 */
export interface SubjectDraft {
  course: string
  teacherId: string
  /** '' = the student's own supervisor (the default, prefilled from the first subject at Assign). */
  supervisorId: string
  lessons: string
  packagePrice: string
  schedule: Array<{ weekday: string; time: string }>
}

export interface SubjectInput {
  course: string
  teacherId: string
  supervisorId?: string | null
  lessons?: number | null
  packagePrice: number
  schedule: Array<{ weekday: number; time: string }>
}

export const MAX_SUBJECTS = 5

export function emptySubject(teacherId = ''): SubjectDraft {
  return { course: '', teacherId, supervisorId: '', lessons: '', packagePrice: '', schedule: [{ weekday: '', time: '' }] }
}

const filled = (v: string) => v.trim() !== ''
const amount = (v: string) => filled(v) && Number.isFinite(Number(v)) && Number(v) >= 0

/** Field ids (relative to the subject: `x0.course`) that are missing or malformed. `priced` = the form has prices (Sales' form). */
export function subjectErrors(subjects: SubjectDraft[], opts: { priced: boolean; scheduleRequired: boolean }): string[] {
  const bad: string[] = []
  subjects.forEach((s, k) => {
    if (!filled(s.course)) bad.push(`x${k}.course`)
    if (!filled(s.teacherId)) bad.push(`x${k}.teacherId`)
    if (opts.priced && !amount(s.packagePrice)) bad.push(`x${k}.packagePrice`)
    if (filled(s.lessons) && !(Number.isInteger(Number(s.lessons)) && Number(s.lessons) >= 1 && Number(s.lessons) <= 1000)) bad.push(`x${k}.lessons`)
    const times = s.schedule.filter((x) => filled(x.weekday) || filled(x.time))
    if (opts.scheduleRequired && times.length === 0) bad.push(`x${k}.schedule`)
    s.schedule.forEach((x, j) => {
      const half = filled(x.weekday) !== filled(x.time)
      if (half || (opts.scheduleRequired && (!filled(x.weekday) || !/^\d{2}:\d{2}$/.test(x.time)))) bad.push(`x${k}.t${j}`)
    })
  })
  return bad
}

export function toSubjectInput(s: SubjectDraft, opts: { priced: boolean }): SubjectInput {
  return {
    course: s.course.trim(),
    teacherId: s.teacherId,
    ...(s.supervisorId ? { supervisorId: s.supervisorId } : {}),
    ...(filled(s.lessons) ? { lessons: Number(s.lessons) } : {}),
    packagePrice: opts.priced ? Number(s.packagePrice) : 0,
    schedule: s.schedule.filter((x) => filled(x.weekday) && filled(x.time)).map((x) => ({ weekday: Number(x.weekday), time: x.time })),
  }
}

export function draftOf(s: { course: string; teacher: { id: string }; supervisorId?: string | null; lessons: number | null; packagePrice: number; schedule: Array<{ weekday: number; time: string }> }): SubjectDraft {
  return {
    course: s.course,
    teacherId: s.teacher.id,
    supervisorId: s.supervisorId ?? '',
    lessons: s.lessons === null ? '' : String(s.lessons),
    packagePrice: String(s.packagePrice),
    schedule: s.schedule.map((x) => ({ weekday: String(x.weekday), time: x.time })),
  }
}

const fold = (n: string) => n.trim().replace(/\s+/g, ' ').toLowerCase()
const minuteOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5))

export type Clash = { kind: 'same-course'; course: string } | { kind: 'overlap'; a: string; b: string; time: string }

/** The student's subjects must be different courses and must not overlap in time (one lesson at a time). Mirrors the server's rule. */
export function findClash(primary: { course: string; schedule: Array<{ weekday: string; time: string }> }, subjects: SubjectDraft[], minutes = 30): Clash | null {
  const units = [{ name: primary.course.trim(), schedule: primary.schedule }, ...subjects.map((s) => ({ name: s.course.trim(), schedule: s.schedule }))]
  const seen = new Set<string>()
  for (const [i, u] of units.entries()) {
    if (i === 0 && !u.name) continue
    if (!u.name) continue
    if (seen.has(fold(u.name))) return { kind: 'same-course', course: u.name }
    seen.add(fold(u.name))
  }
  for (let a = 0; a < units.length; a++) {
    for (let b = a + 1; b < units.length; b++) {
      for (const x of units[a]!.schedule) {
        for (const y of units[b]!.schedule) {
          if (!x.weekday || !y.weekday || !/^\d{2}:\d{2}$/.test(x.time) || !/^\d{2}:\d{2}$/.test(y.time)) continue
          if (x.weekday === y.weekday && Math.abs(minuteOf(x.time) - minuteOf(y.time)) < minutes) {
            return { kind: 'overlap', a: units[a]!.name || '—', b: units[b]!.name || '—', time: x.time }
          }
        }
      }
    }
  }
  return null
}

/** Sum of a child's package price and its extra subjects' prices (what the family is asked for). */
export function childTotal(packagePrice: string, subjects: SubjectDraft[]): number {
  return [packagePrice, ...subjects.map((s) => s.packagePrice)].reduce((n, v) => n + (amount(v) ? Number(v) : 0), 0)
}
