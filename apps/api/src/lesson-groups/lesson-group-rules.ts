/**
 * PD-94: the pure rules of lesson groups (جروب / كورس). No database here, so every rule is unit-testable.
 *
 *  - Price kinds: `normal` pays the group's price; `grant` (منحة) and `offer` (عرض) pay LESS (a price of zero is allowed).
 *  - A late joiner pays only for the lessons that remain: a course, the lessons left in the course; a monthly group, the lessons
 *    left in the student's current cycle (from the join day up to the student's own renewal day).
 *  - Moving (private -> group, group -> private, group -> group) carries the remaining VALUE: remaining lessons x the price per
 *    lesson of what the student bought. The student may pay extra for more lessons. Nothing is moved by itself.
 *
 * Money is integer minor units. Dates are `YYYY-MM-DD` strings (the academy's calendar days, no time zone arithmetic).
 */
import { CommError, CommErrorCode } from '../platform/errors';

export const GROUP_KINDS = ['monthly', 'course'] as const;
export type GroupKind = (typeof GROUP_KINDS)[number];
export const PRICE_KINDS = ['normal', 'grant', 'offer'] as const;
export type PriceKind = (typeof PRICE_KINDS)[number];
export const TRIAL_MODES = ['none', 'private', 'group'] as const;
export type TrialMode = (typeof TRIAL_MODES)[number];

/** A group with fewer than this many live students is "small": its supervisor is alerted. Nothing moves by itself. */
export const MIN_GROUP_SIZE = 2;

export const invalid = (message: string) => new CommError(CommErrorCode.VALIDATION, message, 400);
export const denied = (message: string) => new CommError(CommErrorCode.LESSON_DENIED, message, 403);
export const notFound = (message = 'الجروب غير موجود') => new CommError(CommErrorCode.LESSON_NOT_FOUND, message, 404);
export const conflict = (message: string) => new CommError(CommErrorCode.LESSON_STATE, message, 409);

/** User-facing Arabic messages (the academy's name is always written جَوِّد). */
export const MSG = {
  groupNotFound: 'الجروب غير موجود.',
  notAllowed: 'إدارة الجروبات للعمليات والمبيعات والمدير العام فقط.',
  notYourGroup: 'لا يمكنك الاطلاع على هذا الجروب.',
  nameRequired: 'اكتب اسم الجروب أو الكورس.',
  subjectRequired: 'اكتب المادة.',
  kindInvalid: 'النوع يكون جروب شهري (monthly) أو كورس (course).',
  priceInvalid: 'السعر رقم صحيح بالقروش وليس سالبًا.',
  maxInvalid: 'الحد الأقصى لعدد الطلاب رقم لا يقل عن 2، أو اتركه فارغًا لعدم وجود حد.',
  courseNeedsDates: 'الكورس له تاريخ بداية ونهاية وعدد حصص.',
  monthlyNoDates: 'الجروب الشهري ليس له تاريخ نهاية ولا عدد حصص ثابت.',
  teacherNotFound: 'المعلم غير موجود أو غير نشط.',
  supervisorNotFound: 'المشرف المسؤول غير موجود أو غير نشط.',
  learnerNotFound: 'الطالب غير موجود.',
  alreadyMember: 'هذا الطالب موجود في الجروب بالفعل.',
  notMember: 'هذا الطالب ليس في الجروب.',
  groupFull: 'الجروب وصل إلى الحد الأقصى لعدد الطلاب. ارفع الحد أولًا.',
  groupClosed: 'هذا الجروب مغلق ولا يقبل طلابًا جددًا.',
  priceKindInvalid: 'نوع السعر: عادي (normal) أو منحة (grant) أو عرض (offer).',
  specialPriceLower: 'سعر المنحة أو العرض يجب أن يكون أقل من سعر الجروب.',
  normalPriceFixed: 'السعر العادي هو سعر الجروب نفسه. لسعر أقل اختر منحة أو عرضًا.',
  noTimesYet: 'حدد مواعيد الجروب أولًا حتى نحسب عدد الحصص.',
  clash: 'في تعارض في المواعيد: المعلم أو أحد الطلاب مشغول في هذا الوقت.',
  slotInvalid: 'الموعد: يوم من 1 إلى 7، وبداية بالدقائق من 0 إلى 1439، ومدة من 15 إلى 240 دقيقة.',
  noLessonsToPay: 'لا توجد حصص متبقية للدفع.',
  moveSame: 'الطالب موجود في هذا الجروب بالفعل.',
  moveNeedsConfirm: 'لازم تأكيد صريح (confirm) بعد مراجعة الحساب.',
  moveNoPackage: 'لا توجد باقة خاصة للطالب لنقل قيمتها.',
  moveNeedsPrivatePrice: 'اكتب سعر الحصة الخاصة الجديدة (pricePerLessonMinor).',
  moveCurrency: 'لا يمكن النقل بين عملتين مختلفتين.',
  sameGroupOnly: 'اختر جروبًا آخر.',
  substituteIsTeacher: 'المعلم البديل لا يكون هو معلم المادة نفسه.',
  subjectsClash: 'مادتان في نفس الكورس لا تلتقيان في وقت واحد: الطلاب يحضرون كل المواد.',
  subjectsInvalid: 'المواد: قائمة (حتى 8) لكل مادة اسم ومعلم ومواعيد.',
  supervisorsInvalid: 'المشرفون: مشرف واحد على الأقل (حتى 8) بدون تكرار.',
  responsibilityInvalid: 'مسؤولية المشرف نص لا يزيد عن 300 حرف.',
} as const;

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

