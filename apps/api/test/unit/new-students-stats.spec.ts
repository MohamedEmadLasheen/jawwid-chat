import {
  addMonths,
  countIn,
  dayCount,
  familiesIn,
  isDay,
  monthRange,
  monthlySeries,
  previousRange,
  unknownCounts,
  type JoinRow,
} from '../../src/new-students/new-students-stats';

let n = 0;
const row = (over: Partial<JoinRow>): JoinRow => ({
  learnerId: `l${++n}`,
  name: `Student ${n}`,
  familyId: 'f1',
  familyName: 'Family',
  supervisorId: 's1',
  supervisorName: 'Sara',
  joinedOn: '2026-12-10',
  source: 'first_payment',
  ...over,
});
const unknown = (over: Partial<JoinRow> = {}) => row({ joinedOn: null, source: 'unknown', ...over });

describe('new-student statistics', () => {
  it('counts a family once, in the month its first student joined; a later sibling is a student, not a family', () => {
    const rows = [
      row({ familyId: 'a', joinedOn: '2026-11-20' }),
      row({ familyId: 'a', joinedOn: '2026-12-05' }), // sibling added in December
      row({ familyId: 'b', joinedOn: '2026-12-07' }),
      row({ familyId: 'b', joinedOn: '2026-12-07' }),
    ];
    const dec = { from: '2026-12-01', to: '2026-12-31' };
    expect(countIn(rows, dec)).toEqual({ families: 1, students: 3 });
    expect(countIn(rows, { from: '2026-11-01', to: '2026-11-30' })).toEqual({ families: 1, students: 1 });
  });

  it('never counts a student with no reliable join day, in any month; they are reported apart', () => {
    const rows = [row({ familyId: 'a' }), unknown({ familyId: 'old' }), unknown({ familyId: 'old' }), unknown({ familyId: 'a' })];
    expect(countIn(rows, { from: '2000-01-01', to: '2100-01-01' })).toEqual({ families: 1, students: 1 });
    // Family "a" has a known student, so only the family "old" is wholly unknown; three students have no day.
    expect(unknownCounts(rows)).toEqual({ families: 1, students: 3 });
  });

  it('includes both end days of the range', () => {
    const rows = [row({ joinedOn: '2026-12-01' }), row({ familyId: 'x', joinedOn: '2026-12-31' }), row({ familyId: 'y', joinedOn: '2027-01-01' })];
    expect(countIn(rows, { from: '2026-12-01', to: '2026-12-31' })).toEqual({ families: 2, students: 2 });
  });

  it('the previous period has the same length and ends the day before', () => {
    expect(previousRange({ from: '2026-12-01', to: '2026-12-31' })).toEqual({ from: '2026-10-31', to: '2026-11-30' });
    expect(previousRange({ from: '2026-12-10', to: '2026-12-10' })).toEqual({ from: '2026-12-09', to: '2026-12-09' });
    expect(dayCount({ from: '2026-12-01', to: '2026-12-31' })).toBe(31);
  });

  it('builds every month between two months, including empty ones, and across a year end', () => {
    const rows = [row({ familyId: 'a', joinedOn: '2026-11-30' }), row({ familyId: 'b', joinedOn: '2027-01-02' })];
    expect(monthlySeries(rows, '2026-11', '2027-01')).toEqual([
      { month: '2026-11', families: 1, students: 1 },
      { month: '2026-12', families: 0, students: 0 },
      { month: '2027-01', families: 1, students: 1 },
    ]);
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });

  it('lists the families of a range with the students who joined in it, newest first', () => {
    const rows = [
      row({ familyId: 'a', familyName: 'Old family', joinedOn: '2026-10-01', learnerId: 'a1' }),
      row({ familyId: 'a', familyName: 'Old family', joinedOn: '2026-12-02', learnerId: 'a2' }),
      row({ familyId: 'b', familyName: 'New family', joinedOn: '2026-12-09', learnerId: 'b1' }),
    ];
    const list = familiesIn(rows, { from: '2026-12-01', to: '2026-12-31' });
    expect(list.map((f) => f.familyId)).toEqual(['b', 'a']);
    expect(list[1]!.students.map((s) => s.learnerId)).toEqual(['a2']);
    expect(list[1]!.joinedOn).toBe('2026-10-01');
  });

  it('accepts only real calendar days', () => {
    expect(isDay('2026-12-29')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('29-12-2026')).toBe(false);
    expect(isDay(undefined)).toBe(false);
  });
});
