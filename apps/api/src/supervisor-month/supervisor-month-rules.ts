import { convertMinor, type PerUsd } from '../payroll-engine/payroll-rules';

/**
 * PD-103: the supervisor month ("حصيلة المشرفات"), pure: no database, no clock. The service reads the rows; everything that decides
 * WHO a payment counts for and WHAT it is lives here, so each rule has a test.
 *
 * A PACKAGE is one purchase: an instalment plan, a payment request, or (staff-recorded, no request) a payment on its own. A student is
 * counted once, in the month of the package's FIRST standing payment; each payment's money is counted in the month it was paid.
 *
 * TYPES (main subject unless said):
 *   added      another subject of a student who already has one (`payment_request.subject_id`), or a place in a lesson group. Never new.
 *   new        the student's first package ever, and the student came from a trial (an enrolment with a trial lesson).
 *   returning  an earlier package exists (or the student was carried over from the old system / loaded before the flow) and the new
 *              package's first payment is ONE MONTH OR MORE after the last held lesson. Exactly one month counts.
 *   renewal    the same, with less than a month since the last held lesson (or no lesson found to measure from).
 *   unknown    a hand-entered student with no carried-over package and no earlier payment: the record cannot say "new" or "moved from
 *              the old system". Never counted as new: it waits on the "needs a decision" list with its money.
 *
 * WHO IT COUNTS FOR: the supervisor stored on the payment when it was recorded (`credited_supervisor_id`). A new student's payment is
 * stored under the person who recorded the trial as "subscribed"; where that was not known yet the trial's own record is read now (it
 * never changes). Nothing is ever read from the student's CURRENT supervisor here, so a later move changes no old month.
 */

export const FIRST_MONTH = '2027-01';
export const TYPES = ['new', 'renewal', 'returning', 'added'] as const;
export type PackageType = (typeof TYPES)[number] | 'unknown';
export const LENGTHS = ['1', '2', '3', '6', '12', 'other'] as const;
export type Length = (typeof LENGTHS)[number];
export const COMMISSION_FROM_MONTHS = 3;

/** One standing payment (or matched Stripe charge) with everything the rules need. Money in minor units. */
export interface PayRow {
  source: 'payment' | 'stripe';
  paymentId: string;
  packageKey: string;
  familyId: string | null;
  /** The student the payment is for (the payment's, its request's, its instalment's, or the family's only child). */
  learnerId: string | null;
  /** A trial's payment before the family exists. */
  trialLessonId: string | null;
  childName: string | null;
  paidOn: string; // YYYY-MM-DD
  amountMinor: number;
  refundedMinor: number;
  currency: string;
  department: 'sales' | 'operations';
  creditedSupervisorId: string | null;
  planMonths: number | null;
  lessonsIncluded: number | null;
  /** The added subject this payment buys (learner_subject id), null = the main subject. */
  addedSubjectId: string | null;
  addedSubjectName: string | null;
  /** A place in a lesson group. */
  groupName: string | null;
  instalment: boolean;
}

export interface LearnerFacts {
  learnerId: string;
  name: string;
  familyId: string;
  familyName: string | null;
  /** The main subject (the enrolment's course), null when none is set. */
  mainSubject: string | null;
  /** A trial-origin enrolment lists the student; the person who recorded that trial as subscribed. */
  trialOrigin: boolean;
  trialSupervisorId: string | null;
  /** Entered by hand (intake) and carried over from the old system (a carried-over package). */
  carriedOver: boolean;
  /** No enrolment row at all: loaded before the new-student flow. */
  loadedBefore: boolean;
  /** The current supervisor: only used for what is OWED now (overdue instalments), never for what was paid. */
  currentSupervisorId: string | null;
}

export interface Package {
  key: string;
  learnerId: string | null;
  firstPaidOn: string;
  /** What the first payment brought in (after refunds): a package whose first payment was given back in full is not a student. */
  firstNetMinor: number;
  type: PackageType;
  /** 'needs a decision' reason when type is unknown. */
  subject: string;
  planMonths: number | null;
  lessonsIncluded: number | null;
  isAdded: boolean;
  isGroup: boolean;
  supervisorId: string | null;
  /** Why nobody can be named: 'no_supervisor' | 'new_or_moved' | null. */
  undecided: 'no_supervisor' | 'new_or_moved' | null;
}

