import { describe, expect, it } from 'vitest'
import type { CalendarLesson } from './api'
import { lessonLabel, lessonName } from './Timeline'

const txEn = ((p: { en: string; ar: string }) => p.en) as unknown as Parameters<typeof lessonName>[1]
const lesson = (over: Partial<CalendarLesson> = {}) =>
  ({
    id: 'p-1', teacherId: 't-1', startsAt: '2099-10-26T12:00:00Z', endsAt: '2099-10-26T13:00:00Z', kind: 'regular', status: 'active', colorKey: 'sky',
    matches: true, outsideShift: false, learner: { id: 'k-1', name: 'Child Alpha' }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null, ...over,
  }) as CalendarLesson

describe('PD-97: a day-board bar names the subject in its tooltip and label (the visible name is truncated)', () => {
  it('lessonName and lessonLabel carry "Name — Subject" when the payload has a subject', () => {
    const l = lesson({ subject: { id: 's-2', name: 'Arabic' } })
    expect(lessonName(l, txEn, 'en')).toBe('Child Alpha — Arabic')
    expect(lessonLabel(l, txEn, 'en')).toContain('Child Alpha — Arabic')
  })
  it('a student without added subjects is unchanged', () => {
    expect(lessonName(lesson(), txEn, 'en')).toBe('Child Alpha')
  })
})
