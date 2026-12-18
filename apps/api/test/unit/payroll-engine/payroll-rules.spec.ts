import {
  DEFAULT_RATES, buildSlip, canApprove, canInputFor, deptsFor, egpToSlip, parseRatesPatch, ratesFromConfig, roundDiv, usdToSlip,
  type EngineViewer, type SlipInput, type PaidLesson,
} from '../../../src/payroll-engine/payroll-rules';

const egp = { slipPerUsd: 50, egpPerUsd: 50 };
const lesson = (minutes: number, over: Partial<PaidLesson> = {}): PaidLesson => ({ minutes, nameRequested: false, trial: false, ...over });
const base = (over: Partial<SlipInput> = {}): SlipInput => ({
  month: '2027-01', currency: 'EGP', timeKind: null, base: { type: 'fixed', monthlyMinor: 500000 }, lessons: [], lessonsWithoutReport: 0,
  kpiHit: false, rates: DEFAULT_RATES, conversion: egp, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, ...over,
});
const key = (s: ReturnType<typeof buildSlip>, k: string) => s.lines.filter((l) => l.key === k);

describe('fixed salary (full-time and part-time)', () => {
  it('pays the monthly salary whatever the lessons', () => {
    const s = buildSlip(base({ lessons: [lesson(60), lesson(60)] }));
    expect(s.netMinor).toBe(500000);
    expect(s.lines.map((l) => l.key)).toEqual(['base']);
  });
  it('KPI hit: USD 20 for full-time, USD 10 for part-time, in the slip currency', () => {
    expect(key(buildSlip(base({ kpiHit: true, timeKind: 'full' })), 'kpi')[0].amountMinor).toBe(100000); // 20.00 USD x 50
    expect(key(buildSlip(base({ kpiHit: true, timeKind: 'part' })), 'kpi')[0].amountMinor).toBe(50000);
  });
  it('KPI hit without full/part-time set: blocked, no guess', () => {
    const s = buildSlip(base({ kpiHit: true }));
    expect(s.blockers).toContain('time_kind_missing');
    expect(key(s, 'kpi')).toHaveLength(0);
  });
  it('KPI not hit: no bonus', () => {
    expect(key(buildSlip(base({ timeKind: 'full' })), 'kpi')).toHaveLength(0);
  });
  it('a USD salary: the KPI is the USD amount itself', () => {
    const s = buildSlip(base({ currency: 'USD', kpiHit: true, timeKind: 'full', conversion: { slipPerUsd: 1, egpPerUsd: 50 } }));
    expect(key(s, 'kpi')[0].amountMinor).toBe(2000);
  });
  it('no rate known: the slip is blocked', () => {
    const s = buildSlip(base({ kpiHit: true, timeKind: 'full', conversion: { slipPerUsd: null, egpPerUsd: null } }));
    expect(s.blockers).toContain('no_rate');
  });
});

