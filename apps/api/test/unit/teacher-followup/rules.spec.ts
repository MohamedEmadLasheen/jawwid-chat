import {
  addLesson, cairoMonthRange, classifyLesson, decideFollowupScope, emptyCounts, followupEnabledFor, groupByLength, scheduledMinutes, sumCounts,
  LESSON_BUCKETS, type LessonFacts, type MonthCounts,
} from '../../../src/teacher-file/teacher-followup.rules';

const NOW = new Date('2026-12-10T12:00:00Z');
const at = (iso: string, mins = 30) => ({ startsAt: new Date(iso), endsAt: new Date(new Date(iso).getTime() + mins * 60_000) });
const lesson = (o: Partial<LessonFacts> & { iso?: string }): LessonFacts => ({
  kind: 'regular', outcome: null, hasLiveReport: false, ...at(o.iso ?? '2026-12-05T10:00:00Z'), ...o,
});

describe('classifyLesson', () => {
  it('completed needs held AND a live report', () => {
    expect(classifyLesson(lesson({ outcome: 'held', hasLiveReport: true }), NOW)).toBe('completed');
  });
  it('held without a live report is noReport, never completed', () => {
    expect(classifyLesson(lesson({ outcome: 'held', hasLiveReport: false }), NOW)).toBe('noReport');
  });
  it('a started lesson with no outcome is noReport; a future one is upcoming', () => {
    expect(classifyLesson(lesson({ iso: '2026-12-10T11:59:00Z' }), NOW)).toBe('noReport');
    expect(classifyLesson(lesson({ iso: '2026-12-10T12:01:00Z' }), NOW)).toBe('upcoming');
  });
  it.each([
    ['student_apology', 'studentApology'],
    ['teacher_apology', 'teacherApology'],
    ['student_no_show', 'studentNoShow'],
    ['teacher_no_show', 'teacherNoShow'],
  ])('%s -> %s', (outcome, bucket) => {
    expect(classifyLesson(lesson({ outcome }), NOW)).toBe(bucket);
  });
  it('a trial is only a trial, whatever its outcome', () => {
    expect(classifyLesson(lesson({ kind: 'trial', outcome: 'held', hasLiveReport: true }), NOW)).toBe('trial');
    expect(classifyLesson(lesson({ kind: 'trial' }), NOW)).toBe('trial');
  });
  it('admin_cancelled, rescheduled, suspended and voided are not listed anywhere', () => {
    for (const outcome of ['admin_cancelled', 'rescheduled', 'suspended', 'voided']) {
      expect(classifyLesson(lesson({ outcome }), NOW)).toBeNull();
      expect(classifyLesson(lesson({ outcome, kind: 'trial' }), NOW)).toBeNull();
    }
  });
  it('has no cancelled bucket or column', () => {
    expect(LESSON_BUCKETS.join()).not.toMatch(/cancel/i);
    expect(JSON.stringify(emptyCounts())).not.toMatch(/cancel/i);
  });
});

describe('month boundaries in Africa/Cairo', () => {
  it('December (winter, UTC+2)', () => {
    const r = cairoMonthRange('2026-12');
    expect(r.from.toISOString()).toBe('2026-11-30T22:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-12-31T22:00:00.000Z');
  });
  it('August (summer time, UTC+3)', () => {
    const r = cairoMonthRange('2026-08');
    expect(r.from.toISOString()).toBe('2026-07-31T21:00:00.000Z');
    expect(r.to.toISOString()).toBe('2026-08-31T21:00:00.000Z');
  });
  it('a lesson at 23:30 Cairo on the last day counts in that month, not the next', () => {
    const inRange = (m: string, d: Date) => d >= cairoMonthRange(m).from && d < cairoMonthRange(m).to;
    const dec = new Date('2026-12-31T21:30:00Z'); // 23:30 Cairo (UTC+2)
    expect(inRange('2026-12', dec)).toBe(true);
    expect(inRange('2027-01', dec)).toBe(false);
    const aug = new Date('2026-08-31T20:30:00Z'); // 23:30 Cairo (UTC+3)
    expect(inRange('2026-08', aug)).toBe(true);
    expect(inRange('2026-09', aug)).toBe(false);
    const nextDay = new Date('2026-12-31T22:00:00Z'); // 00:00 Jan 1 Cairo
    expect(inRange('2026-12', nextDay)).toBe(false);
    expect(inRange('2027-01', nextDay)).toBe(true);
  });
  it('year rollover and a bad month', () => {
    expect(cairoMonthRange('2026-12').to.getTime()).toBe(cairoMonthRange('2027-01').from.getTime());
    expect(() => cairoMonthRange('2026-13')).toThrow(RangeError);
  });
});

