import {
  countOccurrences,
  describeMove,
  groupAlerts,
  joinPreview,
  moveByValue,
  needsPayment,
  parseSlots,
  resolveMemberPrice,
  valuePerLesson,
  weeklyOverlap,
} from '../../../src/lesson-groups/lesson-group-rules';

// 2027-03 starts on a Monday; March has 31 days: Mondays 1,8,15,22,29 and Wednesdays 3,10,17,24,31.
const SLOTS = [
  { weekday: 1, startMinute: 600, durationMinutes: 60 },
  { weekday: 3, startMinute: 600, durationMinutes: 60 },
];

describe('PD-94 price kinds', () => {
  it('a normal member pays the group price and may not carry another', () => {
    expect(resolveMemberPrice(50000, undefined, undefined)).toEqual({ priceKind: 'normal', priceMinor: 50000 });
    expect(() => resolveMemberPrice(50000, 'normal', 100)).toThrow();
  });
  it('a grant or an offer pays less; zero is allowed; never the full price', () => {
    expect(resolveMemberPrice(50000, 'grant', 0)).toEqual({ priceKind: 'grant', priceMinor: 0 });
    expect(resolveMemberPrice(50000, 'offer', 30000)).toEqual({ priceKind: 'offer', priceMinor: 30000 });
    expect(resolveMemberPrice(50000, 'grant', undefined).priceMinor).toBe(0);
    expect(() => resolveMemberPrice(50000, 'offer', 50000)).toThrow();
    expect(() => resolveMemberPrice(50000, 'grant', -1)).toThrow();
    expect(() => resolveMemberPrice(50000, 'free', 0)).toThrow();
  });
  it('zero is never a payment', () => {
    expect(needsPayment(0)).toBe(false);
    expect(needsPayment(1)).toBe(true);
  });
});

describe('PD-94 late joining', () => {
  it('counts weekly occurrences in a range', () => {
    expect(countOccurrences(SLOTS, '2027-03-01', '2027-04-01')).toBe(10);
    expect(countOccurrences(SLOTS, '2027-03-16', '2027-04-01')).toBe(5);
  });
  it('a monthly student who joins on day 1 pays the whole price', () => {
    const p = joinPreview({ kind: 'monthly', memberPriceMinor: 100000, slots: SLOTS, joinOn: '2027-03-01' });
    expect(p).toMatchObject({ lessonsLeft: 10, lessonsInFull: 10, amountDueMinor: 100000, pricePerLessonMinor: 10000, renewalOn: '2027-04-01' });
  });
  it('a monthly late joiner pays only the lessons left in the cycle', () => {
    const p = joinPreview({ kind: 'monthly', memberPriceMinor: 100000, slots: SLOTS, joinOn: '2027-03-16' });
    expect(p.lessonsLeft).toBe(5);
    expect(p.amountDueMinor).toBe(50000);
  });
  it('a student keeps their own renewal day', () => {
    const p = joinPreview({ kind: 'monthly', memberPriceMinor: 100000, slots: SLOTS, joinOn: '2027-03-10', renewalOn: '2027-03-24' });
    expect(p.renewalOn).toBe('2027-03-24');
    expect(p.lessonsLeft).toBe(4); // Wed 10, Mon 15, Wed 17, Mon 22
  });
  it('a grant price is prorated from its own price', () => {
    expect(joinPreview({ kind: 'monthly', memberPriceMinor: 0, slots: SLOTS, joinOn: '2027-03-16' }).amountDueMinor).toBe(0);
    expect(joinPreview({ kind: 'monthly', memberPriceMinor: 60000, slots: SLOTS, joinOn: '2027-03-16' }).amountDueMinor).toBe(30000);
  });
  it('a course late joiner pays the lessons left in the course', () => {
    const p = joinPreview({ kind: 'course', memberPriceMinor: 120000, slots: [], joinOn: '2027-03-01', lessonsTotal: 12, lessonsDoneBeforeJoin: 3 });
    expect(p).toMatchObject({ lessonsLeft: 9, lessonsInFull: 12, amountDueMinor: 90000 });
    expect(joinPreview({ kind: 'course', memberPriceMinor: 120000, slots: [], joinOn: '2027-03-01', lessonsTotal: 12 }).amountDueMinor).toBe(120000);
    expect(joinPreview({ kind: 'course', memberPriceMinor: 120000, slots: [], joinOn: '2027-03-01', lessonsTotal: 12, lessonsDoneBeforeJoin: 20 }).lessonsLeft).toBe(0);
  });
  it('a monthly group with no times cannot be priced', () => {
    expect(() => joinPreview({ kind: 'monthly', memberPriceMinor: 1, slots: [], joinOn: '2027-03-01' })).toThrow();
  });
});

