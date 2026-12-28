import { invalid } from '../finance/finance-rules';
import type { EngineViewer } from './payroll-rules';

/**
 * PD-93: the hourly rate of a teacher depends on the number of students. The pure rules (no database), so every number is unit-testable.
 *
 *  - Only an HOURLY teacher whose profile says they teach Arabs or both; only lessons (with a report) of a student whose course type is
 *    Quran or Arabic foundation, and who is Arab as the teacher's scope says, are paid at the tier rate. Other hours keep the teacher's own rate.
 *  - A student COUNTS for a teacher when active with them at least `minDays` days of the academy month (paused days excluded; after a transfer
 *    each teacher has only their own days), once per teacher; a super admin or the teachers manager may add or remove one student for the month.
 *  - The tiers pay from `startMonth` on (2027-01): an earlier month never changes. An approved slip is frozen anyway.
 */

export const TEACHER_SCOPES = ['arab', 'non_arab', 'both'] as const;
export type TeacherScope = (typeof TEACHER_SCOPES)[number];
export function parseTeacherScope(v: unknown): TeacherScope | null {
  if (v === null || v === '') return null;
  if (typeof v === 'string' && (TEACHER_SCOPES as readonly string[]).includes(v)) return v as TeacherScope;
  throw invalid('studentScope must be arab, non_arab or both');
}

/** The course types whose lessons the tier can pay. */
export const TIER_CATEGORIES: readonly string[] = ['quran', 'arabic_foundation'];

export interface Tier { from: number; rateMinor: number }
export interface TierSettings { minDays: number; startMonth: string; tiers: Tier[] }

export const DEFAULT_TIER_SETTINGS: TierSettings = {
  minDays: 15,
  startMonth: '2027-01-01',
  tiers: [{ from: 0, rateMinor: 8000 }, { from: 26, rateMinor: 9000 }, { from: 36, rateMinor: 10000 }],
};

const MAX_RATE_MINOR = 100_000_000;

/** The stored value (chat.config 'payroll.student_tiers') as settings; anything malformed falls back to the default, whole. */
export function tierSettingsFromConfig(value: unknown): TierSettings {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const tiers = Array.isArray(v.tiers)
    ? v.tiers.map((t) => ({ from: (t as Record<string, unknown>)?.from, rateMinor: (t as Record<string, unknown>)?.rate_minor }))
    : [];
  try {
    return validateTierSettings({
      minDays: v.min_days as number,
      startMonth: typeof v.start_month === 'string' ? v.start_month : DEFAULT_TIER_SETTINGS.startMonth,
      tiers: tiers as Tier[],
    });
  } catch {
    return DEFAULT_TIER_SETTINGS;
  }
}
export function tierSettingsToConfig(s: TierSettings): Record<string, unknown> {
  return { min_days: s.minDays, start_month: s.startMonth, tiers: s.tiers.map((t) => ({ from: t.from, rate_minor: t.rateMinor })) };
}

const isWhole = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isInteger(n) && n >= min && n <= max;

/** Throws unless the settings are usable: minDays 1..31; tiers start at 0, strictly increase, and every rate is a positive whole number of piastres. */
export function validateTierSettings(s: TierSettings): TierSettings {
  if (!isWhole(s.minDays, 1, 31)) throw invalid('minDays must be a whole number of days, 1 to 31');
  if (!/^\d{4}-\d{2}-01$/.test(s.startMonth)) throw invalid('startMonth must be the first day of a month');
  if (!Array.isArray(s.tiers) || s.tiers.length < 1 || s.tiers.length > 10) throw invalid('tiers: 1 to 10 tiers');
  let last = -1;
  s.tiers.forEach((t, i) => {
    if (!isWhole(t.from, 0, 100_000)) throw invalid('tier limit must be a whole number of students');
    if (i === 0 && t.from !== 0) throw invalid('the first tier starts at 0 students');
    if (t.from <= last) throw invalid('tier limits must increase');
    if (!isWhole(t.rateMinor, 1, MAX_RATE_MINOR)) throw invalid('tier price must be a positive whole number of piastres');
    last = t.from;
  });
  return { minDays: s.minDays, startMonth: s.startMonth, tiers: s.tiers.map((t) => ({ from: t.from, rateMinor: t.rateMinor })) };
}

/** A partial update of the editable parts: the 15-day number and the tiers. The first month the tiers pay is not editable. */
export function parseTierSettingsPatch(body: Record<string, unknown>, current: TierSettings): TierSettings {
  const next: TierSettings = { ...current };
  if (body.minDays !== undefined) next.minDays = body.minDays as number;
  if (body.tiers !== undefined) {
    if (!Array.isArray(body.tiers)) throw invalid('tiers must be a list');
    next.tiers = body.tiers.map((t) => {
      const o = (t && typeof t === 'object' ? t : {}) as Record<string, unknown>;
      return { from: o.from as number, rateMinor: o.rateMinor as number };
    });
  }
  return validateTierSettings(next);
}

