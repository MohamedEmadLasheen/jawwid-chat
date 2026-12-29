/**
 * The quick date ranges of the New Students numbers. Days are 'YYYY-MM-DD' in
 * the academy's zone, taken from the server's `today` -- never from this
 * browser's clock, so a laptop in another zone counts the same month.
 */
export type RangePreset = 'thisMonth' | 'lastMonth' | 'last3Months' | 'thisYear' | 'custom'

export interface DayRange {
  from: string
  to: string
}

const pad = (n: number) => String(n).padStart(2, '0')

function monthStart(y: number, m: number): string {
  const d = new Date(Date.UTC(y, m - 1, 1))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-01`
}

function monthEnd(y: number, m: number): string {
  const d = new Date(Date.UTC(y, m, 0))
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`
}

/** The range a quick choice means on `today`; `last3Months` is the three whole months before this one plus this one so far. */
export function presetRange(preset: Exclude<RangePreset, 'custom'>, today: string): DayRange {
  const y = Number(today.slice(0, 4))
  const m = Number(today.slice(5, 7))
  switch (preset) {
    case 'thisMonth':
      return { from: monthStart(y, m), to: monthEnd(y, m) }
    case 'lastMonth':
      return { from: monthStart(y, m - 1), to: monthEnd(y, m - 1) }
    case 'last3Months':
      return { from: monthStart(y, m - 2), to: monthEnd(y, m) }
    case 'thisYear':
      return { from: `${y}-01-01`, to: `${y}-12-31` }
  }
}

/** "+3", "−2", "0": the sign is part of the text, so the difference never rests on a colour. */
export function signed(n: number): string {
  if (n > 0) return `+${n}`
  if (n < 0) return `\u2212${Math.abs(n)}`
  return '0'
}
