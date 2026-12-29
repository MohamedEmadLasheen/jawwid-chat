import { api } from '@/core/api/client'
import type { SubjectRef } from '@/features/subjects/api'

/**
 * PD-63 stage 4: the supervisor's lesson panel and the cross-student list, mirrored from
 * apps/api/src/lessons/lesson-panel.service.ts and lesson.controller.ts. Every state, basis and reason on screen is the
 * server's answer; nothing here decides whether a lesson counts.
 */

export type PanelState =
  | 'upcoming' | 'waiting_report' | 'counted' | 'not_counted' | 'returned' | 'makeup_owed' | 'made_up'
  | 'paused' | 'moved' | 'cancelled' | 'voided'

export type AbsenceBasis = 'unapologised' | 'apology_within_allowance' | 'apology_over_allowance' | 'teacher_apology' | 'paused'

export interface ReasonWords {
  code: string
  labelAr: string
  labelEn: string
}

export interface ReasonOption extends ReasonWords {
  requiresText: boolean
  isActive?: boolean
}

export interface PanelLesson {
  id: string
  /** PD-97: only for a student who has added subjects. */
  subject?: SubjectRef | null
  kind: string
  startsAt: string
  endsAt: string
  /** Where a lesson that was moved here was before; its original is not listed. */
  movedFromStartsAt?: string | null
  teacher: { id: string; name: string }
  outcome: string | null
  state: PanelState
  counts: boolean
  absenceBasis: AbsenceBasis | null
  reason: ReasonWords | null
  decision: { decision: 'counted' | 'not_counted'; note: string | null; decidedAt: string; reason: ReasonWords | null } | null
  apologyPosition: { ordinal: number; allowance: number | null } | null
  /** PD-79: package lessons this lesson is (2 once merged with the next one) and its minutes; the label a report of it carries. */
  weight?: number
  minutes?: number
  originalMinutes?: number | null
  lengthMarker?: LengthMarker | null
  lengthChange?: {
    kind: 'merge' | 'extend'
    scope: 'this' | 'rest' | null
    batchId: string
    changedAt: string
    /** The lesson a merge removed from the schedule. */
    mergedLesson: { id: string; startsAt: string } | null
  } | null
  acts: { count: boolean; notCount: boolean; rewrite: boolean; changeLength?: boolean; undoLength?: boolean }
}

/** PD-79: "حصة مدموجة: الحصة 5 و6 من 20" / "مدة الحصة: 60 دقيقة بدل 30" -- the server writes the words. */
export interface LengthMarker {
  kind: 'merged' | 'extended'
  weight: number
  minutes: number
  originalMinutes: number | null
  numberFrom: number | null
  numberTo: number | null
  total: number | null
  labelAr: string
  labelEn: string
}

export interface LengthOptions {
  lessonId: string
  startsAt: string
  endsAt: string
  minutes: number
  weight: number
  limits: { minMinutes: number; maxMinutes: number }
  active: { kind: 'merge' | 'extend' } | null
  merge: {
    available: boolean
    refusal?: string
    next?: { id: string; startsAt: string; endsAt: string; minutes: number }
    newMinutes?: number
  }
  extend: { available: boolean; refusal?: string; remainingInPackage?: number | null }
}

export type LengthBody = { mode: 'merge'; reason?: string } | { mode: 'extend'; minutes: number; scope: 'this' | 'rest'; reason?: string }

export interface PanelPackage {
  /** PD-97: the subject this counter is for; only for a student who has added subjects. */
  subject?: SubjectRef | null
  lessonsIncluded: number | null
  lessonsUsed: number | null
  lessonsLeft: number | null
  startsOn: string
  endsOn: string | null
  planMonths: number | null
  /** PD-63 stage 5: days the package was paused for, and its last day moved by them. */
  pausedDays?: number
  endsOnWithPauses?: string | null
  state: 'open' | 'grace' | 'locked'
  /** No lessons left: the package is finished and needs renewing. */
  finished?: boolean
  /** The parent's group is actually closed (enforcement on); false when only finished. */
  groupClosed?: boolean
}

