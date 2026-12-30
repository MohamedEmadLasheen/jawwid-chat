import {
  DEFAULT_RATES, automaticAwardsOn, awardLines, awardOf, buildSlip, parseRatesPatch, ratesFromConfig, ratesToConfig,
  type PayRates, type SlipInput,
} from '../../../src/payroll-engine/payroll-rules';

const egp = { slipPerUsd: 50, egpPerUsd: 50 };
const rates = (over: Partial<PayRates> = {}): PayRates => ({ ...DEFAULT_RATES, ...over });
const fact = (over: Partial<{ planMonths: number | null; priorPaid: boolean; crossSell: boolean }> = {}) => ({ id: 's', planMonths: 1, priorPaid: true, crossSell: false, ...over });
const slip = (over: Partial<SlipInput>) => buildSlip({
  month: '2027-01', currency: 'EGP', timeKind: null, base: { type: 'fixed', monthlyMinor: 500000 }, lessons: [], lessonsWithoutReport: 0,
  kpiHit: false, rates: DEFAULT_RATES, conversion: egp, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, ...over,
});

describe('awardOf: what a paid subscription earns', () => {
  it('a child\'s first paid subscription is a new paid subscriber (Sales), whatever the plan', () => {
    expect(awardOf(fact({ priorPaid: false, planMonths: 1 }))).toBe('sales_commission');
    expect(awardOf(fact({ priorPaid: false, planMonths: 6 }))).toBe('sales_commission');
  });
  it('a later 3- or 6-month subscription is a renewal; 1 and 12 months and unknown pay nothing', () => {
    expect(awardOf(fact({ planMonths: 3 }))).toBe('renewal_3m');
    expect(awardOf(fact({ planMonths: 6 }))).toBe('renewal_6m');
    expect(awardOf(fact({ planMonths: 1 }))).toBeNull();
    expect(awardOf(fact({ planMonths: 12 }))).toBeNull();
    expect(awardOf(fact({ planMonths: null }))).toBeNull();
  });
  it('a marked cross-sale pays the cross-sale bonus only (never also the renewal), and a first subscription is never one', () => {
    expect(awardOf(fact({ planMonths: 3, crossSell: true }))).toBe('cross_sell');
    expect(awardOf(fact({ planMonths: 1, crossSell: true }))).toBe('cross_sell');
    expect(awardOf(fact({ priorPaid: false, crossSell: true }))).toBe('sales_commission');
  });
});

describe('awardLines: count x rate, shown in the slip currency', () => {
  it('USD per event converted at the rate: 3 new subscribers x USD 5 = 750.00 EGP at 50', () => {
    const a = awardLines({ sales_commission: 3 }, rates({ salesCommissionUsdMinor: 500 }), 'EGP', egp);
    expect(a.lines).toEqual([{ key: 'sales_commission', sign: 1, amountMinor: 75000, detail: { count: 3, usdMinor: 500, perMinor: 25000, rateSet: true } }]);
    expect(a.noRate).toBe(false);
  });
  it('each kind has its own rate; a kind with no events has no line', () => {
    const a = awardLines({ renewal_3m: 2, renewal_6m: 1 }, rates({ renewal3mUsdMinor: 200, renewal6mUsdMinor: 400, crossSellUsdMinor: 100 }), 'EGP', egp);
    expect(a.lines.map((l) => [l.key, l.amountMinor])).toEqual([['renewal_3m', 20000], ['renewal_6m', 20000]]);
  });
  it('a rate nobody set: the line is 0 and flagged, never a guessed number', () => {
    const a = awardLines({ sales_commission: 2 }, DEFAULT_RATES, 'EGP', egp);
    expect(a.lines[0]).toMatchObject({ key: 'sales_commission', amountMinor: 0, detail: { count: 2, rateSet: false, usdMinor: null } });
    expect(a.unsetCount).toBe(2);
  });
  it('a rate of exactly 0 is a set rate that pays nothing', () => {
    const a = awardLines({ cross_sell: 1 }, rates({ crossSellUsdMinor: 0 }), 'EGP', egp);
    expect(a.lines[0]).toMatchObject({ amountMinor: 0, detail: { rateSet: true } });
    expect(a.unsetCount).toBe(0);
  });
  it('no exchange rate known: no line, blocked', () => {
    const a = awardLines({ sales_commission: 1 }, rates({ salesCommissionUsdMinor: 500 }), 'EGP', { slipPerUsd: null, egpPerUsd: null });
    expect(a.lines).toEqual([]);
    expect(a.noRate).toBe(true);
  });
});

