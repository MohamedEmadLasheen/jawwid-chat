import {
  DEFAULT_RATES, advanceInstallments, inferPayDept, advanceToEgp, buildSlip, canInputFor, canSetInstallment, parseAdvanceCurrency,
  type AdvanceState, type EngineViewer, type SlipInput,
} from '../../../src/payroll-engine/payroll-rules';
import { advanceLineEgp, outstandingAdvancesEgp } from '../../../src/payroll-engine/payroll-summary-rules';

/** Staff advances: who may enter and change them, the EGP conversion on the day, and the payslip deduction. */
const set = (...k: string[]) => new Set(k);
const owner: EngineViewer = { staffId: 'owner', role: 'super_admin', managedKinds: set() };
const opsMgr: EngineViewer = { staffId: 'om', role: 'manager', managedKinds: set('operations') };
const salesMgr: EngineViewer = { staffId: 'sm', role: 'manager', managedKinds: set('sales') };
const teachersMgr: EngineViewer = { staffId: 'tm', role: 'manager', managedKinds: set('teachers') };
const salesAdmin: EngineViewer = { staffId: 'sa', role: 'admin', managedKinds: set(), memberKinds: set('sales') };
const employee = { staffId: 'p1', role: 'admin', isManager: false };

describe('who records an advance', () => {
  it('the owner records one for anyone, a department manager\'s own included', () => {
    expect(canInputFor(owner, 'operations', employee)).toBe(true);
    expect(canInputFor(owner, 'operations', { staffId: 'om', role: 'manager', isManager: true })).toBe(true);
    expect(canInputFor(owner, 'marketing', employee)).toBe(true);
    expect(canInputFor(owner, 'teaching', { staffId: null, role: null })).toBe(true);
  });
  it('a manager records one for the people of their own department only', () => {
    expect(canInputFor(opsMgr, 'operations', employee)).toBe(true);
    expect(canInputFor(salesMgr, 'sales', employee)).toBe(true);
    expect(canInputFor(opsMgr, 'sales', employee)).toBe(false);
    expect(canInputFor(salesMgr, 'operations', employee)).toBe(false);
    expect(canInputFor(opsMgr, 'marketing', employee)).toBe(false);
  });
  it('a manager never records one for themself nor for another manager', () => {
    expect(canInputFor(opsMgr, 'operations', { staffId: 'om', role: 'manager', isManager: true })).toBe(false);
    expect(canInputFor(opsMgr, 'operations', { staffId: 'x', role: 'admin', isManager: true })).toBe(false);
    expect(canInputFor(teachersMgr, 'supervision', { staffId: 'tm', role: 'manager', isManager: true })).toBe(false);
  });
  it('a member of a department who is not its manager records none', () => {
    expect(canInputFor(salesAdmin, 'sales', employee)).toBe(false);
  });
  it('teachers keep who enters today: the owner and the Teachers manager', () => {
    expect(canInputFor(teachersMgr, 'teaching', { staffId: null, role: null })).toBe(true);
    expect(canInputFor(opsMgr, 'teaching', { staffId: null, role: null })).toBe(false);
  });
});

describe('who changes the monthly installment', () => {
  it('the owner alone, whoever entered the advance', () => {
    expect(canSetInstallment(owner)).toBe(true);
    for (const v of [opsMgr, salesMgr, teachersMgr, salesAdmin]) expect(canSetInstallment(v)).toBe(false);
  });
});

describe('the currency and the EGP conversion of an advance', () => {
  const perUsd = { USD: 1, EGP: 50, AED: 3.6725 };
  it('accepts EGP, USD or AED (EGP when none is given) and nothing else', () => {
    expect(parseAdvanceCurrency(undefined)).toBe('EGP');
    expect(parseAdvanceCurrency('USD')).toBe('USD');
    expect(parseAdvanceCurrency('AED')).toBe('AED');
    expect(() => parseAdvanceCurrency('SAR')).toThrow();
    expect(() => parseAdvanceCurrency('eur')).toThrow();
  });
  it('EGP stays as it is', () => expect(advanceToEgp(500000, 'EGP', perUsd)).toBe(500000));
  it('USD is converted at the day\'s EGP rate (100 USD at 50 = 5000 EGP)', () => expect(advanceToEgp(10000, 'USD', perUsd)).toBe(500000));
  it('AED goes through USD (367.25 AED = 100 USD = 5000 EGP)', () => expect(advanceToEgp(36725, 'AED', perUsd)).toBe(500000));
  it('the owner\'s edit of the EGP rate changes the result', () => expect(advanceToEgp(10000, 'USD', { ...perUsd, EGP: 55 })).toBe(550000));
  it('no rate: null, never a guess', () => {
    expect(advanceToEgp(10000, 'USD', { USD: 1, EGP: null })).toBeNull();
    expect(advanceToEgp(10000, 'AED', { USD: 1, EGP: 50, AED: null })).toBeNull();
  });
});

