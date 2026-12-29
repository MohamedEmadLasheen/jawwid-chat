import { invalid } from '../finance/finance-rules';

/**
 * PD-82 payroll engine: the pure rules (no database), so every number of a payslip is unit-testable.
 *
 * All amounts are integers in minor units of the slip's currency (piastres, cents). A rate that is multiplied by minutes is
 * rounded ONCE, half up, at the end. The manager enters inputs; this module computes everything else.
 */

export const PAY_DEPTS = ['teaching', 'sales', 'operations', 'supervision', 'marketing'] as const;
export type PayDept = (typeof PAY_DEPTS)[number];
/** `former`: a payee whose person was deleted completely (PD-73) but whose slips stay: its id is the payee row's. */
export type PayeeKind = 'teacher' | 'staff' | 'former';
export type TimeKind = 'full' | 'part';

export const isPayDept = (v: unknown): v is PayDept => typeof v === 'string' && (PAY_DEPTS as readonly string[]).includes(v);
export function parsePayDept(v: unknown): PayDept {
  if (isPayDept(v)) return v;
  throw invalid('department must be teaching, sales, operations, supervision or marketing');
}
export function parsePayeeKind(v: unknown): PayeeKind {
  if (v === 'teacher' || v === 'staff' || v === 'former') return v;
  throw invalid('kind must be teacher, staff or former');
}
export function parseTimeKind(v: unknown): TimeKind | null {
  if (v === undefined || v === null || v === '') return null;
  if (v === 'full' || v === 'part') return v;
  throw invalid('timeKind must be full or part');
}

/** A teacher's kind of pay, for the Teachers list: the engine's own terms (hourly / fixed monthly) and working time (part / full). */
export type TeacherType = 'hourly' | 'part' | 'full' | 'setup';
export const TEACHER_SUBJECTS = ['quran', 'arabic', 'math', 'english', 'science', 'other'] as const;
export type TeacherSubject = (typeof TEACHER_SUBJECTS)[number];

/** Hourly terms = hourly; fixed monthly terms = part or full by the working time; no terms, or fixed with no working time = setup. */
export function teacherTypeOf(salaryType: 'hourly' | 'shift' | null | undefined, timeKind: TimeKind | null): TeacherType {
  if (salaryType === 'hourly') return 'hourly';
  if (salaryType === 'shift') return timeKind === 'part' ? 'part' : timeKind === 'full' ? 'full' : 'setup';
  return 'setup';
}

/** null clears the subject; anything else must be one of the six. */
export function parseTeacherSubject(v: unknown): TeacherSubject | null {
  if (v === null || v === '') return null;
  if (typeof v === 'string' && (TEACHER_SUBJECTS as readonly string[]).includes(v)) return v as TeacherSubject;
  throw invalid('subject must be quran, arabic, math, english, science or other');
}

/** The finance department an approved slip counts under in نتيجة الشهر. */
export const FINANCE_DEPT: Readonly<Record<PayDept, string>> = {
  teaching: 'teaching', sales: 'sales', operations: 'operations', supervision: 'supervision', marketing: 'marketing',
};

// ---------------------------------------------------------------- settings

/** Owner-editable rates (chat.config 'payroll.rates'), integer minor units. */
export interface PayRates {
  kpiFullUsdMinor: number;
  kpiPartUsdMinor: number;
  hourlyKpiEgpMinor: number;
  nameRequestEgpMinor: number;
  // Phase 7 (PD-84): USD per paid event. No amount is stated in the code or the docs, so none is invented: null = the owner has not set it yet.
  salesCommissionUsdMinor: number | null;
  renewal3mUsdMinor: number | null;
  renewal6mUsdMinor: number | null;
  crossSellUsdMinor: number | null;
}
export const DEFAULT_RATES: PayRates = {
  kpiFullUsdMinor: 2000, kpiPartUsdMinor: 1000, hourlyKpiEgpMinor: 1000, nameRequestEgpMinor: 1000,
  salesCommissionUsdMinor: null, renewal3mUsdMinor: null, renewal6mUsdMinor: null, crossSellUsdMinor: null,
};
/** The rates the owner may leave unset (phase 7). */
const OPTIONAL_RATES: readonly (keyof PayRates)[] = ['salesCommissionUsdMinor', 'renewal3mUsdMinor', 'renewal6mUsdMinor', 'crossSellUsdMinor'];

