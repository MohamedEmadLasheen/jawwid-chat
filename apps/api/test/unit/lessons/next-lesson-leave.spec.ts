/** "Next lesson" skips a teacher's leave days. */
import { dayInZone, firstOutsideLeave } from '../../../src/lessons/stats.service';

const lesson = (iso: string, teacherId = 't1') => ({ teacherId, startsAt: new Date(iso) });

describe('next lesson and leave days', () => {
  it('takes the soonest lesson when nobody is on leave', () => {
    const a = lesson('2026-12-21T10:00:00Z');
    expect(firstOutsideLeave([a, lesson('2026-12-22T10:00:00Z')], new Set())).toBe(a);
  });

  it('skips a lesson on a leave day and shows the next one', () => {
    const a = lesson('2026-12-21T10:00:00Z');
    const b = lesson('2026-12-22T10:00:00Z');
    expect(firstOutsideLeave([a, b], new Set([`t1|${a.startsAt.toISOString()}`]))).toBe(b);
  });

  it('skips several in a row; null when every upcoming lesson is on leave', () => {
    const a = lesson('2026-12-21T10:00:00Z');
    const b = lesson('2026-12-22T10:00:00Z');
    const all = new Set([a, b].map((l) => `t1|${l.startsAt.toISOString()}`));
    expect(firstOutsideLeave([a, b], all)).toBeNull();
  });

  it("another teacher's leave does not hide this teacher's lesson", () => {
    const a = lesson('2026-12-21T10:00:00Z', 't1');
    expect(firstOutsideLeave([a], new Set([`t2|${a.startsAt.toISOString()}`]))).toBe(a);
  });

  it('the day is the teacher\'s wall-clock day, not UTC', () => {
    expect(dayInZone(new Date('2026-12-21T22:30:00Z'), 'Africa/Cairo')).toBe('2026-12-22');
    expect(dayInZone(new Date('2026-12-21T22:30:00Z'), 'UTC')).toBe('2026-12-21');
  });
});
