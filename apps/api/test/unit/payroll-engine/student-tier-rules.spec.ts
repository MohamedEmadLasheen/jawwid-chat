import {
  DEFAULT_TIER_SETTINGS, canEditTiers, canSetArabMark, countStudents, isTierStudent, parseTierSettingsPatch, scopeAccepts, tierRateFor, tierSettingsFromConfig,
  tiersApplyTo, type StudentDays,
} from '../../../src/payroll-engine/student-tier-rules';
import { DEFAULT_RATES, buildSlip, type PaidLesson, type SlipInput } from '../../../src/payroll-engine/payroll-rules';

const S = DEFAULT_TIER_SETTINGS;

describe('PD-93 tier price by number of students', () => {
  it.each([[0, 8000], [1, 8000], [25, 8000], [26, 9000], [35, 9000], [36, 10000], [80, 10000]])('%i students = %i piastres an hour', (n, rate) => {
    expect(tierRateFor(n, S)).toBe(rate);
  });
  it('the tiers pay from January 2027 only', () => {
    expect(tiersApplyTo('2026-12-01', S)).toBe(false);
    expect(tiersApplyTo('2027-01-01', S)).toBe(true);
    expect(tiersApplyTo('2027-02-01', S)).toBe(true);
  });
  it('a malformed stored value falls back to the defaults, whole', () => {
    expect(tierSettingsFromConfig({ min_days: 0, tiers: [] })).toEqual(S);
    expect(tierSettingsFromConfig(null)).toEqual(S);
    expect(tierSettingsFromConfig({ min_days: 10, start_month: '2027-01-01', tiers: [{ from: 0, rate_minor: 7000 }] })).toMatchObject({ minDays: 10, tiers: [{ from: 0, rateMinor: 7000 }] });
  });
  it('the settings patch validates: the first tier starts at 0, limits increase, prices are positive whole numbers, 15 days stays 1..31', () => {
    expect(parseTierSettingsPatch({ minDays: 20 }, S).minDays).toBe(20);
    expect(parseTierSettingsPatch({ tiers: [{ from: 0, rateMinor: 7000 }, { from: 30, rateMinor: 9500 }] }, S).tiers).toHaveLength(2);
    expect(() => parseTierSettingsPatch({ minDays: 0 }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ minDays: 32 }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ minDays: 1.5 }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ tiers: [{ from: 5, rateMinor: 7000 }] }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ tiers: [{ from: 0, rateMinor: 7000 }, { from: 0, rateMinor: 8000 }] }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ tiers: [{ from: 0, rateMinor: 0 }] }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ tiers: [{ from: 0, rateMinor: 70.5 }] }, S)).toThrow();
    expect(() => parseTierSettingsPatch({ tiers: 'x' }, S)).toThrow();
  });
  it('the first month of the tiers is not editable by a patch', () => {
    expect(parseTierSettingsPatch({ startMonth: '2026-01-01' }, S).startMonth).toBe('2027-01-01');
  });
});

