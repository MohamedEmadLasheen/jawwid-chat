/** PD-103: the supervisor month rules and report, pure. Fixed dates only (never "today + N"). */
import { buildReport, type OverdueRow, type StaffEntry } from '../../../src/supervisor-month/supervisor-month-report';
import {
  addMonthsDay, classifyPackages, commissionOf, egpOf, isReturning, lengthOf, perUsdFor,
  type LearnerFacts, type PayRow,
} from '../../../src/supervisor-month/supervisor-month-rules';

const A = 'aaaaaaaa-0000-0000-0000-00000000000a'; // supervisor A (operations)
const B = 'bbbbbbbb-0000-0000-0000-00000000000b'; // supervisor B (operations)
const S = 'cccccccc-0000-0000-0000-00000000000c'; // a Sales supervisor
const OPS = { id: 'dep-ops', kind: 'operations', name: 'Operations' };
const SALES = { id: 'dep-sales', kind: 'sales', name: 'Sales' };
const staff = new Map<string, StaffEntry>([
  [A, { name: 'Amal', department: OPS }],
  [B, { name: 'Basma', department: OPS }],
  [S, { name: 'Salma', department: SALES }],
]);
const perUsd = perUsdFor(50, { USD: 1, AED: 3.6725, SAR: 3.75 });

let n = 0;
const pay = (o: Partial<PayRow> & { learnerId?: string | null }): PayRow => {
  n += 1;
  return {
    source: 'payment', paymentId: `p${String(n).padStart(3, '0')}`, packageKey: `pay:p${n}`, familyId: 'f1', learnerId: 'l1', trialLessonId: null,
    childName: null, paidOn: '2027-03-10', amountMinor: 10000, refundedMinor: 0, currency: 'USD', department: 'operations',
    creditedSupervisorId: A, planMonths: 1, lessonsIncluded: null, addedSubjectId: null, addedSubjectName: null, groupName: null,
    instalment: false, ...o,
  };
};
const fact = (id: string, o: Partial<LearnerFacts> = {}): LearnerFacts => ({
  learnerId: id, name: `kid-${id}`, familyId: `fam-${id}`, familyName: `Fam ${id}`, mainSubject: 'Quran', trialOrigin: true,
  trialSupervisorId: S, carriedOver: false, loadedBefore: false, currentSupervisorId: B, ...o,
});
const facts = (...f: LearnerFacts[]) => new Map(f.map((x) => [x.learnerId, x]));
const none = () => null;
const run = (rows: PayRow[], fs: Map<string, LearnerFacts>, last: (l: string, d: string) => string | null = none, history: PayRow[] = rows, overdue: OverdueRow[] = [], scope = null as never) => {
  const packages = classifyPackages(history, fs, last);
  return { packages, report: buildReport({ month: '2027-03', rows, packages, facts: fs, staff, overdue, perUsd, scope }) };
};

describe('A. one month of absence, lengths and labels', () => {
  it('exactly one month after the last lesson is a returning student; a day less is a renewal', () => {
    expect(isReturning('2027-02-10', '2027-03-10')).toBe(true);
    expect(isReturning('2027-02-10', '2027-03-09')).toBe(false);
    expect(isReturning('2027-02-10', '2027-05-01')).toBe(true);
    expect(isReturning(null, '2027-03-10')).toBe(false);
  });
  it('a month is a calendar month: 31 January + 1 month is the last day of February', () => {
    expect(addMonthsDay('2027-01-31', 1)).toBe('2027-02-28');
    expect(isReturning('2027-01-31', '2027-02-28')).toBe(true);
    expect(isReturning('2027-01-31', '2027-02-27')).toBe(false);
  });
  it('lengths are 1, 2, 3, 6, 12 or other; commission from 3 months, none below or for single lessons', () => {
    expect([1, 2, 3, 6, 12, 4, null].map(lengthOf)).toEqual(['1', '2', '3', '6', '12', 'other', 'other']);
    expect(commissionOf(3, null)).toBe('commission');
    expect(commissionOf(12, 48)).toBe('commission');
    expect(commissionOf(2, null)).toBe('no_commission');
    expect(commissionOf(null, 1)).toBe('no_commission'); // a single lesson
    expect(commissionOf(null, null)).toBe('unknown');
  });
});

