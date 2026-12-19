/**
 * Payment link: the date a lesson package runs to, worked out from the child's
 * own weekly lesson times. It is a suggestion for the "Period to" field of a
 * payment link; the staff member can overwrite it. Pure: no database here.
 */

/** A regular weekly lesson time: ISO weekday (1 = Monday), live from `validFrom`, up to but not including `validTo`. */
export type WeeklyTime = { weekday: number; validFrom: string; validTo: string | null };

/** A pause or stop: the child has no lessons from `from` up to but not including `to` (null: no end date). */
export type PauseSpan = { from: string; to: string | null };

/** Five years: a package that would run longer than this has no weekly times worth counting. */
export const MAX_SPAN_DAYS = 366 * 5;

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isCalendarDate(value: string): boolean {
  if (!DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * The date of the `lessons`-th lesson, counting from `from` (itself included when it has one), or null when the
 * child has no weekly times that yield that many lessons within five years. Each weekly time is one lesson, so a
 * child with two times on the same weekday has two lessons that day. Paused days give no lesson.
 */
export function nthLessonDate(input: { from: string; lessons: number; times: WeeklyTime[]; pauses: PauseSpan[] }): string | null {
  const { from, lessons, times, pauses } = input;
  if (!isCalendarDate(from) || !Number.isInteger(lessons) || lessons < 1 || times.length === 0) return null;
  const start = Date.parse(`${from}T00:00:00Z`);
  let left = lessons;
  for (let i = 0; i <= MAX_SPAN_DAYS; i += 1) {
    const at = new Date(start + i * DAY_MS);
    const day = at.toISOString().slice(0, 10);
    if (pauses.some((p) => day >= p.from && (p.to === null || day < p.to))) continue;
    const weekday = ((at.getUTCDay() + 6) % 7) + 1;
    for (const t of times) {
      if (t.weekday === weekday && day >= t.validFrom && (t.validTo === null || day < t.validTo)) left -= 1;
    }
    if (left <= 0) return day;
  }
  return null;
}