const DAY_RE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const isDay = (v: unknown): v is string => typeof v === 'string' && DAY_RE.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** First day of the month after `day`. */
export function firstOfNextMonth(day: string): string {
  const [y, m] = day.split('-').map(Number) as [number, number];
  return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
}

export function firstOfMonth(day: string): string {
  return `${day.slice(0, 7)}-01`;
}

/** ISO weekday 1 (Monday) .. 7 (Sunday). */
export function isoWeekday(day: string): number {
  const d = new Date(`${day}T00:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

// ---------------------------------------------------------------------------
// Weekly times
// ---------------------------------------------------------------------------

export interface SlotTime {
  weekday: number;
  startMinute: number;
  durationMinutes: number;
  validFrom?: string | null;
  validTo?: string | null;
}

export function parseSlots(raw: unknown): SlotTime[] {
  if (!Array.isArray(raw) || raw.length > 14) throw invalid(MSG.slotInvalid);
  const slots = raw.map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const { weekday, startMinute, durationMinutes } = o;
    if (!Number.isInteger(weekday) || (weekday as number) < 1 || (weekday as number) > 7) throw invalid(MSG.slotInvalid);
    if (!Number.isInteger(startMinute) || (startMinute as number) < 0 || (startMinute as number) > 1439) throw invalid(MSG.slotInvalid);
    if (!Number.isInteger(durationMinutes) || (durationMinutes as number) < 15 || (durationMinutes as number) > 240) throw invalid(MSG.slotInvalid);
    return { weekday: weekday as number, startMinute: startMinute as number, durationMinutes: durationMinutes as number };
  });
  // Two of the group's own times never overlap.
  for (let i = 0; i < slots.length; i++) {
    for (let j = i + 1; j < slots.length; j++) {
      if (weeklyOverlap(slots[i] as SlotTime, slots[j] as SlotTime)) throw invalid(MSG.slotInvalid);
    }
  }
  return slots;
}

/** Do two weekly times overlap (same time zone assumed)? */
export function weeklyOverlap(a: SlotTime, b: SlotTime): boolean {
  if (a.weekday !== b.weekday) return false;
  return a.startMinute < b.startMinute + b.durationMinutes && b.startMinute < a.startMinute + a.durationMinutes;
}

/** How many times the weekly slots fall in `[from, until)`; a slot counts only inside its own valid span. */
export function countOccurrences(slots: readonly SlotTime[], from: string, until: string): number {
  let n = 0;
  for (let d = from; d < until; d = addDays(d, 1)) {
    const wd = isoWeekday(d);
    for (const s of slots) {
      if (s.weekday !== wd) continue;
      if (s.validFrom && d < s.validFrom) continue;
      if (s.validTo && d >= s.validTo) continue;
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------------------
// Price kinds
// ---------------------------------------------------------------------------

export interface MemberPrice {
  priceKind: PriceKind;
  priceMinor: number;
}

/**
 * The price a member pays. `normal` is always the group's price. A `grant` or an `offer` pays less than the group's price (zero
 * is allowed); without a price they default to zero (a full grant).
 */
export function resolveMemberPrice(groupPriceMinor: number, kind: unknown, priceMinor: unknown): MemberPrice {
  const k = kind === undefined || kind === null ? 'normal' : kind;
  if (!(PRICE_KINDS as readonly unknown[]).includes(k)) throw invalid(MSG.priceKindInvalid);
  if (k === 'normal') {
    if (priceMinor !== undefined && priceMinor !== null && priceMinor !== groupPriceMinor) throw invalid(MSG.normalPriceFixed);
    return { priceKind: 'normal', priceMinor: groupPriceMinor };
  }
  const p = priceMinor === undefined || priceMinor === null ? 0 : priceMinor;
  if (typeof p !== 'number' || !Number.isInteger(p) || p < 0) throw invalid(MSG.priceInvalid);
  if (p >= groupPriceMinor) throw invalid(MSG.specialPriceLower);
  return { priceKind: k as PriceKind, priceMinor: p };
}

/** A zero price is never a payment: it is recorded by staff as a credit (a grant), so it is never "the first paid subscription". */
export const needsPayment = (priceMinor: number): boolean => priceMinor > 0;

// ---------------------------------------------------------------------------
// Late joining
// ---------------------------------------------------------------------------

export interface JoinInput {
  kind: GroupKind;
  /** The member's own price (the group's, or a grant/offer price). */
  memberPriceMinor: number;
  /** The group's weekly times. */
  slots: readonly SlotTime[];
  joinOn: string;
  /** Monthly: the student's own renewal day (default: the first of next month). */
  renewalOn?: string | null;
  /** Course only. */
  lessonsTotal?: number | null;
  /** Course only: lessons of the course already given or counted before `joinOn` (never voided or moved ones). */
  lessonsDoneBeforeJoin?: number;
}

export interface JoinPreview {
  lessonsLeft: number;
  /** The lessons a whole cycle (monthly) or the whole course holds. */
  lessonsInFull: number;
  /** The member's own price per lesson, rounded to the nearest minor unit. */
  pricePerLessonMinor: number;
  amountDueMinor: number;
  renewalOn: string | null;
}

/**
 * What a student pays on joining. A student who joins on the first day pays the whole price; a late joiner pays only for the
 * remaining lessons (never more than the whole price). The price per lesson is the whole price over the lessons of a whole
 * cycle (monthly: the calendar month of the join day) or of the whole course.
 */
export function joinPreview(i: JoinInput): JoinPreview {
  if (i.kind === 'course') {
    const total = i.lessonsTotal ?? 0;
    if (total < 1) throw invalid(MSG.courseNeedsDates);
    const left = clamp(total - (i.lessonsDoneBeforeJoin ?? 0), 0, total);
    return finish(i.memberPriceMinor, left, total, null);
  }
  if (i.slots.length === 0) throw invalid(MSG.noTimesYet);
  const monthStart = firstOfMonth(i.joinOn);
  const monthEnd = firstOfNextMonth(i.joinOn);
  const full = countOccurrences(i.slots, monthStart, monthEnd);
  if (full < 1) throw invalid(MSG.noTimesYet);
  const renewalOn = i.renewalOn ?? monthEnd;
  if (renewalOn <= i.joinOn) throw invalid('يوم التجديد يجب أن يكون بعد يوم الانضمام.');
  const left = countOccurrences(i.slots, i.joinOn, renewalOn);
  // A cycle that runs past the calendar month (a custom renewal day) is never charged more than the whole price.
  return finish(i.memberPriceMinor, left, full, renewalOn);
}

function finish(priceMinor: number, left: number, full: number, renewalOn: string | null): JoinPreview {
  const perLesson = Math.round(priceMinor / full);
  const due = left >= full ? priceMinor : Math.min(priceMinor, Math.round((priceMinor * left) / full));
  return { lessonsLeft: left, lessonsInFull: full, pricePerLessonMinor: perLesson, amountDueMinor: due, renewalOn };
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

// ---------------------------------------------------------------------------
// Moving by value
// ---------------------------------------------------------------------------

export interface LedgerLine {
  lessons: number;
  priceMinor: number;
}

/** The price per lesson of what the student bought: everything paid over everything bought (grants buy lessons at zero). */
export function valuePerLesson(lines: readonly LedgerLine[]): number {
  const lessons = lines.reduce((n, l) => n + l.lessons, 0);
  if (lessons <= 0) return 0;
  return lines.reduce((n, l) => n + l.priceMinor, 0) / lessons;
}

export interface MoveInput {
  remainingLessons: number;
  /** Price per lesson of what the student bought (may be fractional minor units). */
  boughtPerLessonMinor: number;
  /** Price per lesson in the place the student is moving to. */
  targetPerLessonMinor: number;
  /** Extra lessons the student chooses to pay for on top. */
  extraLessons?: number;
}

export interface MoveCalculation {
  remainingLessons: number;
  boughtPerLessonMinor: number;
  remainingValueMinor: number;
  targetPerLessonMinor: number;
  /** Whole lessons the carried value buys in the target. */
  carriedLessons: number;
  /** Value left over after those lessons (less than one target lesson). */
  leftoverValueMinor: number;
  extraLessons: number;
  /** What the student pays for the extra lessons, after using the leftover value. */
  extraToPayMinor: number;
  totalLessons: number;
}

export function moveByValue(i: MoveInput): MoveCalculation {
  const remaining = Math.max(0, Math.trunc(i.remainingLessons));
  const extra = Math.max(0, Math.trunc(i.extraLessons ?? 0));
  const value = Math.round(remaining * i.boughtPerLessonMinor);
  const target = i.targetPerLessonMinor;
  // A free target (price zero) keeps every lesson and costs nothing.
  const carried = target <= 0 ? remaining : Math.floor(value / target);
  const leftover = target <= 0 ? 0 : value - carried * target;
  const extraCost = Math.max(0, extra * Math.max(0, target) - leftover);
  return {
    remainingLessons: remaining,
    boughtPerLessonMinor: Math.round(i.boughtPerLessonMinor),
    remainingValueMinor: value,
    targetPerLessonMinor: Math.round(target),
    carriedLessons: carried,
    leftoverValueMinor: leftover,
    extraLessons: extra,
    extraToPayMinor: extraCost,
    totalLessons: carried + extra,
  };
}

/** The Arabic lines of the calculation, shown BEFORE the student confirms a move. */
export function describeMove(m: MoveCalculation, currency: string): string[] {
  const money = (minor: number) => `${(minor / 100).toFixed(2)} ${currency}`;
  const lines = [
    `الحصص المتبقية: ${m.remainingLessons} × ${money(m.boughtPerLessonMinor)} = ${money(m.remainingValueMinor)}`,
    `سعر الحصة في المكان الجديد: ${money(m.targetPerLessonMinor)}`,
    `الحصص التي تغطيها هذه القيمة: ${m.carriedLessons}`,
  ];
  if (m.extraLessons > 0) lines.push(`حصص إضافية يدفع الطالب ثمنها: ${m.extraLessons} = ${money(m.extraToPayMinor)}`);
  lines.push(`إجمالي الحصص بعد النقل: ${m.totalLessons}`);
  return lines;
}

// ---------------------------------------------------------------------------
// The small group
// ---------------------------------------------------------------------------

export type GroupAlert = { code: 'single_student' | 'empty_group'; messageAr: string };

/** The alerts on a group's page. A group may exist with fewer than two students; the supervisor decides, nothing moves by itself. */
export function groupAlerts(liveStudents: number, closed: boolean): GroupAlert[] {
  if (closed) return [];
  if (liveStudents === 1) {
    return [{ code: 'single_student', messageAr: 'بقي طالب واحد فقط في الجروب. أضف طلابًا أو انقل الطالب إلى جروب آخر أو إلى حصص خاصة.' }];
  }
  if (liveStudents === 0) return [{ code: 'empty_group', messageAr: 'لا يوجد طلاب في الجروب.' }];
  return [];
}
