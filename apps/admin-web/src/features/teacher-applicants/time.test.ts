import { describe, expect, it } from 'vitest'
import { formatInterview, formatInterviewShort, zoneLabel } from './time'

describe('Cairo time (PD-96, 2026-12-29)', () => {
  const at = '2027-01-03T18:00:00.000Z'
  it('says "بتوقيت القاهرة", never the system name for it', () => {
    expect(zoneLabel(at, 'Africa/Cairo')).toBe('بتوقيت القاهرة')
    expect(formatInterview(at, 'Africa/Cairo')).toContain('بتوقيت القاهرة')
    expect(formatInterview(at, 'Africa/Cairo')).not.toContain('شرق أوروبا')
    expect(formatInterviewShort(at, 'Africa/Cairo')).toContain('بتوقيت القاهرة')
  })
  it('another zone keeps its own name', () => {
    expect(zoneLabel(at, 'Asia/Riyadh')).not.toBe('بتوقيت القاهرة')
    expect(formatInterview(at, 'Asia/Riyadh').length).toBeGreaterThan(10)
  })
})