describe('hourly teachers', () => {
  const hourly = { type: 'hourly', hourlyMinor: 10000 } as const; // 100.00 per hour
  it('rate x hours of lessons with a report (rounded once)', () => {
    const s = buildSlip(base({ base: hourly, lessons: [lesson(45), lesson(45), lesson(30)] }));
    expect(s.lines[0]).toMatchObject({ key: 'hours', amountMinor: 20000 }); // 120 min = 2h
    expect(s.lines[0].detail).toMatchObject({ minutes: 120, lessons: 3 });
  });
  it('rounds half up once at the end', () => {
    // 100.01/h x 25 min = 4167.08 -> 4167 ; x 30 min = 5000.5 -> 5001
    expect(buildSlip(base({ base: { type: 'hourly', hourlyMinor: 10001 }, lessons: [lesson(25)] })).netMinor).toBe(4167);
    expect(buildSlip(base({ base: { type: 'hourly', hourlyMinor: 10001 }, lessons: [lesson(30)] })).netMinor).toBe(5001);
  });
  it('no paid lessons: nothing earned, and lessons without a report are a warning, not pay', () => {
    const s = buildSlip(base({ base: hourly, lessons: [], lessonsWithoutReport: 3 }));
    expect(s.netMinor).toBe(0);
    expect(s.warnings).toContainEqual({ code: 'lessons_without_report', count: 3 });
  });
  it('a subscribed trial is counted in the hours like any lesson (shown as trial lessons)', () => {
    const s = buildSlip(base({ base: hourly, lessons: [lesson(30, { trial: true }), lesson(30)] }));
    expect(s.lines[0].amountMinor).toBe(10000);
    expect(s.lines[0].detail.trialLessons).toBe(1);
  });
  it('KPI hit: +10 EGP per paid hour', () => {
    const s = buildSlip(base({ base: hourly, lessons: [lesson(60), lesson(60)], kpiHit: true }));
    expect(key(s, 'kpi')[0].amountMinor).toBe(2000);
    expect(s.netMinor).toBe(22000);
  });
  it('name request: +10 EGP per lesson of that student', () => {
    const s = buildSlip(base({ base: hourly, lessons: [lesson(60, { nameRequested: true }), lesson(60, { nameRequested: true }), lesson(60)] }));
    expect(key(s, 'name_request')[0]).toMatchObject({ amountMinor: 2000, detail: { lessons: 2, perLessonMinor: 1000 } });
  });
  it('name request and KPI never stack on one lesson: KPI hours skip the name-requested lessons', () => {
    const s = buildSlip(base({ base: hourly, kpiHit: true, lessons: [lesson(60, { nameRequested: true }), lesson(60)] }));
    expect(key(s, 'name_request')[0].amountMinor).toBe(1000);
    expect(key(s, 'kpi')[0]).toMatchObject({ amountMinor: 1000, detail: { minutes: 60 } });
    // per lesson the extra is at most +10 EGP: 2 lessons of 1 hour -> 20 EGP, never 30
    expect(key(s, 'name_request')[0].amountMinor + key(s, 'kpi')[0].amountMinor).toBe(2000);
  });
  it('name request does not apply to a fixed salary', () => {
    const s = buildSlip(base({ lessons: [lesson(60, { nameRequested: true })] }));
    expect(key(s, 'name_request')).toHaveLength(0);
  });
  it('EGP bonuses convert to a USD slip through the rates', () => {
    const s = buildSlip(base({ currency: 'USD', base: { type: 'hourly', hourlyMinor: 1000 }, kpiHit: true, lessons: [lesson(60)], conversion: { slipPerUsd: 1, egpPerUsd: 50 } }));
    expect(key(s, 'kpi')[0].amountMinor).toBe(20); // 10 EGP = 0.20 USD
  });
});

describe('bonuses, deductions, advances and the net', () => {
  it('lists every line and nets them', () => {
    const s = buildSlip(base({
      bonuses: [{ id: 'b1', amountMinor: 30000, reason: 'extra class', source: 'manual' }],
      deductions: [
        { id: 'd1', amountMinor: 10000, reason: 'First deduction (default amount)', source: 'discipline' },
        { id: 'd2', amountMinor: 5000, reason: 'late', source: 'manual' },
      ],
    }));
    expect(s.earningsMinor).toBe(530000);
    expect(s.deductionsMinor).toBe(15000);
    expect(s.netMinor).toBe(515000);
    expect(s.lines.map((l) => l.key)).toEqual(['base', 'bonus', 'deduction', 'deduction']);
  });
  it('an advance: installment now, remaining after (سلفة 5000، اتخصم 1000، باقي 4000)', () => {
    const s = buildSlip(base({ advances: [{ id: 'a1', amountMinor: 500000, installmentMinor: 100000, startMonth: '2027-01-01', remainingMinor: 500000, note: null }] }));
    expect(key(s, 'advance')[0]).toMatchObject({ sign: -1, amountMinor: 100000, detail: { advanceMinor: 500000, takenMinor: 100000, remainingMinor: 400000 } });
    expect(s.netMinor).toBe(400000);
  });
  it('the last installment is only what remains', () => {
    const s = buildSlip(base({ advances: [{ id: 'a1', amountMinor: 500000, installmentMinor: 100000, startMonth: '2027-01-01', remainingMinor: 30000, note: null }] }));
    expect(key(s, 'advance')[0]).toMatchObject({ amountMinor: 30000, detail: { remainingMinor: 0 } });
  });
  it('nothing before its first month or after it is paid off', () => {
    const adv = (over: object) => ({ id: 'a', amountMinor: 1000, installmentMinor: 100, startMonth: '2027-01-01', remainingMinor: 1000, note: null, ...over });
    expect(key(buildSlip(base({ advances: [adv({ startMonth: '2027-02-01' })] })), 'advance')).toHaveLength(0);
    expect(key(buildSlip(base({ advances: [adv({ remainingMinor: 0 })] })), 'advance')).toHaveLength(0);
  });
  it('a net below zero is blocked', () => {
    const s = buildSlip(base({ deductions: [{ id: 'd', amountMinor: 600000, reason: 'x', source: 'manual' }] }));
    expect(s.blockers).toContain('negative_net');
  });
  it('no base: blocked', () => {
    expect(buildSlip(base({ base: null })).blockers).toContain('no_base');
  });
  it('an unpriced decided deduction is a warning', () => {
    expect(buildSlip(base({ unpricedDeductions: 2 })).warnings).toContainEqual({ code: 'unpriced_deductions', count: 2 });
  });
  it('extra lines from another module are added to the net', () => {
    const s = buildSlip(base({ extraLines: [{ key: 'bonus', sign: 1, amountMinor: 1000, detail: { reason: 'x' } }] }));
    expect(s.netMinor).toBe(501000);
  });
});

