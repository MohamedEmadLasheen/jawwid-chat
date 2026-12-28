import { describe, expect, it } from 'vitest'
import { zonedLocalToIso } from './time'
import { renderOutgoingPreview, renderStagePreview } from './preview'

describe('time zones', () => {
  it('reads a wall-clock time in the chosen zone, not the browser zone', () => {
    expect(zonedLocalToIso('2027-01-03T20:00', 'Asia/Riyadh')).toBe('2027-01-03T17:00:00.000Z')
    expect(zonedLocalToIso('2027-01-03T20:00', 'Africa/Cairo')).toBe('2027-01-03T18:00:00.000Z')
    expect(zonedLocalToIso('2027-07-03T20:00', 'Europe/London')).toBe('2027-07-03T19:00:00.000Z')
    expect(zonedLocalToIso('not a date', 'Asia/Riyadh')).toBeNull()
  })
})

describe('message preview', () => {
  const texts = {
    'stage.rejected': 'جزاك الله خيرًا يا أ. {الاسم}. {الملاحظة}نسأل الله لك الخير.',
    'stage.rejected.note': 'ملاحظة: {السبب}. ',
    'stage.first_interview': 'يسعدنا يا أ. {الاسم} أن نلتقي بك يوم {الموعد}.',
    'trial.english': 'EN',
    'trial.quran': 'Q',
    'trial.all': 'ALL',
    'trial.dialect': 'DIALECT',
  }
  it('adds the visible reason only when one is written', () => {
    expect(renderStagePreview({ stage: 'rejected', name: 'سارة أحمد', texts })).toBe('جزاك الله خيرًا يا أ. سارة. نسأل الله لك الخير.')
    expect(renderStagePreview({ stage: 'rejected', name: 'سارة أحمد', texts, visibleReason: 'تحسين الأداء' })).toContain('ملاحظة: تحسين الأداء.')
  })
  it('puts the trial instructions with the first interview; no dialect rule for English', () => {
    const m = 'x'
    expect(renderOutgoingPreview({ message: m, stage: 'first_interview', subject: 'quran', texts })).toBe('x\n\nQ\nALL\nDIALECT')
    expect(renderOutgoingPreview({ message: m, stage: 'first_interview', subject: 'english', texts })).toBe('x\n\nEN\nALL')
    expect(renderOutgoingPreview({ message: m, stage: 'training', subject: 'quran', texts })).toBe('x')
  })
})
