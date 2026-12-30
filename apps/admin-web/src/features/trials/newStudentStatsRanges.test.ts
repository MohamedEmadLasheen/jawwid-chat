import { describe, expect, it } from 'vitest'
import { monthEnd, rangeFor, shiftMonths } from './newStudentStatsRanges'

describe('quick periods (academy days, fixed dates)', () => {
  it('this month so far is compared with the same days of the previous month', () => {
    expect(rangeFor('thisMonth', '2026-12-29')).toEqual({ from: '2026-12-01', to: '2026-12-29', compareFrom: '2026-11-01', compareTo: '2026-11-29' })
  })
  it('the 31st against a shorter previous month stops at its last day', () => {
    expect(rangeFor('thisMonth', '2026-03-31')).toEqual({ from: '2026-03-01', to: '2026-03-31', compareFrom: '2026-02-01', compareTo: '2026-02-28' })
  })
  it('last month is the whole month, against the whole month before it, across a year end', () => {
    expect(rangeFor('lastMonth', '2027-01-10')).toEqual({ from: '2026-12-01', to: '2026-12-31', compareFrom: '2026-11-01', compareTo: '2026-11-30' })
  })
  it('three months and this year leave the comparison to the server (same number of days before)', () => {
    expect(rangeFor('three', '2026-12-29')).toEqual({ from: '2026-10-01', to: '2026-12-29' })
    expect(rangeFor('year', '2026-12-29')).toEqual({ from: '2026-01-01', to: '2026-12-29' })
  })
  it('month helpers', () => {
    expect(shiftMonths('2026-01-15', -1)).toBe('2025-12-01')
    expect(monthEnd('2024-02-10')).toBe('2024-02-29')
  })
})
