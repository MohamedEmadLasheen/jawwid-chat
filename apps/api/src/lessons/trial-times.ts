import { Prisma } from '@prisma/client';
import { stateError } from './lesson.service';

/**
 * THE TRIAL TIME RULE (owner, 2026-12-12; amended 2026-12-17): a teacher's time is flexible. A start
 * time is closed for a trial in exactly one case: the start is not in the future (a trial cannot be
 * booked into the past). A lesson the teacher already has at that time (an open, held or missed one of
 * any kind) does NOT close it any more: the picker marks the time `free: false` and the answer carries
 * the note "المعلم عنده حصة في نفس الوقت" (TEACHER_BUSY_NOTE), and the booking is saved.
 *
 * Nothing else closes a time: not a weekly availability window, a work pattern /
 * shift, a day off, the day of the week, the booking lead, the make-up horizon,
 * or a gap between lessons. Those settings still govern a student's weekly
 * lessons and make-ups (chat.teacher_free_slots); a trial ignores them and
 * REPORTS them (`usualHours`, `dayOff`) so the person booking can see them.
 *
 * This is the only place that decides a trial's time, for the picker
 * (`trialDays`), for booking and for moving a trial (`checkTrialTime`).
 */

/** The lessons that hold a teacher's time -- the exclusion constraint's own `where`. */
const HOLDS = Prisma.sql`(l.outcome IS NULL OR l.outcome IN ('held', 'student_no_show', 'teacher_no_show'))`;

type Db = Pick<Prisma.TransactionClient, '$queryRaw'>;

export type BusyInterval = { startsAt: string; endsAt: string; kind: string };
export type TrialTime = { startsAt: string; free: boolean };
export type TrialDay = {
  /** The calendar day on the academy's clock, YYYY-MM-DD. */
  date: string;
  /** The teacher's day-off flag for that day: reported, never closing. */
  dayOff: boolean;
  /** The teacher's weekly availability for that weekday ("HH:MM"): reported, never closing. Empty when none is set. */
  usualHours: Array<{ start: string; end: string }>;
  /** The lessons that hold the teacher's time on that day (times only: no names, no students). */
  busy: BusyInterval[];
  /** Every start on the step grid, free or not. */
  times: TrialTime[];
};

const hhmm = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;

export async function academyZone(db: Db): Promise<string> {
  const [r] = await db.$queryRaw<Array<{ zone: string }>>`
    SELECT coalesce((SELECT c.value #>> '{}' FROM chat.config c WHERE c.key = 'schedule.timezone'), 'Africa/Cairo') AS zone`;
  return r.zone;
}

/** The academy's today, YYYY-MM-DD. */
export async function academyToday(db: Db): Promise<string> {
  const zone = await academyZone(db);
  const [r] = await db.$queryRaw<Array<{ today: string }>>`SELECT to_char((now() AT TIME ZONE ${zone}), 'YYYY-MM-DD') AS today`;
  return r.today;
}

/**
 * `days` calendar days from `from` on the academy's clock: every start on the
 * `step` grid, whether it is free for a trial of `duration`, and the lessons that
 * hold the teacher's time. Starts already passed are left out.
 */
export async function trialDays(
  db: Db,
  teacherId: string,
  from: string,
  days: number,
  duration: number,
  step: number,
): Promise<{ zone: string; days: TrialDay[] }> {
  const zone = await academyZone(db);
  const grid = await db.$queryRaw<Array<{ day: string; starts_at: Date; free: boolean }>>`
    WITH d AS (
      SELECT g::date AS day FROM generate_series(${from}::date, ${from}::date + (${days}::int - 1), interval '1 day') g
    ), cand AS (
      SELECT DISTINCT d.day, ((d.day + make_interval(mins => m)) AT TIME ZONE ${zone}) AS starts_at
        FROM d CROSS JOIN generate_series(0, 1439, ${step}::int) m
    )
    SELECT to_char(c.day, 'YYYY-MM-DD') AS day, c.starts_at,
           NOT EXISTS (
             SELECT 1 FROM chat.lesson l
              WHERE l.teacher_id = ${teacherId}::uuid AND ${HOLDS}
                AND tstzrange(l.starts_at, l.ends_at) && tstzrange(c.starts_at, c.starts_at + make_interval(mins => ${duration}::int))
           ) AS free
      FROM cand c
     WHERE c.starts_at > now()
     ORDER BY c.starts_at`;
  const busy = await db.$queryRaw<Array<{ starts_at: Date; ends_at: Date; kind: string; day: string; end_day: string }>>`
    SELECT l.starts_at, l.ends_at, l.kind,
           to_char((l.starts_at AT TIME ZONE ${zone})::date, 'YYYY-MM-DD') AS day,
           to_char(((l.ends_at - interval '1 second') AT TIME ZONE ${zone})::date, 'YYYY-MM-DD') AS end_day
      FROM chat.lesson l
     WHERE l.teacher_id = ${teacherId}::uuid AND ${HOLDS}
       AND tstzrange(l.starts_at, l.ends_at) && tstzrange(
             (${from}::date)::timestamp AT TIME ZONE ${zone},
             ((${from}::date + ${days}::int)::timestamp) AT TIME ZONE ${zone})
     ORDER BY l.starts_at`;
  const dayOffs = await db.$queryRaw<Array<{ day: string }>>`
    SELECT to_char(o.day, 'YYYY-MM-DD') AS day FROM chat.teacher_day_off o
     WHERE o.teacher_id = ${teacherId}::uuid AND o.day >= ${from}::date AND o.day < ${from}::date + ${days}::int`;
  const windows = await db.$queryRaw<Array<{ weekday: number; start_minute: number; end_minute: number }>>`
    SELECT a.weekday::int AS weekday, a.start_minute, a.end_minute FROM chat.teacher_availability a
     WHERE a.teacher_id = ${teacherId}::uuid ORDER BY a.weekday, a.start_minute`;
  const off = new Set(dayOffs.map((r) => r.day));
  const out: TrialDay[] = [];
  for (let i = 0; i < days; i += 1) {
    const date = shiftDay(from, i);
    const weekday = isoWeekday(date);
    out.push({
      date,
      dayOff: off.has(date),
      usualHours: windows.filter((w) => w.weekday === weekday).map((w) => ({ start: hhmm(w.start_minute), end: hhmm(w.end_minute) })),
      busy: busy
        .filter((b) => b.day === date || b.end_day === date || (b.day < date && date < b.end_day))
        .map((b) => ({ startsAt: b.starts_at.toISOString(), endsAt: b.ends_at.toISOString(), kind: b.kind })),
      times: grid.filter((r) => r.day === date).map((r) => ({ startsAt: r.starts_at.toISOString(), free: r.free })),
    });
  }
  return { zone, days: out };
}

