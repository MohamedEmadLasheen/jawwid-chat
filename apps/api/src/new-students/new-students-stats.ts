/**
 * New-student statistics (the "الطلاب الجدد" page): how many families and
 * students joined in a period. Pure functions; the SQL that finds each
 * student's join day is in NewStudentStatsService.
 *
 * THE RULE (owner, 2026-12-29): a student is counted once, on the day they
 * JOINED -- never on the day someone typed them into Chat.
 *   1. `typed`: the join day staff entered on the student (chat.person_occasion.joined_on). It wins, because it is
 *      how an old student moved into the system keeps their real month.
 *   2. `first_payment`: otherwise, the day of the student's first paid subscription -- but only when that paid
 *      subscription is the student's FIRST subscription of any kind. A student whose first credit is a carried-over,
 *      backfilled or staff-added package is an old student: a later renewal is not a joining.
 *   3. `unknown`: neither. Counted in no month; shown apart, so staff can type the real day.
 * A family counts on the day its first student joined; a sibling who joins later adds a student, not a family.
 */
export type JoinSource = 'typed' | 'first_payment' | 'unknown';

export interface JoinRow {
  learnerId: string;
  name: string;
  familyId: string;
  /** The family's display name (the parent). */
  familyName: string;
  supervisorId: string | null;
  supervisorName: string | null;
  /** YYYY-MM-DD in the academy's zone; null exactly when source is 'unknown'. */
  joinedOn: string | null;
  source: JoinSource;
}

export interface Counts {
  families: number;
  students: number;
}

export interface Range {
  from: string;
  to: string;
}

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isDay(v: unknown): v is string {
  return typeof v === 'string' && DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v;
}

const MS_DAY = 86_400_000;
const at = (d: string) => Date.parse(`${d}T00:00:00Z`);
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** Both ends included. */
export function dayCount(r: Range): number {
  return Math.round((at(r.to) - at(r.from)) / MS_DAY) + 1;
}

/** The period of the same length that ends the day before `r` starts. */
export function previousRange(r: Range): Range {
  const n = dayCount(r);
  return { from: iso(at(r.from) - n * MS_DAY), to: iso(at(r.from) - MS_DAY) };
}

export function monthOf(day: string): string {
  return day.slice(0, 7);
}

export function monthRange(month: string): Range {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

const inRange = (d: string, r: Range) => d >= r.from && d <= r.to;

/** The day each family's first known student joined, among `rows`. */
function firstDayOfFamilies(rows: JoinRow[]): Map<string, string> {
  const first = new Map<string, string>();
  for (const r of rows) {
    if (r.joinedOn === null) continue;
    const seen = first.get(r.familyId);
    if (seen === undefined || r.joinedOn < seen) first.set(r.familyId, r.joinedOn);
  }
  return first;
}

/** New families and students in `range`; `rows` are already limited to the scope the viewer asked for. */
export function countIn(rows: JoinRow[], range: Range): Counts {
  const first = firstDayOfFamilies(rows);
  let families = 0;
  for (const d of first.values()) if (inRange(d, range)) families++;
  const students = rows.filter((r) => r.joinedOn !== null && inRange(r.joinedOn, range)).length;
  return { families, students };
}

/** Every month from `first` to `last` (YYYY-MM, both included), each with its counts. */
export function monthlySeries(rows: JoinRow[], first: string, last: string): Array<{ month: string } & Counts> {
  const firstDay = firstDayOfFamilies(rows);
  const families = new Map<string, number>();
  for (const d of firstDay.values()) families.set(monthOf(d), (families.get(monthOf(d)) ?? 0) + 1);
  const students = new Map<string, number>();
  for (const r of rows) if (r.joinedOn !== null) students.set(monthOf(r.joinedOn), (students.get(monthOf(r.joinedOn)) ?? 0) + 1);
  const out: Array<{ month: string } & Counts> = [];
  for (let m = first; m <= last; m = addMonths(m, 1)) out.push({ month: m, families: families.get(m) ?? 0, students: students.get(m) ?? 0 });
  return out;
}

/** Students with no reliable join day, and the families none of whose students has one. */
export function unknownCounts(rows: JoinRow[]): Counts {
  const known = firstDayOfFamilies(rows);
  const unknownRows = rows.filter((r) => r.joinedOn === null);
  const families = new Set(unknownRows.map((r) => r.familyId).filter((f) => !known.has(f)));
  return { families: families.size, students: unknownRows.length };
}

export interface FamilyInRange {
  familyId: string;
  familyName: string;
  supervisorNames: string[];
  /** The day the family's first student joined. */
  joinedOn: string;
  students: Array<{ learnerId: string; name: string; joinedOn: string; source: JoinSource; supervisorId: string | null }>;
}

/** The families that joined in `range`, with the students who joined in it (newest first). */
export function familiesIn(rows: JoinRow[], range: Range): FamilyInRange[] {
  const first = firstDayOfFamilies(rows);
  const byFamily = new Map<string, JoinRow[]>();
  for (const r of rows) {
    if (r.joinedOn === null || !inRange(r.joinedOn, range)) continue;
    byFamily.set(r.familyId, [...(byFamily.get(r.familyId) ?? []), r]);
  }
  const out: FamilyInRange[] = [];
  for (const [familyId, kids] of byFamily) {
    const sorted = [...kids].sort((a, b) => (a.joinedOn as string).localeCompare(b.joinedOn as string) || a.name.localeCompare(b.name));
    out.push({
      familyId,
      familyName: sorted[0]!.familyName,
      supervisorNames: [...new Set(sorted.map((k) => k.supervisorName).filter((n): n is string => n !== null))],
      // The family's own day (its first student), even when only a later sibling falls in the range.
      joinedOn: first.get(familyId) as string,
      students: sorted.map((k) => ({ learnerId: k.learnerId, name: k.name, joinedOn: k.joinedOn as string, source: k.source, supervisorId: k.supervisorId })),
    });
  }
  return out.sort((a, b) => b.students[0]!.joinedOn.localeCompare(a.students[0]!.joinedOn) || a.familyName.localeCompare(b.familyName));
}