describe('PD-94 moving by value', () => {
  it('carries remaining x price per lesson and shows the whole calculation', () => {
    const per = valuePerLesson([{ lessons: 10, priceMinor: 100000 }]); // 10000 per lesson
    const m = moveByValue({ remainingLessons: 4, boughtPerLessonMinor: per, targetPerLessonMinor: 8000 });
    expect(m).toMatchObject({ remainingValueMinor: 40000, carriedLessons: 5, leftoverValueMinor: 0, extraToPayMinor: 0, totalLessons: 5 });
    expect(describeMove(m, 'EGP').length).toBeGreaterThanOrEqual(4);
  });
  it('a more expensive place gives fewer lessons and a leftover', () => {
    const m = moveByValue({ remainingLessons: 4, boughtPerLessonMinor: 10000, targetPerLessonMinor: 15000 });
    expect(m).toMatchObject({ carriedLessons: 2, leftoverValueMinor: 10000 });
  });
  it('extra lessons are paid after using the leftover', () => {
    const m = moveByValue({ remainingLessons: 4, boughtPerLessonMinor: 10000, targetPerLessonMinor: 15000, extraLessons: 2 });
    expect(m.extraToPayMinor).toBe(2 * 15000 - 10000);
    expect(m.totalLessons).toBe(4);
  });
  it('grants carry no value but a free target keeps the lessons', () => {
    expect(valuePerLesson([{ lessons: 5, priceMinor: 0 }])).toBe(0);
    expect(moveByValue({ remainingLessons: 5, boughtPerLessonMinor: 0, targetPerLessonMinor: 8000 }).carriedLessons).toBe(0);
    expect(moveByValue({ remainingLessons: 5, boughtPerLessonMinor: 0, targetPerLessonMinor: 0 }).carriedLessons).toBe(5);
  });
  it('nothing remaining carries nothing', () => {
    expect(moveByValue({ remainingLessons: 0, boughtPerLessonMinor: 10000, targetPerLessonMinor: 5000 })).toMatchObject({ carriedLessons: 0, remainingValueMinor: 0 });
  });
});

describe('PD-94 times and small groups', () => {
  it('weekly overlap and parsing', () => {
    expect(weeklyOverlap(SLOTS[0]!, { weekday: 1, startMinute: 630, durationMinutes: 30 })).toBe(true);
    expect(weeklyOverlap(SLOTS[0]!, { weekday: 1, startMinute: 660, durationMinutes: 30 })).toBe(false);
    expect(() => parseSlots([{ weekday: 1, startMinute: 600, durationMinutes: 60 }, { weekday: 1, startMinute: 620, durationMinutes: 60 }])).toThrow();
    expect(() => parseSlots([{ weekday: 8, startMinute: 0, durationMinutes: 60 }])).toThrow();
    expect(parseSlots(SLOTS)).toHaveLength(2);
  });
  it('one student left raises the alert; nothing else does', () => {
    expect(groupAlerts(1, false)[0]?.code).toBe('single_student');
    expect(groupAlerts(0, false)[0]?.code).toBe('empty_group');
    expect(groupAlerts(2, false)).toEqual([]);
    expect(groupAlerts(1, true)).toEqual([]);
  });
});