export interface PanelPause {
  id: string
  startsOn: string
  returnOn: string | null
  reasonCode: string
  note: string | null
  state: 'active' | 'upcoming'
}

export interface PanelChild {
  /** PD-97: the subject of this panel block, when the student has added subjects. */
  subject?: SubjectRef | null
  learner: { id: string; name: string }
  package: PanelPackage | null
  /** The child's temporary pause in force or coming; null when none. */
  pause?: PanelPause | null
  apologies: { used: number; allowance: number; month: string }
  lessons: PanelLesson[]
}

export interface PanelResponse {
  /** Whether the caller may use the three actions (lessons.manage); a reader without it is shown none. */
  canAct: boolean
  children: PanelChild[]
}

export interface OverviewChild {
  learner: { id: string; name: string }
  lessonsIncluded: number | null
  lessonsLeft: number | null
  state: 'open' | 'grace' | 'locked'
  finished?: boolean
  groupClosed?: boolean
  apologiesThisMonth: number
  waiting: { noReport: number; pendingRulings: number; owedMakeups: number; total: number }
}

export interface Overview {
  allowance?: number
  month?: string
  children: OverviewChild[]
}

export type CountingAction = 'count' | 'not_count' | 'rewrite'

export const lessonPanelApi = {
  panel: (conversationId: string) => api.get<PanelResponse>(`/conversations/${conversationId}/lesson-panel`),
  overview: () => api.get<Overview>('/lesson-panel/learners'),
  /** The active reasons an absence or apology is filed under, by side (student | teacher). */
  absenceReasons: (side: 'student' | 'teacher', includeInactive = false) =>
    api.get<{ side: string; reasons: ReasonOption[] }>('/lesson-reasons', { side, ...(includeInactive ? { includeInactive: 'true' } : {}) }),
  /** The supervisor's reasons for one action. */
  countingReasons: (action: CountingAction) =>
    api.get<{ kind: string; reasons: ReasonOption[] }>('/lesson-reasons', { kind: 'counting', action }),
  /** PD-63 stage 5: pause the child's package for a date range (the suspension engine of PD-11). */
  pause: (learnerId: string, body: { reason: string; note?: string; startsOn: string; returnOn: string }) =>
    api.post<{ id: string }>(`/learners/${encodeURIComponent(learnerId)}/suspensions`, { kind: 'temporary', ...body }),
  movePause: (pauseId: string, returnOn: string) => api.post<unknown>(`/suspensions/${encodeURIComponent(pauseId)}/extend`, { returnOn }),
  endPause: (pauseId: string) => api.post<unknown>(`/suspensions/${encodeURIComponent(pauseId)}/end`),
  /** PD-79: what "تغيير مدة الحصة" may do on this lesson now. */
  lengthOptions: (lessonId: string) => api.get<LengthOptions>(`/lessons/${encodeURIComponent(lessonId)}/length`),
  changeLength: (lessonId: string, body: LengthBody) => api.post<unknown>(`/lessons/${encodeURIComponent(lessonId)}/length`, body),
  undoLength: (lessonId: string) => api.post<unknown>(`/lessons/${encodeURIComponent(lessonId)}/length/undo`, {}),
  decide: (lessonId: string, body: { action: CountingAction; reasonCode: string; note?: string }) =>
    api.post<unknown>(`/lessons/${lessonId}/counting`, body),
}

export const lessonPanelKeys = {
  lengthOptions: (lessonId: string) => ['lessonPanel', 'length', lessonId] as const,
  panel: (conversationId: string) => ['lessonPanel', 'panel', conversationId] as const,
  overview: ['lessonPanel', 'overview'] as const,
  absenceReasons: (side: string, all: boolean) => ['lessonPanel', 'reasons', 'absence', side, all] as const,
  countingReasons: (action: string) => ['lessonPanel', 'reasons', 'counting', action] as const,
}
