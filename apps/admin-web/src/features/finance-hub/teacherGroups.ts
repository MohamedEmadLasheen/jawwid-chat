import type { SlipView } from '@/features/payroll-engine/api'
import { isSubject, type TeacherSubject } from '@/features/teacher-files/subjects'

/** PD-85: the teachers list is split by type (the engine's own terms), then filtered by subject; sent and not-sent are two lists. */
export type TeacherType = 'hourly' | 'part' | 'full' | 'setup'
export const TEACHER_TYPES: readonly TeacherType[] = ['hourly', 'part', 'full', 'setup']
export type SubjectFilter = 'all' | TeacherSubject

export const isTeacherType = (v: unknown): v is TeacherType => typeof v === 'string' && (TEACHER_TYPES as readonly string[]).includes(v)

/** A teacher whose server answer carries no type (an older server) needs setting up: nothing is guessed. */
export const typeOf = (s: SlipView): TeacherType => (isTeacherType(s.payee.teacherType) ? s.payee.teacherType : 'setup')
/** A subject that is unset (or not one of the five) is shown under "other", never guessed. */
export const subjectOf = (s: SlipView): TeacherSubject => (isSubject(s.payee.subject) ? s.payee.subject : 'other')
export const isSent = (s: SlipView): boolean => Boolean(s.sentAt)

export function countBy<T extends string>(slips: readonly SlipView[], key: (s: SlipView) => T): Record<T, number> {
  const out = {} as Record<T, number>
  for (const s of slips) out[key(s)] = (out[key(s)] ?? 0) + 1
  return out
}

/** The first type that has anyone in it (the tab a person lands on), else hourly. */
export const firstType = (slips: readonly SlipView[]): TeacherType => {
  const counts = countBy(slips, typeOf)
  return TEACHER_TYPES.find((t) => (counts[t] ?? 0) > 0) ?? 'hourly'
}
