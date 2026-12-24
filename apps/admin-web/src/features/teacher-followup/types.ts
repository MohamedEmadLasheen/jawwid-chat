/**
 * Teacher follow-up: the API's contract, in one file so the real API types can
 * be dropped in. All GET, behind a feature flag (`access.enabled`).
 */
export interface FollowupAccess {
  enabled: boolean
  canViewAll: boolean
}

export interface Tally {
  count: number
  minutes: number
}

export interface MonthRow {
  teacherId: string
  name: string
  completed: Tally
  upcoming: number
  trials: number
  /** Of `trials`: the month's trial lessons whose student then subscribed. */
  trialsSubscribed: number
  studentApology: number
  /** Of `studentApology`: excused lessons of the month that were made up (a make-up actually held). Never above `studentApology`. */
  studentApologyMadeUp: number
  teacherApology: number
  studentNoShow: number
  teacherNoShow: number
  /** Past lessons with no report. NOT completed. */
  noReport: number
  lateness: number
  leaves: number
  complaints: number
  praise: number
}

export type MonthTotals = Omit<MonthRow, 'teacherId' | 'name'>

export interface MonthSummary {
  month: string
  timezone: 'Africa/Cairo'
  hoursBasis: 'scheduled'
  rows: MonthRow[]
  totals: MonthTotals
}

export const OUTCOMES = [
  'completed',
  'upcoming',
  'trials',
  'studentApology',
  'teacherApology',
  'studentNoShow',
  'teacherNoShow',
  'noReport',
] as const
export type Outcome = (typeof OUTCOMES)[number]

export interface LengthGroup {
  minutes: number
  classes: number
  totalMinutes: number
}

export interface OutcomeGroup {
  byLength: LengthGroup[]
  total: { classes: number; totalMinutes: number }
}

export interface FollowupItem {
  id: string
  date: string
  label: string
  status?: string
  authorName?: string | null
  authorDeleted?: boolean
}

export const ITEM_SECTIONS = ['lateness', 'apologies', 'leaves', 'complaints', 'praise', 'certificates'] as const
export type ItemSection = (typeof ITEM_SECTIONS)[number]

/** One dated line behind a number (the one-teacher page). */
export interface LessonLine {
  id: string
  /** Cairo date `YYYY-MM-DD` and time `HH:mm` of the lesson (a make-up: of the EXCUSED lesson, `madeUpDate` is the day it was held). */
  date: string
  time: string
  /** The child or prospect; null when the family record was erased. */
  student: string | null
  madeUpDate?: string
}
/** `total` is the number shown; `items` are the lines this caller may see; `hidden` = the rest (counted, never named). */
export interface LessonList {
  total: number
  hidden: number
  items: LessonLine[]
}
export const LESSON_LIST_KEYS = ['noReport', 'studentNoShow', 'teacherNoShow', 'studentApology', 'teacherApology', 'madeUp', 'subscribedTrials'] as const
export type LessonListKey = (typeof LESSON_LIST_KEYS)[number]

export interface TeacherFollowup {
  month: string
  teacherName?: string
  /** Absent on an older server. */
  lists?: Record<LessonListKey, LessonList>
  groups: Record<Outcome, OutcomeGroup>
  lateness: FollowupItem[]
  apologies: FollowupItem[]
  leaves: FollowupItem[]
  complaints: FollowupItem[]
  praise: FollowupItem[]
  certificates: FollowupItem[]
  /** Sections with no record source yet. */
  missing: string[]
}
