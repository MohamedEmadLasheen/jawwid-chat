import { isUuid } from '../communication/conversations/conversation.service';

/**
 * PD-97 (registration): the extra subjects a NEW private student is registered with, in the same save as the student.
 * Pure rules, so they are unit-tested without a database. The database work is `StudentSubjectsService.createAtRegistrationTx`.
 *
 * The first subject is the student's own (teacher, course, supervisor, weekly times); everything here is for the OTHERS.
 */

export const MAX_REGISTRATION_SUBJECTS = 5;
const MAX_SLOTS = 14;
const MAX_PRICE = 1_000_000_000;

export interface RegistrationSlot {
  /** ISO weekday: 1 = Monday ... 7 = Sunday. */
  weekday: number;
  /** "HH:MM" on a 5-minute step. */
  time: string;
}

export interface RegistrationSubject {
  /** The course as named on the form (an existing course is matched by name, a new name is added, as for the first subject). */
  course: string;
  teacherId: string;
  /** null = the student's own supervisor (the default, prefilled from the first subject). */
  supervisorId: string | null;
  /** The package size, when known. */
  lessons: number | null;
  /** Major units, 0 when there is no price (a family entered by hand has none). */
  packagePrice: number;
  schedule: RegistrationSlot[];
}

type Fail = (reason: string) => Error;

/** `key` is the path used in messages, for example `children[0].subjects`. Undefined / null = no extra subject. */
export function parseRegistrationSubjects(raw: unknown, key: string, fail: Fail): RegistrationSubject[] {
  if (raw === undefined || raw === null) return [];
  if (!Array.isArray(raw)) throw fail(`${key}: a list of subjects`);
  if (raw.length > MAX_REGISTRATION_SUBJECTS) throw fail(`${key}: at most ${MAX_REGISTRATION_SUBJECTS} extra subjects`);
  return raw.map((s, i) => one(s, `${key}[${i}]`, fail));
}

function one(raw: unknown, at: string, fail: Fail): RegistrationSubject {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw fail(`${at}: required`);
  const s = raw as Record<string, unknown>;
  const course = typeof s.course === 'string' ? s.course.trim() : '';
  if (!course) throw fail(`${at}.course: required`);
  if (course.length > 120) throw fail(`${at}.course: at most 120 characters`);
  if (typeof s.teacherId !== 'string' || !isUuid(s.teacherId)) throw fail(`${at}.teacherId: required`);
  let supervisorId: string | null = null;
  if (s.supervisorId !== undefined && s.supervisorId !== null && s.supervisorId !== '') {
    if (typeof s.supervisorId !== 'string' || !isUuid(s.supervisorId)) throw fail(`${at}.supervisorId: an id`);
    supervisorId = s.supervisorId.toLowerCase();
  }
  let lessons: number | null = null;
  if (s.lessons !== undefined && s.lessons !== null && s.lessons !== '') {
    const n = typeof s.lessons === 'string' ? Number(s.lessons) : s.lessons;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 1000) throw fail(`${at}.lessons: a whole number from 1 to 1000`);
    lessons = n;
  }
  let packagePrice = 0;
  if (s.packagePrice !== undefined && s.packagePrice !== null && s.packagePrice !== '') {
    const n = typeof s.packagePrice === 'string' ? Number(s.packagePrice) : s.packagePrice;
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > MAX_PRICE || Math.round(n * 100) !== n * 100) {
      throw fail(`${at}.packagePrice: an amount of 0 or more, at most two decimals`);
    }
    packagePrice = n;
  }
  const schedule = parseWeeklyTimes(s.schedule, `${at}.schedule`, fail, false);
  return { course, teacherId: (s.teacherId as string).toLowerCase(), supervisorId, lessons, packagePrice, schedule };
}

/** The weekly lesson times of one subject, as the forms send them: `[{ weekday: 1..7, time: "HH:MM" }]`, sorted, no duplicate. */
export function parseWeeklyTimes(raw: unknown, key: string, fail: Fail, required: boolean): RegistrationSlot[] {
  const slots = raw === undefined || raw === null ? [] : raw;
  if (!Array.isArray(slots) || slots.length > MAX_SLOTS) throw fail(`${key}: at most ${MAX_SLOTS} weekly lesson times`);
  if (required && slots.length === 0) throw fail(`${key}: at least one weekly lesson time (a day and an hour)`);
  const schedule = slots.map((x, j) => {
    if (typeof x !== 'object' || x === null) throw fail(`${key}[${j}]: required`);
    const slot = x as Record<string, unknown>;
    const weekday = Number(slot.weekday);
    if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) throw fail(`${key}[${j}].weekday: 1 (Monday) to 7 (Sunday)`);
    const time = typeof slot.time === 'string' ? slot.time.trim() : '';
    if (!/^([01]\d|2[0-3]):[0-5][05]$/.test(time)) throw fail(`${key}[${j}].time: HH:MM, on a 5-minute step (for example 15:25 or 15:30)`);
    return { weekday, time };
  });
  if (new Set(schedule.map((x) => `${x.weekday}@${x.time}`)).size !== schedule.length) throw fail(`${key}: a lesson time is listed twice`);
  schedule.sort((a, b) => a.weekday - b.weekday || a.time.localeCompare(b.time));
  return schedule;
}

