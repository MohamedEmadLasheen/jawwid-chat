/**
 * Teachers department monthly follow-up (read-only): the pure rules. No database, no clock of its own.
 *
 * THE MONTH. A lesson counts in the month it STARTED. A month is a calendar month in Africa/Cairo
 * ([first day 00:00, next first day 00:00) local), so a lesson starting 23:30 Cairo time on the last
 * day of a month belongs to that month, not the next one (in UTC it already looks like the next day's
 * eve or, in summer time, the same evening -- never decided by the UTC date).
 *
 * THE CLASSIFICATION (one bucket per lesson, buckets never overlap, and there is no "cancelled" bucket):
 *   trial            kind = 'trial' (any trial that is still a trial: see IGNORED below). A trial is counted
 *                    only here, never again as completed / apology / no-show.
 *   completed        outcome 'held' AND a live (not deleted) lesson_report exists: "the report says held".
 *   noReport         (a) outcome 'held' but no live report (the report was deleted), or
 *                    (b) no outcome yet and the lesson has already STARTED (starts_at <= now): the teacher
 *                    owes a report / outcome. Never counted as completed. (Same boundary as the statistics'
 *                    chat.lesson_category: 'upcoming' only while starts_at > now, else 'unreported'.)
 *   upcoming         no outcome and starts_at > now: not yet started and not outcome-marked.
 *   studentApology   outcome 'student_apology'.
 *   teacherApology   outcome 'teacher_apology'.
 *   studentNoShow    outcome 'student_no_show'.
 *   teacherNoShow    outcome 'teacher_no_show'.
 *   (none)           any other outcome -- admin_cancelled, rescheduled, suspended, voided -- is not a
 *                    teacher follow-up bucket and is simply not listed. It is never labelled "cancelled".
 *
 * HOURS. `minutes` is ends_at - starts_at, the SCHEDULED length. No actual duration is read anywhere.
 */

export const FOLLOWUP_ZONE = 'Africa/Cairo';
export const HOURS_BASIS = 'scheduled' as const;

export const LESSON_BUCKETS = [
  'completed',
  'upcoming',
  'trial',
  'studentApology',
  'teacherApology',
  'studentNoShow',
  'teacherNoShow',
  'noReport',
] as const;
export type LessonBucket = (typeof LESSON_BUCKETS)[number];

/** Outcomes that are not a follow-up bucket (and so never appear, and never as "cancelled"). */
const IGNORED_OUTCOMES: ReadonlySet<string> = new Set(['admin_cancelled', 'rescheduled', 'suspended', 'voided']);

const OUTCOME_BUCKET: Readonly<Record<string, LessonBucket>> = {
  student_apology: 'studentApology',
  teacher_apology: 'teacherApology',
  student_no_show: 'studentNoShow',
  teacher_no_show: 'teacherNoShow',
};

export interface LessonFacts {
  kind: string;
  outcome: string | null;
  startsAt: Date;
  endsAt: Date;
  /** A live (not deleted) lesson_report exists. */
  hasLiveReport: boolean;
}

export function classifyLesson(l: LessonFacts, now: Date): LessonBucket | null {
  if (l.outcome !== null && IGNORED_OUTCOMES.has(l.outcome)) return null;
  if (l.kind === 'trial') return 'trial';
  if (l.outcome === 'held') return l.hasLiveReport ? 'completed' : 'noReport';
  if (l.outcome !== null) return OUTCOME_BUCKET[l.outcome] ?? null;
  return l.startsAt.getTime() > now.getTime() ? 'upcoming' : 'noReport';
}

