/** PD-63 stage 5: the days a package was paused for, and the date arithmetic the panel shows them with. */
import { addDays, pausedDaysOf } from '../../../src/lessons/lesson-panel.service';

describe('addDays', () => {
  it('moves a date across month and year ends', () => {
    expect(addDays('2026-12-25', 10)).toBe('2027-01-04');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addDays('2026-12-10', 0)).toBe('2026-12-10');
  });
});

describe('pausedDaysOf', () => {
  const start = '2026-12-01';
  it('counts a pause from its start to its return date', () => {
    expect(pausedDaysOf([{ startsOn: '2026-12-10', returnOn: '2026-12-20', endedOn: null }], start)).toBe(10);
  });
  it('counts only up to the day it was ended when that came first', () => {
    expect(pausedDaysOf([{ startsOn: '2026-12-10', returnOn: '2026-12-20', endedOn: '2026-12-13' }], start)).toBe(3);
  });
  it('a pause ended on the day it began, or ended after its return date, counts what it planned or nothing', () => {
    expect(pausedDaysOf([{ startsOn: '2026-12-10', returnOn: '2026-12-20', endedOn: '2026-12-10' }], start)).toBe(0);
    expect(pausedDaysOf([{ startsOn: '2026-12-10', returnOn: '2026-12-20', endedOn: '2026-12-25' }], start)).toBe(10);
  });
  it('adds several pauses, ignores one before the package began, and a stop (no return date)', () => {
    expect(pausedDaysOf([
      { startsOn: '2026-12-10', returnOn: '2026-12-12', endedOn: '2026-12-12' },
      { startsOn: '2026-12-20', returnOn: '2026-12-25', endedOn: null },
      { startsOn: '2026-11-01', returnOn: '2026-11-20', endedOn: '2026-11-20' },
      { startsOn: '2026-12-28', returnOn: null, endedOn: null },
    ], start)).toBe(7);
    expect(pausedDaysOf([], start)).toBe(0);
  });
});
