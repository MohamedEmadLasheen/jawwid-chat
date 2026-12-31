import {
  DEFAULT_TIER_SETTINGS, canEditTiers, canSetArabMark, canEditCount, countStudents, isTierLesson, parseTierSettingsPatch, scopeAccepts, tierRateFor, tierSettingsFromConfig,
  tiersApplyTo, type SubjectDays,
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
  const days = (n: number, from = 1) => Array.from({ length: n }, (_, i) => from + i);
  const st = (id: string, n: number, over: Partial<SubjectDays> = {}): SubjectDays => ({
    learnerId: id, name: id, isArab: true, subjectId: null, courseId: 'c-quran', courseName: 'Quran', category: 'quran', days: days(n), closedSince: null, pausedSince: null, ...over,
  });
  const count = (rows: SubjectDays[], adj: Parameters<typeof countStudents>[2] = [], scope: Parameters<typeof countStudents>[0] = 'arab', optIns: string[] = []) =>
    countStudents(scope, rows, adj, 15, new Set(optIns));

  it('14 days does not count, 15 days does', () => {
    expect(count([st('a', 14)]).count).toBe(0);
    expect(count([st('a', 15)]).count).toBe(1);
    expect(count([st('a', 14)]).notCounted[0]).toMatchObject({ why: 'few_days', days: 14 });
  });
  it('the 15-day number is the setting', () => {
    expect(countStudents('arab', [st('a', 10)], [], 10).count).toBe(1);
    expect(countStudents('arab', [st('a', 19)], [], 20).count).toBe(0);
  });
  it('Quran and Arabic foundation count by themselves (as before); Arabic, Noorani rule or foundation taken alone (category other) and the rest do not until a person switches them on', () => {
    const rows = [
      st('q', 20), st('f', 20, { category: 'arabic_foundation', courseId: 'c-f', courseName: 'Quran and foundation' }), st('o', 20, { category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic' }),
      st('x', 20, { category: 'other', courseId: 'c-x', courseName: 'Noorani rule' }), st('n', 20, { category: null, courseId: null }),
    ];
    const off = count(rows);
    expect(off.counted.map((c) => c.learnerId)).toEqual(['f', 'q']);
    expect(off.notCounted.map((c) => c.why)).toEqual(['other_course', 'other_course', 'other_course']);
    const on = count(rows, [], 'arab', ['c-o', 'c-x']);
    expect(on.counted.map((c) => c.learnerId)).toEqual(['f', 'o', 'q', 'x']);
  });
  it('each course of the list, by the category staff gave it: Quran, Quran and foundation, Quran and Noorani rule, Quran and Arabic count by themselves only with a Quran/foundation category; Arabic, foundation alone, Noorani rule alone (other) need the button', () => {
    const by = (category: string | null) => count([st('s', 20, { category, courseId: 'c', courseName: 'c' })]).count;
    expect(by('quran')).toBe(1);
    expect(by('arabic_foundation')).toBe(1); // e.g. "Quran and foundation" if staff gave it this category
    expect(by('arabic_other')).toBe(0); // "Arabic", "Quran and Arabic" if so categorised
    expect(by('other')).toBe(0); // "Foundation alone", "Noorani rule alone" today
    expect(by(null)).toBe(0);
  });
  it('a closed package of a family that may pay outside Chat: the days are kept (14 days still count), the notice says to check; the sure close still drops', () => {
    const unsure = count([st('u', 31, { closedUnsureSince: '2027-01-10' })]);
    expect(unsure.count).toBe(1);
    expect(unsure.counted[0]!.notice).toMatchObject({ closedSince: null, closedUnsureSince: '2027-01-10', closedUnsureSubject: 'Quran' });
    expect(count([st('s', 9, { closedSince: '2027-01-10' })]).count).toBe(0);
  });
  it('the breakdown lists each subject with its students, whether it counts and whether it counts by itself', () => {
    const rows = [st('a', 20), st('b', 20), st('c', 20, { category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic' }), st('d', 5, { category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic' })];
    const r = count(rows);
    expect(r.subjects).toEqual([
      expect.objectContaining({ courseName: 'Quran', students: 2, counted: true, byCategory: true }),
      expect.objectContaining({ courseName: 'Arabic', students: 1, active: 2, counted: false, byCategory: false }),
    ]);
    expect(count(rows, [], 'arab', ['c-o']).count).toBe(3);
    expect(count(rows, [], 'arab', ['c-o']).subjects[1]).toMatchObject({ counted: true });
  });
  it('a student with two subjects with the same teacher is ONE; the days of the counted subjects are joined', () => {
    const q = st('a', 8, { subjectId: null });
    const ar = st('a', 8, { subjectId: 's1', category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic', days: days(8, 9) });
    const r = count([q, ar], [], 'arab', ['c-o']);
    expect(r.count).toBe(1);
    expect(r.counted[0]).toMatchObject({ days: 16 });
    expect(count([q, ar]).count).toBe(0);
    expect(count([q, ar]).notCounted[0]).toMatchObject({ why: 'few_days', days: 8 });
  });
  it('one ended subject does not remove a student who still has another counted subject active', () => {
    const quran = st('a', 20);
    const ended = st('a', 3, { subjectId: 's1', category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic', days: [1, 2, 3], closedSince: '2027-01-04' });
    const r = count([quran, ended], [], 'arab', ['c-o']);
    expect(r.count).toBe(1);
    expect(r.counted[0]!.notice.closedSince).toBe('2027-01-04');
    expect(r.counted[0]!.notice.closedSubject).toBe('Arabic');
  });
  it('a student who passed the 15 days and then stopped (pause) stays counted with a notice; before the 15 days he is out', () => {
    const late = count([st('a', 20, { days: days(20), pausedSince: '2027-01-21' })]);
    expect(late.count).toBe(1);
    expect(late.counted[0]!.notice.pausedSince).toBe('2027-01-21');
    const early = count([st('b', 10, { pausedSince: '2027-01-11' })]);
    expect(early.count).toBe(0);
    expect(early.notCounted[0]).toMatchObject({ why: 'few_days', notice: { pausedSince: '2027-01-11' } });
  });
  it('a closed package (ended, not renewed): 15 days before it and still counted, 14 and out; the notice names the day and the subject', () => {
    expect(count([st('a', 15, { closedSince: '2027-01-16' })]).counted[0]!.notice).toMatchObject({ closedSince: '2027-01-16', closedSubject: 'Quran' });
    expect(count([st('b', 14, { closedSince: '2027-01-15' })]).count).toBe(0);
  });
  it('a renewal after a gap: the days before and after the gap are both counted (the gap days are not in the list)', () => {
    expect(count([st('a', 0, { days: [...days(8), ...days(9, 20)] })]).count).toBe(1);
    expect(count([st('b', 0, { days: [...days(8), ...days(6, 20)] })]).count).toBe(0);
  });
  it('the last held lesson is shown beside the student', () => {
    const r = countStudents('arab', [st('a', 20)], [], 15, new Set(), new Map([['a', '2027-01-12']]));
    expect(r.counted[0]!.notice.lastLessonOn).toBe('2027-01-12');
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
  it('a person adds one student (even a Quran one with few days or none) and removes one, with the reason; added students are listed for the hours', () => {
    const r = count([st('a', 20), st('b', 3, { category: 'other', courseId: 'c-x' }), st('c', 0, { isArab: null, category: null, courseId: null, days: [] })], [{ learnerId: 'a', action: 'remove', reason: 'left' }, { learnerId: 'b', action: 'add', reason: 'taught all month' }, { learnerId: 'c', action: 'add', reason: 'new' }]);
    expect(r.counted.map((c) => [c.learnerId, c.added, c.reason])).toEqual([['b', true, 'taught all month'], ['c', true, 'new']]);
    expect(r.notCounted).toEqual([expect.objectContaining({ learnerId: 'a', why: 'removed', reason: 'left' })]);
    expect(r.addedLearners).toEqual(['b', 'c']);
  });
  it('25 students = 80 an hour; the 26th makes it 90; 35 = 90; 36 = 100', () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => st(`s${String(i).padStart(3, '0')}`, 20));
    expect(tierRateFor(count(rows(25)).count, S)).toBe(8000);
    expect(tierRateFor(count(rows(26)).count, S)).toBe(9000);
    expect(tierRateFor(count(rows(35)).count, S)).toBe(9000);
    expect(tierRateFor(count(rows(36)).count, S)).toBe(10000);
  });
  it('switching a subject on moves the total across a tier line (25 -> 26)', () => {
    const quran = Array.from({ length: 25 }, (_, i) => st(`q${i}`, 20));
    const arabic = st('z', 20, { category: 'arabic_other', courseId: 'c-o', courseName: 'Arabic' });
    expect(tierRateFor(count([...quran, arabic]).count, S)).toBe(8000);
    expect(tierRateFor(count([...quran, arabic], [], 'arab', ['c-o']).count, S)).toBe(9000);
  });
  it('isTierLesson: the lesson\'s own subject counts (Quran by itself, another when switched on), or the student was added by hand; the scope still decides', () => {
    const none = new Set<string>();
    expect(isTierLesson('arab', null, 'quran', 'c-quran', none, false)).toBe(true);
    expect(isTierLesson('arab', true, 'arabic_foundation', 'c-f', none, false)).toBe(true); // foundation counts by itself, as before
    expect(isTierLesson('arab', true, 'other', 'c-x', none, false)).toBe(false);
    expect(isTierLesson('arab', true, 'other', 'c-x', new Set(['c-x']), false)).toBe(true);
    expect(isTierLesson('arab', true, 'arabic_other', 'c-o', none, true)).toBe(true);
    expect(isTierLesson('arab', true, null, null, none, false)).toBe(false);
    expect(isTierLesson('both', null, 'quran', 'c-quran', none, false)).toBe(false);
    expect(isTierLesson('both', true, 'quran', 'c-quran', none, false)).toBe(true);
    expect(isTierLesson('non_arab', true, 'quran', 'c-quran', none, true)).toBe(false);
    expect(isTierLesson(null, true, 'quran', 'c-quran', none, false)).toBe(false);
    expect(scopeAccepts('both', false)).toBe(false);
  });
  it('who may change the count: the owner, the Teachers manager and a Teachers department member; nobody else', () => {
    const v = (over: Record<string, unknown>) => ({ staffId: 's', role: 'staff', managedKinds: new Set<string>(), memberKinds: new Set<string>(), ...over }) as Parameters<typeof canEditCount>[0];
    expect(canEditCount(v({ role: 'super_admin' }))).toBe(true);
    expect(canEditCount(v({ role: 'manager', managedKinds: new Set(['teachers']) }))).toBe(true);
    expect(canEditCount(v({ memberKinds: new Set(['teachers']) }))).toBe(true);
    expect(canEditCount(v({ memberKinds: new Set(['operations']) }))).toBe(false);
    expect(canEditCount(v({ role: 'manager', managedKinds: new Set(['operations']) }))).toBe(false);
    expect(canEditCount(v({}))).toBe(false);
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