describe('conversion and settings', () => {
  it('rounds', () => {
    expect(roundDiv(5, 2)).toBe(3);
    expect(roundDiv(4, 3)).toBe(1);
    expect(usdToSlip(2000, { slipPerUsd: 50.5, egpPerUsd: 50.5 })).toBe(101000);
    expect(egpToSlip(1000, 'EGP', { slipPerUsd: null, egpPerUsd: null })).toBe(1000);
    expect(egpToSlip(1000, 'AED', { slipPerUsd: 3.6725, egpPerUsd: 50 })).toBe(73);
  });
  it('rates come from config with the defaults for anything missing or malformed', () => {
    expect(ratesFromConfig({ kpi_full_usd_minor: 2500, hourly_kpi_egp_minor: 'x' })).toEqual({ ...DEFAULT_RATES, kpiFullUsdMinor: 2500 });
    expect(ratesFromConfig(null)).toEqual(DEFAULT_RATES);
  });
  it('a rates update validates whole non-negative numbers', () => {
    expect(parseRatesPatch({ kpiPartUsdMinor: 1500 }, DEFAULT_RATES).kpiPartUsdMinor).toBe(1500);
    expect(() => parseRatesPatch({ kpiPartUsdMinor: -1 }, DEFAULT_RATES)).toThrow();
    expect(() => parseRatesPatch({ kpiPartUsdMinor: 1.5 }, DEFAULT_RATES)).toThrow();
  });
});

describe('who may do what', () => {
  const owner: EngineViewer = { staffId: 'o', role: 'super_admin', managedKinds: new Set() };
  const teachersMgr: EngineViewer = { staffId: 't', role: 'manager', managedKinds: new Set(['teachers']) };
  const salesMgr: EngineViewer = { staffId: 's', role: 'manager', managedKinds: new Set(['sales']) };
  it('departments by role', () => {
    expect(deptsFor(owner)).toEqual(['teaching', 'sales', 'operations', 'supervision', 'marketing']);
    expect(deptsFor(teachersMgr)).toEqual(['teaching', 'supervision']);
    expect(deptsFor(salesMgr)).toEqual(['sales']);
    expect(deptsFor({ staffId: 'a', role: 'admin', managedKinds: new Set() })).toEqual([]);
  });
  it('only the owner approves, never their own pay', () => {
    expect(canApprove(owner, 'x')).toBe(true);
    expect(canApprove(owner, 'o')).toBe(false);
    expect(canApprove(teachersMgr, 'x')).toBe(false);
  });
  it('a manager inputs only for their department, never for themselves, another manager or the owner', () => {
    const member = { staffId: 'm', role: 'admin' };
    expect(canInputFor(salesMgr, 'sales', member)).toBe(true);
    expect(canInputFor(salesMgr, 'operations', member)).toBe(false);
    expect(canInputFor(salesMgr, 'sales', { staffId: 's', role: 'manager' })).toBe(false);
    expect(canInputFor(salesMgr, 'sales', { staffId: 'x', role: 'manager' })).toBe(false);
    expect(canInputFor(teachersMgr, 'teaching', { staffId: null, role: null })).toBe(true);
    expect(canInputFor(salesMgr, 'teaching', { staffId: null, role: null })).toBe(false);
    expect(canInputFor(owner, 'marketing', member)).toBe(true);
  });
});
