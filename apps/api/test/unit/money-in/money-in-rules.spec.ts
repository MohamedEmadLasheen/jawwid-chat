import { AED_PER_USD, amountBandKey, bandRows, buildBreakdown, childrenKey, monthRange, packageKey, parseBands } from '../../../src/money-in/money-in-rules';
import { departmentForBillingReason } from '../../../src/billing/stripe-charge-intake.service';
import { planMonthsOf } from '../../../src/billing/stripe.gateway';

describe('PD-75 phase 3: money-in rules', () => {
  it('the default bands are AED 200 / 300 / 500 / 1000', () => {
    expect(bandRows([200, 300, 500, 1000]).map((r) => r.key)).toEqual(['lt200', '200-299', '300-499', '500-999', 'gte1000']);
    const keys = [0, 199, 200, 299, 300, 499, 500, 999, 1000, 5000].map((a) => amountBandKey(a, [200, 300, 500, 1000]));
    expect(keys).toEqual(['lt200', 'lt200', '200-299', '200-299', '300-499', '300-499', '500-999', '500-999', 'gte1000', 'gte1000']);
  });

  it('bands are validated: ascending whole positive amounts, one to six', () => {
    expect(parseBands([100, '250'])).toEqual([100, 250]);
    for (const bad of [[], [300, 200], [200, 200], [0], [-5], [1.5], 'x', [1, 2, 3, 4, 5, 6, 7], [NaN]]) expect(() => parseBands(bad)).toThrow();
  });

  it('package length and children buckets', () => {
    expect([1, 3, 6, 12, null].map(packageKey)).toEqual(['1', '3', '6', 'other', 'other']);
    expect([0, 1, 2, 3, 4, 9].map(childrenKey)).toEqual(['unknown', '1', '2', '3', '4+', '4+']);
  });

  it('the breakdown counts families and shares revenue; each breakdown sums to 100%', () => {
    const aedMinor = (aed: number) => Math.round((aed / AED_PER_USD) * 100);
    const r = buildBreakdown([
      { familyId: 'a', usdMinor: aedMinor(400), monthlyUsdMinor: aedMinor(400), planMonths: 1, children: 1 },
      { familyId: 'b', usdMinor: aedMinor(1200), monthlyUsdMinor: aedMinor(400), planMonths: 3, children: 2 },
      { familyId: 'c', usdMinor: aedMinor(2400), monthlyUsdMinor: aedMinor(400), planMonths: 6, children: 5 },
      { familyId: 'd', usdMinor: aedMinor(1100), monthlyUsdMinor: aedMinor(1100), planMonths: null, children: 3 },
    ], [200, 300, 500, 1000]);
    expect(r.totalFamilies).toBe(4);
    expect(r.amount.find((x) => x.key === '300-499')!.families).toBe(3);
    expect(r.amount.find((x) => x.key === 'gte1000')!.families).toBe(1);
    expect(r.packageLength.map((x) => x.families)).toEqual([1, 1, 1, 1]);
    expect(r.children.map((x) => [x.key, x.families])).toEqual([['1', 1], ['2', 1], ['3', 1], ['4+', 1], ['unknown', 0]]);
    for (const rows of [r.amount, r.packageLength, r.children]) expect(Math.round(rows.reduce((a, x) => a + x.percent, 0))).toBe(100);
    expect(buildBreakdown([], [200]).amount.every((x) => x.percent === 0 && x.families === 0)).toBe(true);
  });

  it('months are YYYY-MM', () => {
    expect(monthRange('2026-12')).toEqual({ start: '2026-12-01', end: '2027-01-01' });
    expect(monthRange('2026-02')).toEqual({ start: '2026-02-01', end: '2026-03-01' });
    expect(() => monthRange('2026-13')).toThrow();
    expect(() => monthRange('2026-1')).toThrow();
  });

  it('a subscription\'s first invoice is Sales, a renewal Operations, anything else follows the family', () => {
    expect(departmentForBillingReason('subscription_create')).toBe('sales');
    expect(departmentForBillingReason('subscription_cycle')).toBe('operations');
    expect(departmentForBillingReason('subscription_update')).toBe('operations');
    expect(departmentForBillingReason('manual')).toBeNull();
    expect(departmentForBillingReason(null)).toBeNull();
  });

  it('a recurring price covers 1, 3, 6 or 12 months, else none', () => {
    expect(planMonthsOf('month', 1)).toBe(1);
    expect(planMonthsOf('month', 3)).toBe(3);
    expect(planMonthsOf('month', 6)).toBe(6);
    expect(planMonthsOf('year', 1)).toBe(12);
    expect(planMonthsOf('month', 2)).toBeNull();
    expect(planMonthsOf('week', 1)).toBeNull();
    expect(planMonthsOf(null, null)).toBeNull();
  });
});
