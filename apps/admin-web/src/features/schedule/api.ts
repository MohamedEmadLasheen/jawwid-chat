import { api } from '@/core/api/client'

/**
 * PD-38 `/calendar/*`, `/teachers/:id/work-pattern` and
 * `/org/staff/:id/calendar-color` -- mirrored from apps/api/src/calendar. Every
 * number (shift, booked, empty, utilization...) is computed by the server from
 * one SQL definition; this feature only lays them out.
 */

export type Category = 'full_shift' | 'part_shift' | 'hourly' | 'unset'
export type CalendarStatus = 'active' | 'trial' | 'paused' | 'moved'
export type LessonKind = 'regular' | 'makeup' | 'trial' | 'group'
/** [from, to) instants. */
export type Interval = [string, string]

export interface Totals {
  shiftMinutes: number
  workMinutes: number
  leaveMinutes: number
  bookedMinutes: number
  pausedMinutes: number
  inShiftBookedMinutes: number
  inShiftPausedMinutes: number
  inShiftLeaveMinutes: number
  emptyMinutes: number
  freeMinutes: number
  outsideMinutes: number
}

export interface CalendarTeacher {
  id: string
  name: string
  isActive: boolean
  category: Category
  zone: string | null
  lessons: number
  matching: number
  totals: Totals
  utilization: number | null
}

export interface CalendarDay {
  teacherId: string
  day: string
  shift: Interval[]
  work: Interval[]
  leave: Interval[]
  empty: Interval[]
  free: Interval[]
}

interface LessonBase {
  id: string
  teacherId: string
  startsAt: string
  endsAt: string
  kind: LessonKind
  status: CalendarStatus
  colorKey: string | null
  matches: boolean
  outsideShift: boolean
  /** Whether THIS viewer may change the lesson (a trial: move or cancel it). Everyone else reads it only. */
  canEdit?: boolean
}

/** A lesson the viewer may name -- or, for an Operations supervisor, another supervisor's child: time and color only. */
export type CalendarLesson =
  | (LessonBase & {
      anonymous?: undefined
      learner: { id: string; name: string } | null
      /** PD-97: only for a student who has added subjects. */
      subject?: { id: string | null; name: string } | null
      prospect: { name: string } | null
      outcome: string | null
      suspendedFor: 'payment' | null
      movedFrom: string | null
      /** The first open lesson after a pause ends. */
      returning?: boolean
      /** A paused lesson's pause (not a payment hold); `note` only for who may read it. */
      pause?: { id: string | null; active: boolean; returnOn: string | null; note: string | null } | null
      /**
       * PD-94: a group lesson is ONE lesson (`kind: 'group'`) with no `learner`: the group's name and the student
       * COUNT only (never names or prices here; the students come from GET /lessons/:id/group).
       */
      group?: { id: string; name: string; studentCount: number } | boolean | null
      /** `/calendar` sends a group block flat: `group: true` with these (the nested object is `/me/calendar`'s). */
      groupId?: string | null
      groupName?: string | null
      studentCount?: number | null
      title?: string | null
      /** PD-94: a student of the group is busy at the same time elsewhere (the teacher alone cannot clash: it is one lesson). */
      studentClash?: boolean
    })
  | (LessonBase & { anonymous: true })

export interface CalendarWindow {
  zone: string
  from: string
  to: string
  lessonFilter: boolean
  teachers: CalendarTeacher[]
  days: CalendarDay[]
  lessons: CalendarLesson[]
}

export interface SummaryCell extends Totals {
  teacherId: string
  day: string
  lessons: number
  matching: number
  utilization: number | null
}

export interface CalendarSummary {
  zone: string
  from: string
  to: string
  lessonFilter: boolean
  teachers: CalendarTeacher[]
  cells: SummaryCell[]
}

export interface CalendarStats {
  zone: string
  from: string
  to: string
  lessonFilter: boolean
  teaching: { lessons: number; bookedMinutes: number; heldMinutes: number }
  students: { distinct: number; trial: number; paused: number }
  capacity: {
    shiftMinutes: number
    inShiftBookedMinutes: number
    inShiftPausedMinutes: number
    inShiftLeaveMinutes: number
    emptyMinutes: number
    outsideMinutes: number
    workMinutes: number
    freeMinutes: number
    utilization: number | null
  }
  teachers: CalendarTeacher[]
}

export interface Supervisor {
  id: string
  name: string
  role: 'manager' | 'supervisor' | 'backup_supervisor'
  colorKey: string | null
}