/** A lesson's length in minutes (default 30, as at registration). */
export function parseLessonLength(raw: unknown, key: string, fail: Fail): number {
  if (raw === undefined || raw === null || raw === '') return 30;
  const n = typeof raw === 'string' ? Number(raw) : raw;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 15 || n > 240) throw fail(`${key}: a whole number of minutes from 15 to 240`);
  return n;
}

export function foldCourse(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase();
}

export function minuteOf(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

/**
 * The student's subjects must be different courses, and their weekly times must not overlap (one student cannot be in two
 * lessons at once). `primary` is the first subject. Returns the refusal sentence, or null when all is well. The
 * database says the same at save time (`SchedulingService.assertFree` -> "clashes with another subject").
 */
export function registrationClash(
  primary: { course: string | null; schedule: readonly RegistrationSlot[] },
  subjects: readonly RegistrationSubject[],
  durationMinutes: number,
): string | null {
  const units = [
    { name: primary.course?.trim() || 'the first subject', schedule: primary.schedule },
    ...subjects.map((s) => ({ name: s.course, schedule: s.schedule })),
  ];
  const seen = new Set<string>();
  for (const u of units.slice(primary.course ? 0 : 1)) {
    const k = foldCourse(u.name);
    if (seen.has(k)) return `the student is registered in "${u.name}" more than once`;
    seen.add(k);
  }
  for (let a = 0; a < units.length; a++) {
    for (let b = a + 1; b < units.length; b++) {
      for (const x of units[a]!.schedule) {
        for (const y of units[b]!.schedule) {
          if (x.weekday === y.weekday && Math.abs(minuteOf(x.time) - minuteOf(y.time)) < durationMinutes) {
            return `the lesson time ${x.time} (weekday ${x.weekday}) of "${units[a]!.name}" clashes with "${units[b]!.name}" at ${y.time}: one student cannot have two lessons at once`;
          }
        }
      }
    }
  }
  return null;
}

/** A subject takes the student's supervisor unless a different one was chosen: only a different choice is stored (rule 2). */
export function ownSupervisorOf(chosen: string | null, students: string | null): string | null {
  return chosen && chosen !== students ? chosen : null;
}

/** A subject whose teacher is the student's own teacher shares the student's chat (case B); every other gets its own (case A). */
export function sharesStudentChat(subjectTeacherId: string, studentTeacherId: string | null): boolean {
  return studentTeacherId !== null && subjectTeacherId === studentTeacherId;
}

export interface PaymentLine {
  /** null = the student's first subject. */
  subjectId: string | null;
  /** What this subject's package costs, in minor units. */
  priceMinor: number;
}

/**
 * One payment for several subjects: split the money across the packages, in the order given, each up to its price, so every
 * package shows what was paid for it (a partial payment fills the first ones; the last may be partly paid).
 * `explicit` (subjectId -> minor units) lets staff choose the split; it must add up to `totalMinor` and fit each price.
 * Throws a plain Error with the reason (the caller turns it into its 400).
 */
export function splitPayment(
  lines: readonly PaymentLine[],
  totalMinor: number,
  explicit?: ReadonlyMap<string | null, number>,
): Array<{ subjectId: string | null; amountMinor: number }> {
  if (!Number.isInteger(totalMinor) || totalMinor < 1) throw new Error('amount: more than zero');
  const owed = lines.reduce((n, l) => n + l.priceMinor, 0);
  if (totalMinor > owed) throw new Error(`amount: at most the total of the packages (${owed})`);
  if (explicit) {
    let sum = 0;
    const out = lines.map((l) => {
      const a = explicit.get(l.subjectId) ?? 0;
      if (!Number.isInteger(a) || a < 0 || a > l.priceMinor) throw new Error(`allocations: each subject from 0 to its own price (${l.priceMinor})`);
      sum += a;
      return { subjectId: l.subjectId, amountMinor: a };
    });
    if (sum !== totalMinor) throw new Error(`allocations: the parts must add up to the payment (${totalMinor}), they add up to ${sum}`);
    return out;
  }
  let left = totalMinor;
  return lines.map((l) => {
    const a = Math.min(left, l.priceMinor);
    left -= a;
    return { subjectId: l.subjectId, amountMinor: a };
  });
}