describe('B. who and what: the type of each package', () => {
  it('a trial student paying the first time is NEW, for the person who did the trial (not the current supervisor)', () => {
    const r = pay({ creditedSupervisorId: S });
    const { packages, report } = run([r], facts(fact('l1')));
    expect(packages.get(r.packageKey)!.type).toBe('new');
    expect(report.rows.map((x) => [x.name, x.new])).toEqual([['Salma', 1]]);
    expect(report.details.get(A)).toBeUndefined(); // the receiving Operations supervisor gets nothing
  });
  it('a new student whose payment stored nobody still counts for the trial supervisor (the trial record never changes)', () => {
    const r = pay({ creditedSupervisorId: null });
    const { report } = run([r], facts(fact('l1')));
    expect(report.rows[0]!.staffId).toBe(S);
    expect(report.undecided.items).toHaveLength(0);
  });
  it('a second package is a RENEWAL for whoever is stored on it, and a later move changes nothing', () => {
    const first = pay({ paidOn: '2027-01-05', creditedSupervisorId: S });
    const second = pay({ paidOn: '2027-03-10', creditedSupervisorId: A });
    const history = [first, second];
    // the student has since moved to B: currentSupervisorId says B, the stored one says A
    const { packages, report } = run([second], facts(fact('l1', { currentSupervisorId: B })), () => '2027-03-01', history);
    expect(packages.get(second.packageKey)!.type).toBe('renewal');
    expect(report.rows.map((x) => [x.name, x.renewal])).toEqual([['Amal', 1]]);
    expect(report.details.get(B)).toBeUndefined();
  });
  it('pays again one month or more after the last lesson: RETURNING; less: renewal', () => {
    const first = pay({ paidOn: '2027-01-05' });
    const back = pay({ paidOn: '2027-03-10' });
    expect(run([back], facts(fact('l1')), () => '2027-02-10', [first, back]).packages.get(back.packageKey)!.type).toBe('returning');
    expect(run([back], facts(fact('l1')), () => '2027-02-11', [first, back]).packages.get(back.packageKey)!.type).toBe('renewal');
  });
  it('a student moved from the old system is never new: its first Chat payment is a renewal', () => {
    const r = pay({});
    const f = fact('l1', { trialOrigin: false, carriedOver: true });
    expect(run([r], facts(f)).packages.get(r.packageKey)!.type).toBe('renewal');
    const loaded = fact('l1', { trialOrigin: false, loadedBefore: true });
    expect(run([r], facts(loaded)).packages.get(r.packageKey)!.type).toBe('renewal');
  });
  it('a hand-entered student with nothing carried over is not new: it waits under "needs a decision", with its money', () => {
    const r = pay({ amountMinor: 7000 });
    const { packages, report } = run([r], facts(fact('l1', { trialOrigin: false })));
    expect(packages.get(r.packageKey)!.type).toBe('unknown');
    expect(report.rows).toHaveLength(0);
    expect(report.undecided.items.map((x) => [x.reason, x.amountMinor])).toEqual([['new_or_moved', 7000]]);
    expect(report.total.money.byCurrency).toEqual({ USD: 7000 });
  });
  it('an added subject is never new, even for a first payment; it carries its subject, length and commission label', () => {
    const main = pay({ paidOn: '2027-01-05', packageKey: 'req:main' });
    const added = pay({ addedSubjectId: 'sub1', addedSubjectName: 'Arabic', planMonths: 3, packageKey: 'req:added' });
    const short = pay({ addedSubjectId: 'sub2', addedSubjectName: 'Maths', planMonths: 1, packageKey: 'req:short', amountMinor: 2000 });
    const single = pay({ addedSubjectId: 'sub3', addedSubjectName: 'Art', planMonths: null, lessonsIncluded: 1, packageKey: 'req:single', amountMinor: 500 });
    const rows = [added, short, single];
    const { packages, report } = run(rows, facts(fact('l1')), none, [main, ...rows]);
    expect([added, short, single].map((x) => packages.get(x.packageKey)!.type)).toEqual(['added', 'added', 'added']);
    const d = report.details.get(A)!;
    expect(d.added.map((x) => [x.subject, x.planMonths, x.commission])).toEqual([['Arabic', 3, 'commission'], ['Maths', 1, 'no_commission'], ['Art', null, 'no_commission']]);
    expect(d.byType.added.students).toBe(1); // one student, three added subjects
  });
  it('a multi-subject student: main renewal + added subject, counted once as a student, subjects listed by length', () => {
    const main0 = pay({ paidOn: '2027-01-05', packageKey: 'req:m0' });
    const main = pay({ packageKey: 'req:m1', planMonths: 6 });
    const added = pay({ addedSubjectId: 'sub1', addedSubjectName: 'Arabic', planMonths: 3, packageKey: 'req:a' });
    const { report } = run([main, added], facts(fact('l1')), none, [main0, main, added]);
    const d = report.details.get(A)!;
    expect(d.students).toBe(1);
    expect(d.byType.renewal.students).toBe(1);
    expect(d.byType.added.students).toBe(1);
    expect(d.bySubject.map((x) => [x.subject, x.lengths['6'], x.lengths['3']])).toEqual([['Arabic', 0, 1], ['Quran', 1, 0]]);
  });
  it('a lesson group place is another class: added, never new', () => {
    const g = pay({ groupName: 'Tajweed circle', planMonths: 1, packageKey: 'req:g' });
    expect(run([g], facts(fact('l1'))).packages.get(g.packageKey)!.type).toBe('added');
  });
});

