import { CommError, CommErrorCode } from '../../../src/platform/errors';
import { greetingDayOf, isLeap, localDay, parseBirthPatch, parseJoinedOn, parseKind } from '../../../src/occasions/occasion-rules';

const none = { month: null, day: null, year: null };
const code = (f: () => unknown) => {
  try { f(); return 'ok'; } catch (e) { return e instanceof CommError ? e.code : 'other'; }
};

describe('PD-74 occasion rules', () => {
  it('kinds: only the four, anything else is invalid', () => {
    expect(parseKind('learner')).toBe('learner');
    expect(code(() => parseKind('admin'))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseKind(undefined))).toBe(CommErrorCode.OCCASION_INVALID);
  });

  it('birth: day and month go together; the year is optional and needs them', () => {
    expect(parseBirthPatch({}, none)).toBeNull();
    expect(parseBirthPatch({ birthMonth: 3, birthDay: 9 }, none)).toEqual({ month: 3, day: 9, year: null });
    expect(parseBirthPatch({ birthMonth: 3, birthDay: 9, birthYear: 1990 }, none)).toEqual({ month: 3, day: 9, year: 1990 });
    expect(code(() => parseBirthPatch({ birthMonth: 3 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthYear: 1990 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    // null clears everything.
    expect(parseBirthPatch({ birthMonth: null, birthDay: null, birthYear: null }, { month: 3, day: 9, year: 1990 })).toEqual(none);
  });

  it('birth: real days only; 29 Feb is a real birthday, with a year only in a leap year', () => {
    expect(code(() => parseBirthPatch({ birthMonth: 4, birthDay: 31 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthMonth: 13, birthDay: 1 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthMonth: 2, birthDay: 30 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthMonth: 2, birthDay: 29 }, none))).toBe('ok');
    expect(code(() => parseBirthPatch({ birthMonth: 2, birthDay: 29, birthYear: 2000 }, none))).toBe('ok');
    expect(code(() => parseBirthPatch({ birthMonth: 2, birthDay: 29, birthYear: 2001 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthMonth: 1, birthDay: 1, birthYear: 1899 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseBirthPatch({ birthMonth: 1.5, birthDay: 1 }, none))).toBe(CommErrorCode.OCCASION_INVALID);
  });

  it('joined day: a real day, from 1990, never after today', () => {
    expect(parseJoinedOn('2026-11-17', '2026-12-15')).toBe('2026-11-17');
    expect(parseJoinedOn('2026-12-15', '2026-12-15')).toBe('2026-12-15');
    expect(parseJoinedOn(null, '2026-12-15')).toBeNull();
    expect(code(() => parseJoinedOn('2026-12-16', '2026-12-15'))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseJoinedOn('2026-02-30', '2026-12-15'))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseJoinedOn('1989-12-31', '2026-12-15'))).toBe(CommErrorCode.OCCASION_INVALID);
    expect(code(() => parseJoinedOn('17/11/2026', '2026-12-15'))).toBe(CommErrorCode.OCCASION_INVALID);
  });

  it('leap years and the 29 Feb greeting day (28 Feb in a common year)', () => {
    expect([2000, 2024, 2028].every(isLeap)).toBe(true);
    expect([1900, 2026, 2027].some(isLeap)).toBe(false);
    expect(greetingDayOf(2, 29, 2027)).toEqual({ month: 2, day: 28 });
    expect(greetingDayOf(2, 29, 2028)).toEqual({ month: 2, day: 29 });
    expect(greetingDayOf(5, 29, 2027)).toEqual({ month: 5, day: 29 });
  });

  it('localDay reads the calendar day in the zone, not in UTC', () => {
    const at = new Date('2026-12-15T22:30:00Z');
    expect(localDay(at, 'Africa/Cairo')).toBe('2026-12-16');
    expect(localDay(at, 'UTC')).toBe('2026-12-15');
    expect(localDay(at, 'America/Los_Angeles')).toBe('2026-12-15');
  });
});
