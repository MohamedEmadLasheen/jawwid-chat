import { describe, expect, it } from 'vitest'
import type { CalendarDay, CalendarLesson, CalendarTeacher, Supervisor } from './api'
import { hoursOf, summarize } from './summaryModel'

// 2026-10-26: Cairo is UTC+3, so Cairo 17:00 is 14:00Z.
const DAY = '2026-10-26'
const cairo = (h: number, m = 0) => new Date(Date.UTC(2026, 9, 26, h - 3, m)).toISOString()

const lesson = (id: string, teacherId: string, from: [number, number], to: [number, number], over: Partial<CalendarLesson> = {}): CalendarLesson =>
  ({
    id, teacherId, startsAt: cairo(...from), endsAt: cairo(...to), kind: 'regular', status: 'active', colorKey: null,
    matches: true, outsideShift: false, learner: { id: `k-${id}`, name: id }, prospect: null, outcome: null, suspendedFor: null, movedFrom: null, ...over,
  }) as CalendarLesson
const teacher = (id: string, name: string): CalendarTeacher =>
  ({ id, name, isActive: true, category: 'full_shift', zone: null, lessons: 0, matching: 0, totals: {} as CalendarTeacher['totals'], utilization: null })
const day = (teacherId: string, working: boolean): CalendarDay =>
  ({ teacherId, day: DAY, shift: [], work: working ? [[cairo(12), cairo(19)]] : [], leave: [], empty: [], free: [] })
const sup = (id: string, name: string, colorKey: string | null): Supervisor => ({ id, name, role: 'supervisor', colorKey })

const SUPERVISORS = [sup('s1', 'Sara', 'sky'), sup('s2', 'Sama', 'green')]
const TEACHERS = [teacher('t1', 'Ahmed'), teacher('t2', 'Basma'), teacher('t3', 'Chadi')]
const NOW = cairo(16, 10)

const base = (lessons: CalendarLesson[], over: { lessonFilter?: boolean } = {}) =>
  ({ lessons, teachers: TEACHERS, days: [day('t1', true), day('t2', true), day('t3', false)], lessonFilter: false, ...over })

