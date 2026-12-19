import { describe, expect, it } from 'vitest'
import { zoneShiftMinutes } from '@/core/time/academyTime'
import type { CalendarDay, CalendarLesson, CalendarTeacher, Category } from './api'
import { columnLabel, freeSpans, groupTeachers, mergeSpans, outsideSpans, slotLessons, subtractSpans } from './boardModel'

// 2026-10-26: Cairo is UTC+3 (summer time still), so Cairo 12:00 is 09:00Z.
const DAY = '2026-10-26'
const cairo = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 26, h - 3, m)).toISOString()

const lesson = (id: string, from: [number, number], to: [number, number], over: Partial<CalendarLesson> = {}): CalendarLesson =>
  ({
    id, teacherId: 't', startsAt: cairo(...from), endsAt: cairo(...to), kind: 'regular', status: 'active', colorKey: null,
    matches: true, outsideShift: false, learner: { id: `k-${id}`, name: id }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null, ...over,
  }) as CalendarLesson

const intervals = (over: Partial<CalendarDay> = {}): CalendarDay => ({ teacherId: 't', day: DAY, shift: [], work: [], leave: [], empty: [], free: [], ...over })
const teacher = (id: string, name: string, category: Category): CalendarTeacher =>
  ({ id, name, isActive: true, category, zone: null, lessons: 0, matching: 0, totals: {} as CalendarTeacher['totals'], utilization: null })

describe('span arithmetic', () => {
  it('merges overlaps and takes one set of spans out of another', () => {
    expect(mergeSpans([[10, 20], [15, 30], [40, 50]])).toEqual([[10, 30], [40, 50]])
    expect(subtractSpans([[0, 100]], [[10, 20], [50, 60]])).toEqual([[0, 10], [20, 50], [60, 100]])
    expect(subtractSpans([[0, 100]], [[0, 100]])).toEqual([])
  })
})

describe('free time, the red, by category', () => {
  const shift = [[cairo(12), cairo(19)]] as CalendarDay['shift']
  it('hourly: the whole day, less what is booked, paused or on leave', () => {
    const lessons = [lesson('a', [17, 0], [18, 0])]
    expect(freeSpans('hourly', intervals(), lessons, DAY)).toEqual([[0, 17 * 60], [18 * 60, 1440]])
    const paused = [lesson('p', [9, 0], [10, 0], { status: 'paused' })]
    expect(freeSpans('hourly', intervals(), paused, DAY)).toEqual([[0, 9 * 60], [10 * 60, 1440]])
    expect(freeSpans('hourly', intervals({ leave: [[cairo(0), cairo(12)]] }), [], DAY)).toEqual([[12 * 60, 1440]])
    // A lesson moved away takes no time.
    expect(freeSpans('hourly', intervals(), [lesson('m', [9, 0], [10, 0], { status: 'moved' })], DAY)).toEqual([[0, 1440]])
  })

  it('full time: inside the shift (default 12-7 PM) only, from the server\'s empty time', () => {
    const empty = [[cairo(12), cairo(17)], [cairo(18), cairo(19)]] as CalendarDay['empty']
    expect(freeSpans('full_shift', intervals({ shift, empty }), [lesson('a', [17, 0], [18, 0])], DAY)).toEqual([[720, 1020], [1080, 1140]])
  })

  it('part time: inside its own shift (default 2-6 PM), and a work pattern moves it', () => {
    const def = [[cairo(14), cairo(18)]] as CalendarDay['empty']
    expect(freeSpans('part_shift', intervals({ empty: def }), [], DAY)).toEqual([[14 * 60, 18 * 60]])
    const own = [[cairo(10), cairo(13)]] as CalendarDay['empty']
    expect(freeSpans('part_shift', intervals({ empty: own }), [], DAY)).toEqual([[10 * 60, 13 * 60]])
  })

  it('unset: nothing is free until working hours are set', () => {
    expect(freeSpans('unset', intervals(), [], DAY)).toEqual([])
  })

  it('outside the shift is grey; an hourly teacher has no grey at all', () => {
    expect(outsideSpans('full_shift', intervals({ shift }), DAY)).toEqual([[0, 720], [1140, 1440]])
    expect(outsideSpans('hourly', intervals(), DAY)).toEqual([])
    expect(outsideSpans('unset', intervals(), DAY)).toEqual([[0, 1440]])
  })
})