export interface CalendarOptions {
  zone: string
  /** `teachers`: a teacher supervisor under PD-35's strict scope -- their assigned teachers only. */
  viewer: { staffId: string; scope: 'academy' | 'teachers' | 'supervisor'; canEditShifts: boolean; canEditColors: boolean }
  palette: string[]
  teachers: Array<{ id: string; name: string; isActive: boolean; category: Category; timezone: string | null }>
  supervisors: Supervisor[]
  learners: Array<{ id: string; name: string; teacherId: string | null; familyName?: string | null }>
}

export interface ShiftWindow {
  weekday: number
  start: string
  end: string
}

export interface WorkPattern {
  id: string
  category: Exclude<Category, 'unset'>
  timezone: string
  validFrom: string
  validTo: string | null
  reason: string | null
  createdAt: string
  windows: ShiftWindow[]
}

export interface ShiftDefault {
  start: string
  end: string
  weekdays: number[]
}

export interface WorkPatterns {
  teacherId: string
  /** The earliest day a change may start: today on the academy's calendar. */
  today: string
  patterns: WorkPattern[]
  defaults: { full_shift: ShiftDefault; part_shift: ShiftDefault }
}

export interface SetWorkPattern {
  category: Exclude<Category, 'unset'>
  timezone: string
  validFrom: string
  windows?: ShiftWindow[]
  reason?: string
}

/** The query string every read takes: from/to days plus the filters (calendar-filters.ts). */
export type CalendarQuery = Record<string, string>

export interface FoundTeacher {
  id: string
  name: string
  category: Category
  /** Free on every occurrence of every chosen day. */
  freeAll: boolean
  freeCount: number
  total: number
  /** The chosen weekdays (ISO) on which the teacher is free every week. */
  freeWeekdays: number[]
  busyDates: string[]
  /** The searched dates on which the teacher is on leave: a note, never a reason to leave them out. Optional: older servers omit it. */
  leaveDates?: string[]
}

export interface FindFreeResult {
  zone: string
  start: string
  minutes: number
  weeks: number
  weekdays: number[]
  /** ISO weekday -> its dates searched. */
  occurrences: Record<string, string[]>
  teachers: FoundTeacher[]
}

export const calendarApi = {
  findFree: (q: CalendarQuery) => api.get<FindFreeResult>('/calendar/find-free', q),
  options: () => api.get<CalendarOptions>('/calendar/options'),
  window: (q: CalendarQuery) => api.get<CalendarWindow>('/calendar', q),
  summary: (q: CalendarQuery) => api.get<CalendarSummary>('/calendar/summary', q),
  stats: (q: CalendarQuery) => api.get<CalendarStats>('/calendar/stats', q),
  patterns: (teacherId: string) => api.get<WorkPatterns>(`/teachers/${encodeURIComponent(teacherId)}/work-pattern`),
  setPattern: (teacherId: string, body: SetWorkPattern) =>
    api.post<WorkPatterns>(`/teachers/${encodeURIComponent(teacherId)}/work-pattern`, body),
  setColor: (staffId: string, colorKey: string | null) =>
    api.post<Supervisor>(`/org/staff/${encodeURIComponent(staffId)}/calendar-color`, { colorKey }),
}

export const calendarKeys = {
  all: ['calendar'] as const,
  options: ['calendar', 'options'] as const,
  window: (q: CalendarQuery) => ['calendar', 'window', q] as const,
  summary: (q: CalendarQuery) => ['calendar', 'summary', q] as const,
  stats: (q: CalendarQuery) => ['calendar', 'stats', q] as const,
  patterns: (teacherId: string) => ['calendar', 'patterns', teacherId] as const,
}

/** PD-38 `/me/schedule-views`: the person's own saved filters (apps/api/src/schedule-views, docs/product/schedule-saved-views.md). */
export interface SavedViewsList { views: import('./savedViewsSync').ServerView[]; limits: { maxViews: number; maxNameLength: number } }
export const savedViewsApi = {
  list: () => api.get<SavedViewsList>('/me/schedule-views'),
  create: (body: { name: string; view: string; lists: unknown; scalars: unknown; clientKey?: string }) =>
    api.post<{ view: import('./savedViewsSync').ServerView }>('/me/schedule-views', body),
  rename: (id: string, name: string) => api.patch<{ view: import('./savedViewsSync').ServerView }>(`/me/schedule-views/${encodeURIComponent(id)}`, { name }),
  remove: (id: string) => api.delete<void>(`/me/schedule-views/${encodeURIComponent(id)}`),
  importViews: (views: import('./savedViewsSync').ImportItem[]) =>
    api.post<import('./savedViewsSync').ImportResult>('/me/schedule-views/import', { views }),
}
export const savedViewsKey = ['calendar', 'saved-views'] as const