describe('C. money: currencies, refunds, instalments, no supervisor', () => {
  it('AED plus USD: each currency as paid, then EGP at the month rate and the fixed AED rate', () => {
    const a = pay({ currency: 'AED', amountMinor: 1800000, creditedSupervisorId: S, learnerId: 'l1' });
    const u = pay({ currency: 'USD', amountMinor: 50000, creditedSupervisorId: S, learnerId: 'l2' });
    const { report } = run([a, u], facts(fact('l1'), fact('l2')));
    const m = report.rows[0]!.total;
    expect(m.byCurrency).toEqual({ AED: 1800000, USD: 50000 });
    // 18,000 AED = 4,901.22 USD -> 245,061 EGP at 50 ; 500 USD -> 25,000 EGP  (all in piastres)
    expect(m.egpMinor).toBe(Math.round((1800000 / 3.6725) * 50) + 50000 * 50);
    expect(egpOf({ AED: 3672 }, perUsdFor(null, { AED: 3.6725 }))).toBeNull(); // no month rate: never guessed
  });
  it('a refund is deducted; a fully refunded first payment is not a student', () => {
    const r = pay({ amountMinor: 10000, refundedMinor: 2500, creditedSupervisorId: S });
    const gone = pay({ amountMinor: 9000, refundedMinor: 9000, creditedSupervisorId: S, learnerId: 'l2' });
    const { report } = run([r, gone], facts(fact('l1'), fact('l2')));
    expect(report.rows[0]!.total.byCurrency).toEqual({ USD: 7500 });
    expect(report.rows[0]!.new).toBe(1);
  });
  it('an instalment paid next month: the student counts in the first month only; the money in the month it is paid', () => {
    const one = pay({ packageKey: 'plan:x', paidOn: '2027-02-20', instalment: true, creditedSupervisorId: S, amountMinor: 4000 });
    const two = pay({ packageKey: 'plan:x', paidOn: '2027-03-20', instalment: true, creditedSupervisorId: S, amountMinor: 4000 });
    const history = [one, two];
    const march = run([two], facts(fact('l1')), none, history).report;
    expect(march.rows[0]!.new).toBe(0);
    expect(march.rows[0]!.total.byCurrency).toEqual({ USD: 4000 });
    expect(march.details.get(S)!.instalments.collected.byCurrency).toEqual({ USD: 4000 });
    const feb = buildReport({ month: '2027-02', rows: [one], packages: classifyPackages(history, facts(fact('l1')), none), facts: facts(fact('l1')), staff, overdue: [], perUsd, scope: null });
    expect(feb.rows[0]!.new).toBe(1);
    const line = march.details.get(S)!.studentLines[0]!;
    expect([line.counted, line.instalment]).toEqual([false, true]);
  });
  it('two siblings: two students, one family', () => {
    const x = pay({ learnerId: 'l1', creditedSupervisorId: S, familyId: 'F' });
    const y = pay({ learnerId: 'l2', creditedSupervisorId: S, familyId: 'F' });
    const fs = facts(fact('l1', { familyId: 'F' }), fact('l2', { familyId: 'F' }));
    const d = run([x, y], fs).report.details.get(S)!;
    expect([d.students, d.families]).toEqual([2, 1]);
  });
  it('a payment with no supervisor is listed, and the page total still equals what was paid', () => {
    const ok = pay({ amountMinor: 10000, creditedSupervisorId: A, paidOn: '2027-03-11' });
    const first = pay({ paidOn: '2027-01-05', creditedSupervisorId: A });
    const orphan = pay({ amountMinor: 3000, creditedSupervisorId: null, learnerId: 'l2' });
    const stripe: PayRow = { ...pay({}), source: 'stripe', paymentId: 's1', packageKey: 'stripe:s1', learnerId: null, amountMinor: 5000, creditedSupervisorId: null };
    const fs = facts(fact('l1', { trialOrigin: false, carriedOver: true }), fact('l2', { trialOrigin: false, carriedOver: true, trialSupervisorId: null }));
    const { report } = run([ok, orphan, stripe], fs, none, [first, ok, orphan, stripe]);
    expect(report.undecided.items.map((i) => i.reason).sort()).toEqual(['no_supervisor', 'stripe_no_student']);
    expect(report.total.money.byCurrency).toEqual({ USD: 18000 });
    expect(report.paidByCurrency).toEqual({ USD: 18000 });
    expect(report.rows[0]!.total.byCurrency).toEqual({ USD: 10000 });
  });
  it('overdue instalments belong to the student\'s CURRENT supervisor', () => {
    const od: OverdueRow = { instalmentId: 'i1', learnerId: 'l1', childName: null, familyName: null, amountMinor: 3000, currency: 'USD', dueOn: '2027-03-05', supervisorId: B };
    const { report } = run([], facts(fact('l1')), none, [], [od]);
    const d = report.details.get(B)!;
    expect(d.instalments.overdue.money.byCurrency).toEqual({ USD: 3000 });
    expect(d.instalments.overdue.students.map((x) => x.name)).toEqual(['kid-l1']);
  });
});

