/**
 * The quick period choices of the new-student statistics, as academy days ('YYYY-MM-DD').
 * Pure: `today` is passed in. A month choice is compared with the previous calendar month
 * (this month so far against the same days of last month); the others with the same number of days before.
 */
export type RangeKey = 'thisMonth' | 'lastMonth' | 'three' | 'year' | 'custom'

export interface StatsRange {
  from: string
  to: string
  compareFrom?: string
  compareTo?: string
}

const utc = (day: string) => new Date(`${day}T00:00:00Z`)
const iso = (d: Date) => d.toISOString().slice(0, 10)

export function shiftMonths(day: string, n: number): string {
  const d = utc(`${day.slice(0, 7)}-01`)
  d.setUTCMonth(d.getUTCMonth() + n)
  return iso(d)
}

export function monthEnd(day: string): string {
  const d = utc(shiftMonths(day, 1))
  d.setUTCDate(0)
  return iso(d)
}

export function rangeFor(key: Exclude<RangeKey, 'custom'>, today: string): StatsRange {
  const first = `${today.slice(0, 7)}-01`
  if (key === 'thisMonth') {
    const prevFirst = shiftMonths(first, -1)
    const days = Number(today.slice(8, 10))
    const prevEnd = monthEnd(prevFirst)
    const end = Number(prevEnd.slice(8, 10)) < days ? prevEnd : `${prevFirst.slice(0, 8)}${String(days).padStart(2, '0')}`
    return { from: first, to: today, compareFrom: prevFirst, compareTo: end }
  }
  if (key === 'lastMonth') {
    const from = shiftMonths(first, -1)
    const compareFrom = shiftMonths(first, -2)
    return { from, to: monthEnd(from), compareFrom, compareTo: monthEnd(compareFrom) }
  }
  if (key === 'three') return { from: shiftMonths(first, -2), to: today }
  return { from: `${today.slice(0, 4)}-01-01`, to: today }
}

/** 'YYYY-MM' of a month label, as the month's first day for formatting. */
export const monthDay = (month: string) => `${month}-01T00:00:00Z`