describe('the payslip deduction', () => {
  const egp = { slipPerUsd: 50, egpPerUsd: 50 };
  const base = (over: Partial<SlipInput> = {}): SlipInput => ({
    month: '2027-01', currency: 'EGP', timeKind: null, base: { type: 'fixed', monthlyMinor: 1000000 }, lessons: [], lessonsWithoutReport: 0,
    kpiHit: false, rates: DEFAULT_RATES, conversion: egp, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, ...over,
  });
  const adv = (over: Partial<AdvanceState> = {}): AdvanceState => ({ id: 'a1', amountMinor: 500000, installmentMinor: 100000, startMonth: '2027-01-01', remainingMinor: 500000, note: null, currency: 'EGP', ...over });
  const line = (s: ReturnType<typeof buildSlip>) => s.lines.filter((l) => l.key === 'advance');

  it('takes the installment from the net: سلفة 5000، اتخصم 1000، باقي 4000', () => {
    const s = buildSlip(base({ advances: [adv()] }));
    expect(line(s)[0]).toMatchObject({ sign: -1, amountMinor: 100000, detail: { advanceMinor: 500000, takenMinor: 100000, remainingMinor: 400000, advanceCurrency: 'EGP' } });
    expect(s.netMinor).toBe(900000);
  });
  it('never takes more than what remains', () => {
    const s = buildSlip(base({ advances: [adv({ remainingMinor: 30000 })] }));
    expect(line(s)[0]).toMatchObject({ amountMinor: 30000, detail: { takenMinor: 30000, remainingMinor: 0 } });
    expect(line(buildSlip(base({ advances: [adv({ remainingMinor: 0 })] })))).toHaveLength(0);
  });
  it('a raised installment is capped by the remaining balance too', () => {
    const s = buildSlip(base({ advances: [adv({ installmentMinor: 900000, remainingMinor: 250000 })] }));
    expect(line(s)[0].amountMinor).toBe(250000);
  });
  it('an EGP advance on a USD teacher\'s slip is deducted in USD, the advance stays in EGP', () => {
    const s = buildSlip(base({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: 50 }, base: { type: 'fixed', monthlyMinor: 100000 }, advances: [adv({ installmentMinor: 5000 })] }));
    expect(line(s)[0]).toMatchObject({ amountMinor: 100, detail: { takenMinor: 5000, advanceCurrency: 'EGP', remainingMinor: 495000 } });
  });
  it('an EGP advance with no rate for the slip currency blocks the slip', () => {
    const s = buildSlip(base({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: null }, base: { type: 'fixed', monthlyMinor: 100000 }, advances: [adv()] }));
    expect(s.blockers).toContain('no_rate');
    expect(line(s)).toHaveLength(0);
  });
  it('an older advance in the slip\'s own currency is deducted as before', () => {
    const s = buildSlip(base({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: 50 }, base: { type: 'fixed', monthlyMinor: 100000 }, advances: [adv({ currency: 'USD', installmentMinor: 2000 })] }));
    expect(line(s)[0]).toMatchObject({ amountMinor: 2000, detail: { takenMinor: 2000 } });
  });
  it('approval records the installment in the advance\'s currency (EGP), not the slip\'s', () => {
    const s = buildSlip(base({ currency: 'USD', conversion: { slipPerUsd: 1, egpPerUsd: 50 }, base: { type: 'fixed', monthlyMinor: 100000 }, advances: [adv({ installmentMinor: 5000 })] }));
    expect(advanceInstallments(s)).toEqual([{ advanceId: 'a1', amountMinor: 5000 }]);
  });
  it('two advances take their own installments', () => {
    const s = buildSlip(base({ advances: [adv(), adv({ id: 'a2', installmentMinor: 20000, remainingMinor: 20000 })] }));
    expect(line(s).map((l) => l.amountMinor)).toEqual([100000, 20000]);
    expect(s.netMinor).toBe(880000);
  });
});

describe('the owner\'s advances numbers (EGP)', () => {
  const toEgp = (minor: number, c: string) => (c === 'USD' ? minor * 50 : null);
  it('outstanding is the amount less what approved slips took, never below zero', () => {
    expect(outstandingAdvancesEgp([
      { currency: 'EGP', amountMinor: 500000, takenMinor: 100000 },
      { currency: 'EGP', amountMinor: 200000, takenMinor: 200000 },
    ], toEgp)).toBe(400000);
  });
  it('an older advance in another currency is converted; one with no rate is left out', () => {
    expect(outstandingAdvancesEgp([{ currency: 'USD', amountMinor: 1000, takenMinor: 400 }, { currency: 'AED', amountMinor: 1000, takenMinor: 0 }], toEgp)).toBe(30000);
  });
  it('the month\'s deducted is the EGP installment of each slip line', () => {
    expect(advanceLineEgp({ amountMinor: 100, detail: { takenMinor: 5000, advanceCurrency: 'EGP' } }, 'USD', toEgp)).toBe(5000);
    expect(advanceLineEgp({ amountMinor: 2000, detail: { takenMinor: 2000 } }, 'EGP', toEgp)).toBe(2000);
    expect(advanceLineEgp({ amountMinor: 2000, detail: {} }, 'USD', toEgp)).toBe(100000);
  });
});

describe('the department of a person with no salary record yet', () => {
  it('is read from the departments they belong to or manage; anyone else is Marketing\'s (the owner\'s alone)', () => {
    expect(inferPayDept(['operations'])).toBe('operations');
    expect(inferPayDept(['sales'])).toBe('sales');
    expect(inferPayDept(['teachers'])).toBe('supervision');
    expect(inferPayDept(['general:finance'])).toBe('marketing');
    expect(inferPayDept([])).toBe('marketing');
  });
  it('so only the owner and that department\'s manager are shown the person\'s advances', () => {
    const p = { staffId: 'asmaa', role: 'admin', isManager: false };
    expect(canInputFor(owner, inferPayDept(['operations']), p)).toBe(true);
    expect(canInputFor(opsMgr, inferPayDept(['operations']), p)).toBe(true);
    expect(canInputFor(salesMgr, inferPayDept(['operations']), p)).toBe(false);
    expect(canInputFor(opsMgr, inferPayDept([]), p)).toBe(false);
  });
});
