import { invalid } from '../finance/finance-rules';
import type { EngineViewer } from './payroll-rules';

/**
 * PD-93: the hourly rate of a teacher depends on the number of students. The pure rules (no database), so every number is unit-testable.
 *
 *  - Only an HOURLY teacher whose profile says they teach Arabs or both; only lessons (with a report) of a COUNTED SUBJECT, of a student who is
 *    Arab as the teacher's scope says, are paid at the tier rate. Other hours keep the teacher's own rate. A counted subject is one whose
 *    course category is Quran (by itself), or one a person switched on for this teacher (every month until switched off). The subject is the
 *    LESSON's own subject (a student's added subject is its own course, not the primary one).
 *  - A student COUNTS for a teacher when, in the subjects counted for that teacher, they were active with them at least `minDays` days of the
 *    academy month (a day of a pause or stop, or of a closed package -- ended and not renewed -- is not active; after a transfer each teacher
 *    has only their own days; the days of several counted subjects are joined), once per teacher. A person who enters the teachers' pay may add
 *    or remove one student for the month, with a written reason.
 *  - The tiers pay from `startMonth` on (2027-01): an earlier month never changes. An approved slip is frozen anyway.
 */

export const TEACHER_SCOPES = ['arab', 'non_arab', 'both'] as const;
export type TeacherScope = (typeof TEACHER_SCOPES)[number];
export function parseTeacherScope(v: unknown): TeacherScope | null {
  if (v === null || v === '') return null;
  if (typeof v === 'string' && (TEACHER_SCOPES as readonly string[]).includes(v)) return v as TeacherScope;
  throw invalid('studentScope must be arab, non_arab or both');
}

/** The course types that count BY THEMSELVES, as before this amendment: Quran and Arabic foundation (nothing that counts today stops counting). Every other category is switched on per teacher. */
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

/** Does this subject count for this teacher: its course type counts by itself, or the teacher's list has it. */
export const subjectCounts = (category: string | null, courseId: string | null, optIns: ReadonlySet<string>): boolean =>
  (category !== null && TIER_CATEGORIES.includes(category)) || (courseId !== null && optIns.has(courseId));

/**
 * A lesson is a tier hour: its OWN subject counts for the teacher (or the student was added by hand for the month), the lesson is not a trial,
 * and the student is one the teacher's scope accepts.
 */
export const isTierLesson = (
  scope: TeacherScope | null, isArab: boolean | null, category: string | null, courseId: string | null,
  optIns: ReadonlySet<string>, addedByHand: boolean,
): boolean => scopeAccepts(scope, isArab) && (addedByHand || subjectCounts(category, courseId, optIns));

// ---------------------------------------------------------------- the count

export type NotCountedWhy = 'few_days' | 'not_arab' | 'not_marked' | 'other_course' | 'removed';

/** One subject of one student with one teacher in the month: the active day numbers and the two dates behind the notices. */
export interface SubjectDays {
  learnerId: string; name: string; isArab: boolean | null;
  subjectId: string | null; courseId: string | null; courseName: string | null; category: string | null;
  days: readonly number[];
  /** The day the subject's package closed (ended, not renewed: its group locked), when that falls in or before the month and is still the standing state. */
  closedSince: string | null;
  /** The day the student's pause or stop began, when it overlaps the month. */
  pausedSince: string | null;
  /** A closed package of a family that may pay outside Chat (Core): the days were NOT dropped; this is a notice only, staff decide. */
  closedUnsureSince?: string | null;
}
export interface CountAdjust { learnerId: string; action: 'add' | 'remove'; reason: string }
export interface SubjectLine { courseId: string | null; courseName: string | null; counted: boolean; days: number }
export interface StudentNotice { pausedSince: string | null; closedSince: string | null; closedSubject: string | null; closedUnsureSince: string | null; closedUnsureSubject: string | null; lastLessonOn: string | null }
export interface CountedStudent { learnerId: string; name: string; days: number; added: boolean; reason: string | null; subjects: SubjectLine[]; notice: StudentNotice }
export interface NotCountedStudent { learnerId: string; name: string; days: number; why: NotCountedWhy; reason: string | null; subjects: SubjectLine[]; notice: StudentNotice }
/** How many students the teacher has in one subject, and whether the subject counts (by itself, or switched on). */
export interface SubjectBreakdown { courseId: string | null; courseName: string | null; category: string | null; counted: boolean; byCategory: boolean; students: number; active: number }
export interface StudentCount {
  count: number; counted: CountedStudent[]; notCounted: NotCountedStudent[]; subjects: SubjectBreakdown[];
  /** The subjects switched on for this teacher that this count used, and the students added by hand (their hours are tier hours). */
  optIns: string[]; addedLearners: string[];
}

const noticeOf = (rows: readonly SubjectDays[], lastLessonOn: string | null): StudentNotice => {
  const closed = rows.filter((r) => r.closedSince !== null).sort((a, b) => (a.closedSince! < b.closedSince! ? -1 : 1))[0];
  const paused = rows.map((r) => r.pausedSince).filter((d): d is string => d !== null).sort()[0] ?? null;
  const unsure = rows.filter((r) => r.closedUnsureSince).sort((a, b) => (a.closedUnsureSince! < b.closedUnsureSince! ? -1 : 1))[0];
  return {
    pausedSince: paused, closedSince: closed?.closedSince ?? null, closedSubject: closed?.courseName ?? null,
    closedUnsureSince: unsure?.closedUnsureSince ?? null, closedUnsureSubject: unsure?.courseName ?? null, lastLessonOn,
  };
};