describe('the day summary', () => {
  it('totals the lessons and their real durations: twenty half hours are ten hours, a 45-minute lesson is 45', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => lesson(`a${i}`, 't1', [10 + Math.floor(i / 2), (i % 2) * 30], [10 + Math.floor((i + 1) / 2), ((i + 1) % 2) * 30]))
    const s = summarize(base(twenty), SUPERVISORS, NOW, true)
    expect(s.lessons).toBe(20)
    expect(s.minutes).toBe(600)
    expect(hoursOf(s.minutes)).toBe('10')
    const odd = summarize(base([lesson('x', 't1', [17, 15], [18, 0]), lesson('y', 't1', [18, 0], [18, 40])]), SUPERVISORS, NOW, false)
    expect(odd.minutes).toBe(85)
    expect(hoursOf(85)).toBe('1.42')
    expect(hoursOf(90)).toBe('1.5')
  })

  it('counts only active and trial lessons; a paused or moved one is told apart, never added', () => {
    const s = summarize(
      base([lesson('a', 't1', [10, 0], [10, 30]), lesson('b', 't1', [11, 0], [11, 30], { status: 'paused' }), lesson('c', 't1', [12, 0], [12, 30], { status: 'moved' })]),
      SUPERVISORS, NOW, false,
    )
    expect(s.lessons).toBe(1)
    expect(s.heldBack).toBe(2)
    expect(s.minutes).toBe(30)
  })

  it('breaks the lessons down by the system\'s own states and takes undelivered time out of the net hours', () => {
    const s = summarize(
      base([
        lesson('a', 't1', [10, 0], [10, 30]),
        lesson('b', 't1', [10, 30], [11, 0], { outcome: 'held' }),
        lesson('c', 't1', [11, 0], [11, 30], { outcome: 'student_apology' }),
        lesson('d', 't1', [11, 30], [12, 0], { outcome: 'teacher_apology' }),
        lesson('e', 't2', [10, 0], [10, 30], { outcome: 'teacher_no_show' }),
        lesson('f', 't2', [10, 30], [11, 0], { outcome: 'student_no_show' }),
        lesson('g', 't2', [11, 0], [11, 45], { outcome: 'admin_cancelled' }),
        lesson('h', 't2', [12, 0], [12, 30], { status: 'trial', kind: 'trial' }),
        lesson('i', 't2', [13, 0], [13, 30], { kind: 'makeup' }),
      ]),
      SUPERVISORS, NOW, false,
    )
    const by = Object.fromEntries(s.states.map((x) => [`${x.state.kind}:${x.state.key}`, x.lessons]))
    expect(by).toEqual({
      'status:active': 2, 'outcome:held': 1, 'outcome:student_apology': 1, 'outcome:teacher_apology': 1,
      'outcome:teacher_no_show': 1, 'outcome:student_no_show': 1, 'outcome:admin_cancelled': 1, 'status:trial': 1,
    })
    expect(s.lessons).toBe(9)
    expect(s.makeup).toBe(1)
    // 30+30+30+30+30+30+45+30+30 = 285 scheduled; the apologies, the teacher's absence and the cancellation are not given.
    expect(s.minutes).toBe(285)
    expect(s.deliveredMinutes).toBe(285 - 30 - 30 - 30 - 45)
  })

  it('ranks teachers and supervisors busiest first (by hours, then lessons), the supervisor by the color they wear', () => {
    const s = summarize(
      base([
        lesson('a', 't1', [10, 0], [10, 30], { colorKey: 'sky' }),
        lesson('b', 't2', [10, 0], [11, 0], { colorKey: 'green' }),
        lesson('c', 't2', [11, 0], [12, 0], { colorKey: 'green' }),
        lesson('d', 't1', [12, 0], [12, 30], { colorKey: 'sky' }),
        lesson('e', 't1', [13, 0], [13, 30], { colorKey: null }),
      ]),
      SUPERVISORS, NOW, false,
    )
    expect(s.teachers.map((t) => [t.name, t.lessons, t.minutes])).toEqual([['Basma', 2, 120], ['Ahmed', 3, 90]])
    expect(s.supervisors.map((p) => [p.name, p.lessons, p.minutes, p.colorKey])).toEqual([['Sama', 2, 120, 'green'], ['Sara', 2, 60, 'sky'], ['', 1, 30, null]])
  })

  it('finds the busiest half hour, counting a lesson in every half hour it touches', () => {
    const s = summarize(
      base([lesson('a', 't1', [17, 0], [18, 0]), lesson('b', 't2', [17, 30], [18, 0]), lesson('c', 't3', [17, 15], [17, 45]), lesson('d', 't3', [9, 0], [9, 30])]),
      SUPERVISORS, NOW, false,
    )
    expect(s.peak).toEqual({ date: DAY, minute: 17 * 60 + 30, lessons: 3 })
  })

  it('counts teachers working against those with no lesson, and splits passed from upcoming only for today', () => {
    const lessons = [lesson('a', 't1', [15, 0], [15, 30]), lesson('b', 't1', [16, 0], [16, 30]), lesson('c', 't1', [17, 0], [17, 30])]
    const today = summarize(base(lessons), SUPERVISORS, NOW, true)
    expect([today.working, today.workingIdle]).toEqual([2, 1]) // t1 and t2 work; t2 has no lesson; t3 is off
    expect([today.passed, today.upcoming]).toEqual([1, 2]) // 16:10 now: 15:00-15:30 is over, 16:00-16:30 is running
    const other = summarize(base(lessons), SUPERVISORS, NOW, false)
    expect([other.passed, other.upcoming]).toEqual([null, null])
  })

  it('leaves out a lesson that does not match the lesson filter, as the board does', () => {
    const lessons = [lesson('a', 't1', [10, 0], [10, 30]), lesson('b', 't2', [10, 0], [11, 0], { matches: false })]
    expect(summarize(base(lessons, { lessonFilter: true }), SUPERVISORS, NOW, false).lessons).toBe(1)
    expect(summarize(base(lessons), SUPERVISORS, NOW, false).lessons).toBe(2)
  })

  it('an empty day is zeros, not an error', () => {
    const s = summarize(base([]), SUPERVISORS, NOW, true)
    expect([s.lessons, s.minutes, s.deliveredMinutes, s.peak, s.teachers.length, s.supervisors.length]).toEqual([0, 0, 0, null, 0, 0])
  })
})
