/**
 * PD-75 phase 3: the pure rules of the money-in list and the customer breakdown (no I/O; unit tested).
 */

/** The fixed AED rate of the books (chat.fin_currency): units of AED per 1 USD. */
export const AED_PER_USD = 3.6725;

export const DEFAULT_BANDS_AED: readonly number[] = [200, 300, 500, 1000];

export const DEPARTMENTS = ['sales', 'operations'] as const;
export type MoneyDepartment = (typeof DEPARTMENTS)[number];

export const PACKAGE_KEYS = ['1', '3', '6', 'other'] as const;
export const CHILDREN_KEYS = ['1', '2', '3', '4+', 'unknown'] as const;

export interface BreakdownRow {
  key: string;
  families: number;
  usdMinor: number;
  percent: number;
  /** Amount bands only: the AED bounds (to null: no upper bound). */
  from?: number;
  to?: number | null;
}

/** One family's standing money in the month (net of refunds), as the breakdown reads it. */
export interface FamilyMonth {
  familyId: string;
  /** Net USD minor over the month's payments. */
  usdMinor: number;
  /** Sum over the payments of (USD / months the payment covers), in USD minor. */
  monthlyUsdMinor: number;
  /** Months of the family's biggest payment (a request's plan, else the family's plan), or null. */
  planMonths: number | null;
  children: number;
}

/** Ascending, positive, whole, at most six: the editable bands. Throws a message for anything else. */
export function parseBands(value: unknown): number[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > 6) throw new Error('bands: one to six amounts');
  const out = value.map((v) => (typeof v === 'number' ? v : typeof v === 'string' && /^\d{1,6}$/.test(v) ? Number(v) : NaN));
  if (out.some((n) => !Number.isInteger(n) || n <= 0 || n > 1_000_000)) throw new Error('bands: whole positive amounts in AED');
  for (let i = 1; i < out.length; i++) if (out[i]! <= out[i - 1]!) throw new Error('bands: ascending, no repeats');
  return out;
}

/** Band keys and bounds for the thresholds: lt200, 200-299, 300-499, 500-999, gte1000. */
export function bandRows(bands: readonly number[]): Array<{ key: string; from: number; to: number | null }> {
  const rows: Array<{ key: string; from: number; to: number | null }> = [{ key: `lt${bands[0]}`, from: 0, to: bands[0]! - 1 }];
  for (let i = 0; i < bands.length - 1; i++) rows.push({ key: `${bands[i]}-${bands[i + 1]! - 1}`, from: bands[i]!, to: bands[i + 1]! - 1 });
  rows.push({ key: `gte${bands[bands.length - 1]}`, from: bands[bands.length - 1]!, to: null });
  return rows;
}

export function amountBandKey(monthlyAed: number, bands: readonly number[]): string {
  const rows = bandRows(bands);
  for (const r of rows) if (r.to === null || monthlyAed < r.to + 1) return r.key;
  return rows[rows.length - 1]!.key;
}

export function packageKey(months: number | null): (typeof PACKAGE_KEYS)[number] {
  return months === 1 ? '1' : months === 3 ? '3' : months === 6 ? '6' : 'other';
}

export function childrenKey(n: number): (typeof CHILDREN_KEYS)[number] {
  return n <= 0 ? 'unknown' : n === 1 ? '1' : n === 2 ? '2' : n === 3 ? '3' : '4+';
}

function rowsFor(keys: readonly string[], tally: Map<string, { families: number; usd: number }>, total: number): BreakdownRow[] {
  return keys.map((key) => {
    const t = tally.get(key) ?? { families: 0, usd: 0 };
    return { key, families: t.families, usdMinor: t.usd, percent: total > 0 ? Math.round((t.usd / total) * 1000) / 10 : 0 };
  });
}

/** The three breakdowns of the month: families and % of revenue by monthly amount band, package length and number of children. */
export function buildBreakdown(families: readonly FamilyMonth[], bands: readonly number[]) {
  const total = families.reduce((a, f) => a + f.usdMinor, 0);
  const amount = new Map<string, { families: number; usd: number }>();
  const pack = new Map<string, { families: number; usd: number }>();
  const kids = new Map<string, { families: number; usd: number }>();
  const add = (m: Map<string, { families: number; usd: number }>, key: string, usd: number) => {
    const t = m.get(key) ?? { families: 0, usd: 0 };
    t.families += 1;
    t.usd += usd;
    m.set(key, t);
  };
  for (const f of families) {
    const monthlyAed = (f.monthlyUsdMinor / 100) * AED_PER_USD;
    add(amount, amountBandKey(monthlyAed, bands), f.usdMinor);
    add(pack, packageKey(f.planMonths), f.usdMinor);
    add(kids, childrenKey(f.children), f.usdMinor);
  }
  const ranges = bandRows(bands);
  return {
    totalFamilies: families.length,
    totalUsdMinor: total,
    bandsAed: [...bands],
    amount: rowsFor(ranges.map((r) => r.key), amount, total).map((row, i) => ({ ...row, from: ranges[i]!.from, to: ranges[i]!.to })),
    packageLength: rowsFor(PACKAGE_KEYS, pack, total),
    children: rowsFor(CHILDREN_KEYS, kids, total),
  };
}

export function monthRange(month: string): { start: string; end: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) throw new Error('month: YYYY-MM');
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const next = mo === 12 ? `${y + 1}-01-01` : `${y}-${String(mo + 1).padStart(2, '0')}-01`;
  return { start: `${m[1]}-${m[2]}-01`, end: next };
}