export function scheduledMinutes(l: { startsAt: Date; endsAt: Date }): number {
  return Math.round((l.endsAt.getTime() - l.startsAt.getTime()) / 60_000);
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
export const isMonth = (m: unknown): m is string => typeof m === 'string' && MONTH_RE.test(m);

/** Milliseconds Africa/Cairo is ahead of UTC at the instant `at` (7.2e6 in winter, 1.08e7 in summer time). */
function cairoOffsetMs(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: FOLLOWUP_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(at);
  const n = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  return Date.UTC(n('year'), n('month') - 1, n('day'), n('hour'), n('minute'), n('second')) - Math.floor(at.getTime() / 1000) * 1000;
}

/** The instant of 00:00 on the 1st of (year, month0) in Africa/Cairo. */
function cairoMidnight(year: number, month0: number): Date {
  const wall = Date.UTC(year, month0, 1);
  // Two passes settle the offset even when the guess falls on the other side of a clock change.
  let guess = wall - cairoOffsetMs(new Date(wall));
  guess = wall - cairoOffsetMs(new Date(guess));
  return new Date(guess);
}

/** `YYYY-MM` as the half-open [from, to) range of instants in Africa/Cairo. */
export function cairoMonthRange(month: string): { from: Date; to: Date } {
  if (!isMonth(month)) throw new RangeError('month must be YYYY-MM');
  const [y, m] = month.split('-').map(Number) as [number, number];
  return { from: cairoMidnight(y, m - 1), to: cairoMidnight(m === 12 ? y + 1 : y, m === 12 ? 0 : m) };
}

/** The Cairo wall-clock time (HH:mm) of an instant, for a lesson's line in a list. */
export function cairoTime(at: Date): string {
  return new Intl.DateTimeFormat('en-GB', { timeZone: FOLLOWUP_ZONE, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at);
}

/** The Cairo calendar date (YYYY-MM-DD) of an instant, for list dates. */
export function cairoDate(at: Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: FOLLOWUP_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}

// ---------------------------------------------------------------------------
// Feature flag
// ---------------------------------------------------------------------------

export const FOLLOWUP_FLAG_KEY = 'feature.teachers_followup';

/**
 * The flag's staff list (chat.config feature.teachers_followup, joined with commas): staff ids; '*' = everyone;
 * missing or empty = off for everyone.
 */
export function followupEnabledFor(raw: string | undefined, accountId: string): boolean {
  const items = (raw ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (items.length === 0) return false;
  return items.includes('*') || items.includes(accountId.toLowerCase());
}

// ---------------------------------------------------------------------------
// Scope
// ---------------------------------------------------------------------------

export type FollowupScopeKind = 'all' | 'operations' | 'none';

/**
 * Who may read the follow-up and over which teachers.
 *   all         the super admin, or a Teachers department MANAGER (basis `teachers` and staff role manager)
 *   operations  an Operations supervisor, for their OWN teachers only (chat.operations_teacher_ids)
 *   none        everyone else (department members of Teachers who are not managers, Sales, teachers, parents ...)
 * A Teachers-department member who is also an Operations supervisor gets `operations`, never `all`.
 */
export function decideFollowupScope(b: { superAdmin: boolean; teachers: boolean; operations: boolean }, isManager: boolean): FollowupScopeKind {
  if (b.superAdmin || (b.teachers && isManager)) return 'all';
  if (b.operations) return 'operations';
  return 'none';
}

// ---------------------------------------------------------------------------
// Aggregation
// ---------------------------------------------------------------------------

export interface MonthCounts {
  completed: { count: number; minutes: number };
  upcoming: number;
  trials: number;
  /** Of `trials`: the trial lessons of the month whose student ended up subscribing (trial_outcome.result = 'subscribed'). */
  trialsSubscribed: number;
  studentApology: number;
  /**
   * Of `studentApology`: the lessons excused in this month that were made up -- a make-up (makeup_for = the excused
   * lesson) that was actually HELD. Tied to the original lesson, so a January make-up of a December excuse counts in
   * December. Never above `studentApology` (one live make-up per excused lesson).
   */
  studentApologyMadeUp: number;
  teacherApology: number;
  studentNoShow: number;
  teacherNoShow: number;
  noReport: number;
  lateness: number;
  leaves: number;
  complaints: number;
  praise: number;
}

export const emptyCounts = (): MonthCounts => ({
  completed: { count: 0, minutes: 0 },
  upcoming: 0,
  trials: 0,
  trialsSubscribed: 0,
  studentApology: 0,
  studentApologyMadeUp: 0,
  teacherApology: 0,
  studentNoShow: 0,
  teacherNoShow: 0,
  noReport: 0,
  lateness: 0,
  leaves: 0,
  complaints: 0,
  praise: 0,
});

type NumericColumn = Exclude<keyof MonthCounts, 'completed'>;
const BUCKET_COLUMN: Record<Exclude<LessonBucket, 'completed'>, NumericColumn> = {
  upcoming: 'upcoming',
  trial: 'trials',
  studentApology: 'studentApology',
  teacherApology: 'teacherApology',
  studentNoShow: 'studentNoShow',
  teacherNoShow: 'teacherNoShow',
  noReport: 'noReport',
};

export function addLesson(c: MonthCounts, bucket: LessonBucket, minutes: number): void {
  if (bucket === 'completed') {
    c.completed.count += 1;
    c.completed.minutes += minutes;
  } else {
    c[BUCKET_COLUMN[bucket]] += 1;
  }
}

/** The totals row: the column-wise sum of the rows (never a separate query). */
export function sumCounts(rows: ReadonlyArray<MonthCounts>): MonthCounts {
  const t = emptyCounts();
  for (const r of rows) {
    t.completed.count += r.completed.count;
    t.completed.minutes += r.completed.minutes;
    for (const k of ['upcoming', 'trials', 'trialsSubscribed', 'studentApology', 'studentApologyMadeUp', 'teacherApology', 'studentNoShow', 'teacherNoShow', 'noReport', 'lateness', 'leaves', 'complaints', 'praise'] as const) {
      t[k] += r[k];
    }
  }
  return t;
}

export interface LengthGroup {
  minutes: number;
  classes: number;
  totalMinutes: number;
}
export interface BucketGroups {
  groups: LengthGroup[];
  total: { classes: number; totalMinutes: number };
}

/** One bucket's lessons grouped by scheduled length, shortest first, plus the group total. */
export function groupByLength(minutesOfEach: ReadonlyArray<number>): BucketGroups {
  const by = new Map<number, number>();
  for (const m of minutesOfEach) by.set(m, (by.get(m) ?? 0) + 1);
  const groups = [...by.entries()].sort((a, b) => a[0] - b[0]).map(([minutes, classes]) => ({ minutes, classes, totalMinutes: minutes * classes }));
  return { groups, total: { classes: minutesOfEach.length, totalMinutes: minutesOfEach.reduce((a, b) => a + b, 0) } };
}