describe('PD-93 who counts', () => {
  const st = (id: string, days: number, over: Partial<StudentDays> = {}): StudentDays => ({ learnerId: id, name: id, days, isArab: true, category: 'quran', ...over });
  const count = (rows: StudentDays[], adj: Parameters<typeof countStudents>[2] = [], scope: Parameters<typeof countStudents>[0] = 'arab') => countStudents(scope, rows, adj, 15);

  it('14 days does not count, 15 days does', () => {
    expect(count([st('a', 14)]).count).toBe(0);
    expect(count([st('a', 15)]).count).toBe(1);
    expect(count([st('a', 14)]).notCounted[0]).toMatchObject({ why: 'few_days', days: 14 });
  });
  it('the 15-day number is the setting', () => {
    expect(countStudents('arab', [st('a', 10)], [], 10).count).toBe(1);
    expect(countStudents('arab', [st('a', 19)], [], 20).count).toBe(0);
  });
  it('Quran and Arabic foundation count; other Arabic, other and no course do not', () => {
    const rows = [st('q', 20), st('f', 20, { category: 'arabic_foundation' }), st('o', 20, { category: 'arabic_other' }), st('x', 20, { category: 'other' }), st('n', 20, { category: null })];
    const r = count(rows);
    expect(r.counted.map((c) => c.learnerId)).toEqual(['f', 'q']);
    expect(r.notCounted.map((c) => c.why)).toEqual(['other_course', 'other_course', 'other_course']);
  });
  it('scope arab: every eligible student counts, marked or not', () => {
    expect(count([st('a', 20, { isArab: null }), st('b', 20, { isArab: false })], [], 'arab').count).toBe(2);
  });
  it('scope both: only a student marked Arab counts; unmarked and not-Arab stay out', () => {
    const r = count([st('a', 20, { isArab: true }), st('b', 20, { isArab: null }), st('c', 20, { isArab: false })], [], 'both');
    expect(r.counted.map((c) => c.learnerId)).toEqual(['a']);
    expect(r.notCounted).toEqual([expect.objectContaining({ learnerId: 'b', why: 'not_marked' }), expect.objectContaining({ learnerId: 'c', why: 'not_arab' })]);
  });
  it('scope non-Arabs or not set: nobody counts', () => {
    expect(count([st('a', 20)], [], 'non_arab').count).toBe(0);
    expect(count([st('a', 20)], [], null).count).toBe(0);
  });
  it('a student appearing twice for one teacher counts once (the larger days)', () => {
    const r = count([st('a', 10), st('a', 20)]);
    expect(r.count).toBe(1);
    expect(r.counted[0]!.days).toBe(20);
  });
  it('a manager adds one student (even one with few days or none) and removes one, with the reason', () => {
    const r = count([st('a', 20), st('b', 3), st('c', 0, { isArab: null, category: null })], [{ learnerId: 'a', action: 'remove', reason: 'left' }, { learnerId: 'b', action: 'add', reason: 'taught all month' }, { learnerId: 'c', action: 'add', reason: 'new' }]);
    expect(r.counted.map((c) => [c.learnerId, c.added, c.reason])).toEqual([['b', true, 'taught all month'], ['c', true, 'new']]);
    expect(r.notCounted).toEqual([expect.objectContaining({ learnerId: 'a', why: 'removed', reason: 'left' })]);
  });
  it('25 students = 80 an hour; the 26th makes it 90; 35 = 90; 36 = 100', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => st(`s${String(i).padStart(3, '0')}`, 20));
    expect(tierRateFor(count(rows(25)).count, S)).toBe(8000);
    expect(tierRateFor(count(rows(26)).count, S)).toBe(9000);
    expect(tierRateFor(count(rows(35)).count, S)).toBe(9000);
    expect(tierRateFor(count(rows(36)).count, S)).toBe(10000);
  });
  it('isTierStudent: the lesson is tier hours only for a Quran / foundation course and an accepted student', () => {
    expect(isTierStudent('arab', null, 'quran')).toBe(true);
    expect(isTierStudent('arab', false, 'arabic_foundation')).toBe(true);
    expect(isTierStudent('arab', true, 'arabic_other')).toBe(false);
    expect(isTierStudent('arab', true, null)).toBe(false);
    expect(isTierStudent('both', null, 'quran')).toBe(false);
    expect(isTierStudent('both', true, 'quran')).toBe(true);
    expect(isTierStudent('non_arab', true, 'quran')).toBe(false);
    expect(isTierStudent(null, true, 'quran')).toBe(false);
    expect(scopeAccepts('both', false)).toBe(false);
  });
});

