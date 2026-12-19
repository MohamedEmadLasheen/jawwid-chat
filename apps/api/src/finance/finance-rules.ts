import { CommError, CommErrorCode } from '../platform/errors';

/**
 * PD-75 accounts: the pure rules. No database here, so the whole matrix is unit-testable.
 *
 *  - Money is integer minor units (hundredths), never a float; amounts travel as strings ("1500.25").
 *  - The reporting currency is USD. AED and SAR are fixed per USD, USD is 1, EGP is a daily rate (the ledger table says so too).
 *  - Staff never see debit or credit: a posting is "money in" or "money out"; the cash side is added by the service.
 *  - Who sees what (`financeScope`, `canViewPay`, `canApprovePay`): the super admin everything; a department manager only the
 *    money of their own department and the pay of people below them; nobody the pay of someone above or beside them.
 */

export const CURRENCIES = ['AED', 'USD', 'SAR', 'EGP'] as const;
export type Currency = (typeof CURRENCIES)[number];
export const FIXED_PER_USD: Readonly<Record<Exclude<Currency, 'EGP'>, number>> = { USD: 1, AED: 3.6725, SAR: 3.75 };
export const REPORTING_CURRENCY: Currency = 'USD';
export const ACCOUNTS_BOOKS_ZONE = 'Africa/Cairo';

export const FINANCE_DEPARTMENT_KEYS = ['sales', 'operations', 'teaching', 'supervision', 'quality', 'general', 'marketing'] as const;
/** Lines the service itself posts to; never typed as the line of a posting. */
export const SYSTEM_CASH_KEY = 'cash_bank';
export const SYSTEM_FX_KEY = 'fx_differences';
const NOT_POSTABLE = new Set([SYSTEM_CASH_KEY]);

const AMOUNT = /^\d{1,12}(\.\d{1,2})?$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const KEY = /^[a-z][a-z0-9_]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const invalid = (message: string) => new CommError(CommErrorCode.FINANCE_INVALID, message, 400);
export const forbidden = (message: string) => new CommError(CommErrorCode.FINANCE_FORBIDDEN, message, 403);
export const closed = (message: string) => new CommError(CommErrorCode.FINANCE_CLOSED, message, 409);

export function parseCurrency(v: unknown): Currency {
  if (typeof v === 'string' && (CURRENCIES as readonly string[]).includes(v)) return v as Currency;
  throw invalid('currency must be one of AED, USD, SAR, EGP');
}

/** "1500.25" -> 150025n. Positive, at most two decimals, at most 12 whole digits. */
export function parseMinor(v: unknown, field = 'amount'): bigint {
  const text = typeof v === 'number' && Number.isFinite(v) ? String(v) : v;
  if (typeof text !== 'string' || !AMOUNT.test(text)) throw invalid(`${field} must be a positive amount with at most two decimals`);
  const [whole, frac = ''] = text.split('.');
  const minor = BigInt(whole) * 100n + BigInt(frac.padEnd(2, '0'));
  if (minor <= 0n) throw invalid(`${field} must be more than zero`);
  return minor;
}

export function formatMinor(minor: bigint | number | string): string {
  const n = BigInt(minor);
  const neg = n < 0n;
  const abs = neg ? -n : n;
  return `${neg ? '-' : ''}${abs / 100n}.${String(abs % 100n).padStart(2, '0')}`;
}

export function parseDay(v: unknown, field = 'date'): string {
  if (typeof v !== 'string' || !DAY.test(v)) throw invalid(`${field} must be a day, YYYY-MM-DD`);
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) throw invalid(`${field} is not a real day`);
  return v;
}

/** "2026-12" -> "2026-12-01". */
export function parseMonth(v: unknown, field = 'month'): string {
  if (typeof v !== 'string' || !MONTH.test(v)) throw invalid(`${field} must be a month, YYYY-MM`);
  return `${v}-01`;
}

export function parseKey(v: unknown, field: string): string {
  if (typeof v !== 'string' || !KEY.test(v)) throw invalid(`${field} is not a valid key`);
  return v;
}

export function parseUuid(v: unknown, field: string): string {
  if (typeof v !== 'string' || !UUID.test(v)) throw invalid(`${field} must be an id`);
  return v;
}

export function parseText(v: unknown, field: string, max: number): string {
  if (typeof v !== 'string' || !v.trim() || v.trim().length > max) throw invalid(`${field} is required (at most ${max} characters)`);
  return v.trim();
}

export function optionalText(v: unknown, field: string, max: number): string | null {
  if (v === undefined || v === null || v === '') return null;
  return parseText(v, field, max);
}

