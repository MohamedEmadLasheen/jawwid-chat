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

import {
  SENDER_NAMES,
  WRONG_ACADEMY_SPELLING,
  durationText,
  localParts,
  occasionsOn,
  parseTemplateText,
} from '../../../src/occasions/occasion-rules';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

describe('PD-74 phase 2 rules', () => {
  it('what is celebrated on a day: birthday, anniversary (1+ full years), both, neither', () => {
    const s = { birthMonth: 3, birthDay: 10, joinedOn: '2026-03-10' };
    expect(occasionsOn(s, '2027-03-10')).toEqual([{ occasion: 'birthday', years: null }, { occasion: 'anniversary', years: 1 }]);
    expect(occasionsOn(s, '2026-03-10')).toEqual([{ occasion: 'birthday', years: null }]); // joined today: not yet a year
    expect(occasionsOn(s, '2027-03-11')).toEqual([]);
    expect(occasionsOn({ birthMonth: null, birthDay: null, joinedOn: null }, '2027-03-10')).toEqual([]);
  });

  it('29 February is greeted on 28 February in a common year, on 29 in a leap year, never on 1 March', () => {
    const s = { birthMonth: 2, birthDay: 29, joinedOn: '2020-02-29' };
    expect(occasionsOn(s, '2027-02-28').map((o) => o.occasion)).toEqual(['birthday', 'anniversary']);
    expect(occasionsOn(s, '2027-03-01')).toEqual([]);
    expect(occasionsOn(s, '2028-02-28')).toEqual([]);
    expect(occasionsOn(s, '2028-02-29').map((o) => o.occasion)).toEqual(['birthday', 'anniversary']);
  });

  it('local parts follow the zone (a day and an hour), including across midnight', () => {
    const at = new Date('2027-03-10T22:30:00Z');
    expect(localParts(at, 'Africa/Cairo')).toEqual({ day: '2027-03-11', hour: 0 });
    expect(localParts(at, 'America/New_York')).toEqual({ day: '2027-03-10', hour: 17 });
  });

  it('the duration follows the number in Arabic and English; one year is the owner text', () => {
    expect([1, 2, 3, 10, 11].map((n) => durationText(n, 'ar'))).toEqual(['سنة كاملة', 'سنتان كاملتان', '3 سنوات كاملة', '10 سنوات كاملة', '11 سنة كاملة']);
    expect([1, 2].map((n) => durationText(n, 'en'))).toEqual(['a full year', '2 full years']);
  });

  it('a template: both fields, known placeholders only, never the wrong spelling, Arabic never in Latin letters', () => {
    const ok = { title: '{sender}', body: 'سنة {name}' };
    expect(parseTemplateText('occasion_birthday', 'ar', ok)).toEqual(ok);
    for (const body of [
      { title: '', body: 'x' },
      { title: '{sender}', body: 'x {years}' }, // years belongs to the anniversary only
      { title: '{sender}', body: `مع ${WRONG_ACADEMY_SPELLING}` },
      { title: '{sender}', body: 'مع Jawwid' },
      { title: '{sender}', body: 'x'.repeat(401) },
      { title: '{sender}', body: 'x { y' },
    ]) {
      expect(() => parseTemplateText('occasion_birthday', 'ar', body)).toThrow(CommError);
    }
    expect(parseTemplateText('occasion_anniversary', 'en', { title: '{sender}', body: '{duration} with Jawwid, {name}' }).body).toContain('Jawwid');
  });

  it('the academy name is exactly "جَوِّد" in the sender names and the seeded texts, never "جويد"', () => {
    expect(SENDER_NAMES.academy.ar).toBe('جَوِّد');
    expect(SENDER_NAMES.management.ar).toBe('إدارة جَوِّد');
    const sql = readFileSync(join(__dirname, '../../../../../supabase/migrations/20261215110000_chat_occasion_greetings.sql'), 'utf8');
    expect(sql.includes('جَوِّد')).toBe(true);
    // The migration's own self-check names the wrong spelling (to refuse it); every other line must not.
    expect(sql.split('\n').filter((l) => !l.includes(' like ')).join('\n')).not.toContain(WRONG_ACADEMY_SPELLING);
  });
});
