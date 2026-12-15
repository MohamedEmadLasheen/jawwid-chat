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

// ---------------------------------------------------------------------------
// Phase 2: the greeting
// ---------------------------------------------------------------------------

export const GREETING_TEMPLATE_KEYS = ['occasion_birthday', 'occasion_anniversary'] as const;
export type GreetingTemplateKey = (typeof GREETING_TEMPLATE_KEYS)[number];
export const GREETING_LOCALES = ['ar', 'en'] as const;
export type GreetingLocale = (typeof GREETING_LOCALES)[number];

/** Who a greeting is from. The Arabic name of the academy is written exactly like this, with its diacritics, everywhere. */
export const SENDER_NAMES: Readonly<Record<'academy' | 'management', Readonly<Record<GreetingLocale, string>>>> = {
  academy: { ar: 'جَوِّد', en: 'Jawwid' },
  management: { ar: 'إدارة جَوِّد', en: 'Jawwid management' },
};

/** The one wrong spelling of the academy's name; no text may contain it. */
export const WRONG_ACADEMY_SPELLING = 'جويد';

/** Placeholders a template may use. Anything else is refused when an administrator saves it. */
export const TEMPLATE_PLACEHOLDERS: Readonly<Record<GreetingTemplateKey, readonly string[]>> = {
  occasion_birthday: ['name', 'sender'],
  occasion_anniversary: ['name', 'sender', 'duration', 'years'],
};

export interface LocalParts {
  /** The calendar day in the zone, YYYY-MM-DD. */
  day: string;
  hour: number;
}

export function localParts(at: Date, zone: string): LocalParts {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: '2-digit', hourCycle: 'h23' }).format(at));
  return { day: localDay(at, zone), hour };
}

export type OccasionKindOf = 'birthday' | 'anniversary';

export interface OccasionSubject {
  birthMonth: number | null;
  birthDay: number | null;
  /** YYYY-MM-DD */
  joinedOn: string | null;
}

/**
 * What is celebrated on `day` (the recipient's own calendar day). A 29 February birthday or join day is celebrated on 28 February
 * in a year with no 29 February (owner decision, PD-74). An anniversary needs at least one full year.
 */
export function occasionsOn(s: OccasionSubject, day: string): Array<{ occasion: OccasionKindOf; years: number | null }> {
  const year = Number(day.slice(0, 4));
  const month = Number(day.slice(5, 7));
  const dom = Number(day.slice(8, 10));
  const out: Array<{ occasion: OccasionKindOf; years: number | null }> = [];
  if (s.birthMonth !== null && s.birthDay !== null) {
    const g = greetingDayOf(s.birthMonth, s.birthDay, year);
    if (g.month === month && g.day === dom) out.push({ occasion: 'birthday', years: null });
  }
  if (s.joinedOn) {
    const jy = Number(s.joinedOn.slice(0, 4));
    const g = greetingDayOf(Number(s.joinedOn.slice(5, 7)), Number(s.joinedOn.slice(8, 10)), year);
    if (g.month === month && g.day === dom && year - jy >= 1) out.push({ occasion: 'anniversary', years: year - jy });
  }
  return out;
}

/** "a full year" / "2 full years", in the recipient's language. Arabic follows the number's grammar. */
export function durationText(years: number, locale: GreetingLocale): string {
  if (locale === 'en') return years === 1 ? 'a full year' : `${years} full years`;
  if (years === 1) return 'سنة كاملة';
  if (years === 2) return 'سنتان كاملتان';
  if (years <= 10) return `${years} سنوات كاملة`;
  return `${years} سنة كاملة`;
}

const TEMPLATE_MAX = { title: 80, body: 400 } as const;

/** A template an administrator saves: both fields written, within length, only known placeholders, never the wrong spelling. */
export function parseTemplateText(key: GreetingTemplateKey, locale: GreetingLocale, body: Record<string, unknown>): { title: string; body: string } {
  const bad = (m: string) => new CommError(CommErrorCode.OCCASION_TEMPLATE_INVALID, m, 400);
  const out = { title: '', body: '' };
  for (const field of ['title', 'body'] as const) {
    const v = body[field];
    if (typeof v !== 'string' || v.trim() === '') throw bad(`${field} is required`);
    const text = v.trim();
    if (text.length > TEMPLATE_MAX[field]) throw bad(`${field} is longer than ${TEMPLATE_MAX[field]} characters`);
    if (text.includes(WRONG_ACADEMY_SPELLING)) throw bad(`the academy's name is written "جَوِّد", with its diacritics`);
    for (const m of text.matchAll(/\{(\w+)\}/g)) {
      if (!TEMPLATE_PLACEHOLDERS[key].includes(m[1]!)) throw bad(`{${m[1]}} is not a placeholder of this template`);
    }
    if (/[{}]/.test(text.replace(/\{\w+\}/g, ''))) throw bad('a brace is not part of a placeholder');
    if (locale === 'ar' && /jawwid/i.test(text)) throw bad('the Arabic text writes the academy as "جَوِّد", not in Latin letters');
    out[field] = text;
  }
  return out;
}