/** USD minor units for an original amount at a rate (units of the currency per 1 USD). Half rounds up, as SQL round(). */
export function toUsdMinor(amountMinor: bigint, unitsPerUsd: number): bigint {
  if (!(unitsPerUsd > 0)) throw invalid('the rate must be positive');
  return BigInt(Math.round(Number(amountMinor) / unitsPerUsd));
}

export type Flow = 'in' | 'out';
export type Side = 'debit' | 'credit';

export function parseFlow(v: unknown): Flow {
  if (v === 'in' || v === 'out') return v;
  throw invalid('flow must be "in" or "out"');
}

export function assertPostableAccount(key: string): void {
  if (NOT_POSTABLE.has(key)) throw invalid('cash and bank is added by the system; pick the money line the money belongs to');
}

/** The two sides of a posting: money in debits cash and credits the line; money out credits cash and debits the line. */
export function sidesFor(flow: Flow): { cash: Side; line: Side } {
  return flow === 'in' ? { cash: 'debit', line: 'credit' } : { cash: 'credit', line: 'debit' };
}

/** The flow a ledger line shows to staff, from its side. Cash side: debit = money in. The money line is the opposite. */
export function flowOfCashSide(side: Side): Flow {
  return side === 'debit' ? 'in' : 'out';
}

/** First day (YYYY-MM-DD) of the first month on or after `day`'s month that is not in `lockedMonths` (each YYYY-MM-01). */
export function firstOpenDay(day: string, lockedMonths: ReadonlySet<string>): string {
  let y = Number(day.slice(0, 4));
  let m = Number(day.slice(5, 7));
  let candidate = day;
  for (let i = 0; i < 600; i++) {
    const first = `${y}-${String(m).padStart(2, '0')}-01`;
    if (!lockedMonths.has(first)) return candidate;
    m += 1;
    if (m > 12) { m = 1; y += 1; }
    candidate = `${y}-${String(m).padStart(2, '0')}-01`;
  }
  throw closed('no open month found');
}

// ---------------------------------------------------------------------------
// Who sees what
// ---------------------------------------------------------------------------

export interface FinanceViewer {
  staffId: string;
  role: string;
  /** Finance department keys of the organization departments this person manages (empty unless a manager). */
  departmentKeys: ReadonlySet<string>;
  /** The organization department kinds they manage ('operations' | 'teachers' | 'sales'). */
  managedKinds: ReadonlySet<string>;
}

export interface FinanceScope {
  /** The super admin: every department, every person. */
  all: boolean;
  departmentKeys: ReadonlySet<string>;
}

/** Super admin: all. A department manager: the money of the departments they manage. Everyone else: none. */
export function financeScope(v: FinanceViewer): FinanceScope {
  if (v.role === 'super_admin') return { all: true, departmentKeys: new Set() };
  if (v.role === 'manager' && v.departmentKeys.size > 0) return { all: false, departmentKeys: v.departmentKeys };
  return { all: false, departmentKeys: new Set() };
}

export const canSeeAnyMoney = (v: FinanceViewer) => {
  const s = financeScope(v);
  return s.all || s.departmentKeys.size > 0;
};

export interface PaySubject {
  staffId: string;
  role: string;
  /** The kind of organization department the person belongs to ('operations' | 'teachers' | 'sales' | null). */
  memberKind: string | null;
  /** They manage a department themselves (so they are a manager: above or beside any other manager). */
  managesADepartment: boolean;
}

/**
 * May `viewer` see the pay of `subject`? Own pay always. The super admin everyone's. A department manager only the pay of people
 * who belong to a department they manage and are not themselves a manager or the super admin (nobody above or beside them).
 * Everyone else only their own.
 */
export function canViewPay(viewer: FinanceViewer, subject: PaySubject): boolean {
  if (viewer.staffId === subject.staffId) return true;
  if (viewer.role === 'super_admin') return true;
  if (viewer.role !== 'manager') return false;
  if (subject.role === 'super_admin' || subject.role === 'manager' || subject.managesADepartment) return false;
  return subject.memberKind !== null && viewer.managedKinds.has(subject.memberKind);
}

/** Nobody approves their own pay, not even the super admin; otherwise approving needs the right to see it. */
export function canApprovePay(viewer: FinanceViewer, subject: PaySubject): boolean {
  if (viewer.staffId === subject.staffId) return false;
  return canViewPay(viewer, subject);
}

/** A cell of a CSV a spreadsheet will not run as a formula, quoted when it needs to be. */
export function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