/**
 * Who counts for one teacher in one month. A student's days are the union of the days of their COUNTED subjects with the teacher (so two
 * counted subjects are one student, and one ended subject does not remove a student who still has another); they count with at least `minDays`,
 * when the scope accepts them; plus any a person added; minus any a person removed. One row per student. `lastLessonOn`: the student's last
 * held lesson with the teacher, for the notice.
 */
export function countStudents(
  scope: TeacherScope | null, rows: readonly SubjectDays[], adjusts: readonly CountAdjust[], minDays: number,
  optIns: ReadonlySet<string> = new Set(), lastLessonOf: ReadonlyMap<string, string> = new Map(),
): StudentCount {
  const byStudent = new Map<string, SubjectDays[]>();
  for (const r of rows) byStudent.set(r.learnerId, [...(byStudent.get(r.learnerId) ?? []), r]);
  const adj = new Map(adjusts.map((a) => [a.learnerId, a]));
  const counted: CountedStudent[] = [];
  const notCounted: NotCountedStudent[] = [];
  const perSubject = new Map<string, SubjectBreakdown>();
  const key = (r: SubjectDays) => r.courseId ?? '-';

  const ordered = [...byStudent.entries()].sort(([ia, a], [ib, b]) => a[0]!.name.localeCompare(b[0]!.name) || ia.localeCompare(ib));
  for (const [learnerId, mine] of ordered) {
    const first = mine[0]!;
    const isOn = (r: SubjectDays) => subjectCounts(r.category, r.courseId, optIns);
    const joined = new Set<number>();
    for (const r of mine) if (isOn(r)) for (const d of r.days) joined.add(d);
    const days = joined.size;
    const lines: SubjectLine[] = mine.map((r) => ({ courseId: r.courseId, courseName: r.courseName, counted: isOn(r), days: r.days.length }));
    const notice = noticeOf(mine, lastLessonOf.get(learnerId) ?? null);
    const accepts = scopeAccepts(scope, first.isArab);
    const meets = accepts && days >= minDays;

    // The breakdown: how many students the teacher has in each subject (those who would count with it on).
    for (const r of mine) {
      const b = perSubject.get(key(r)) ?? { courseId: r.courseId, courseName: r.courseName, category: r.category, counted: isOn(r), byCategory: r.category !== null && TIER_CATEGORIES.includes(r.category), students: 0, active: 0 };
      if (accepts && r.days.length >= minDays) b.students += 1;
      if (accepts && r.days.length > 0) b.active += 1;
      perSubject.set(key(r), b);
    }

    const a = adj.get(learnerId);
    const base = { learnerId, name: first.name, days, subjects: lines, notice };
    if (a?.action === 'remove') { notCounted.push({ ...base, why: 'removed', reason: a.reason }); continue; }
    if (a?.action === 'add') { counted.push({ ...base, added: true, reason: a.reason }); continue; }
    if (!mine.some(isOn)) { notCounted.push({ ...base, why: 'other_course', reason: null }); continue; }
    if (!accepts) { notCounted.push({ ...base, why: first.isArab === null ? 'not_marked' : 'not_arab', reason: null }); continue; }
    if (!meets) { notCounted.push({ ...base, why: 'few_days', reason: null }); continue; }
    counted.push({ ...base, added: false, reason: null });
  }
  const subjects = [...perSubject.values()].sort((a, b) => Number(b.byCategory) - Number(a.byCategory) || (a.courseName ?? '').localeCompare(b.courseName ?? ''));
  return {
    count: counted.length, counted, notCounted, subjects,
    optIns: [...optIns].sort(), addedLearners: counted.filter((c) => c.added).map((c) => c.learnerId),
  };
}

// ---------------------------------------------------------------- who may do what

/** Changing the tier settings and a month's count, and the teacher's scope: the super admin and the manager of the Teachers department. */
export const canEditTiers = (v: EngineViewer): boolean => v.role === 'super_admin' || v.managedKinds.has('teachers');

/**
 * A month's count (add or remove a student, switch a subject on or off for a teacher): the super admin, the manager of the Teachers
 * department, and the Teachers department's members who enter the teachers' pay. Never wider than who sees the teachers' payroll.
 */
export const canEditCount = (v: EngineViewer): boolean =>
  v.role === 'super_admin' || v.managedKinds.has('teachers') || v.memberKinds?.has('teachers') === true;

/** The Arab mark of a student: the super admin, the managers of Operations and Teachers, and the members of those two departments. */
export function canSetArabMark(v: { role: string; managedKinds: ReadonlySet<string>; memberKinds?: ReadonlySet<string> }): boolean {
  if (v.role === 'super_admin') return true;
  for (const k of ['operations', 'teachers']) if (v.managedKinds.has(k) || v.memberKinds?.has(k) === true) return true;
  return false;
}