const RATE_KEYS: Readonly<Record<keyof PayRates, string>> = {
  kpiFullUsdMinor: 'kpi_full_usd_minor', kpiPartUsdMinor: 'kpi_part_usd_minor',
  hourlyKpiEgpMinor: 'hourly_kpi_egp_minor', nameRequestEgpMinor: 'name_request_egp_minor',
  salesCommissionUsdMinor: 'sales_commission_usd_minor', renewal3mUsdMinor: 'renewal_3m_usd_minor',
  renewal6mUsdMinor: 'renewal_6m_usd_minor', crossSellUsdMinor: 'cross_sell_usd_minor',
};

export function ratesFromConfig(value: unknown): PayRates {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const out = { ...DEFAULT_RATES };
  for (const k of Object.keys(RATE_KEYS) as (keyof PayRates)[]) {
    const raw = v[RATE_KEYS[k]];
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0) out[k] = raw;
  }
  return out;
}
export function ratesToConfig(r: PayRates): Record<string, number> {
  const entries: [string, number][] = [];
  for (const k of Object.keys(RATE_KEYS) as (keyof PayRates)[]) {
    const v = r[k];
    if (v !== null) entries.push([RATE_KEYS[k], v]); // an unset phase-7 rate is simply absent
  }
  return Object.fromEntries(entries);
}
/** A partial update: each given field is a whole number of minor units, 0 or more, at most 100000000 (one million). A phase-7 rate may be sent as null to unset it. */
export function parseRatesPatch(body: Record<string, unknown>, current: PayRates): PayRates {
  const next = { ...current };
  for (const k of Object.keys(RATE_KEYS) as (keyof PayRates)[]) {
    if (body[k] === undefined) continue;
    const n = body[k];
    if (n === null && OPTIONAL_RATES.includes(k)) { next[k] = null as never; continue; }
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100_000_000) throw invalid(`${k} must be a whole number of minor units, 0 or more`);
    next[k] = n;
  }
  return next;
}

// ---------------------------------------------------------------- the slip

export type LineKey = 'base' | 'hours' | 'tier_hours' | 'group_hours' | 'kpi' | 'name_request' | 'bonus' | 'deduction' | 'advance' | 'item' | AwardKind;

// ---------------------------------------------------------------- PD-87: department items and ad-hoc lines

