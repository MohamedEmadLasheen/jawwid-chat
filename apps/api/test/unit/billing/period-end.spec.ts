import { nthLessonDate, type WeeklyTime } from '../../../src/billing/period-end';

// Fixed 2027 calendar: 2027-03-01 is a Monday. Nothing here depends on today's date.
const slot = (weekday: number, extra: Partial<WeeklyTime> = {}): WeeklyTime => ({ weekday, validFrom: '2027-01-01', validTo: null, ...extra });

describe('nthLessonDate', () => {
  it('2 a week (Mon + Thu): 8 lessons from a Monday end on the Thursday of the 4th week, the start counted', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 8, times: [slot(1), slot(4)], pauses: [] })).toBe('2027-03-25');
  });

  it('3 a week (Mon + Wed + Sat): 12 lessons end on the Saturday of the 4th week', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 12, times: [slot(1), slot(3), slot(6)], pauses: [] })).toBe('2027-03-27');
  });

  it('starts on a day with no lesson: counting begins at the next lesson', () => {
    // Tuesday start, Mon + Thu: lessons on Thu 4th, Mon 8th, Thu 11th.
    expect(nthLessonDate({ from: '2027-03-02', lessons: 3, times: [slot(1), slot(4)], pauses: [] })).toBe('2027-03-11');
  });

  it('a paused week gives no lessons: the end moves a week later', () => {
    const pauses = [{ from: '2027-03-08', to: '2027-03-15' }];
    expect(nthLessonDate({ from: '2027-03-01', lessons: 8, times: [slot(1), slot(4)], pauses })).toBe('2027-04-01');
  });

  it('a pause is up to but not including its return day', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 2, times: [slot(1)], pauses: [{ from: '2027-03-08', to: '2027-03-15' }] })).toBe('2027-03-15');
  });

  it('a pause with no end date gives no lessons at all', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 5, times: [slot(1)], pauses: [{ from: '2027-03-01', to: null }] })).toBeNull();
  });

  it('two times on one weekday are two lessons that day', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 2, times: [slot(1), slot(1)], pauses: [] })).toBe('2027-03-01');
  });

  it('a time that ended is not counted from its end day; one not yet started is not counted before it starts', () => {
    const times = [slot(1, { validTo: '2027-03-08' }), slot(4, { validFrom: '2027-03-10' })];
    expect(nthLessonDate({ from: '2027-03-01', lessons: 3, times, pauses: [] })).toBe('2027-03-18');
  });

  it('no weekly times, a bad date or a bad count give null', () => {
    expect(nthLessonDate({ from: '2027-03-01', lessons: 8, times: [], pauses: [] })).toBeNull();
    expect(nthLessonDate({ from: '2027-02-30', lessons: 8, times: [slot(1)], pauses: [] })).toBeNull();
    expect(nthLessonDate({ from: '2027-03-01', lessons: 0, times: [slot(1)], pauses: [] })).toBeNull();
  });
});
