/**
 * New-student statistics: which day a student counts on, families counted once,
 * the supervisor filter, the previous-period comparison, the month table, and
 * the students with no join date. Fixed dates only (never "today + N").
 */
import { academyDay, addDays, addMonths, computeStats, isDay, type Source, type StatLearner } from '../../../src/new-students/new-student-stats';

const sup = (id: string) => ({ id, name: `Supervisor ${id}` });
const L = (learnerId: string, familyId: string, joinedAt: string | null, supervisor = sup('s1'), source: Source | null = joinedAt === null ? null : 'transferred'): StatLearner => ({
  learnerId,
  name: `child ${learnerId}`,
  familyId,
  familyName: `family ${familyId}`,
  joinedAt: joinedAt === null ? null : new Date(joinedAt),
  supervisor,
  source,
});
const base = { today: '2026-12-29', from: '2026-12-01', to: '2026-12-29' };

describe('days and months', () => {
  it('reads the academy day, not the UTC day', () => {
    // 22:30 UTC on 31 Dec is already 1 Jan in Cairo (UTC+2).
    expect(academyDay(new Date('2026-12-31T22:30:00Z'))).toBe('2027-01-01');
    expect(academyDay(new Date('2026-12-31T21:30:00Z'))).toBe('2026-12-31');
  });
  it('adds days and months across year ends and validates days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(isDay('2026-02-29')).toBe(false);
    expect(isDay('2026-12-29')).toBe(true);
  });
});