describe('PD-93 the slip', () => {
  const egp = { slipPerUsd: 50, egpPerUsd: 50 };
  const lesson = (minutes: number, over: Partial<PaidLesson> = {}): PaidLesson => ({ minutes, nameRequested: false, trial: false, ...over });
  const slip = (over: Partial<SlipInput> = {}) => buildSlip({
    month: '2027-01', currency: 'EGP', timeKind: null, base: { type: 'hourly', hourlyMinor: 12000 }, lessons: [], lessonsWithoutReport: 0,
    kpiHit: false, rates: DEFAULT_RATES, conversion: egp, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, ...over,
  });
  const line = (s: ReturnType<typeof slip>, k: string) => s.lines.find((l) => l.key === k);

  it('tier hours at the tier price, other hours at the teacher\'s own rate (mixed subjects)', () => {
    const s = slip({ tier: { rateMinor: 9000, students: 28 }, lessons: [lesson(120, { tier: true }), lesson(60, { tier: false })] });
    expect(line(s, 'tier_hours')).toMatchObject({ amountMinor: 18000, detail: { hourlyMinor: 9000, minutes: 120, students: 28 } });
    expect(line(s, 'hours')).toMatchObject({ amountMinor: 12000, detail: { hourlyMinor: 12000, minutes: 60, lessons: 1 } });
    expect(s.netMinor).toBe(30000);
  });
  it('only tier lessons: no own-rate line at all', () => {
    const s = slip({ tier: { rateMinor: 8000, students: 3 }, lessons: [lesson(60, { tier: true })] });
    expect(s.lines.map((l) => l.key)).toEqual(['tier_hours']);
    expect(s.netMinor).toBe(8000);
  });
  it('a tier rate lower than the teacher\'s own rate pays the tier rate (it replaces, not tops up)', () => {
    expect(slip({ tier: { rateMinor: 8000, students: 3 }, lessons: [lesson(60, { tier: true })] }).netMinor).toBeLessThan(slip({ lessons: [lesson(60)] }).netMinor);
  });
  it('no tier given: the slip is exactly the old one', () => {
    const s = slip({ lessons: [lesson(60, { tier: true })] });
    expect(s.lines.map((l) => l.key)).toEqual(['hours']);
    expect(s.netMinor).toBe(12000);
  });
  it('+10 KPI is added on top of the tier rate, on its own line', () => {
    const s = slip({ kpiHit: true, tier: { rateMinor: 9000, students: 30 }, lessons: [lesson(60, { tier: true })] });
    expect(line(s, 'tier_hours')!.amountMinor).toBe(9000);
    expect(line(s, 'kpi')).toMatchObject({ amountMinor: 1000 });
    expect(s.netMinor).toBe(10000);
  });
  it('+10 never stacks: a name-requested lesson gets the name-request +10 and no KPI +10', () => {
    const s = slip({ kpiHit: true, tier: { rateMinor: 9000, students: 30 }, lessons: [lesson(60, { tier: true, nameRequested: true })] });
    expect(line(s, 'name_request')).toMatchObject({ amountMinor: 1000 });
    expect(line(s, 'kpi')).toBeUndefined();
    expect(s.netMinor).toBe(10000);
  });
  it('a trial lesson is never a tier lesson', () => {
    const s = slip({ tier: { rateMinor: 9000, students: 30 }, lessons: [lesson(30, { trial: true, tier: false })] });
    expect(line(s, 'tier_hours')).toBeUndefined();
  });
  it('a USD teacher: the EGP tier price is converted once', () => {
    const s = slip({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: 50 }, base: { type: 'hourly', hourlyMinor: 300 }, tier: { rateMinor: 10000, students: 40 }, lessons: [lesson(60, { tier: true })] });
    expect(line(s, 'tier_hours')!.amountMinor).toBe(200); // 100 EGP / 50 = 2 USD
  });
  it('no rate known for a non-EGP slip: blocked', () => {
    const s = slip({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: null }, tier: { rateMinor: 10000, students: 40 }, lessons: [lesson(60, { tier: true })] });
    expect(s.blockers).toContain('no_rate');
  });
  it('a fixed-salary slip ignores the tier', () => {
    const s = slip({ base: { type: 'fixed', monthlyMinor: 500000 }, tier: { rateMinor: 8000, students: 1 }, lessons: [lesson(60, { tier: true })] });
    expect(s.lines.map((l) => l.key)).toEqual(['base']);
  });
});

describe('PD-93 who may do what', () => {
  const v = (role: string, managed: string[] = [], member: string[] = []) => ({ staffId: 'x', role, managedKinds: new Set(managed), memberKinds: new Set(member) });
  it('the tier settings and the count: the super admin and the Teachers manager only', () => {
    expect(canEditTiers(v('super_admin'))).toBe(true);
    expect(canEditTiers(v('manager', ['teachers']))).toBe(true);
    expect(canEditTiers(v('manager', ['operations']))).toBe(false);
    expect(canEditTiers(v('admin', [], ['teachers']))).toBe(false);
    expect(canEditTiers(v('manager', ['sales']))).toBe(false);
  });
  it('the Arab mark: super admin, Operations and Teachers managers, members of both departments; nobody else', () => {
    expect(canSetArabMark(v('super_admin'))).toBe(true);
    expect(canSetArabMark(v('manager', ['operations']))).toBe(true);
    expect(canSetArabMark(v('manager', ['teachers']))).toBe(true);
    expect(canSetArabMark(v('admin', [], ['operations']))).toBe(true);
    expect(canSetArabMark(v('admin', [], ['teachers']))).toBe(true);
    expect(canSetArabMark(v('manager', ['sales']))).toBe(false);
    expect(canSetArabMark(v('admin', [], ['sales']))).toBe(false);
    expect(canSetArabMark(v('admin'))).toBe(false);
  });
});
