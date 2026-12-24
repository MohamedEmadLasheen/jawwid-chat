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

export interface TeacherFollowup {
  month: string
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
