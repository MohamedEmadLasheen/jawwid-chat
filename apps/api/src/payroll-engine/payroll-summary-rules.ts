/**
 * PD-88 payroll summaries (owner only): pure rules. No new pay maths: every number here is a sum of numbers the payslips already carry
 * (the net of a slip, the lines of a slip), and a comparison is a plain difference between two such sums.
 */
import type { ItemKind, SlipLine, SlipStatus } from './payroll-rules';

/** A number beside the same number of the month it is compared with. `other` is null when no month is compared; a missing item is 0, never null. */
export interface Metric {
  value: number;
  other: number | null;
  /** value - other, in the same unit (minor units, a count, minutes); null without a compared month. */
  diff: number | null;
  /** (value - other) / |other| in percent, one decimal; null without a compared month or when `other` is 0 (never a division by zero). */
  diffPct: number | null;
}

export function metric(value: number, other: number | null): Metric {
  if (other === null) return { value, other: null, diff: null, diffPct: null };
  const diff = value - other;
  return { value, other, diff, diffPct: other === 0 ? null : Math.round((diff / Math.abs(other)) * 1000) / 10 };
}

/** What the summary reads of one slip: its state, its net in EGP (null when no rate converts it) and its lines. */
export interface SummarySlip {
  status: SlipStatus;
  netEgpMinor: number | null;
  lines: readonly Pick<SlipLine, 'key' | 'sign' | 'amountMinor' | 'detail'>[];
  /** Minutes of lessons paid on (an hourly teacher's `hours` line) -- teachers only. */
  paidMinutes?: number;
}

/** An item the department has defined (even with no count this month). */
export interface ItemDef { id: string; name: string; kind: ItemKind }

export interface ItemRow {
  key: string;
  name: string;
  kind: ItemKind;
  /** `item`: a department item (by id); `adhoc`: one-person lines grouped by name and type. */
  source: 'item' | 'adhoc';
  count: number;
  /** In EGP minor units, always positive: the type says whether it adds or takes away. */
  amountMinor: number;
}

export interface StatusCounts { draft: number; submitted: number; approved: number; paid: number }

export interface MonthSummary {
  people: number;
  statuses: StatusCounts;
  /** Sum of the nets (EGP). */
  totalMinor: number;
  /** Slips left out of the total because no exchange rate converts them. */
  noRate: number;
  /** The fixed part: the `base` lines (staff payroll; 0 for teachers). */
  baseMinor: number;
  /** Items and ad-hoc lines, signed (deductions negative). */
  itemsMinor: number;
  /** Everything else on the slips, signed (automatic awards, KPI, advances, ...): total - base - items. */
  otherMinor: number;
  items: ItemRow[];
  paidMinutes: number;
}

const emptyStatuses = (): StatusCounts => ({ draft: 0, submitted: 0, approved: 0, paid: 0 });
const KINDS: readonly string[] = ['bonus', 'kpi', 'deduction'];

export function summarizeSlips(slips: readonly SummarySlip[], defs: readonly ItemDef[], staff: boolean): MonthSummary {
  const statuses = emptyStatuses();
  const rows = new Map<string, ItemRow>();
  for (const d of defs) rows.set(`item:${d.id}`, { key: `item:${d.id}`, name: d.name, kind: d.kind, source: 'item', count: 0, amountMinor: 0 });
  let total = 0;
  let noRate = 0;
  let base = 0;
  let itemsSigned = 0;
  let paidMinutes = 0;
  for (const s of slips) {
    statuses[s.status] += 1;
    if (s.netEgpMinor === null) noRate += 1;
    else total += s.netEgpMinor;
    paidMinutes += s.paidMinutes ?? 0;
    if (!staff) continue;
    for (const l of s.lines) {
      if (l.key === 'base') { base += l.sign * l.amountMinor; continue; }
      const name = typeof l.detail.name === 'string' ? l.detail.name.trim() : '';
      if (l.key === 'item' && typeof l.detail.itemId === 'string') {
        const key = `item:${l.detail.itemId}`;
        const row = rows.get(key) ?? { key, name: name || key, kind: asKind(l.detail.itemKind, l.sign), source: 'item' as const, count: 0, amountMinor: 0 };
        row.count += Number(l.detail.count ?? 0);
        row.amountMinor += l.amountMinor;
        rows.set(key, row);
        itemsSigned += l.sign * l.amountMinor;
      } else if ((l.key === 'bonus' || l.key === 'deduction') && l.detail.source === 'manual' && name !== '') {
        const kind = asKind(l.detail.itemKind, l.sign);
        const key = `adhoc:${kind}:${name}`;
        const row = rows.get(key) ?? { key, name, kind, source: 'adhoc' as const, count: 0, amountMinor: 0 };
        row.count += 1;
        row.amountMinor += l.amountMinor;
        rows.set(key, row);
        itemsSigned += l.sign * l.amountMinor;
      }
    }
  }
  const sorted = [...rows.values()].sort((a, b) => (a.source === b.source ? a.name.localeCompare(b.name, 'ar') : a.source === 'item' ? -1 : 1));
  return {
    people: slips.length, statuses, totalMinor: total, noRate,
    baseMinor: staff ? base : 0, itemsMinor: itemsSigned, otherMinor: staff ? total - base - itemsSigned : 0,
    items: sorted, paidMinutes,
  };
}

