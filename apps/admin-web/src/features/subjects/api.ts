import { api } from '@/core/api/client'

/**
 * PD-97 wire contract: docs/product/student-multi-subjects.md ("API contract").
 * A subject id of `null` is the student's primary subject (today's behaviour).
 */

/** What a lesson, slot, report or counter payload carries, only for a student who has added subjects. */
export type SubjectRef = { id: string | null; name: string }

export type SubjectPackageState = 'open' | 'closed' | 'none'

export interface StudentSubject {
  id: string
  isPrimary: boolean
  /** null for the primary subject of a student with no enrolment course. */
  course: { id: string; name: string } | null
  teacher: { id: string; name: string }
  supervisor: { id: string; name: string } | null
  conversationId: string | null
  package: { included: number | null; used: number | null; left: number | null; state: SubjectPackageState }
  extrasLeft: number
  /** Its current weekly times (none: no lessons are made for it) and the length of a lesson. */
  times: Array<{ weekday: number; time: string }>
  durationMinutes: number | null
}

/** PD-102: a package and at least one weekly time are saved together. */
export type SubjectTimes = { schedule: Array<{ weekday: number; time: string }>; durationMinutes: number }
export type NewSubjectPackage = { lessons: number; planMonths?: number | null; startsOn?: string; note?: string }
export type NewSubject = { courseId: string; teacherId: string; supervisorId?: string; sameChat: boolean } & NewSubjectPackage & SubjectTimes
/** Renewing: `schedule` replaces the subject's times; leave it out to keep them (the subject must already have some). */
export type SubjectPackageBody = NewSubjectPackage & Partial<SubjectTimes>

const enc = encodeURIComponent

export const subjectsApi = {
  list: (learnerId: string) => api.get<StudentSubject[]>(`/learners/${enc(learnerId)}/subjects`),
  add: (learnerId: string, body: NewSubject) => api.post<StudentSubject>(`/learners/${enc(learnerId)}/subjects`, body),
  update: (id: string, body: { teacherId?: string; supervisorId?: string | null }) =>
    api.patch<StudentSubject>(`/learner-subjects/${enc(id)}`, body),
  addPackage: (id: string, body: SubjectPackageBody) => api.post<unknown>(`/learner-subjects/${enc(id)}/packages`, body),
  extraLessons: (id: string, body: { lessons: number; reason: string }) =>
    api.post<unknown>(`/learner-subjects/${enc(id)}/extra-lessons`, body),
}

export const subjectKeys = {
  learner: (learnerId: string) => ['student-subjects', learnerId] as const,
}