describe('minutes, groups and totals', () => {
  it('minutes are the scheduled length', () => {
    expect(scheduledMinutes(at('2026-12-05T10:00:00Z', 45))).toBe(45);
  });
  it('groups by length with a group total', () => {
    expect(groupByLength([30, 45, 30, 30])).toEqual({
      groups: [{ minutes: 30, classes: 3, totalMinutes: 90 }, { minutes: 45, classes: 1, totalMinutes: 45 }],
      total: { classes: 4, totalMinutes: 135 },
    });
    expect(groupByLength([])).toEqual({ groups: [], total: { classes: 0, totalMinutes: 0 } });
  });
  it('totals are the column-wise sum of the rows', () => {
    const a: MonthCounts = emptyCounts();
    const b: MonthCounts = emptyCounts();
    addLesson(a, 'completed', 30); addLesson(a, 'completed', 45); addLesson(a, 'noReport', 30); addLesson(a, 'trial', 30);
    addLesson(b, 'completed', 60); addLesson(b, 'studentNoShow', 30); addLesson(b, 'upcoming', 30);
    a.complaints = 2; b.praise = 3; b.lateness = 1; a.leaves = 4;
    const t = sumCounts([a, b]);
    expect(t.completed).toEqual({ count: 3, minutes: 135 });
    expect(t).toMatchObject({ noReport: 1, trials: 1, studentNoShow: 1, upcoming: 1, complaints: 2, praise: 3, lateness: 1, leaves: 4 });
    expect(sumCounts([])).toEqual(emptyCounts());
  });
});

describe('feature flag value', () => {
  it('unset or empty is off for everyone', () => {
    expect(followupEnabledFor(undefined, 'a')).toBe(false);
    expect(followupEnabledFor('', 'a')).toBe(false);
    expect(followupEnabledFor(' , ', 'a')).toBe(false);
  });
  it('* is everyone; a list is only its members (case and spaces ignored)', () => {
    expect(followupEnabledFor('*', 'a')).toBe(true);
    expect(followupEnabledFor('x, A ,y', 'a')).toBe(true);
    expect(followupEnabledFor('x,y', 'a')).toBe(false);
  });
});

describe('scope decision', () => {
  const b = (o: Partial<{ superAdmin: boolean; teachers: boolean; operations: boolean }>) => ({ superAdmin: false, teachers: false, operations: false, ...o });
  it('super admin and a Teachers manager see all', () => {
    expect(decideFollowupScope(b({ superAdmin: true, teachers: true }), false)).toBe('all');
    expect(decideFollowupScope(b({ teachers: true }), true)).toBe('all');
  });
  it('a Teachers member who is not a manager is refused; with Operations they only get their own teachers', () => {
    expect(decideFollowupScope(b({ teachers: true }), false)).toBe('none');
    expect(decideFollowupScope(b({ teachers: true, operations: true }), false)).toBe('operations');
  });
  it('an Operations supervisor gets operations; anyone else none', () => {
    expect(decideFollowupScope(b({ operations: true }), true)).toBe('operations');
    expect(decideFollowupScope(b({}), true)).toBe('none');
  });
});
