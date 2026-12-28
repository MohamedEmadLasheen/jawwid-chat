import { DEFAULT_RATES, buildSlip, type GroupPaidLesson, type PaidLesson, type SlipInput } from '../../../src/payroll-engine/payroll-rules';

// PD-93: group lessons are paid on their own line, once per lesson, at the group's rate, with no +10 EGP of any kind.
const egp = { slipPerUsd: 50, egpPerUsd: 50 };
const hourly = { type: 'hourly', hourlyMinor: 10000 } as const; // 100.00 per hour (private)
const priv = (minutes: number, over: Partial<PaidLesson> = {}): PaidLesson => ({ minutes, nameRequested: false, trial: false, ...over });
const grp = (minutes: number, rateMinor: number | null = 6000, over: Partial<GroupPaidLesson> = {}): GroupPaidLesson => ({ minutes, rateMinor, trial: false, groupId: 'g1', ...over });
const slip = (over: Partial<SlipInput> = {}) => buildSlip({
  month: '2027-01', currency: 'EGP', timeKind: null, base: hourly, lessons: [], lessonsWithoutReport: 0, kpiHit: false,
  rates: DEFAULT_RATES, conversion: egp, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, ...over,
});
const key = (s: ReturnType<typeof buildSlip>, k: string) => s.lines.filter((l) => l.key === k);

describe('group hours (PD-93)', () => {
  it('one lesson is one payment at the group rate, whatever the number of students (6 students = the same as 2)', () => {
    // The caller passes ONE GroupPaidLesson per lesson row: the student count never reaches the rules.
    const s = slip({ groupLessons: [grp(60)] });
    expect(key(s, 'group_hours')[0]).toMatchObject({ sign: 1, amountMinor: 6000 });
    expect(key(s, 'group_hours')[0].detail).toMatchObject({ hourlyMinor: 6000, minutes: 60, lessons: 1 });
  });
  it('is its own line and never inside the ordinary hours line', () => {
    const s = slip({ lessons: [priv(60)], groupLessons: [grp(90)] });
    expect(key(s, 'hours')[0]).toMatchObject({ amountMinor: 10000 });
    expect(key(s, 'hours')[0].detail).toMatchObject({ minutes: 60, lessons: 1 });
    expect(key(s, 'group_hours')[0]).toMatchObject({ amountMinor: 9000 });
    expect(s.netMinor).toBe(19000);
  });
  it('gets no name-request bonus and no hourly KPI +10 on group minutes', () => {
    const s = slip({ kpiHit: true, lessons: [priv(60)], groupLessons: [grp(60), grp(60)] });
    expect(key(s, 'name_request')).toHaveLength(0);
    // KPI is +10 EGP per paid PRIVATE hour only: 1000 minor for the one private hour.
    expect(key(s, 'kpi')[0]).toMatchObject({ amountMinor: 1000 });
    expect(key(s, 'kpi')[0].detail).toMatchObject({ minutes: 60 });
  });
  it('a teacher with group lessons only and a KPI tick gets no KPI line', () => {
    const s = slip({ kpiHit: true, groupLessons: [grp(60)] });
    expect(key(s, 'kpi')).toHaveLength(0);
    expect(key(s, 'group_hours')[0].amountMinor).toBe(6000);
  });
  it('is not a tier lesson: the line carries no tier and the hours line is unchanged by group lessons', () => {
    const without = slip({ lessons: [priv(60)] });
    const withGroup = slip({ lessons: [priv(60)], groupLessons: [grp(60), grp(60), grp(60)] });
    expect(key(withGroup, 'hours')).toEqual(key(without, 'hours'));
    expect(Object.keys(key(withGroup, 'group_hours')[0].detail)).not.toContain('tier');
  });
  it('a group trial is paid at the group rate and counted as a trial in the detail', () => {
    const s = slip({ groupLessons: [grp(30, 6000, { trial: true })] });
    expect(key(s, 'group_hours')[0]).toMatchObject({ amountMinor: 3000 });
    expect(key(s, 'group_hours')[0].detail).toMatchObject({ trialLessons: 1 });
  });
  it('rounds once per rate and shows hourlyMinor null when the groups pay differently', () => {
    const s = slip({ groupLessons: [grp(25, 10001), grp(25, 10001), grp(60, 6000, { groupId: 'g2' })] });
    expect(key(s, 'group_hours')[0].amountMinor).toBe(Math.floor((2 * 10001 * 50 + 60) / 120) + 6000); // 50 min x 100.01
    expect(key(s, 'group_hours')[0].detail).toMatchObject({ hourlyMinor: null, rates: 2, groups: 2 });
  });
  it('a group with no rate yet is not paid: warned, no line', () => {
    const s = slip({ groupLessons: [grp(60, null)] });
    expect(key(s, 'group_hours')).toHaveLength(0);
    expect(s.warnings).toContainEqual({ code: 'rate_not_set', count: 1 });
  });
  it('no group lessons: no group line and the slip is what it was', () => {
    expect(slip({ lessons: [priv(60)] }).lines.map((l) => l.key)).toEqual(['hours']);
    expect(slip({ lessons: [priv(60)], groupLessons: [] }).lines.map((l) => l.key)).toEqual(['hours']);
  });
  it('full-time / part-time (fixed) salaries add nothing for group lessons', () => {
    const s = slip({ base: { type: 'fixed', monthlyMinor: 500000 }, groupLessons: [grp(60)] });
    expect(s.lines.map((l) => l.key)).toEqual(['base']);
    expect(s.netMinor).toBe(500000);
  });
});

import { groupRateInSlip } from '../../../src/payroll-engine/payroll-rules';
describe('groupRateInSlip', () => {
  const egpC = { slipPerUsd: 50, egpPerUsd: 50 };
  const usdC = { slipPerUsd: 1, egpPerUsd: 50 };
  it('same currency: the rate in minor units', () => expect(groupRateInSlip('60.00', 'EGP', 'EGP', egpC, egpC)).toBe(6000));
  it('another currency: converted through USD, rounded once', () => expect(groupRateInSlip('2.00', 'USD', 'EGP', egpC, usdC)).toBe(10000));
  it('no rate row: null; no exchange rate: undefined', () => {
    expect(groupRateInSlip(null, null, 'EGP', egpC, undefined)).toBeNull();
    expect(groupRateInSlip('2.00', 'USD', 'EGP', egpC, { slipPerUsd: null, egpPerUsd: null })).toBeUndefined();
  });
});
