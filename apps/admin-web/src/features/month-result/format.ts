export { currentMonth } from '@/features/money-in/format'

/** Salaries may be 0 (clears the line): decimal text with at most two decimals, not below zero. */
export function parseSalary(raw: string): string | null {
  const t = raw.trim().replace(',', '.')
  return /^\d+(\.\d{1,2})?$/.test(t) ? t : null
}

/** Cents as the text a person types ("1234.5" is kept as "1234.50"). */
export function centsToText(cents: number): string {
  return (cents / 100).toFixed(2)
}

/** A USD figure in the chosen currency: EGP is the stored daily rate times USD, rounded to whole piastres. */
export function inCurrency(usdCents: number, currency: 'USD' | 'EGP', egpPerUsd: number | null): number {
  return currency === 'EGP' && egpPerUsd !== null ? Math.round(usdCents * egpPerUsd) : usdCents
}
