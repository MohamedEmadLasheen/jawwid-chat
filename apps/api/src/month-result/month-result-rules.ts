import { invalid } from '../finance/finance-rules';

/** Money lines that are "tools" (hosting, software); every other non-ads expense line is "other". Ads are the ads kind. */
export const TOOL_LINE_KEYS: ReadonlySet<string> = new Set(['hosting_servers', 'software']);

export type OutBucket = 'ads' | 'tools' | 'other';

export function outBucket(kind: string, accountKey: string): OutBucket {
  if (kind === 'ads') return 'ads';
  return TOOL_LINE_KEYS.has(accountKey) ? 'tools' : 'other';
}

/** A salaries total: dollars with at most two decimals, zero allowed (zero is how a total is cleared). Returns USD minor units. */
export function parseSalaryUsd(v: unknown): bigint {
  const text = typeof v === 'number' && Number.isFinite(v) ? String(v) : v;
  if (typeof text !== 'string' || !/^\d{1,9}(\.\d{1,2})?$/.test(text)) throw invalid('the salaries total must be an amount in USD with at most two decimals');
  const [whole, frac = ''] = text.split('.');
  return BigInt(whole!) * 100n + BigInt(frac.padEnd(2, '0'));
}

export interface DeptInput {
  key: string;
  nameAr: string;
  nameEn: string;
  moneyInUsd: number;
  adsUsd: number;
  toolsUsd: number;
  otherUsd: number;
  salariesUsd: number;
}

export interface DeptResult extends DeptInput {
  outUsd: number;
  resultUsd: number;
}

export function withResult(d: DeptInput): DeptResult {
  const outUsd = d.adsUsd + d.toolsUsd + d.otherUsd + d.salariesUsd;
  return { ...d, outUsd, resultUsd: d.moneyInUsd - outUsd };
}

export function totalOf(rows: DeptResult[]): DeptResult {
  const sum = (f: (r: DeptResult) => number) => rows.reduce((a, r) => a + f(r), 0);
  return withResult({
    key: 'total', nameAr: 'الإجمالي', nameEn: 'Total',
    moneyInUsd: sum((r) => r.moneyInUsd), adsUsd: sum((r) => r.adsUsd), toolsUsd: sum((r) => r.toolsUsd),
    otherUsd: sum((r) => r.otherUsd), salariesUsd: sum((r) => r.salariesUsd),
  });
}

/** Sales money out (ads, tools, other and its salaries total) over the month's new students; null when there are none. */
export function costPerNewStudent(salesOutUsd: number, students: number): number | null {
  return students > 0 ? Math.round(salesOutUsd / students) : null;
}

export type MonthState = 'ready' | 'books_not_started' | 'before_books_start';

export function monthState(booksStart: string | null, month: string): MonthState {
  if (!booksStart) return 'books_not_started';
  return month < booksStart.slice(0, 7) ? 'before_books_start' : 'ready';
}