describe('computeStats', () => {
  it('counts a student once, in the month of the first enrolment; a family once', () => {
    const r = computeStats(
      [L('a', 'F1', '2026-12-03T10:00:00Z'), L('b', 'F1', '2026-12-03T10:00:00Z'), L('c', 'F2', '2026-11-20T10:00:00Z')],
      base,
    );
    expect(r.thisMonth).toMatchObject({ month: '2026-12', families: 1, students: 2 });
    expect(r.months.at(-2)).toMatchObject({ month: '2026-11', families: 1, students: 1 });
  });

  it('a child added later is a new student in an old family (the family is not new again)', () => {
    const r = computeStats([L('a', 'F1', '2026-10-05T10:00:00Z'), L('b', 'F1', '2026-12-10T10:00:00Z')], base);
    expect(r.thisMonth).toMatchObject({ families: 0, students: 1 });
    expect(r.months.find((m) => m.month === '2026-10')).toMatchObject({ families: 1, students: 1 });
  });

  it('students with no enrolment (loaded before the flow) are never new; they are reported apart', () => {
    const r = computeStats(
      [L('a', 'F1', null), L('b', 'F1', '2026-12-10T10:00:00Z'), L('c', 'F2', null), L('d', 'F3', '2026-12-11T10:00:00Z')],
      base,
    );
    // F1 has a loaded-before child: an old family. Only F3 is a new family.
    expect(r.thisMonth).toMatchObject({ families: 1, students: 2 });
    expect(r.noJoinDate).toEqual({ students: 2, families: 2 });
  });

  it('the 48 families entered by hand in December count in December', () => {
    const entered = Array.from({ length: 48 }, (_, i) => L(`k${i}`, `H${i}`, `2026-12-${String(15 + (i % 10)).padStart(2, '0')}T09:00:00Z`));
    const r = computeStats(entered, base);
    expect(r.thisMonth).toMatchObject({ month: '2026-12', families: 48, students: 48 });
    expect(r.months.at(-2)).toMatchObject({ families: 0, students: 0 });
  });

  it('compares with the same number of days before, or with the period asked for', () => {
    const data = [L('a', 'F1', '2026-12-05T10:00:00Z'), L('b', 'F2', '2026-11-25T10:00:00Z'), L('c', 'F3', '2026-11-26T10:00:00Z')];
    const same = computeStats(data, { ...base, from: '2026-12-01', to: '2026-12-10' });
    expect(same.period.previous).toMatchObject({ from: '2026-11-21', to: '2026-11-30', families: 2, students: 2 });
    expect(same.period.diff).toEqual({ families: -1, students: -1 });
    const asked = computeStats(data, { ...base, compareFrom: '2026-11-01', compareTo: '2026-11-30' });
    expect(asked.period.previous).toMatchObject({ from: '2026-11-01', to: '2026-11-30', students: 2 });
  });

  it('month table: 12 months ending this month, each with its difference from the month before', () => {
    const r = computeStats([L('a', 'F1', '2026-10-05T10:00:00Z'), L('b', 'F2', '2026-11-05T10:00:00Z'), L('c', 'F3', '2026-11-06T10:00:00Z')], base);
    expect(r.months).toHaveLength(12);
    expect(r.months[0]!.month).toBe('2026-01');
    expect(r.months.at(-1)!.month).toBe('2026-12');
    expect(r.months.at(-2)).toMatchObject({ month: '2026-11', students: 2, diff: { students: 1, families: 1 } });
    expect(r.months.at(-1)).toMatchObject({ month: '2026-12', students: 0, diff: { students: -2, families: -2 } });
  });

  it('month boundaries are academy days: 31 Dec 23:30 Cairo belongs to December', () => {
    const r = computeStats([L('a', 'F1', '2026-12-31T21:30:00Z'), L('b', 'F2', '2026-12-31T22:30:00Z')], { ...base, today: '2027-01-15', from: '2027-01-01', to: '2027-01-15' });
    expect(r.months.at(-2)).toMatchObject({ month: '2026-12', students: 1 });
    expect(r.thisMonth).toMatchObject({ month: '2027-01', students: 1 });
  });

  it('the supervisor filter narrows every number, lists her students, and keeps the family date global', () => {
    const data = [
      L('a', 'F1', '2026-12-03T10:00:00Z', sup('s1')),
      L('b', 'F2', '2026-12-04T10:00:00Z', sup('s2')),
      L('c', 'F3', '2026-11-04T10:00:00Z', sup('s1')),
      L('d', 'F3', '2026-12-06T10:00:00Z', sup('s1')),
    ];
    const all = computeStats(data, base);
    expect(all.people).toEqual([]); // the list is for a chosen supervisor
    expect(all.supervisors.map((s) => [s.id, s.students])).toEqual([['s1', 3], ['s2', 1]]);
    const mine = computeStats(data, { ...base, supervisorId: 's1' });
    expect(mine.thisMonth).toMatchObject({ families: 1, students: 2 });
    expect(mine.people.map((p) => p.learnerId)).toEqual(['a', 'd']);
    expect(mine.months.at(-2)).toMatchObject({ month: '2026-11', families: 1, students: 1 });
  });

  it('only the students the viewer may see are counted, but a family date still reads all its students', () => {
    const data = [L('a', 'F1', '2026-10-01T10:00:00Z', sup('s2')), L('b', 'F1', '2026-12-05T10:00:00Z', sup('s1')), L('c', 'F2', '2026-12-06T10:00:00Z', sup('s2'))];
    const r = computeStats(data, { ...base, visible: new Set(['b']) });
    // F1 is an October family: its December child is a new student, not a new family. F2 is hidden.
    expect(r.thisMonth).toMatchObject({ families: 0, students: 1 });
    expect(r.supervisors.map((s) => s.id)).toEqual(['s1']);
  });

  it('a student with no supervisor is counted without a filter and by no supervisor', () => {
    const data = [{ ...L('a', 'F1', '2026-12-03T10:00:00Z'), supervisor: null }];
    expect(computeStats(data, base).thisMonth.students).toBe(1);
    expect(computeStats(data, { ...base, supervisorId: 's1' }).thisMonth.students).toBe(0);
  });

  describe('where a student came from', () => {
    const mix = [
      L('t1', 'T1', '2026-12-03T10:00:00Z', sup('s1'), 'trial'),
      L('t2', 'T1', '2026-12-03T10:00:00Z', sup('s1'), 'trial'),
      L('m1', 'M1', '2026-12-04T10:00:00Z', sup('s1'), 'transferred'),
      L('m2', 'M2', '2026-12-05T10:00:00Z', sup('s2'), 'transferred'),
      L('e1', 'E1', '2026-12-06T10:00:00Z', sup('s2'), 'entered'),
      L('u1', 'U1', '2026-12-07T10:00:00Z', sup('s2'), 'trial_unpaid'),
      L('x1', 'X1', null),
    ];
    it('splits the two numbers by source, and the parts add up to the total', () => {
      const r = computeStats(mix, base);
      expect(r.thisMonth).toMatchObject({ families: 5, students: 6 });
      expect(r.thisMonth.by).toEqual({
        trial: { families: 1, students: 2 },
        transferred: { families: 2, students: 2 },
        trial_unpaid: { families: 1, students: 1 },
        entered: { families: 1, students: 1 },
      });
      expect(r.months.at(-1)!.by.transferred).toEqual({ families: 2, students: 2 });
      expect(r.period.current.by.trial.students).toBe(2);
    });
    it('a source filter narrows the totals, the list and the table; the breakdown stays whole', () => {
      const r = computeStats(mix, { ...base, source: 'transferred', supervisorId: 's1' });
      expect(r.scope).toEqual({ supervisorId: 's1', source: 'transferred' });
      expect(r.thisMonth).toMatchObject({ families: 1, students: 1 });
      expect(r.thisMonth.by.trial.students).toBe(2);
      expect(r.people.map((p) => p.learnerId)).toEqual(['m1']);
      expect(r.people[0]!.source).toBe('transferred');
    });
    it('students with no enrolment have no source and are only in the no-join-date count', () => {
      const r = computeStats(mix, base);
      expect(r.noJoinDate).toEqual({ students: 1, families: 1 });
      expect(Object.values(r.thisMonth.by).reduce((n, b) => n + b.students, 0)).toBe(r.thisMonth.students);
    });
    it('a family takes the source of its first student', () => {
      const r = computeStats([L('a', 'F', '2026-11-05T10:00:00Z', sup('s1'), 'transferred'), L('b', 'F', '2026-12-05T10:00:00Z', sup('s1'), 'trial')], base);
      expect(r.thisMonth.by.trial).toEqual({ families: 0, students: 1 });
      expect(r.months.at(-2)!.by.transferred).toEqual({ families: 1, students: 1 });
    });
  });

  it('the headline (trial and paid) is its own number: the others never add into it', () => {
    const data = [
      L('t1', 'T1', '2026-12-03T10:00:00Z', sup('s1'), 'trial'),
      L('u1', 'U1', '2026-12-04T10:00:00Z', sup('s1'), 'trial_unpaid'),
      L('m1', 'M1', '2026-12-05T10:00:00Z', sup('s1'), 'transferred'),
    ];
    const r = computeStats(data, { ...base, source: 'trial', compareFrom: '2026-11-01', compareTo: '2026-11-30' });
    expect(r.thisMonth).toMatchObject({ families: 1, students: 1 });
    expect(r.thisMonth.by.transferred).toEqual({ families: 1, students: 1 });
    expect(r.thisMonth.by.trial_unpaid).toEqual({ families: 1, students: 1 });
    expect(r.months.at(-1)!.diff).toEqual({ families: 1, students: 1 });
  });
});
