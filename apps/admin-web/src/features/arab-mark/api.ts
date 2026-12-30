import { api } from '@/core/api/client'

/** PD-93: the Arab mark of a student. Its own door: nothing here carries pay. The server decides who may set it. */
export interface MarkedStudent { learnerId: string; name: string; isArab: boolean | null; courseCategory: string | null; byName: boolean }
/** What a supervisor reads at a glance: Arab + non-Arab + not chosen = total. `byName` = students who asked for this teacher by name. */
export interface MarkSummary { total: number; arab: number; nonArab: number; unset: number; byName: number }
export interface MarkList { teacher: { id: string; name: string }; summary: MarkSummary; students: MarkedStudent[] }

export const arabMarkKeys = {
  access: ['arab-mark', 'access'] as const,
  teacher: (teacherId: string) => ['arab-mark', 'teacher', teacherId] as const,
  learner: (learnerId: string) => ['arab-mark', 'learner', learnerId] as const,
}

export const arabMarkApi = {
  access: () => api.get<{ canSet: boolean }>('/student-arab-marks/access'),
  forTeacher: (teacherId: string) => api.get<MarkList>(`/student-arab-marks/teachers/${teacherId}`),
  ofLearner: (learnerId: string) => api.get<{ learnerId: string; isArab: boolean | null }>(`/student-arab-marks/learners/${learnerId}`),
  set: (body: { learnerId: string; isArab: boolean | null }) => api.put<{ learnerId: string; isArab: boolean | null }>('/student-arab-marks', body),
  setMany: (body: { teacherId: string; learnerIds: string[]; isArab: boolean | null }) => api.put<{ requested: number; changed: number }>('/student-arab-marks/bulk', body),
}