/** What a department item or an ad-hoc line is: it adds (bonus, KPI) or takes away (deduction). */
export const ITEM_KINDS = ['bonus', 'kpi', 'deduction'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
/** The currencies an item may be priced in; every salary is paid in EGP, so each amount is converted to EGP on the slip. */
export const ITEM_CURRENCIES = ['EGP', 'USD', 'AED'] as const;
export type ItemCurrency = (typeof ITEM_CURRENCIES)[number];
export function parseItemKind(v: unknown): ItemKind {
  if (typeof v === 'string' && (ITEM_KINDS as readonly string[]).includes(v)) return v as ItemKind;
  throw invalid('type must be bonus, kpi or deduction');
}
export function parseItemCurrency(v: unknown): ItemCurrency {
  if (typeof v === 'string' && (ITEM_CURRENCIES as readonly string[]).includes(v)) return v as ItemCurrency;
  throw invalid('currency must be EGP, USD or AED');
}
export const itemSign = (k: ItemKind): 1 | -1 => (k === 'deduction' ? -1 : 1);

/** Units of each currency per 1 USD (USD itself is 1); null where no rate is known. */
export type PerUsd = Readonly<Record<string, number | null>>;
/** An amount in minor units of `from`, in minor units of `to`, rounded once; null without a rate. */
export function convertMinor(minor: number, from: string, to: string, perUsd: PerUsd): number | null {
  if (from === to) return minor;
  const f = perUsd[from];
  const t = perUsd[to];
  if (f === null || f === undefined || t === null || t === undefined) return null;
  return Math.round((minor / f) * t);
}

/**
 * One line a department's item or the manager's ad-hoc entry gives a person: `count` x `unitMinor` (in `currency`), converted to the slip's
 * currency (EGP) once. An ad-hoc line has count 1 and no itemId.
 */
export interface ItemLineInput {
  source: 'item' | 'adhoc';
  name: string;
  kind: ItemKind;
  count: number;
  unitMinor: number;
  currency: string;
  /** The department item this counts (item) or the payroll_line that carries it (adhoc: removable before approval). */
  refId: string;
  reason?: string;
}

/** The fixed monthly salary of a staff member of this month: the latest change effective by then, else what the file held before the first change. */
export interface BaseChange { effectiveMonth: string; baseMinor: number; currency: string; priorBaseMinor: number; priorCurrency: string; at: string }
export function baseForMonth(first: string, current: { baseMinor: number; currency: string }, changes: readonly BaseChange[]): { baseMinor: number; currency: string } {
  if (changes.length === 0) return current;
  const sorted = [...changes].sort((a, b) => a.effectiveMonth.localeCompare(b.effectiveMonth) || a.at.localeCompare(b.at));
  const month = first.slice(0, 7);
  let found: BaseChange | null = null;
  for (const c of sorted) if (c.effectiveMonth.slice(0, 7) <= month) found = c;
  if (found) return { baseMinor: found.baseMinor, currency: found.currency };
  const earliest = sorted[0]!;
  return { baseMinor: earliest.priorBaseMinor, currency: earliest.priorCurrency };
}

// ---------------------------------------------------------------- phase 7 (PD-84): bonuses computed from paid subscriptions

/** What a paid subscription can earn its owner: Sales gets a commission per NEW paid subscriber; Operations on a 3- or 6-month renewal and on a cross-sale. */
export const AWARD_KINDS = ['sales_commission', 'renewal_3m', 'renewal_6m', 'cross_sell'] as const;
export type AwardKind = (typeof AWARD_KINDS)[number];
export const AWARD_DEPT: Readonly<Record<AwardKind, PayDept>> = { sales_commission: 'sales', renewal_3m: 'operations', renewal_6m: 'operations', cross_sell: 'operations' };
export const AWARD_RATE: Readonly<Record<AwardKind, keyof PayRates>> = {
  sales_commission: 'salesCommissionUsdMinor', renewal_3m: 'renewal3mUsdMinor', renewal_6m: 'renewal6mUsdMinor', cross_sell: 'crossSellUsdMinor',
};
/**
 * Owner, 2026-12-29: commission comes only from the manager's counts on the department items (PD-87). The automatic awards from
 * subscriptions (new subscriber, 3/6-month renewal, cross-sale) add nothing to a slip unless PAYROLL_AUTOMATIC_AWARDS=on (a switch
 * back, never set in production). Approved slips and chat.payroll_award rows are not touched either way.
 */
export function automaticAwardsOn(env: Record<string, string | undefined> = process.env): boolean {
  return env.PAYROLL_AUTOMATIC_AWARDS === 'on';
}
export type AwardCounts = Partial<Record<AwardKind, number>>;

/** One paid subscription as the rules see it. `priorPaid`: the child already had an earlier paid (or carried-over) subscription. */
export interface SubFact { id: string; planMonths: number | null; priorPaid: boolean; crossSell: boolean }

/**
 * The award a paid subscription earns, or null.
 *  - the child's FIRST paid subscription: a new paid subscriber (Sales commission);
 *  - marked as a cross-sale (Operations marks it): the cross-sale bonus, and only that;
 *  - a later subscription of 3 or 6 months: a renewal bonus (1- and 12-month plans pay nothing).
 */
export function awardOf(f: SubFact): AwardKind | null {
  if (!f.priorPaid) return 'sales_commission';
  if (f.crossSell) return 'cross_sell';
  if (f.planMonths === 3) return 'renewal_3m';
  if (f.planMonths === 6) return 'renewal_6m';
  return null;
}

/** The lines of a payee's awards: count x rate (USD, shown in the slip currency); an unset rate gives a 0 line flagged `rateSet: false`. */
export function awardLines(counts: AwardCounts, rates: PayRates, currency: string, c: Conversion): { lines: SlipLine[]; noRate: boolean; unsetCount: number } {
  const lines: SlipLine[] = [];
  let noRate = false;
  let unsetCount = 0;
  for (const kind of AWARD_KINDS) {
    const count = counts[kind] ?? 0;
    if (count <= 0) continue;
    const usd = rates[AWARD_RATE[kind]];
    if (usd === null) {
      unsetCount += count;
      lines.push({ key: kind, sign: 1, amountMinor: 0, detail: { count, usdMinor: null, perMinor: null, rateSet: false } });
      continue;
    }
    const each = usd === 0 ? 0 : usdToSlip(usd, c);
    if (each === null) { noRate = true; continue; }
    lines.push({ key: kind, sign: 1, amountMinor: each * count, detail: { count, usdMinor: usd, perMinor: each, rateSet: true } });
  }
  return { lines, noRate, unsetCount };
}
export interface SlipLine {
  key: LineKey;
  /** +1 adds to the net, -1 takes from it. */
  sign: 1 | -1;
  amountMinor: number;
  /** Everything the screen needs to show the line's arithmetic. Numbers and codes only. */
  detail: Record<string, string | number | boolean | null>;
}

export interface PaidLesson {
  minutes: number;
  /** The student asked for this teacher by name. */
  nameRequested: boolean;
  trial: boolean;
  /** PD-93: the lesson is paid at the student-count tier rate (a Quran or Arabic-foundation lesson of a student the teacher's scope accepts). */
  tier?: boolean;
}
/**
 * PD-94: one paid GROUP lesson (or a group trial a student subscribed after). It is paid ONCE, whatever the number of students, at the
 * group's own hourly rate (`rateMinor`, already in the slip's currency; null = no rate set for the group yet). It never gets the
 * name-request or the hourly-KPI +10 EGP, never counts in the rate-by-students tiers (it has no `tier`, no learner), and is never
 * part of `SlipInput.lessons`: the caller filters group lessons out of `lessons` and passes them here.
 */
export interface GroupPaidLesson {
  minutes: number;
  rateMinor: number | null;
  trial: boolean;
  groupId: string;
}
export interface InputLine {
  id: string; amountMinor: number; reason: string; source: 'manual' | 'file' | 'discipline';
  /** Codes the screen turns into words (for a decided deduction: its step and what it was for). */
  meta?: Record<string, string | number | null>;
}
export interface AdvanceState {
  id: string; amountMinor: number; installmentMinor: number; startMonth: string; remainingMinor: number; note: string | null;
  /** The currency the three amounts are in: EGP for every advance recorded since staff advances; an older teacher advance keeps its salary currency. */
  currency?: string;
}

/** The currencies an advance may be typed in. It is stored in EGP at that day's rate. */
export const ADVANCE_CURRENCIES = ['EGP', 'USD', 'AED'] as const;
export type AdvanceCurrency = (typeof ADVANCE_CURRENCIES)[number];
export function parseAdvanceCurrency(v: unknown): AdvanceCurrency {
  if (v === undefined || v === null || v === '') return 'EGP';
  if (typeof v === 'string' && (ADVANCE_CURRENCIES as readonly string[]).includes(v)) return v as AdvanceCurrency;
  throw new Error('currency must be EGP, USD or AED');
}
/** An advance typed in `currency`, in EGP minor units at the day's rates (units per USD); null when a rate is missing. */
export const advanceToEgp = (minor: number, currency: AdvanceCurrency, perUsd: PerUsd): number | null => convertMinor(minor, currency, 'EGP', perUsd);
/** Units of the slip currency per 1 USD, and EGP per 1 USD; null where no rate is known. */
export interface Conversion { slipPerUsd: number | null; egpPerUsd: number | null }

export type Base = { type: 'fixed'; monthlyMinor: number; /** PD-87: the file's amount and currency when it was converted to the slip's currency. */ original?: { minor: number; currency: string } } | { type: 'hourly'; hourlyMinor: number } | null;

export interface SlipInput {
  /** YYYY-MM */
  month: string;
  currency: string;
  timeKind: TimeKind | null;
  base: Base;
  /** Paid lessons only (a report is written and the lesson counts). Used by an hourly base. */
  lessons: PaidLesson[];
  /** PD-94: the group lessons that WERE reported (or a subscribed group trial). Hourly teachers only; a fixed salary adds nothing. */
  groupLessons?: GroupPaidLesson[];
  /** Counted lessons that have no written report yet: not paid. */
  lessonsWithoutReport: number;
  kpiHit: boolean;
  rates: PayRates;
  conversion: Conversion;
  bonuses: InputLine[];
  deductions: InputLine[];
  advances: AdvanceState[];
  /** Decided deductions nobody priced (no default amount): shown as a warning. */
  unpricedDeductions: number;
  /** Lines other modules add (the phase-7 supervisor and sales bonuses). */
  extraLines?: SlipLine[];
  /** Phase 7: how many paid subscriptions of each kind this person earns for the month (counted from the data, never typed). */
  awards?: AwardCounts;
  /** PD-87: department items (count x amount) and ad-hoc lines, converted with `perUsd`. */
  items?: ItemLineInput[];
  perUsd?: PerUsd;
  /** PD-87: a blocker the caller found (a base in a currency with no known rate). */
  extraBlockers?: Blocker[];
  /** PD-93: the tier of an hourly teacher this month: the hourly price (EGP piastres) for their tier lessons and the number of students counted. */
  tier?: { rateMinor: number; students: number };
}

export type Blocker = 'no_base' | 'no_rate' | 'time_kind_missing' | 'negative_net';
export interface Warning { code: 'unpriced_deductions' | 'lessons_without_report' | 'rate_not_set'; count: number }

export interface Slip {
  lines: SlipLine[];
  earningsMinor: number;
  deductionsMinor: number;
  netMinor: number;
  blockers: Blocker[];
  warnings: Warning[];
}

/** n / d rounded half up, for non-negative integers. */
export const roundDiv = (n: number, d: number): number => Math.floor((2 * n + d) / (2 * d));

/** An amount in USD minor units, in the slip currency; null without a rate. */
export function usdToSlip(usdMinor: number, c: Conversion): number | null {
  if (c.slipPerUsd === null) return null;
  return Math.round(usdMinor * c.slipPerUsd);
}
/** An amount in EGP minor units, in the slip currency; null without a rate. */
export function egpToSlip(egpMinor: number, currency: string, c: Conversion): number | null {
  if (currency === 'EGP') return egpMinor;
  if (c.slipPerUsd === null || c.egpPerUsd === null) return null;
  return Math.round((egpMinor / c.egpPerUsd) * c.slipPerUsd);
}

/**
 * A group's hourly rate (decimal text, in the group's currency) in minor units of the slip currency: null = the group has no rate yet,
 * undefined = a rate exists but no exchange rate is known (the slip is blocked, never guessed).
 */
export function groupRateInSlip(rate: string | null, groupCurrency: string | null, slipCurrency: string, slipConv: Conversion | undefined, groupConv: Conversion | undefined): number | null | undefined {
  if (rate === null || groupCurrency === null) return null;
  const minor = Math.round(Number(rate) * 100);
  if (groupCurrency === slipCurrency) return minor;
  if (!slipConv?.slipPerUsd || !groupConv?.slipPerUsd) return undefined;
  return Math.round((minor / groupConv.slipPerUsd) * slipConv.slipPerUsd);
}

/** The group-hours line: minutes are summed per rate and rounded once per rate. A lesson of a group with no rate yet is not paid (warned). */
export function groupHoursLine(lessons: readonly GroupPaidLesson[]): { line: SlipLine | null; unrated: number } {
  const rated = lessons.filter((l) => l.rateMinor !== null);
  const unrated = lessons.length - rated.length;
  if (rated.length === 0) return { line: null, unrated };
  const byRate = new Map<number, number>();
  for (const l of rated) byRate.set(l.rateMinor!, (byRate.get(l.rateMinor!) ?? 0) + l.minutes);
  let amount = 0;
  for (const [rate, minutes] of byRate) amount += roundDiv(rate * minutes, 60);
  const minutes = rated.reduce((n, l) => n + l.minutes, 0);
  return {
    unrated,
    line: {
      key: 'group_hours', sign: 1, amountMinor: amount,
      // `hourlyMinor` is the rate when every group lesson has the same one; null when the groups pay differently (`rates` says how many).
      detail: {
        hourlyMinor: byRate.size === 1 ? [...byRate.keys()][0]! : null, rates: byRate.size, minutes, lessons: rated.length,
        trialLessons: rated.filter((l) => l.trial).length, groups: new Set(rated.map((l) => l.groupId)).size,
      },
    },
  };
}

export function buildSlip(i: SlipInput): Slip {
  const lines: SlipLine[] = [];
  const blockers = new Set<Blocker>(i.extraBlockers ?? []);
  const warnings: Warning[] = [];

  // Base: a fixed salary regardless of lessons, or the hourly rate x the minutes of lessons with a report.
  if (i.base === null) {
    blockers.add('no_base');
  } else if (i.base.type === 'fixed') {
    lines.push({
      key: 'base', sign: 1, amountMinor: i.base.monthlyMinor,
      detail: i.base.original ? { monthlyMinor: i.base.monthlyMinor, originalMinor: i.base.original.minor, originalCurrency: i.base.original.currency } : { monthlyMinor: i.base.monthlyMinor },
    });
  } else {
    // PD-93: the tier lessons are paid at the tier price (converted to the slip currency), every other lesson at the teacher's own rate.
    const tierLessons = i.tier ? i.lessons.filter((l) => l.tier === true) : [];
    const tierMinutes = tierLessons.reduce((n, l) => n + l.minutes, 0);
    const tierPerHour = i.tier && tierMinutes > 0 ? egpToSlip(i.tier.rateMinor, i.currency, i.conversion) : null;
    if (i.tier && tierMinutes > 0 && tierPerHour === null) blockers.add('no_rate');
    const tierOn = tierPerHour !== null;
    const own = tierOn ? i.lessons.filter((l) => l.tier !== true) : i.lessons;
    const minutes = own.reduce((n, l) => n + l.minutes, 0);
    const trialLessons = own.filter((l) => l.trial).length;
    if (!tierOn || own.length > 0) {
      lines.push({
        key: 'hours', sign: 1, amountMinor: roundDiv(i.base.hourlyMinor * minutes, 60),
        detail: { hourlyMinor: i.base.hourlyMinor, minutes, lessons: own.length, trialLessons },
      });
    }
    if (tierOn) {
      lines.push({
        key: 'tier_hours', sign: 1, amountMinor: roundDiv(tierPerHour * tierMinutes, 60),
        detail: { hourlyMinor: tierPerHour, minutes: tierMinutes, lessons: tierLessons.length, students: i.tier!.students, fixedMinor: i.base.hourlyMinor },
      });
    }
  }
  if (i.lessonsWithoutReport > 0) warnings.push({ code: 'lessons_without_report', count: i.lessonsWithoutReport });

  // PD-94: group hours on their OWN line, each lesson once at its group's rate. No bonus of any kind is added on top of it.
  if (i.base?.type === 'hourly' && (i.groupLessons?.length ?? 0) > 0) {
    const g = groupHoursLine(i.groupLessons!);
    if (g.line) lines.push(g.line);
    if (g.unrated > 0) warnings.push({ code: 'rate_not_set', count: g.unrated });
  }

  const hourly = i.base?.type === 'hourly';
  const nameRequested = hourly ? i.lessons.filter((l) => l.nameRequested) : [];

  // Name request: +10 EGP on each paid lesson of a student who asked for the teacher by name.
  if (hourly && nameRequested.length > 0) {
    const each = egpToSlip(i.rates.nameRequestEgpMinor, i.currency, i.conversion);
    if (each === null) blockers.add('no_rate');
    else if (each > 0) {
      lines.push({
        key: 'name_request', sign: 1, amountMinor: each * nameRequested.length,
        detail: { perLessonMinor: each, lessons: nameRequested.length },
      });
    }
  }

  // KPI: a fixed salary gets USD 20 (full-time) / USD 10 (part-time); an hourly teacher +10 EGP per paid hour, except on a lesson that
  // already got the name-request amount (max +10 EGP per lesson, never stacked).
  if (i.kpiHit && i.base !== null) {
    if (!hourly) {
      if (i.timeKind === null) blockers.add('time_kind_missing');
      else {
        const usd = i.timeKind === 'full' ? i.rates.kpiFullUsdMinor : i.rates.kpiPartUsdMinor;
        const amount = usdToSlip(usd, i.conversion);
        if (amount === null) blockers.add('no_rate');
        else if (amount > 0) lines.push({ key: 'kpi', sign: 1, amountMinor: amount, detail: { timeKind: i.timeKind, usdMinor: usd } });
      }
    } else {
      const perHour = egpToSlip(i.rates.hourlyKpiEgpMinor, i.currency, i.conversion);
      if (perHour === null) blockers.add('no_rate');
      else {
        const minutes = i.lessons.filter((l) => !l.nameRequested).reduce((n, l) => n + l.minutes, 0);
        const amount = roundDiv(perHour * minutes, 60);
        if (amount > 0) lines.push({ key: 'kpi', sign: 1, amountMinor: amount, detail: { perHourMinor: perHour, minutes } });
      }
    }
  }

  for (const b of i.bonuses) lines.push({ key: 'bonus', sign: 1, amountMinor: b.amountMinor, detail: { id: b.id, reason: b.reason, source: b.source, ...b.meta } });
  for (const x of i.items ?? []) {
    const total = x.count * x.unitMinor;
    const egp = convertMinor(total, x.currency, i.currency, i.perUsd ?? {});
    if (egp === null) { blockers.add('no_rate'); continue; }
    lines.push({
      // An ad-hoc line keeps the bonus / deduction keys of a manual line (a KPI-typed one counts as a bonus), so it is removable like one.
      key: x.source === 'item' ? 'item' : x.kind === 'deduction' ? 'deduction' : 'bonus', sign: itemSign(x.kind), amountMinor: egp,
      detail: {
        name: x.name, itemKind: x.kind, count: x.count, unitMinor: x.unitMinor, currency: x.currency, originalMinor: total,
        ...(x.source === 'adhoc' ? { id: x.refId, reason: x.reason ?? '', source: 'manual' } : { itemId: x.refId }),
      },
    });
  }
  for (const x of i.extraLines ?? []) lines.push(x);
  if (i.awards) {
    const a = awardLines(i.awards, i.rates, i.currency, i.conversion);
    if (a.noRate) blockers.add('no_rate');
    lines.push(...a.lines);
    if (a.unsetCount > 0) warnings.push({ code: 'rate_not_set', count: a.unsetCount });
  }
  for (const d of i.deductions) lines.push({ key: 'deduction', sign: -1, amountMinor: d.amountMinor, detail: { id: d.id, reason: d.reason, source: d.source, ...d.meta } });
  if (i.unpricedDeductions > 0) warnings.push({ code: 'unpriced_deductions', count: i.unpricedDeductions });

  // Advances: the installment is min(installment, remaining); nothing before the first month or once it is paid off.
  for (const a of [...i.advances].sort((x, y) => x.startMonth.localeCompare(y.startMonth) || x.id.localeCompare(y.id))) {
    if (a.startMonth.slice(0, 7) > i.month || a.remainingMinor <= 0) continue;
    const taken = Math.min(a.installmentMinor, a.remainingMinor);
    // The advance is in EGP (or, for an older one, its own currency); the line is in the slip currency. The amounts of the advance stay in
    // its currency in `detail` (and are what approval records), so the balance never drifts with the rate.
    const advCurrency = a.currency ?? i.currency;
    let slipAmount: number | null = taken;
    if (advCurrency !== i.currency) slipAmount = advCurrency === 'EGP' ? egpToSlip(taken, i.currency, i.conversion) : null;
    if (slipAmount === null) { blockers.add('no_rate'); continue; }
    lines.push({
      key: 'advance', sign: -1, amountMinor: slipAmount,
      detail: { advanceId: a.id, advanceMinor: a.amountMinor, takenMinor: taken, remainingMinor: a.remainingMinor - taken, note: a.note, advanceCurrency: advCurrency },
    });
  }

  const earningsMinor = lines.filter((l) => l.sign === 1).reduce((n, l) => n + l.amountMinor, 0);
  const deductionsMinor = lines.filter((l) => l.sign === -1).reduce((n, l) => n + l.amountMinor, 0);
  const netMinor = earningsMinor - deductionsMinor;
  if (netMinor < 0) blockers.add('negative_net');
  return { lines, earningsMinor, deductionsMinor, netMinor, blockers: [...blockers], warnings };
}

/** The day to read the rate on: today, or the month's last day if it is over. */
export { rateDayFor } from '../payroll-tabs/payroll-tabs-rules';

/** What approving the slip records of each advance: the lines named 'advance'. */
export const advanceInstallments = (s: Slip): { advanceId: string; amountMinor: number }[] =>
  s.lines.filter((l) => l.key === 'advance').map((l) => ({ advanceId: String(l.detail.advanceId), amountMinor: Number(l.detail.takenMinor ?? l.amountMinor) }));

// ---------------------------------------------------------------- who may do what

export interface EngineViewer {
  staffId: string;
  role: string;
  /** Organization department kinds the viewer is the manager of. */
  managedKinds: ReadonlySet<string>;
  /** PD-86: organization department kinds the viewer belongs to as a member. */
  memberKinds?: ReadonlySet<string>;
}

/** The organization department kind whose manager runs a payroll department; null: the owner alone (marketing). */
export const DEPT_KIND: Readonly<Record<PayDept, 'sales' | 'operations' | 'teachers' | null>> = {
  teaching: 'teachers', sales: 'sales', operations: 'operations', supervision: 'teachers', marketing: null,
};

/**
 * The payroll department of a staff member who has no salary record yet, from the kinds of the departments they belong to or manage
 * (Operations, Sales, Teachers -> supervision). Anyone else (a custom department, none) is Marketing's: the owner's alone.
 */
export function inferPayDept(kinds: readonly string[]): PayDept {
  if (kinds.includes('operations')) return 'operations';
  if (kinds.includes('sales')) return 'sales';
  if (kinds.includes('teachers')) return 'supervision';
  return 'marketing';
}

export const isOwner = (v: EngineViewer) => v.role === 'super_admin';
/** Changing the monthly installment of an advance once it is set (a teacher's too): the owner alone. */
export const canSetInstallment = isOwner;

/**
 * PD-86. Owner: every department. The manager of a department: the payroll departments of the kind they manage (Teachers: the
 * teachers' payroll AND the supervision team's own). A MEMBER of a Teachers department (any staff role): the teachers' payroll only.
 * Everyone else: none (Marketing is the owner's alone).
 */
export function deptsFor(v: EngineViewer): PayDept[] {
  if (isOwner(v)) return [...PAY_DEPTS];
  return PAY_DEPTS.filter((d) => {
    const k = DEPT_KIND[d];
    if (k === null) return false;
    return v.managedKinds.has(k) || (d === 'teaching' && v.memberKinds?.has('teachers') === true);
  });
}
export const canSeeDept = (v: EngineViewer, d: PayDept) => deptsFor(v).includes(d);
/** Inputs (KPI tick, bonuses, rewards, deductions, advances, settings of a payee): the owner, or whoever sees the department. */
export const canInput = canSeeDept;
/** Approve, mark paid, un-approve: the owner alone; never one's own pay. */
export const canApprove = (v: EngineViewer, payeeStaffId: string | null) => isOwner(v) && v.staffId !== payeeStaffId;

/** Someone being paid, as the rules need them. `isManager`: set as the manager of a department (or a manager / owner by role). */
export interface PayeeFacts { staffId: string | null; role: string | null; isManager?: boolean }
const managerLike = (p: PayeeFacts) => p.isManager === true || p.role === 'manager' || p.role === 'super_admin';

/** A manager never records inputs for their own pay, nor for another manager or the owner (the owner does). A teacher (no staff id) is the department's to input. */
export const canInputFor = (v: EngineViewer, d: PayDept, payee: PayeeFacts) =>
  canInput(v, d) && (isOwner(v) || payee.staffId === null || (payee.staffId !== v.staffId && !managerLike(payee)));

/**
 * May this viewer SEE this person's payslip at all (a refusal reads as 404)? The owner: everyone. Anyone else: a teacher when they see
 * the teachers' payroll; a staff member only inside a department the viewer manages, and never a manager (their own pay included).
 */
export function canSeePayee(v: EngineViewer, d: PayDept, payee: PayeeFacts, inManagedDepartment: boolean): boolean {
  if (!canSeeDept(v, d)) return false;
  if (isOwner(v)) return true;
  if (payee.staffId === null) return true;
  return payee.staffId !== v.staffId && !managerLike(payee) && inManagedDepartment;
}

export type SlipStatus = 'draft' | 'submitted' | 'approved' | 'paid';
export type SubmissionStatus = 'submitted' | 'approved';

/** The state a person's month is in: the frozen slip wins; otherwise a submitted department makes it "submitted"; otherwise a draft. */
export function slipStatus(stored: 'approved' | 'paid' | null, departmentSubmitted: boolean): SlipStatus {
  if (stored !== null) return stored;
  return departmentSubmitted ? 'submitted' : 'draft';
}

/** Inputs of a person whose department was submitted are locked for the manager (the owner can still edit). */
export const inputsOpen = (v: EngineViewer, departmentSubmitted: boolean) => isOwner(v) || !departmentSubmitted;

/** Only the manager of a department hands it to the owner (the owner does not submit to themself). */
export const canSubmitDepartment = (v: EngineViewer, managedDepartmentIds: readonly string[], departmentId: string) =>
  !isOwner(v) && managedDepartmentIds.includes(departmentId);

/** The manager takes a submission back until the owner approves it (or any slip of it); the owner can return it any time before approval. */
export function canWithdrawSubmission(v: EngineViewer, managesIt: boolean, status: SubmissionStatus, anySlipApproved: boolean): boolean {
  if (status !== 'submitted') return false;
  if (isOwner(v)) return true;
  return managesIt && !anySlipApproved;
}

/** The owner approves a department's submitted payroll in one action. */
export const canApproveDepartment = (v: EngineViewer) => isOwner(v);
