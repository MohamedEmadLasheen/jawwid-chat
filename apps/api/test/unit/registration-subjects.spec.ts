import { ownSupervisorOf, parseRegistrationSubjects, registrationClash, sharesStudentChat, splitPayment } from '../../src/student-subjects/registration-subjects';

const T1 = '11111111-1111-4111-8111-111111111111';
const T2 = '22222222-2222-4222-8222-222222222222';
const S1 = '33333333-3333-4333-8333-333333333333';
const fail = (m: string) => new Error(m);
const sub = (over: Record<string, unknown> = {}) => ({ course: 'Tajweed', teacherId: T2, schedule: [{ weekday: 2, time: '16:00' }], ...over });

describe('PD-97 registration: parseRegistrationSubjects', () => {
  it('no subjects: nothing (a one-subject registration is unchanged)', () => {
    expect(parseRegistrationSubjects(undefined, 'k', fail)).toEqual([]);
    expect(parseRegistrationSubjects(null, 'k', fail)).toEqual([]);
    expect(parseRegistrationSubjects([], 'k', fail)).toEqual([]);
  });
  it('reads a subject with its own teacher, supervisor, package size, price and weekly times (sorted)', () => {
    const [s] = parseRegistrationSubjects([sub({ supervisorId: S1.toUpperCase(), lessons: '12', packagePrice: '350.5', schedule: [{ weekday: 5, time: '10:00' }, { weekday: 1, time: '09:30' }] })], 'k', fail);
    expect(s).toEqual({
      course: 'Tajweed', teacherId: T2, supervisorId: S1, lessons: 12, packagePrice: 350.5,
      schedule: [{ weekday: 1, time: '09:30' }, { weekday: 5, time: '10:00' }],
    });
  });
  it.each([
    ['not a list', 'x', /a list of subjects/],
    ['too many', Array.from({ length: 6 }, () => sub()), /at most 5/],
    ['no course', [sub({ course: ' ' })], /course: required/],
    ['no teacher', [sub({ teacherId: 'nope' })], /teacherId: required/],
    ['bad supervisor', [sub({ supervisorId: 'nope' })], /supervisorId: an id/],
    ['bad lessons', [sub({ lessons: 0 })], /lessons/],
    ['bad price', [sub({ packagePrice: 1.234 })], /packagePrice/],
    ['bad weekday', [sub({ schedule: [{ weekday: 8, time: '10:00' }] })], /weekday/],
    ['bad minute step', [sub({ schedule: [{ weekday: 1, time: '10:03' }] })], /5-minute step/],
    ['twice', [sub({ schedule: [{ weekday: 1, time: '10:00' }, { weekday: 1, time: '10:00' }] })], /listed twice/],
  ])('refuses %s', (_n, raw, msg) => {
    expect(() => parseRegistrationSubjects(raw, 'k', fail)).toThrow(msg);
  });
});

describe('PD-97 registration: clashes between the subjects of one student', () => {
  const first = { course: 'Quran', schedule: [{ weekday: 1, time: '16:00' }] };
  const mk = (over: Record<string, unknown>) => parseRegistrationSubjects([sub(over)], 'k', fail);
  it('different days or far-apart times are fine', () => {
    expect(registrationClash(first, mk({ schedule: [{ weekday: 2, time: '16:00' }] }), 30)).toBeNull();
    expect(registrationClash(first, mk({ schedule: [{ weekday: 1, time: '16:30' }] }), 30)).toBeNull();
  });
  it('the same weekday at an overlapping time is refused with a message that names both subjects', () => {
    const m = registrationClash(first, mk({ schedule: [{ weekday: 1, time: '16:15' }] }), 30);
    expect(m).toContain('"Quran"');
    expect(m).toContain('"Tajweed"');
    expect(m).toContain('one student cannot have two lessons at once');
  });
  it('a longer lesson makes a nearer time clash', () => {
    const s = mk({ schedule: [{ weekday: 1, time: '16:30' }] });
    expect(registrationClash(first, s, 30)).toBeNull();
    expect(registrationClash(first, s, 45)).not.toBeNull();
  });
  it('two added subjects clash with each other too', () => {
    const two = parseRegistrationSubjects([sub({ course: 'A', schedule: [{ weekday: 3, time: '12:00' }] }), sub({ course: 'B', schedule: [{ weekday: 3, time: '12:10' }] })], 'k', fail);
    expect(registrationClash(first, two, 30)).toContain('"A"');
  });
  it('the same course twice (any spelling of case and spaces) is refused', () => {
    expect(registrationClash(first, mk({ course: '  quran ' }), 30)).toContain('more than once');
  });
});

describe('PD-97 registration: supervisor and chat rules', () => {
  it('a subject whose supervisor is the student\'s own stores none (it follows the student); a different one is stored', () => {
    expect(ownSupervisorOf(S1, S1)).toBeNull();
    expect(ownSupervisorOf(null, S1)).toBeNull();
    expect(ownSupervisorOf(S1, T1)).toBe(S1);
  });
  it('only the student\'s own teacher shares the student\'s chat', () => {
    expect(sharesStudentChat(T1, T1)).toBe(true);
    expect(sharesStudentChat(T2, T1)).toBe(false);
    expect(sharesStudentChat(T1, null)).toBe(false);
  });
});

describe('PD-97 registration: one payment split across the packages', () => {
  const lines = [{ subjectId: null, priceMinor: 100_00 }, { subjectId: S1, priceMinor: 60_00 }];
  it('the full total pays every package', () => {
    expect(splitPayment(lines, 160_00)).toEqual([{ subjectId: null, amountMinor: 100_00 }, { subjectId: S1, amountMinor: 60_00 }]);
  });
  it('a partial payment fills the first package first, the next gets the rest', () => {
    expect(splitPayment(lines, 130_00)).toEqual([{ subjectId: null, amountMinor: 100_00 }, { subjectId: S1, amountMinor: 30_00 }]);
    expect(splitPayment(lines, 40_00)).toEqual([{ subjectId: null, amountMinor: 40_00 }, { subjectId: S1, amountMinor: 0 }]);
  });
  it('the parts always add up to the payment', () => {
    for (const total of [1, 99_99, 100_00, 100_01, 159_99, 160_00]) {
      expect(splitPayment(lines, total).reduce((n, x) => n + x.amountMinor, 0)).toBe(total);
    }
  });
  it('staff can choose the split; it must add up and fit each price', () => {
    expect(splitPayment(lines, 70_00, new Map([[null, 20_00], [S1, 50_00]]))).toEqual([{ subjectId: null, amountMinor: 20_00 }, { subjectId: S1, amountMinor: 50_00 }]);
    expect(() => splitPayment(lines, 70_00, new Map([[null, 20_00], [S1, 40_00]]))).toThrow(/add up/);
    expect(() => splitPayment(lines, 70_00, new Map([[null, 5_00], [S1, 65_00]]))).toThrow(/own price/);
  });
  it('refuses nothing, or more than the packages cost', () => {
    expect(() => splitPayment(lines, 0)).toThrow(/more than zero/);
    expect(() => splitPayment(lines, 160_01)).toThrow(/at most the total/);
  });
});
