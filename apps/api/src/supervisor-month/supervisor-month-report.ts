import type { PerUsd } from '../payroll-engine/payroll-rules';
import {
  LENGTHS, TYPES, addTo, commissionOf, egpOf, lengthOf, netOf, supervisorOfPayment,
  type LearnerFacts, type Length, type Package, type PackageType, type PayRow,
} from './supervisor-month-rules';

/** PD-103: turns the month's rows into the list, the totals and each supervisor's page. Pure. */

export interface Money { byCurrency: Record<string, number>; egpMinor: number | null }
export interface Dept { id: string; kind: string; name: string }
export interface StaffEntry { name: string; department: Dept | null }
export interface OverdueRow {
  instalmentId: string;
  learnerId: string | null;
  childName: string | null;
  familyName: string | null;
  amountMinor: number;
  currency: string;
  dueOn: string;
  /** The student's CURRENT supervisor: what is owed now belongs to whoever has the student now. */
  supervisorId: string | null;
}

export interface TypeBlock { students: number; money: Money }
export interface StudentLine {
  learnerId: string | null;
  name: string;
  familyName: string | null;
  type: PackageType;
  subject: string;
  planMonths: number | null;
  lessonsIncluded: number | null;
  length: Length;
  commission: 'commission' | 'no_commission' | 'unknown' | null;
  amountMinor: number;
  currency: string;
  paidOn: string;
  /** The student subscribed in this month (false: an instalment of an earlier month's package). */
  counted: boolean;
  instalment: boolean;
}
export interface SubjectLine { subject: string; students: number; lengths: Record<Length, number> }
export interface OverdueStudent { learnerId: string | null; name: string; amountMinor: number; currency: string; dueOn: string }
export interface SupervisorDetail {
  staffId: string;
  name: string;
  department: Dept | null;
  total: Money;
  families: number;
  students: number;
  byType: Record<(typeof TYPES)[number], TypeBlock>;
  bySubject: SubjectLine[];
  instalments: { collected: Money & { payments: number }; overdue: { money: Money; students: OverdueStudent[] } };
  added: StudentLine[];
  studentLines: StudentLine[];
}
export interface ListRow {
  staffId: string;
  name: string;
  department: Dept | null;
  total: Money;
  new: number;
  renewal: number;
  returning: number;
  added: number;
}
export interface UndecidedItem {
  paymentId: string;
  source: 'payment' | 'stripe';
  reason: 'no_supervisor' | 'new_or_moved' | 'stripe_no_student';
  name: string | null;
  familyName: string | null;
  paidOn: string;
  amountMinor: number;
  currency: string;
  department: 'sales' | 'operations';
  /** A supervisor is known (the stored one) but the type cannot be told. */
  supervisorName: string | null;
}
export interface Report {
  rows: ListRow[];
  details: Map<string, SupervisorDetail>;
  total: { money: Money; new: number; renewal: number; returning: number; added: number };
  undecided: { money: Money; items: UndecidedItem[] };
  /** Every currency paid this month, across supervisors and the undecided list: the figure that must equal "الفلوس الداخلة". */
  paidByCurrency: Record<string, number>;
}

export interface ReportInput {
  month: string;
  /** The month's payments and matched Stripe charges, not voided. */
  rows: readonly PayRow[];
  packages: ReadonlyMap<string, Package>;
  facts: ReadonlyMap<string, LearnerFacts>;
  staff: ReadonlyMap<string, StaffEntry>;
  overdue: readonly OverdueRow[];
  perUsd: PerUsd;
  /** Whose supervisors the viewer may see: null = everyone (and every undecided payment). */
  scope: { departmentIds: ReadonlySet<string>; tags: readonly ('sales' | 'operations')[] } | null;
}

const money = (by: Record<string, number>, perUsd: PerUsd): Money => ({ byCurrency: { ...by }, egpMinor: egpOf(by, perUsd) });
const emptyLengths = (): Record<Length, number> => Object.fromEntries(LENGTHS.map((l) => [l, 0])) as Record<Length, number>;
const NOSUBJECT = '';

interface Acc {
  staffId: string;
  paid: Record<string, number>;
  typeStudents: Record<(typeof TYPES)[number], Set<string>>;
  typePaid: Record<(typeof TYPES)[number], Record<string, number>>;
  families: Set<string>;
  students: Set<string>;
  subjects: Map<string, { students: number; lengths: Record<Length, number> }>;
  collected: Record<string, number>;
  collectedPayments: number;
  added: StudentLine[];
  lines: Map<string, StudentLine>;
}