describe('groups', () => {
  it('reads full-time, part-time, hourly, unset, by name inside a group; empty groups are left out', () => {
    const teachers = [teacher('1', 'Zed', 'hourly'), teacher('2', 'Bea', 'full_shift'), teacher('3', 'Amy', 'full_shift'), teacher('4', 'Cy', 'unset'), teacher('5', 'Di', 'part_shift')]
    const groups = groupTeachers(teachers, [], false)
    expect(groups.map((g) => g.category)).toEqual(['full_shift', 'part_shift', 'hourly', 'unset'])
    expect(groups[0]!.teachers.map((t) => t.name)).toEqual(['Amy', 'Bea'])
    expect(groupTeachers([teachers[1]!], [], false).map((g) => g.category)).toEqual(['full_shift'])
  })

  it('hide empty drops the teachers with no lesson that day', () => {
    const teachers = [teacher('t', 'Busy', 'full_shift'), teacher('u', 'Idle', 'full_shift')]
    const groups = groupTeachers(teachers, [lesson('a', [13, 0], [14, 0])], true)
    expect(groups[0]!.teachers.map((t) => t.name)).toEqual(['Busy'])
  })
})

describe('the per-slot count', () => {
  it('counts a lesson in every half hour it touches, including a :15 start and a 40-minute lesson', () => {
    const slots = slotLessons([lesson('a', [17, 15], [17, 55]), lesson('b', [17, 0], [17, 30])], DAY)
    expect(slots[34]!.map((l) => l.id).sort()).toEqual(['a', 'b']) // 5:00 PM column
    expect(slots[35]!.map((l) => l.id)).toEqual(['a']) // 5:30 PM column
    expect(slots[36]).toEqual([])
    expect(slotLessons([lesson('m', [9, 0], [10, 0], { status: 'moved' })], DAY).every((s) => s.length === 0)).toBe(true)
  })
})

describe('the clock', () => {
  it('labels hours on the 12-hour clock: 12 AM ... 12 PM, 1 PM, never 13', () => {
    const hours = Array.from({ length: 24 }, (_, h) => columnLabel(h * 60, 0, 'en', true))
    expect(hours[0]).toBe('12 AM')
    expect(hours[1]).toBe('1 AM')
    expect(hours[12]).toBe('12 PM')
    expect(hours[13]).toBe('1 PM')
    expect(hours[23]).toBe('11 PM')
    expect(hours.some((h) => /13|14|15|16|17|18|19|20|21|22/.test(h ?? ''))).toBe(false)
  })

  it('half hours say "1:30" in the detailed view and nothing in the compact one', () => {
    expect(columnLabel(13 * 60 + 30, 0, 'en', true)).toBe('1:30')
    expect(columnLabel(13 * 60 + 30, 0, 'en', false)).toBeNull()
  })

  it('a display zone only relabels: Cairo midnight is 2 AM in the UAE in winter and 5 PM the day before in US Eastern', () => {
    const winter = '2026-12-19'
    expect(zoneShiftMinutes('Africa/Cairo', winter)).toBe(0)
    expect(zoneShiftMinutes('Asia/Dubai', winter)).toBe(120)
    expect(zoneShiftMinutes('Asia/Riyadh', winter)).toBe(60)
    expect(zoneShiftMinutes('Europe/London', winter)).toBe(-120)
    expect(zoneShiftMinutes('America/New_York', winter)).toBe(-7 * 60)
    expect(columnLabel(0, 120, 'en', true)).toBe('2 AM')
    expect(columnLabel(0, -7 * 60, 'en', true)).toBe('5 PM')
    expect(columnLabel(7 * 60, -7 * 60, 'en', true)).toBe('12 AM')
  })
})