function asKind(v: unknown, sign: 1 | -1): ItemKind {
  if (typeof v === 'string' && KINDS.includes(v)) return v as ItemKind;
  return sign === -1 ? 'deduction' : 'bonus';
}

export interface ItemCompare { key: string; name: string; kind: ItemKind; source: 'item' | 'adhoc'; count: Metric; amount: Metric }

/** The items of both months side by side: the union, a row missing in a month reads 0 there. Without `other` the rows carry no comparison. */
export function compareItems(cur: readonly ItemRow[], other: readonly ItemRow[] | null): ItemCompare[] {
  const keys = new Map<string, ItemRow>();
  for (const r of other ?? []) keys.set(r.key, r);
  for (const r of cur) keys.set(r.key, r);
  const rows: ItemCompare[] = [];
  for (const base of keys.values()) {
    const a = cur.find((r) => r.key === base.key);
    const b = other?.find((r) => r.key === base.key);
    rows.push({
      key: base.key, name: base.name, kind: base.kind, source: base.source,
      count: metric(a?.count ?? 0, other === null ? null : (b?.count ?? 0)),
      amount: metric(a?.amountMinor ?? 0, other === null ? null : (b?.amountMinor ?? 0)),
    });
  }
  return rows.sort((a, b) => (a.source === b.source ? a.name.localeCompare(b.name, 'ar') : a.source === 'item' ? -1 : 1));
}

export interface StatusCompare { draft: Metric; submitted: Metric; approved: Metric; paid: Metric }
export const compareStatuses = (cur: StatusCounts, other: StatusCounts | null): StatusCompare => ({
  draft: metric(cur.draft, other?.draft ?? null), submitted: metric(cur.submitted, other?.submitted ?? null),
  approved: metric(cur.approved, other?.approved ?? null), paid: metric(cur.paid, other?.paid ?? null),
});

/** Sums of two statuses lists (the academy total is the sum of its departments). */
export const addStatuses = (a: StatusCounts, b: StatusCounts): StatusCounts => ({
  draft: a.draft + b.draft, submitted: a.submitted + b.submitted, approved: a.approved + b.approved, paid: a.paid + b.paid,
});
export { emptyStatuses };

/**
 * Advances (EGP), for the owner's summary. `outstanding`: what is still owed at the end of the month (the amounts of the advances begun
 * by then, less the installments of slips of that month or earlier: an installment counts only once its slip is approved). `deducted`:
 * the installments on the month's slips (a draft's computed one included, as the payslip shows it).
 */
export interface AdvanceRow { currency: string; amountMinor: number; takenMinor: number }
/** `toEgp` converts an amount of a currency to EGP minor units (null without a rate: the amount is left out). */
export function outstandingAdvancesEgp(rows: readonly AdvanceRow[], toEgp: (minor: number, currency: string) => number | null): number {
  let total = 0;
  for (const r of rows) {
    const left = Math.max(r.amountMinor - r.takenMinor, 0);
    const egp = r.currency === 'EGP' ? left : toEgp(left, r.currency);
    if (egp !== null) total += egp;
  }
  return total;
}
/** The installment one slip line took, in EGP: an EGP advance carries it in `takenMinor`; an older one is the line's own amount in the slip currency. */
export function advanceLineEgp(l: Pick<SlipLine, 'amountMinor' | 'detail'>, slipCurrency: string, toEgp: (minor: number, currency: string) => number | null): number | null {
  if (l.detail.advanceCurrency === 'EGP') return Number(l.detail.takenMinor ?? l.amountMinor);
  return slipCurrency === 'EGP' ? l.amountMinor : toEgp(l.amountMinor, slipCurrency);
}
