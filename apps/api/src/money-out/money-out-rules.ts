import { invalid } from '../finance/finance-rules';

/** PD-75 phase 4: pure rules of the expenses screens. */

export const ADS_PLATFORMS = [
  { key: 'meta', accountKey: 'meta_ads', nameAr: 'ميتا', nameEn: 'Meta' },
  { key: 'google', accountKey: 'google_ads', nameAr: 'جوجل', nameEn: 'Google' },
  { key: 'tiktok', accountKey: 'tiktok_ads', nameAr: 'تيك توك', nameEn: 'TikTok' },
  { key: 'snapchat', accountKey: 'snapchat_ads', nameAr: 'سناب شات', nameEn: 'Snapchat' },
  { key: 'other', accountKey: 'other_ads', nameAr: 'أخرى', nameEn: 'Other' },
] as const;
export type AdsPlatform = (typeof ADS_PLATFORMS)[number]['key'];

/** Pay and advances belong to the payroll phase; these keys are never an "expense" here. */
export const PAY_LINE_KEYS: ReadonlySet<string> = new Set([
  'teacher_salaries', 'supervision_salaries', 'sales_salaries', 'operations_salaries', 'quality_salaries', 'general_salaries', 'marketing_salaries',
  'sales_commission', 'supervisors_bonus', 'grants_kpi', 'advances',
]);
/** The system posts these itself (money in, FX, the cash side). */
export const SYSTEM_LINE_KEYS: ReadonlySet<string> = new Set(['refunds', 'stripe_fees', 'fx_differences', 'cash_bank', 'opening_balance']);
export const ADS_ACCOUNT_KEYS: ReadonlySet<string> = new Set(ADS_PLATFORMS.map((p) => p.accountKey));

/** A money line an expense may be recorded on: an active expense line that is not pay, not system-posted and not an ads line. */
export function isExpenseLine(key: string, kind: string): boolean {
  return kind === 'expense' && !PAY_LINE_KEYS.has(key) && !SYSTEM_LINE_KEYS.has(key) && !ADS_ACCOUNT_KEYS.has(key);
}

export function parsePlatform(v: unknown): (typeof ADS_PLATFORMS)[number] {
  const p = ADS_PLATFORMS.find((x) => x.key === v);
  if (!p) throw invalid('platform must be meta, google, tiktok, snapchat or other');
  return p;
}

export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png'] as const;

/** What the first bytes of a stored receipt say it is: pdf, jpeg or png; anything else is refused. */
export function sniffReceipt(head: Buffer): (typeof RECEIPT_TYPES)[number] | null {
  if (head.length >= 5 && head.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (head.length >= 8 && head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

/** "2026-12" -> its first and last day. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` };
}
