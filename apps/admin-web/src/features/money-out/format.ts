export { currentMonth } from '@/features/money-in/format'

/** The first and last day of a YYYY-MM month, as YYYY-MM-DD. */
export function monthBounds(month: string): { from: string; to: string } {
  const [y, m] = month.split('-').map(Number) as [number, number]
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return { from: `${month}-01`, to: `${month}-${String(last).padStart(2, '0')}` }
}

/** Today as YYYY-MM-DD in the browser's own calendar. */
export function today(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

/** Decimal text such as "123.45" (also "123,45" or "123"): at most two decimals, above zero. */
export function parseAmount(raw: string): string | null {
  const t = raw.trim().replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Number(t) > 0 ? t : null
}

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024
export const RECEIPT_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