const newAcc = (staffId: string): Acc => ({
  staffId,
  paid: {},
  typeStudents: { new: new Set(), renewal: new Set(), returning: new Set(), added: new Set() },
  typePaid: { new: {}, renewal: {}, returning: {}, added: {} },
  families: new Set(),
  students: new Set(),
  subjects: new Map(),
  collected: {},
  collectedPayments: 0,
  added: [],
  lines: new Map(),
});

export function buildReport(input: ReportInput): Report {
  const { month, rows, packages, facts, staff, overdue, perUsd, scope } = input;
  const accs = new Map<string, Acc>();
  const accOf = (id: string): Acc => {
    let a = accs.get(id);
    if (!a) { a = newAcc(id); accs.set(id, a); }
    return a;
  };
  const inScopeStaff = (id: string): boolean => {
    if (!scope) return true;
    const d = staff.get(id)?.department ?? null;
    return d !== null && scope.departmentIds.has(d.id);
  };
  const inScopeTag = (t: 'sales' | 'operations'): boolean => !scope || scope.tags.includes(t);

  const paidByCurrency: Record<string, number> = {};
  const undecidedPaid: Record<string, number> = {};
  const items: UndecidedItem[] = [];
  const countedPackages = new Set<string>();

  for (const r of rows) {
    const net = netOf(r);
    const pkg = packages.get(r.packageKey);
    const sup = r.source === 'stripe' ? null : supervisorOfPayment(r, pkg, facts);
    const f = r.learnerId ? facts.get(r.learnerId) ?? null : null;
    const name = f?.name ?? r.childName;
    let reason: UndecidedItem['reason'] | null = null;
    if (r.source === 'stripe') reason = 'stripe_no_student';
    else if (!pkg || pkg.type === 'unknown') reason = 'new_or_moved';
    else if (sup === null) reason = 'no_supervisor';

    if (reason !== null || sup === null || !pkg) {
      // Needs a decision: shown to the viewer whose department the payment is tagged to (the super admin sees all).
      if (!inScopeTag(r.department)) continue;
      addTo(paidByCurrency, r.currency, net);
      addTo(undecidedPaid, r.currency, net);
      items.push({
        paymentId: r.paymentId, source: r.source, reason: reason ?? 'no_supervisor', name, familyName: f?.familyName ?? null,
        paidOn: r.paidOn, amountMinor: net, currency: r.currency, department: r.department,
        supervisorName: r.creditedSupervisorId ? staff.get(r.creditedSupervisorId)?.name ?? null : null,
      });
      continue;
    }
    if (!inScopeStaff(sup)) continue;
    addTo(paidByCurrency, r.currency, net);
    const a = accOf(sup);
    const type = pkg.type as (typeof TYPES)[number];
    addTo(a.paid, r.currency, net);
    addTo(a.typePaid[type], r.currency, net);
    if (r.instalment) { addTo(a.collected, r.currency, net); a.collectedPayments += 1; }

    const counted = pkg.firstPaidOn.slice(0, 7) === month;
    const lineKey = `${r.packageKey}|${r.currency}`;
    let line = a.lines.get(lineKey);
    if (!line) {
      line = {
        learnerId: r.learnerId, name: name ?? '', familyName: f?.familyName ?? null, type, subject: pkg.subject,
        planMonths: pkg.planMonths, lessonsIncluded: pkg.lessonsIncluded, length: lengthOf(pkg.planMonths),
        commission: pkg.isAdded ? commissionOf(pkg.planMonths, pkg.lessonsIncluded) : null,
        amountMinor: 0, currency: r.currency, paidOn: r.paidOn, counted, instalment: r.instalment,
      };
      a.lines.set(lineKey, line);
    }
    line.amountMinor += net;
    if (r.paidOn < line.paidOn) line.paidOn = r.paidOn;

    // The student is counted once, for the supervisor of the package's first payment, in the month of subscribing.
    if (counted && pkg.firstNetMinor > 0 && pkg.supervisorId === sup && !countedPackages.has(`${sup}|${r.packageKey}`)) {
      countedPackages.add(`${sup}|${r.packageKey}`);
      const who = r.learnerId ?? null;
      if (who) {
        a.typeStudents[type].add(who);
        a.students.add(who);
        if (f) a.families.add(f.familyId);
      }
      const subject = pkg.subject || NOSUBJECT;
      const s = a.subjects.get(subject) ?? { students: 0, lengths: emptyLengths() };
      s.students += 1;
      s.lengths[lengthOf(pkg.planMonths)] += 1;
      a.subjects.set(subject, s);
    }
  }

  // Overdue belongs to the student's current supervisor.
  const overdueOf = new Map<string, OverdueRow[]>();
  for (const o of overdue) {
    if (!o.supervisorId || !inScopeStaff(o.supervisorId)) continue;
    const list = overdueOf.get(o.supervisorId) ?? [];
    list.push(o);
    overdueOf.set(o.supervisorId, list);
    accOf(o.supervisorId);
  }

  const details = new Map<string, SupervisorDetail>();
  const list: ListRow[] = [];
  const totals = { new: 0, renewal: 0, returning: 0, added: 0 };
  const grandPaid: Record<string, number> = {};
  for (const a of accs.values()) {
    const entry = staff.get(a.staffId) ?? { name: '', department: null };
    const od = overdueOf.get(a.staffId) ?? [];
    const odBy: Record<string, number> = {};
    for (const o of od) addTo(odBy, o.currency, o.amountMinor);
    const byType = Object.fromEntries(TYPES.map((t) => [t, { students: a.typeStudents[t].size, money: money(a.typePaid[t], perUsd) }])) as Record<(typeof TYPES)[number], TypeBlock>;
    const lines = [...a.lines.values()].sort((x, y) => x.paidOn.localeCompare(y.paidOn) || x.name.localeCompare(y.name));
    const detail: SupervisorDetail = {
      staffId: a.staffId, name: entry.name, department: entry.department, total: money(a.paid, perUsd),
      families: a.families.size, students: a.students.size, byType,
      bySubject: [...a.subjects.entries()].map(([subject, v]) => ({ subject, ...v })).sort((x, y) => y.students - x.students || x.subject.localeCompare(y.subject)),
      instalments: {
        collected: { ...money(a.collected, perUsd), payments: a.collectedPayments },
        overdue: {
          money: money(odBy, perUsd),
          students: od.map((o) => ({ learnerId: o.learnerId, name: (o.learnerId ? facts.get(o.learnerId)?.name : null) ?? o.childName ?? o.familyName ?? '', amountMinor: o.amountMinor, currency: o.currency, dueOn: o.dueOn }))
            .sort((x, y) => x.dueOn.localeCompare(y.dueOn) || x.name.localeCompare(y.name)),
        },
      },
      added: lines.filter((l) => l.type === 'added'),
      studentLines: lines,
    };
    details.set(a.staffId, detail);
    const row: ListRow = {
      staffId: a.staffId, name: entry.name, department: entry.department, total: detail.total,
      new: byType.new.students, renewal: byType.renewal.students, returning: byType.returning.students, added: byType.added.students,
    };
    list.push(row);
    for (const t of TYPES) totals[t] += row[t];
    for (const [c, v] of Object.entries(a.paid)) addTo(grandPaid, c, v);
  }
  list.sort((x, y) => (y.total.egpMinor ?? 0) - (x.total.egpMinor ?? 0) || x.name.localeCompare(y.name));

  // The page total adds the rows as shown, so the rows and the total always agree.
  const totalMoney = money({ ...grandPaid }, perUsd);
  const egpSum = list.reduce<number | null>((s, r) => (s === null || r.total.egpMinor === null ? null : s + r.total.egpMinor), 0);
  const undecidedMoney = money(undecidedPaid, perUsd);
  const all: Record<string, number> = {};
  for (const [c, v] of Object.entries(grandPaid)) addTo(all, c, v);
  for (const [c, v] of Object.entries(undecidedPaid)) addTo(all, c, v);
  const allMoney = money(all, perUsd);
  allMoney.egpMinor = egpSum === null || undecidedMoney.egpMinor === null ? null : egpSum + undecidedMoney.egpMinor;
  void totalMoney;
  items.sort((x, y) => x.paidOn.localeCompare(y.paidOn) || x.paymentId.localeCompare(y.paymentId));
  return { rows: list, details, total: { money: allMoney, ...totals }, undecided: { money: undecidedMoney, items }, paidByCurrency };
}
