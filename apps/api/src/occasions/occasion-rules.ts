import { CommError, CommErrorCode } from '../platform/errors';

export const OCCASION_KINDS = ['staff', 'teacher', 'contact', 'learner'] as const;
export type OccasionKind = (typeof OCCASION_KINDS)[number];

/** The academy's own zone: a join day is the Cairo calendar day the row was created. */
export const ACADEMY_ZONE = 'Africa/Cairo';

const DAYS_IN_MONTH = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31] as const; // February: a leap day is a real birthday
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const invalid = (msg: string) => new CommError(CommErrorCode.OCCASION_INVALID, msg, 400);

export function parseKind(raw: unknown): OccasionKind {
  if (typeof raw === 'string' && (OCCASION_KINDS as readonly string[]).includes(raw)) return raw as OccasionKind;
  throw invalid('kind must be staff, teacher, contact or learner');
}

export interface BirthPatch {
  month: number | null;
  day: number | null;
  year: number | null;
}

/** `birthMonth` and `birthDay` go together (both or neither, null clears); `birthYear` is optional and needs them. Undefined = untouched. */
export function parseBirthPatch(body: Record<string, unknown>, current: BirthPatch): BirthPatch | null {
  const touched = ['birthMonth', 'birthDay', 'birthYear'].some((k) => k in body);
  if (!touched) return null;
  const pick = (k: string, cur: number | null): number | null => {
    if (!(k in body)) return cur;
    const v = body[k];
    if (v === null) return null;
    if (typeof v !== 'number' || !Number.isInteger(v)) throw invalid(`${k} must be a whole number or null`);
    return v;
  };
  const month = pick('birthMonth', current.month);
  const day = pick('birthDay', current.day);
  const year = pick('birthYear', current.year);
  if ((month === null) !== (day === null)) throw invalid('birthMonth and birthDay go together');
  if (month !== null && day !== null) {
    if (month < 1 || month > 12) throw invalid('birthMonth must be 1 to 12');
    if (day < 1 || day > DAYS_IN_MONTH[month - 1]!) throw invalid('birthDay is not a day of that month');
  }
  if (year !== null) {
    if (month === null) throw invalid('birthYear needs a birth day and month');
    if (year < 1900 || year > 2100) throw invalid('birthYear must be 1900 to 2100');
    if (month === 2 && day === 29 && !isLeap(year)) throw invalid('29 February does not exist in that year');
  }
  return { month, day, year };
}

export function isLeap(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** A calendar day `YYYY-MM-DD`, real, from 1990 and not after `today` (a person cannot have joined tomorrow). */
export function parseJoinedOn(raw: unknown, today: string): string | null {
  if (raw === null) return null;
  if (typeof raw !== 'string') throw invalid('joinedOn must be YYYY-MM-DD or null');
  const m = DATE_RE.exec(raw);
  if (!m) throw invalid('joinedOn must be YYYY-MM-DD or null');
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const real = new Date(Date.UTC(y, mo - 1, d));
  if (real.getUTCFullYear() !== y || real.getUTCMonth() !== mo - 1 || real.getUTCDate() !== d) throw invalid('joinedOn is not a real day');
  if (y < 1990) throw invalid('joinedOn is before 1990');
  if (raw > today) throw invalid('joinedOn is in the future');
  return raw;
}

export function parseOptedOut(raw: unknown): boolean {
  if (typeof raw !== 'boolean') throw invalid('optedOut must be true or false');
  return raw;
}

/** Feb 29 is greeted on Feb 28 in every year that has no 29 February (owner decision, PD-74). */
export function greetingDayOf(month: number, day: number, year: number): { month: number; day: number } {
  return month === 2 && day === 29 && !isLeap(year) ? { month: 2, day: 28 } : { month, day };
}

/** The calendar day (YYYY-MM-DD) of `at` in a zone. */
export function localDay(at: Date, zone: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at);
}
