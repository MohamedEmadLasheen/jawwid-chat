/**
 * PD-75: the pure rules of the books -- money parsing, the posting sides, the open-month rule, the pay matrix, CSV safety.
 */
import { CommErrorCode, CommError } from '@platform/errors';
import {
  canApprovePay,
  canSeeAnyMoney,
  canViewPay,
  csvCell,
  financeScope,
  firstOpenDay,
  formatMinor,
  parseDay,
  parseMinor,
  parseMonth,
  sidesFor,
  toUsdMinor,
  type FinanceViewer,
  type PaySubject,
} from '../../../src/finance/finance-rules';

const code = (fn: () => unknown): string => {
  try { fn(); return 'ok'; } catch (e) { return e instanceof CommError ? e.code : `other:${(e as Error).message}`; }
};

describe('money', () => {
  it('parses amounts to integer minor units and refuses anything else', () => {
    expect(parseMinor('1500.25')).toBe(150025n);
    expect(parseMinor('7')).toBe(700n);
    expect(parseMinor('0.5')).toBe(50n);
    for (const bad of ['0', '0.00', '-1', '1.234', '1,5', '', 'abc', null, undefined, '1e3', '9999999999999']) {
      expect(code(() => parseMinor(bad))).toBe(CommErrorCode.FINANCE_INVALID);
    }
  });
  it('formats minor units back, never through a float', () => {
    expect(formatMinor(150025n)).toBe('1500.25');
    expect(formatMinor(5n)).toBe('0.05');
    expect(formatMinor(-250n)).toBe('-2.50');
  });
  it('converts to USD at the fixed rates and at an EGP rate', () => {
    expect(toUsdMinor(36725n, 3.6725)).toBe(10000n); // 367.25 AED = 100.00 USD
    expect(toUsdMinor(37500n, 3.75)).toBe(10000n);
    expect(toUsdMinor(542570n, 54.257)).toBe(10000n); // 5425.70 EGP
    expect(toUsdMinor(10000n, 1)).toBe(10000n);
  });
  it('days and months are real', () => {
    expect(parseDay('2026-12-15')).toBe('2026-12-15');
    expect(code(() => parseDay('2026-02-30'))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(code(() => parseDay('15/12/2026'))).toBe(CommErrorCode.FINANCE_INVALID);
    expect(parseMonth('2026-12')).toBe('2026-12-01');
    expect(code(() => parseMonth('2026-13'))).toBe(CommErrorCode.FINANCE_INVALID);
  });
});

describe('a posting is money in or money out', () => {
  it('money in debits cash and credits the line; money out is the other way round', () => {
    expect(sidesFor('in')).toEqual({ cash: 'debit', line: 'credit' });
    expect(sidesFor('out')).toEqual({ cash: 'credit', line: 'debit' });
  });
});

describe('the next open month', () => {
  const locked = new Set(['2026-11-01', '2026-12-01']);
  it('keeps the day when its month is open', () => {
    expect(firstOpenDay('2027-01-09', locked)).toBe('2027-01-09');
    expect(firstOpenDay('2026-10-09', locked)).toBe('2026-10-09');
  });
  it('moves a day in a locked month to the first day of the next open month, across a year', () => {
    expect(firstOpenDay('2026-11-20', locked)).toBe('2027-01-01');
    expect(firstOpenDay('2026-12-31', locked)).toBe('2027-01-01');
  });
});

const viewer = (role: string, id: string, kinds: string[] = [], keys: string[] = []): FinanceViewer => ({
  staffId: id, role, managedKinds: new Set(kinds), departmentKeys: new Set(keys),
});
const person = (id: string, role: string, memberKind: string | null, manages = false): PaySubject => ({ staffId: id, role, memberKind, managesADepartment: manages });

describe('who sees what', () => {
  const owner = viewer('super_admin', 'owner');
  const salesManager = viewer('manager', 'sm', ['sales'], ['sales']);
  const opsManager = viewer('manager', 'om', ['operations'], ['operations']);
  const supervisor = viewer('admin', 'sup');
  const teachersManager = viewer('manager', 'tm', ['teachers'], ['teaching', 'supervision']);

  it('the owner sees every department; a manager only their own; a supervisor none', () => {
    expect(financeScope(owner).all).toBe(true);
    expect([...financeScope(salesManager).departmentKeys]).toEqual(['sales']);
    expect([...financeScope(teachersManager).departmentKeys].sort()).toEqual(['supervision', 'teaching']);
    expect(canSeeAnyMoney(supervisor)).toBe(false);
    // A manager of a department with no finance department (none mapped) sees nothing.
    expect(canSeeAnyMoney(viewer('manager', 'x', ['operations'], []))).toBe(false);
  });

  it('pay: own always; the owner everyone; a manager only people below them in their own department', () => {
    expect(canViewPay(supervisor, person('sup', 'admin', 'operations'))).toBe(true); // own
    expect(canViewPay(owner, person('anyone', 'admin', 'sales'))).toBe(true);
    expect(canViewPay(salesManager, person('rep', 'admin', 'sales'))).toBe(true);
    // not another department's people
    expect(canViewPay(salesManager, person('ops1', 'admin', 'operations'))).toBe(false);
    // not a manager beside them, not the owner above them
    expect(canViewPay(salesManager, person('om', 'manager', 'operations', true))).toBe(false);
    expect(canViewPay(opsManager, person('sm', 'manager', 'sales', true))).toBe(false);
    expect(canViewPay(salesManager, person('owner', 'super_admin', null))).toBe(false);
    // a manager is never read as "below" because a stale department row says so
    expect(canViewPay(salesManager, person('sm2', 'manager', 'sales', false))).toBe(false);
  });

  it('a supervisor sees nobody else\'s pay: not a peer, not their manager, not anyone', () => {
    expect(canViewPay(supervisor, person('peer', 'admin', 'operations'))).toBe(false);
    expect(canViewPay(supervisor, person('om', 'manager', 'operations', true))).toBe(false);
    expect(canViewPay(supervisor, person('owner', 'super_admin', null))).toBe(false);
    expect(canViewPay(viewer('specialist', 'sp'), person('peer', 'admin', 'sales'))).toBe(false);
  });

  it('nobody approves their own pay, not even the owner', () => {
    expect(canApprovePay(owner, person('owner', 'super_admin', null))).toBe(false);
    expect(canApprovePay(salesManager, person('sm', 'manager', 'sales', true))).toBe(false);
    expect(canApprovePay(supervisor, person('sup', 'admin', 'operations'))).toBe(false);
    expect(canApprovePay(owner, person('rep', 'admin', 'sales'))).toBe(true);
    expect(canApprovePay(salesManager, person('rep', 'admin', 'sales'))).toBe(true);
    expect(canApprovePay(salesManager, person('ops1', 'admin', 'operations'))).toBe(false);
  });
});

describe('csv safety', () => {
  it('quotes commas and quotes, and defuses spreadsheet formulas', () => {
    expect(csvCell('plain')).toBe('plain');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('+1')).toBe("'+1");
    expect(csvCell(null)).toBe('');
  });
});
