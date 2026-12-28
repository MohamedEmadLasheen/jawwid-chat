import { describe, expect, it } from 'vitest'
import type { SlipLine } from '@/features/payroll-engine/api'
import { slipHighlights, slipRows } from './slipRows'

const tx = (p: { ar: string }, params: Record<string, string | number> = {}) => p.ar.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ''))
const money = (minor: number, c: string) => `${(minor / 100).toFixed(2)} ${c}`
const group = (detail: SlipLine['detail'], amountMinor = 9000): SlipLine => ({ key: 'group_hours', sign: 1, amountMinor, detail })
const slip = (lines: SlipLine[]) => ({ lines, currency: 'EGP' }) as never

describe('payslip: group hours (PD-94)', () => {
  it('shows its own row "ساعات الجروب" with the group rate, apart from the ordinary hours row', () => {
    const rows = slipRows(slip([
      { key: 'hours', sign: 1, amountMinor: 10000, detail: { hourlyMinor: 10000, minutes: 60, lessons: 1, trialLessons: 0 } },
      group({ hourlyMinor: 6000, minutes: 90, lessons: 2, trialLessons: 0 }),
    ]), tx, money)
    expect(rows.map((r) => r.label)).toEqual(['الحصص التي لها تقرير مكتوب', 'ساعات الجروب'])
    expect(rows[1]!.calc).toContain('60.00 EGP')
    expect(rows[1]!.calc).toContain('1.5')
    expect(rows[1]!.calc).toContain('2 حصة جروب')
    expect(rows[1]!.amountMinor).toBe(9000)
  })
  it('several groups at different rates show no single rate', () => {
    const [row] = slipRows(slip([group({ hourlyMinor: null, rates: 2, minutes: 120, lessons: 3, trialLessons: 1 })]), tx, money)
    expect(row!.calc).toContain('كل جروب بسعره')
    expect(row!.calc).toContain('1 تجريبية')
  })
  it('is not a KPI or grant highlight', () => {
    expect(slipHighlights({ lines: [group({})] }, tx)).toEqual([])
  })
})
