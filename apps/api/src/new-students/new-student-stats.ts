import { ACADEMY_ZONE } from '../platform/time-zone';

/**
 * New-student statistics (owner request, 2026-12-29), pure: no database, no clock.
 *
 * WHICH DATE A STUDENT COUNTS ON -- "the day the student first joined Chat":
 * the earliest `chat.student_enrolment.assigned_at` that lists the student.
 * That one row exists for BOTH ways a family arrives -- a trial that Operations
 * assigned (origin `trial`) and a family a supervisor or Sales entered by hand
 * (origin `intake`, PD-42) -- and it is written once, never moved. A renewal, a
 * package top-up or an added subject writes no enrolment row, so it is never
 * counted again. An added child (`added_children`) is a NEW student in a family
 * that is not new.
 *
 * A student with NO enrolment row was loaded before the new-student flow
 * existed (the Core sync / backfill). `learner.created_at` of those is the day
 * they were loaded, not the day they joined, so they get no date and are
 * reported apart ("no join date") -- never as new in the month they were loaded.
 *
 * WHERE A STUDENT CAME FROM, and whether they paid -- read from what is recorded, never guessed. Four kinds:
 *   trial        first enrolment is origin `trial` (a trial lesson Sales recorded as "subscribed", assigned by Operations)
 *                AND money has arrived for them (the service decides "paid": a recorded, not voided, not fully refunded
 *                `chat.payment` of the student or of their family). THIS is the headline "new students" number.
 *   transferred  first enrolment is origin `intake` (entered by hand: the move from the old system) AND the student has a
 *                live carried-over package (`learner_subscription.source = 'carried_over'`). Counted on its own, beside
 *                the headline, never added to it.
 *   trial_unpaid origin `trial` but no payment recorded yet. Shown apart, "not paid yet".
 *   entered      origin `intake` without a carried-over package: the record cannot say moved or new. Shown apart.
 *   (none)       no enrolment at all: loaded before the flow; no kind and no join date.
 *
 * A FAMILY is new on the first day any of its students joined. A family that
 * has even one undated (loaded-before) student is an old family: it is counted
 * apart, and a child added later is a new student in an old family.
 *
 * Days and months are the academy's own (Africa/Cairo).
 */

export const SOURCES = ['trial', 'transferred', 'trial_unpaid', 'entered'] as const;
export type Source = (typeof SOURCES)[number];

export interface StatLearner {
  learnerId: string;
  name: string;
  familyId: string;
  familyName: string;
  /** The first enrolment's instant, or null when the student has none (loaded before the flow). */
  joinedAt: Date | null;
  supervisor: { id: string; name: string } | null;
  /** Where the student came from; null when they have no enrolment. */
  source: Source | null;
}

export interface StatsQuery {
  /** 'YYYY-MM-DD', academy days, inclusive. */
  from: string;
  to: string;
  /** The period compared with; by default the same number of days right before `from`. */
  compareFrom?: string;
  compareTo?: string;
  supervisorId?: string | null;
  /** Only this source; null/undefined = all. */
  source?: Source | null;
  /** The students the viewer may see; null = all. A family's date still reads ALL its students. */
  visible?: ReadonlySet<string> | null;
  /** Today in the academy's zone, 'YYYY-MM-DD'. */
  today: string;
  /** How many months the table shows, ending with the month of `today`. */
  months?: number;
}

export interface Basic {
  families: number;
  students: number;
}

/** The two numbers, and the same two for each source (the source filter does not change `by`). */
export interface Count extends Basic {
  by: Record<Source, Basic>;
}

export interface MonthRow extends Count {
  month: string;
  /** Against the month before. */
  diff: Basic;
}