describe('D. who sees which supervisors', () => {
  it('a department manager sees only the supervisors of their department and the undecided payments tagged to it', () => {
    const a = pay({ creditedSupervisorId: A, learnerId: 'l1' });
    const s = pay({ creditedSupervisorId: S, learnerId: 'l2', department: 'sales' });
    const orphanOps = pay({ creditedSupervisorId: null, learnerId: 'l3', department: 'operations' });
    const orphanSales = pay({ creditedSupervisorId: null, learnerId: 'l4', department: 'sales' });
    const fs = facts(fact('l1', { trialOrigin: false, carriedOver: true }), fact('l2'), fact('l3', { trialOrigin: false, carriedOver: true, trialSupervisorId: null }), fact('l4', { trialOrigin: false, carriedOver: true }));
    const rows = [a, s, orphanOps, orphanSales];
    const history = [pay({ paidOn: '2027-01-02', learnerId: 'l1' }), ...rows];
    const scope = { departmentIds: new Set([OPS.id]), tags: ['operations' as const] };
    const { report } = run(rows, fs, none, history, [], scope as never);
    expect(report.rows.map((r) => r.name)).toEqual(['Amal']);
    expect(report.undecided.items.map((i) => i.department)).toEqual(['operations']);
    const all = run(rows, fs, none, history).report;
    expect(all.rows.map((r) => r.name).sort()).toEqual(['Amal', 'Salma']);
  });
});