export const addMonthsDay = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(d, last)).padStart(2, '0')}`;
};

/** Returning: the first payment is one month or more after the last held lesson (exactly one month counts). */
export const isReturning = (lastLessonOn: string | null, firstPaidOn: string): boolean =>
  lastLessonOn !== null && firstPaidOn >= addMonthsDay(lastLessonOn, 1);

export const lengthOf = (planMonths: number | null): Length =>
  planMonths !== null && (LENGTHS as readonly string[]).includes(String(planMonths)) ? (String(planMonths) as Length) : 'other';

/** "عليها عمولة" from three months; fewer months or single lessons: none; a length nobody recorded: unknown. */
export const commissionOf = (planMonths: number | null, lessonsIncluded: number | null): 'commission' | 'no_commission' | 'unknown' => {
  if (planMonths !== null) return planMonths >= COMMISSION_FROM_MONTHS ? 'commission' : 'no_commission';
  return lessonsIncluded !== null ? 'no_commission' : 'unknown';
};

export const netOf = (r: { amountMinor: number; refundedMinor: number }): number => r.amountMinor - r.refundedMinor;

/** Units of each currency per 1 USD for a month: USD 1, AED and SAR fixed, EGP the month's payroll rate. */
export function perUsdFor(egpPerUsd: number | null, fixed: Readonly<Record<string, number>>): PerUsd {
  return { ...fixed, USD: 1, EGP: egpPerUsd };
}

/** An amount in EGP minor units; null when a rate is missing. */
export const toEgp = (minor: number, currency: string, perUsd: PerUsd): number | null => convertMinor(minor, currency, 'EGP', perUsd);

/** Sums per currency to one EGP figure: null when any currency has no rate. Rounded once per currency. */
export function egpOf(byCurrency: Readonly<Record<string, number>>, perUsd: PerUsd): number | null {
  let total = 0;
  for (const [cur, minor] of Object.entries(byCurrency)) {
    if (minor === 0) continue;
    const e = toEgp(minor, cur, perUsd);
    if (e === null) return null;
    total += e;
  }
  return total;
}

export const addTo = (into: Record<string, number>, currency: string, minor: number): void => {
  into[currency] = (into[currency] ?? 0) + minor;
};

/**
 * Decides every package's type and supervisor from the whole history of the students involved.
 * `history`: every standing payment of those students up to the end of the month; `lastLesson(learner, day)`: the day of the student's
 * last held lesson before `day`, or null.
 */
export function classifyPackages(history: readonly PayRow[], facts: ReadonlyMap<string, LearnerFacts>, lastLesson: (learnerId: string, day: string) => string | null): Map<string, Package> {
  const byKey = new Map<string, PayRow[]>();
  for (const r of history) {
    const list = byKey.get(r.packageKey) ?? [];
    list.push(r);
    byKey.set(r.packageKey, list);
  }
  const base = new Map<string, Package>();
  for (const [key, rows] of byKey) {
    rows.sort((a, b) => a.paidOn.localeCompare(b.paidOn) || a.paymentId.localeCompare(b.paymentId));
    const first = rows[0]!;
    const learnerId = rows.find((r) => r.learnerId)?.learnerId ?? null;
    const f = learnerId ? facts.get(learnerId) ?? null : null;
    const pm = rows.find((r) => r.planMonths !== null)?.planMonths ?? null;
    const lessons = rows.find((r) => r.lessonsIncluded !== null)?.lessonsIncluded ?? null;
    const isAdded = first.addedSubjectId !== null;
    const isGroup = first.groupName !== null;
    base.set(key, {
      key,
      learnerId,
      firstPaidOn: first.paidOn,
      firstNetMinor: netOf(first),
      type: 'unknown',
      subject: isGroup ? first.groupName! : isAdded ? first.addedSubjectName ?? '' : f?.mainSubject ?? '',
      planMonths: pm,
      lessonsIncluded: lessons,
      isAdded,
      isGroup,
      supervisorId: first.creditedSupervisorId,
      undecided: null,
    });
  }

  // Each student's main-subject packages, oldest first.
  const mainOf = new Map<string, Package[]>();
  for (const p of base.values()) {
    if (p.learnerId && !p.isAdded && !p.isGroup) {
      const list = mainOf.get(p.learnerId) ?? [];
      list.push(p);
      mainOf.set(p.learnerId, list);
    }
  }
  for (const list of mainOf.values()) list.sort((a, b) => a.firstPaidOn.localeCompare(b.firstPaidOn) || a.key.localeCompare(b.key));

  for (const p of base.values()) {
    const f = p.learnerId ? facts.get(p.learnerId) ?? null : null;
    if (p.isAdded || p.isGroup) p.type = 'added';
    else if (!p.learnerId) {
      // A trial's payment before the student is registered is a new student's money; anything else with no student cannot be told.
      const trial = history.some((r) => r.packageKey === p.key && r.trialLessonId !== null);
      p.type = trial ? 'new' : 'unknown';
    } else {
      const list = mainOf.get(p.learnerId) ?? [];
      const earlier = list.findIndex((x) => x.key === p.key) > 0;
      const before = earlier || (f?.carriedOver ?? false) || (f?.loadedBefore ?? false);
      if (before) p.type = isReturning(lastLesson(p.learnerId, p.firstPaidOn), p.firstPaidOn) ? 'returning' : 'renewal';
      else p.type = f?.trialOrigin ? 'new' : 'unknown';
    }
    // A payment that names no single student cannot be told apart by type at all: that is a missing supervisor, not a missing origin.
    if (p.type === 'unknown') p.undecided = p.learnerId ? 'new_or_moved' : 'no_supervisor';
    // A new student's money follows the trial's record when the payment stored nobody.
    if (p.type === 'new' && p.supervisorId === null && f?.trialSupervisorId) p.supervisorId = f.trialSupervisorId;
    if (p.supervisorId === null && p.undecided === null) p.undecided = 'no_supervisor';
  }
  return base;
}

/** The supervisor a single payment counts for: the one stored on it; a new student's own trial supervisor when none was stored. */
export function supervisorOfPayment(r: PayRow, pkg: Package | undefined, facts: ReadonlyMap<string, LearnerFacts>): string | null {
  if (r.creditedSupervisorId) return r.creditedSupervisorId;
  if (pkg?.type === 'new') {
    const f = r.learnerId ? facts.get(r.learnerId) : null;
    return f?.trialSupervisorId ?? null;
  }
  return null;
}