/**
 * Owner, 2026-12-17: the note shown -- never a refusal -- when the teacher has another lesson at the chosen time of a
 * make-up or a trial. The Arabic is the owner's exact wording.
 */
export const TEACHER_BUSY_NOTE = { ar: 'المعلم عنده حصة في نفس الوقت', en: 'The teacher has a lesson at the same time' } as const;

/** What a saved make-up or trial says about the teacher's other lesson: nothing, or the note. Spread into the answer. */
export function teacherBusyFields(busy: boolean): { teacherBusy: boolean; teacherBusyNote: string | null } {
  return { teacherBusy: busy, teacherBusyNote: busy ? TEACHER_BUSY_NOTE.ar : null };
}

/**
 * Whether the teacher has another lesson (any kind, open, held or missed) overlapping [startsAt, endsAt), apart from
 * `exceptLessonId`. It only informs: a make-up or a trial is saved either way.
 */
export async function teacherHasLessonAt(db: Db, teacherId: string, startsAt: Date, endsAt: Date, exceptLessonId: string | null = null): Promise<boolean> {
  const rows = await db.$queryRaw<Array<{ busy: boolean }>>`
    SELECT EXISTS (
      SELECT 1 FROM chat.lesson l
       WHERE l.teacher_id = ${teacherId}::uuid AND ${HOLDS}
         AND (${exceptLessonId}::uuid IS NULL OR l.id <> ${exceptLessonId}::uuid)
         AND tstzrange(l.starts_at, l.ends_at) && tstzrange(${startsAt}::timestamptz, ${endsAt}::timestamptz)
    ) AS busy`;
  return rows[0]?.busy === true;
}

export interface TeacherClash { lessonId: string; startsAt: string; endsAt: string; kind: string; learnerName: string }

/**
 * The teacher's other lessons overlapping [startsAt, endsAt), for the warning shown BEFORE a make-up or a trial is saved
 * (the same rule as [teacherHasLessonAt], but naming them). Read only; at most 5.
 */
export async function teacherClashesAt(db: Db, teacherId: string, startsAt: Date, endsAt: Date, exceptLessonId: string | null = null): Promise<TeacherClash[]> {
  const rows = await db.$queryRaw<Array<{ id: string; starts_at: Date; ends_at: Date; kind: string; learner_name: string }>>`
    SELECT l.id::text AS id, l.starts_at, l.ends_at, l.kind::text AS kind, n.name AS learner_name
      FROM chat.lesson l
      JOIN chat.learner n ON n.id = l.learner_id
     WHERE l.teacher_id = ${teacherId}::uuid AND ${HOLDS}
       AND (${exceptLessonId}::uuid IS NULL OR l.id <> ${exceptLessonId}::uuid)
       AND tstzrange(l.starts_at, l.ends_at) && tstzrange(${startsAt}::timestamptz, ${endsAt}::timestamptz)
     ORDER BY l.starts_at
     LIMIT 5`;
  return rows.map((r) => ({ lessonId: r.id, startsAt: r.starts_at.toISOString(), endsAt: r.ends_at.toISOString(), kind: r.kind, learnerName: r.learner_name }));
}

/**
 * A trial's time must be in the future; that is all it must be. Another lesson of the teacher at that time does NOT
 * refuse it (owner, 2026-12-17): the answer says whether there is one, and the booking goes through.
 */
export async function checkTrialTime(db: Db, teacherId: string, startsAt: Date, duration: number): Promise<{ busy: boolean }> {
  if (startsAt.getTime() <= Date.now()) throw stateError('that time has already passed; choose a time in the future');
  return { busy: await teacherHasLessonAt(db, teacherId, startsAt, new Date(startsAt.getTime() + duration * 60_000)) };
}

function shiftDay(day: string, n: number): string {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

function isoWeekday(day: string): number {
  const w = new Date(`${day}T12:00:00Z`).getUTCDay();
  return w === 0 ? 7 : w;
}