/** The price of an hour at this many students: the last tier whose limit the count has reached. */
export function tierRateFor(count: number, s: TierSettings): number {
  let rate = s.tiers[0]!.rateMinor;
  for (const t of s.tiers) if (count >= t.from) rate = t.rateMinor;
  return rate;
}

/** Do the tiers pay for this month (YYYY-MM-01)? An earlier month never changes. */
export const tiersApplyTo = (first: string, s: TierSettings): boolean => first >= s.startMonth;

/** Is a student of this mark a student of this teacher's scope? Arabs: everyone; both: only a student marked Arab; non-Arabs or unset: none. */
export function scopeAccepts(scope: TeacherScope | null, isArab: boolean | null): boolean {
  if (scope === 'arab') return true;
  if (scope === 'both') return isArab === true;
  return false;
}
/** The tier can apply to this teacher at all. */
export const scopeUsesTier = (scope: TeacherScope | null): boolean => scope === 'arab' || scope === 'both';

/** A student's lessons are tier hours: a Quran or Arabic-foundation course, and a student the scope accepts. */
export const isTierStudent = (scope: TeacherScope | null, isArab: boolean | null, category: string | null): boolean =>
  category !== null && TIER_CATEGORIES.includes(category) && scopeAccepts(scope, isArab);

// ---------------------------------------------------------------- the count

export type NotCountedWhy = 'few_days' | 'not_arab' | 'not_marked' | 'other_course' | 'removed';
export interface StudentDays { learnerId: string; name: string; days: number; isArab: boolean | null; category: string | null }
export interface CountAdjust { learnerId: string; action: 'add' | 'remove'; reason: string }
export interface CountedStudent { learnerId: string; name: string; days: number; added: boolean; reason: string | null }
export interface NotCountedStudent { learnerId: string; name: string; days: number; why: NotCountedWhy; reason: string | null }
export interface StudentCount { count: number; counted: CountedStudent[]; notCounted: NotCountedStudent[] }

/**
 * Who counts for one teacher in one month: a student with at least `minDays` days, of a tier course, accepted by the scope; plus any student a
 * manager added; minus any a manager removed. One row per student whatever the rows given.
 */
export function countStudents(scope: TeacherScope | null, rows: readonly StudentDays[], adjusts: readonly CountAdjust[], minDays: number): StudentCount {
  const byId = new Map<string, StudentDays>();
  for (const r of rows) {
    const had = byId.get(r.learnerId);
    byId.set(r.learnerId, had ? { ...had, days: Math.max(had.days, r.days) } : r);
  }
  const adj = new Map(adjusts.map((a) => [a.learnerId, a]));
  const counted: CountedStudent[] = [];
  const notCounted: NotCountedStudent[] = [];
  for (const r of [...byId.values()].sort((a, b) => a.name.localeCompare(b.name) || a.learnerId.localeCompare(b.learnerId))) {
    const a = adj.get(r.learnerId);
    if (a?.action === 'remove') { notCounted.push({ learnerId: r.learnerId, name: r.name, days: r.days, why: 'removed', reason: a.reason }); continue; }
    if (a?.action === 'add') { counted.push({ learnerId: r.learnerId, name: r.name, days: r.days, added: true, reason: a.reason }); continue; }
    if (r.category === null || !TIER_CATEGORIES.includes(r.category)) { notCounted.push({ learnerId: r.learnerId, name: r.name, days: r.days, why: 'other_course', reason: null }); continue; }
    if (!scopeAccepts(scope, r.isArab)) {
      notCounted.push({ learnerId: r.learnerId, name: r.name, days: r.days, why: r.isArab === null ? 'not_marked' : 'not_arab', reason: null });
      continue;
    }
    if (r.days < minDays) { notCounted.push({ learnerId: r.learnerId, name: r.name, days: r.days, why: 'few_days', reason: null }); continue; }
    counted.push({ learnerId: r.learnerId, name: r.name, days: r.days, added: false, reason: null });
  }
  return { count: counted.length, counted, notCounted };
}

// ---------------------------------------------------------------- who may do what

/** Changing the tier settings and a month's count, and the teacher's scope: the super admin and the manager of the Teachers department. */
export const canEditTiers = (v: EngineViewer): boolean => v.role === 'super_admin' || v.managedKinds.has('teachers');

/** The Arab mark of a student: the super admin, the managers of Operations and Teachers, and the members of those two departments. */
export function canSetArabMark(v: { role: string; managedKinds: ReadonlySet<string>; memberKinds?: ReadonlySet<string> }): boolean {
  if (v.role === 'super_admin') return true;
  for (const k of ['operations', 'teachers']) if (v.managedKinds.has(k) || v.memberKinds?.has(k) === true) return true;
  return false;
}
