import { DEFAULT_RATES, baseForMonth, buildSlip, convertMinor, parseItemCurrency, parseItemKind, type ItemLineInput, type PerUsd } from '../../../src/payroll-engine/payroll-rules';

/** PD-87: the arithmetic of department items and ad-hoc lines (pure; no database). */
const PER_USD: PerUsd = { USD: 1, EGP: 50, AED: 3.6725 };
const base = (items: ItemLineInput[], perUsd: PerUsd = PER_USD) =>
  buildSlip({
    month: '2026-11', currency: 'EGP', timeKind: 'full', base: { type: 'fixed', monthlyMinor: 400000 }, lessons: [], lessonsWithoutReport: 0, kpiHit: false,
    rates: DEFAULT_RATES, conversion: { slipPerUsd: perUsd.EGP ?? null, egpPerUsd: perUsd.EGP ?? null }, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0, items, perUsd,
  });
const item = (over: Partial<ItemLineInput>): ItemLineInput => ({ source: 'item', name: 'x', kind: 'bonus', count: 1, unitMinor: 100, currency: 'USD', refId: 'i1', ...over });

describe('convertMinor', () => {
  it('is the identity in the same currency and converts through USD once', () => {
    expect(convertMinor(12345, 'EGP', 'EGP', PER_USD)).toBe(12345);
    expect(convertMinor(100, 'USD', 'EGP', PER_USD)).toBe(5000);
    expect(convertMinor(735, 'AED', 'EGP', PER_USD)).toBe(Math.round((735 / 3.6725) * 50));
    expect(convertMinor(5000, 'EGP', 'USD', PER_USD)).toBe(100);
  });
  it('is null where a rate is unknown', () => {
    expect(convertMinor(100, 'USD', 'EGP', { USD: 1, EGP: null })).toBeNull();
    expect(convertMinor(100, 'SAR', 'EGP', PER_USD)).toBeNull();
  });
});

describe('items on a slip', () => {
  it('count x amount, converted, added for bonus and KPI, taken for a deduction; the net is base + earnings - deductions', () => {
    const s = base([
      item({ name: 'اشتراك 3 شهور', count: 3 }), item({ name: 'جودة', kind: 'kpi', count: 2, unitMinor: 250, currency: 'AED' }),
      item({ name: 'تأخير', kind: 'deduction', count: 4, unitMinor: 2000, currency: 'EGP' }),
    ]);
    expect(s.lines.map((l) => [l.key, l.sign, l.amountMinor])).toEqual([
      ['base', 1, 400000], ['item', 1, 15000], ['item', 1, Math.round((500 / 3.6725) * 50)], ['item', -1, 8000],
    ]);
    expect(s.lines[1]!.detail).toMatchObject({ name: 'اشتراك 3 شهور', count: 3, unitMinor: 100, currency: 'USD', originalMinor: 300 });
    expect(s.netMinor).toBe(400000 + 15000 + Math.round((500 / 3.6725) * 50) - 8000);
  });
  it('an ad-hoc line keeps the bonus / deduction keys so it can be removed like a manual line', () => {
    const s = base([item({ source: 'adhoc', name: 'خصم 200 ج.م', kind: 'deduction', unitMinor: 20000, currency: 'EGP', refId: 'line-1', reason: 'غياب' })]);
    expect(s.lines[1]).toMatchObject({ key: 'deduction', sign: -1, amountMinor: 20000, detail: { id: 'line-1', source: 'manual', reason: 'غياب', name: 'خصم 200 ج.م' } });
    expect(base([item({ source: 'adhoc', kind: 'kpi', refId: 'l2' })]).lines[1]!.key).toBe('bonus');
  });
  it('blocks the slip when a line has no known rate, rather than dropping it silently', () => {
    expect(base([item({})], { USD: 1, EGP: null }).blockers).toContain('no_rate');
  });
  it('a base in another currency is shown with its original amount', () => {
    const s = buildSlip({
      month: '2026-11', currency: 'EGP', timeKind: null, base: { type: 'fixed', monthlyMinor: 500000, original: { minor: 10000, currency: 'USD' } }, lessons: [], lessonsWithoutReport: 0,
      kpiHit: false, rates: DEFAULT_RATES, conversion: { slipPerUsd: 50, egpPerUsd: 50 }, bonuses: [], deductions: [], advances: [], unpricedDeductions: 0,
    });
    expect(s.lines[0]!.detail).toMatchObject({ monthlyMinor: 500000, originalMinor: 10000, originalCurrency: 'USD' });
  });
});

describe('the base of a month', () => {
  const file = { baseMinor: 500000, currency: 'EGP' };
  const change = { effectiveMonth: '2026-12-01', baseMinor: 500000, currency: 'EGP', priorBaseMinor: 400000, priorCurrency: 'EGP', at: '2026-12-02T10:00:00Z' };
  it('with no change it is the file', () => expect(baseForMonth('2026-11-01', file, [])).toEqual(file));
  it('earlier months keep what the file held before the first change; that month and every later one take the new figure', () => {
    expect(baseForMonth('2026-11-01', file, [change])).toEqual({ baseMinor: 400000, currency: 'EGP' });
    expect(baseForMonth('2026-12-01', file, [change])).toEqual(file);
    expect(baseForMonth('2027-05-01', file, [change])).toEqual(file);
  });
  it('the latest change effective by the month wins', () => {
    const second = { ...change, effectiveMonth: '2027-02-01', baseMinor: 600000, priorBaseMinor: 500000, at: '2027-02-03T10:00:00Z' };
    expect(baseForMonth('2027-01-01', { baseMinor: 600000, currency: 'EGP' }, [change, second]).baseMinor).toBe(500000);
    expect(baseForMonth('2027-02-01', { baseMinor: 600000, currency: 'EGP' }, [second, change]).baseMinor).toBe(600000);
  });
});

describe('parsers', () => {
  it('accepts only the three types and the three currencies', () => {
    expect(parseItemKind('kpi')).toBe('kpi');
    expect(() => parseItemKind('gift')).toThrow();
    expect(parseItemCurrency('AED')).toBe('AED');
    expect(() => parseItemCurrency('SAR')).toThrow();
  });
});