describe('the slip with awards', () => {
  it('adds the lines to the net with the count and rate visible, in the draft', () => {
    const s = slip({ awards: { sales_commission: 2 }, rates: rates({ salesCommissionUsdMinor: 500 }) });
    expect(s.lines.map((l) => l.key)).toEqual(['base', 'sales_commission']);
    expect(s.lines[1].detail).toMatchObject({ count: 2, usdMinor: 500, perMinor: 25000 });
    expect(s.netMinor).toBe(550000);
    expect(s.warnings).toEqual([]);
  });
  it('an unset rate: 0 line + the warning rate_not_set with the number of subscriptions, and it does not block', () => {
    const s = slip({ awards: { renewal_3m: 1, renewal_6m: 2 } });
    expect(s.warnings).toContainEqual({ code: 'rate_not_set', count: 3 });
    expect(s.netMinor).toBe(500000);
    expect(s.blockers).toEqual([]);
  });
  it('no awards: the slip is what it was before phase 7', () => {
    expect(slip({}).lines.map((l) => l.key)).toEqual(['base']);
    expect(slip({ awards: {} }).lines.map((l) => l.key)).toEqual(['base']);
  });
});

describe('the four rates (owner-editable settings)', () => {
  it('are unset by default and not stored while unset', () => {
    expect(DEFAULT_RATES).toMatchObject({ salesCommissionUsdMinor: null, renewal3mUsdMinor: null, renewal6mUsdMinor: null, crossSellUsdMinor: null });
    expect(Object.keys(ratesToConfig(DEFAULT_RATES)).sort()).toEqual(['hourly_kpi_egp_minor', 'kpi_full_usd_minor', 'kpi_part_usd_minor', 'name_request_egp_minor']);
  });
  it('round-trip through the config, and the owner can set and unset one', () => {
    const set = parseRatesPatch({ salesCommissionUsdMinor: 700, crossSellUsdMinor: 300 }, DEFAULT_RATES);
    expect(ratesFromConfig(ratesToConfig(set))).toEqual(set);
    expect(set.salesCommissionUsdMinor).toBe(700);
    expect(parseRatesPatch({ salesCommissionUsdMinor: null }, set).salesCommissionUsdMinor).toBeNull();
  });
  it('refuses a negative or fractional amount, and null for a rate that must always be set', () => {
    expect(() => parseRatesPatch({ renewal3mUsdMinor: -1 }, DEFAULT_RATES)).toThrow();
    expect(() => parseRatesPatch({ renewal3mUsdMinor: 1.5 }, DEFAULT_RATES)).toThrow();
    expect(() => parseRatesPatch({ kpiFullUsdMinor: null }, DEFAULT_RATES)).toThrow();
  });
});

describe('automaticAwardsOn: commission is the manager\'s count only (owner, 2026-12-29)', () => {
  it('is off unless PAYROLL_AUTOMATIC_AWARDS=on', () => {
    expect(automaticAwardsOn({})).toBe(false);
    expect(automaticAwardsOn({ PAYROLL_AUTOMATIC_AWARDS: 'off' })).toBe(false);
    expect(automaticAwardsOn({ PAYROLL_AUTOMATIC_AWARDS: 'on' })).toBe(true);
  });
});