export interface StatsResult {
  scope: { supervisorId: string | null; source: Source | null };
  thisMonth: { month: string } & Count;
  period: {
    from: string;
    to: string;
    current: Count;
    previous: { from: string; to: string } & Count;
    diff: Basic;
  };
  months: MonthRow[];
  /** Students who joined inside the period (only when a supervisor is chosen), oldest first. */
  people: Array<{ learnerId: string; name: string; familyId: string; familyName: string; joinedOn: string; source: Source | null }>;
  /** The ones that cannot be placed in any month: loaded before the flow existed. */
  noJoinDate: Basic;
  supervisors: Array<{ id: string; name: string; students: number }>;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: ACADEMY_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' });

/** The academy's calendar day of an instant, 'YYYY-MM-DD'. */
export function academyDay(at: Date): string {
  return dayFormat.format(at);
}

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + n;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

const sub = (a: Basic, b: Basic): Basic => ({ families: a.families - b.families, students: a.students - b.students });

export function computeStats(learners: StatLearner[], q: StatsQuery): StatsResult {
  const supervisorId = q.supervisorId ?? null;
  const source = q.source ?? null;
  const dayOf = new Map<string, string | null>(); // learner -> join day
  for (const l of learners) dayOf.set(l.learnerId, l.joinedAt ? academyDay(l.joinedAt) : null);

  // A family's day: its first student's, unless one of its students has no date (an old family).
  // Its source is the source of that first student (a tie goes to the earlier source in SOURCES).
  const familyDay = new Map<string, string | null>();
  const familySource = new Map<string, Source | null>();
  const rank = (x: Source | null) => (x === null ? 99 : SOURCES.indexOf(x));
  for (const l of learners) {
    const d = dayOf.get(l.learnerId) ?? null;
    const seen = familyDay.get(l.familyId);
    if (seen === undefined) {
      familyDay.set(l.familyId, d);
      familySource.set(l.familyId, l.source);
    } else if (seen === null || d === null) familyDay.set(l.familyId, null);
    else if (d < seen || (d === seen && rank(l.source) < rank(familySource.get(l.familyId) ?? null))) {
      familyDay.set(l.familyId, d);
      familySource.set(l.familyId, l.source);
    }
  }

  const seen = (l: StatLearner) => !q.visible || q.visible.has(l.learnerId);
  const mineOf = (l: StatLearner) => seen(l) && (supervisorId === null || l.supervisor?.id === supervisorId);
  const chosen = learners.filter(mineOf);
  const chosenFamilies = new Set(chosen.map((l) => l.familyId));

  const basic = (from: string, to: string, only: Source | null): Basic => {
    const students = chosen.filter((l) => {
      const d = dayOf.get(l.learnerId);
      return d !== null && d !== undefined && d >= from && d <= to && (only === null || l.source === only);
    }).length;
    let families = 0;
    for (const f of chosenFamilies) {
      const d = familyDay.get(f);
      if (d !== null && d !== undefined && d >= from && d <= to && (only === null || familySource.get(f) === only)) families += 1;
    }
    return { families, students };
  };
  const count = (from: string, to: string): Count => ({
    ...basic(from, to, source),
    by: Object.fromEntries(SOURCES.map((k) => [k, basic(from, to, k)])) as Record<Source, Basic>,
  });

  const monthBounds = (month: string) => {
    const from = `${month}-01`;
    return { from, to: addDays(`${addMonths(month, 1)}-01`, -1) };
  };

  const thisMonthKey = q.today.slice(0, 7);
  const span = daysBetween(q.from, q.to) + 1;
  const prevTo = q.compareTo ?? addDays(q.from, -1);
  const prevFrom = q.compareFrom ?? addDays(prevTo, -(span - 1));
  const current = count(q.from, q.to);
  const previous = count(prevFrom, prevTo);

  const shown = Math.max(1, Math.min(q.months ?? 12, 36));
  const months: MonthRow[] = [];
  for (let i = shown - 1; i >= 0; i -= 1) {
    const month = addMonths(thisMonthKey, -i);
    const b = monthBounds(month);
    const here = count(b.from, b.to);
    const before = monthBounds(addMonths(month, -1));
    months.push({ month, ...here, diff: sub(here, count(before.from, before.to)) });
  }

  const people = supervisorId === null
    ? []
    : chosen
        .flatMap((l) => {
          const d = dayOf.get(l.learnerId);
          return d && d >= q.from && d <= q.to && (source === null || l.source === source) ? [{ learnerId: l.learnerId, name: l.name, familyId: l.familyId, familyName: l.familyName, joinedOn: d, source: l.source }] : [];
        })
        .sort((a, b) => a.joinedOn.localeCompare(b.joinedOn) || a.name.localeCompare(b.name));

  const undated = chosen.filter((l) => dayOf.get(l.learnerId) === null);
  const noJoinDate: Basic = {
    students: undated.length,
    families: [...chosenFamilies].filter((f) => familyDay.get(f) === null).length,
  };

  const bySupervisor = new Map<string, { id: string; name: string; students: number }>();
  for (const l of learners) {
    if (!l.supervisor || !seen(l)) continue;
    const row = bySupervisor.get(l.supervisor.id) ?? { id: l.supervisor.id, name: l.supervisor.name, students: 0 };
    row.students += 1;
    bySupervisor.set(l.supervisor.id, row);
  }

  return {
    scope: { supervisorId, source },
    thisMonth: { month: thisMonthKey, ...count(`${thisMonthKey}-01`, monthBounds(thisMonthKey).to) },
    period: { from: q.from, to: q.to, current, previous: { from: prevFrom, to: prevTo, ...previous }, diff: sub(current, previous) },
    months,
    people,
    noJoinDate,
    supervisors: [...bySupervisor.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
}
