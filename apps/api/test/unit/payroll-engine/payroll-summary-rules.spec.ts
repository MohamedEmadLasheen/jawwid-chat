import { addStatuses, compareItems, compareStatuses, emptyStatuses, metric, summarizeSlips, type SummarySlip } from '../../../src/payroll-engine/payroll-summary-rules';

/** PD-88: the pure part of the owner's payroll summaries. */
const item = (itemId: string, name: string, count: number, amountMinor: number, kind = 'bonus') =>
  ({ key: 'item' as const, sign: (kind === 'deduction' ? -1 : 1) as 1 | -1, amountMinor, detail: { name, itemId, itemKind: kind, count } });
const adhoc = (name: string, amountMinor: number, kind: 'bonus' | 'deduction') =>
  ({ key: kind, sign: (kind === 'deduction' ? -1 : 1) as 1 | -1, amountMinor, detail: { name, itemKind: kind, count: 1, source: 'manual', reason: 'r' } });
const base = (amountMinor: number) => ({ key: 'base' as const, sign: 1 as const, amountMinor, detail: {} });

describe('metric', () => {
  it('has no comparison without a compared month', () => {
    expect(metric(5, null)).toEqual({ value: 5, other: null, diff: null, diffPct: null });
  });
  it('is the difference and the percent of the other month, one decimal', () => {
    expect(metric(150, 100)).toEqual({ value: 150, other: 100, diff: 50, diffPct: 50 });
    expect(metric(80, 100)).toMatchObject({ diff: -20, diffPct: -20 });
    expect(metric(1, 3)).toMatchObject({ diffPct: -66.7 });
  });
  it('never divides by zero: the percent is null when the other month is 0, and an all-zero pair is a plain 0', () => {
    expect(metric(7, 0)).toEqual({ value: 7, other: 0, diff: 7, diffPct: null });
    expect(metric(0, 0)).toEqual({ value: 0, other: 0, diff: 0, diffPct: null });
    const m = metric(0, 4);
    expect(m.diffPct).toBe(-100);
    for (const v of Object.values(metric(5, 0))) expect(Number.isFinite(v as number) || v === null).toBe(true);
  });
  it('a negative other month measures against its size', () => {
    expect(metric(-50, -100)).toMatchObject({ diff: 50, diffPct: 50 });
  });
});

describe('summarizeSlips', () => {
  const slips: SummarySlip[] = [
    { status: 'approved', netEgpMinor: 1000, lines: [base(900), item('i1', 'اشتراك', 3, 150), adhoc('خصم', 50, 'deduction')] },
    { status: 'draft', netEgpMinor: 500, lines: [base(400), item('i1', 'اشتراك', 1, 50), adhoc('خصم', 30, 'deduction'), adhoc('مكافأة', 80, 'bonus')] },
    { status: 'paid', netEgpMinor: null, lines: [] },
  ];
  const s = summarizeSlips(slips, [{ id: 'i1', name: 'اشتراك', kind: 'bonus' }, { id: 'i2', name: 'جديد', kind: 'bonus' }], true);
  it('sums the nets, counts the states and leaves a slip without a rate out of the total, counted apart', () => {
    expect(s).toMatchObject({ people: 3, totalMinor: 1500, noRate: 1, statuses: { draft: 1, submitted: 0, approved: 1, paid: 1 }, baseMinor: 1300 });
  });
  it('builds the item rows from the department items (a zero row stays) and groups ad-hoc lines by name and type', () => {
    expect(s.items.map((r) => [r.key, r.count, r.amountMinor])).toEqual([
      ['item:i1', 4, 200], ['item:i2', 0, 0], ['adhoc:deduction:خصم', 2, 80], ['adhoc:bonus:مكافأة', 1, 80],
    ]);
  });
  it('items are signed in itemsMinor and the rest of the net is "other"', () => {
    expect(s.itemsMinor).toBe(200 - 80 + 80);
    expect(s.otherMinor).toBe(1500 - 1300 - 200);
  });
  it('a removed item that a frozen slip used still has its row; a teacher slip has no item rows', () => {
    const t = summarizeSlips([{ status: 'approved', netEgpMinor: 10, lines: [item('gone', 'قديم', 2, 10)] }], [], true);
    expect(t.items).toEqual([{ key: 'item:gone', name: 'قديم', kind: 'bonus', source: 'item', count: 2, amountMinor: 10 }]);
    const teachers = summarizeSlips([{ status: 'draft', netEgpMinor: 10, paidMinutes: 90, lines: [adhoc('x', 1, 'bonus')] }], [], false);
    expect(teachers).toMatchObject({ items: [], paidMinutes: 90, baseMinor: 0, otherMinor: 0 });
  });
});

describe('compareItems', () => {
  const a = summarizeSlips([{ status: 'draft', netEgpMinor: 0, lines: [item('i1', 'ثلاثة', 4, 400), adhoc('خصم', 100, 'deduction')] }], [], true).items;
  const b = summarizeSlips([{ status: 'draft', netEgpMinor: 0, lines: [item('i1', 'ثلاثة', 1, 100), item('old', 'معسكر', 2, 60)] }], [], true).items;
  it('is the union of both months; a row missing in one month reads 0 there; the percent is a dash against 0', () => {
    const rows = compareItems(a, b);
    const by = (k: string) => rows.find((r) => r.key === k)!;
    expect(by('item:i1')).toMatchObject({ count: { value: 4, other: 1, diff: 3, diffPct: 300 }, amount: { value: 400, other: 100, diff: 300, diffPct: 300 } });
    expect(by('item:old')).toMatchObject({ count: { value: 0, other: 2, diff: -2, diffPct: -100 }, amount: { value: 0, other: 60, diff: -60 } });
    expect(by('adhoc:deduction:خصم')).toMatchObject({ count: { value: 1, other: 0, diff: 1, diffPct: null }, amount: { other: 0, diffPct: null } });
    expect(rows).toHaveLength(3);
  });
  it('without a compared month the rows carry no comparison', () => {
    expect(compareItems(a, null).every((r) => r.count.other === null && r.amount.diff === null)).toBe(true);
  });
});

describe('statuses', () => {
  it('compare and add', () => {
    expect(compareStatuses({ draft: 2, submitted: 0, approved: 1, paid: 0 }, { draft: 1, submitted: 0, approved: 1, paid: 3 }).paid).toMatchObject({ value: 0, other: 3, diff: -3, diffPct: -100 });
    expect(addStatuses({ draft: 1, submitted: 2, approved: 3, paid: 4 }, emptyStatuses())).toEqual({ draft: 1, submitted: 2, approved: 3, paid: 4 });
  });
});
