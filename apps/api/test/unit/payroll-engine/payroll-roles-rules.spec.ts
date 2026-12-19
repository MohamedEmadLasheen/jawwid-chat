import {
  canApprove, canApproveDepartment, canInputFor, canSeeDept, canSeePayee, canSubmitDepartment, canWithdrawSubmission, deptsFor, inputsOpen, slipStatus,
  type EngineViewer,
} from '../../../src/payroll-engine/payroll-rules';
import { legacyBundle } from '../../../src/platform/permissions/legacy-bundles';
import { inTeachersDepartment, isDepartmentManager, tabsFor, type TabViewer } from '../../../src/payroll-tabs/payroll-tabs-rules';

/**
 * PD-86: the access matrix of payroll by department, role x department x action, as pure rules (no database).
 * Roles: the owner; the manager of Operations / Sales / Teachers; a member of Teachers (any staff role); a member of another department; a manager of
 * a custom department (no pay department).
 */
const set = (...k: string[]) => new Set(k);
const owner: EngineViewer = { staffId: 'owner', role: 'super_admin', managedKinds: set() };
const opsMgr: EngineViewer = { staffId: 'om', role: 'manager', managedKinds: set('operations') };
const salesMgr: EngineViewer = { staffId: 'sm', role: 'manager', managedKinds: set('sales') };
const teachersMgr: EngineViewer = { staffId: 'tm', role: 'manager', managedKinds: set('teachers') };
const teachersAdmin: EngineViewer = { staffId: 'ta', role: 'admin', managedKinds: set(), memberKinds: set('teachers') };
const teachersCoverage: EngineViewer = { staffId: 'tc', role: 'coverage', managedKinds: set(), memberKinds: set('teachers') };
const salesAdmin: EngineViewer = { staffId: 'sa', role: 'admin', managedKinds: set(), memberKinds: set('sales') };
const customMgr: EngineViewer = { staffId: 'cm', role: 'manager', managedKinds: set('general:finance') };

const staffRow = { staffId: 'p1', role: 'admin', isManager: false };
const managerRow = { staffId: 'om', role: 'manager', isManager: true };

describe('which payroll departments each person sees', () => {
  it.each([
    ['owner', owner, ['teaching', 'sales', 'operations', 'supervision', 'marketing']],
    ['operations manager', opsMgr, ['operations']],
    ['sales manager', salesMgr, ['sales']],
    ['teachers manager', teachersMgr, ['teaching', 'supervision']],
    ['teachers member (admin)', teachersAdmin, ['teaching']],
    ['teachers member (coverage)', teachersCoverage, ['teaching']],
    ['a member of Sales', salesAdmin, []],
    ['the manager of a custom department', customMgr, []],
  ])('%s', (_n, v, expected) => {
    expect(deptsFor(v)).toEqual(expected);
  });

  it('marketing is the owner\'s alone; the supervision team\'s own pay is never a member\'s', () => {
    for (const v of [opsMgr, salesMgr, teachersMgr, teachersAdmin, salesAdmin]) expect(canSeeDept(v, 'marketing')).toBe(false);
    expect(canSeeDept(teachersAdmin, 'supervision')).toBe(false);
    expect(canSeeDept(teachersMgr, 'supervision')).toBe(true);
  });

  it('the PD-75 tab rules agree: a manager of any staff role has their tabs; a Teachers member has none (the engine alone)', () => {
    const asTab = (v: EngineViewer): TabViewer => v;
    expect(tabsFor(asTab({ ...opsMgr, role: 'admin' }))).toEqual(['operations', 'other']);
    expect(tabsFor(asTab(teachersAdmin))).toEqual([]);
    expect(isDepartmentManager(asTab(teachersAdmin))).toBe(false);
    expect(inTeachersDepartment(asTab(teachersAdmin))).toBe(true);
    expect(inTeachersDepartment(asTab(teachersMgr))).toBe(true);
    expect(inTeachersDepartment(asTab(salesAdmin))).toBe(false);
    expect(inTeachersDepartment(asTab(owner))).toBe(false);
  });
});

describe('who enters inputs (KPI, bonus, reward, deduction, advance, any line)', () => {
  it('the owner for everyone; a manager for their department\'s people, never for themself or another manager', () => {
    expect(canInputFor(owner, 'operations', managerRow)).toBe(true);
    expect(canInputFor(opsMgr, 'operations', staffRow)).toBe(true);
    expect(canInputFor(opsMgr, 'operations', { staffId: 'om', role: 'manager', isManager: true })).toBe(false);
    expect(canInputFor(opsMgr, 'operations', { staffId: 'x', role: 'admin', isManager: true })).toBe(false);
    expect(canInputFor(opsMgr, 'sales', staffRow)).toBe(false);
  });
  it('every Teachers member enters the teachers\' pay; only the manager enters the supervision team\'s', () => {
    for (const v of [teachersMgr, teachersAdmin, teachersCoverage]) expect(canInputFor(v, 'teaching', { staffId: null, role: null })).toBe(true);
    expect(canInputFor(teachersAdmin, 'supervision', staffRow)).toBe(false);
    expect(canInputFor(teachersMgr, 'supervision', staffRow)).toBe(true);
    expect(canInputFor(teachersMgr, 'supervision', { staffId: 'tm', role: 'manager', isManager: true })).toBe(false);
    expect(canInputFor(salesAdmin, 'teaching', { staffId: null, role: null })).toBe(false);
  });
});

describe('who sees a person\'s payslip at all (a refusal reads as 404)', () => {
  it('the owner everyone; a manager their department\'s non-managers; never their own, never another manager', () => {
    expect(canSeePayee(owner, 'operations', managerRow, false)).toBe(true);
    expect(canSeePayee(opsMgr, 'operations', staffRow, true)).toBe(true);
    expect(canSeePayee(opsMgr, 'operations', staffRow, false)).toBe(false); // another department of the same kind
    expect(canSeePayee(opsMgr, 'operations', managerRow, true)).toBe(false); // their own pay
    expect(canSeePayee(opsMgr, 'operations', { staffId: 'other', role: 'manager', isManager: true }, true)).toBe(false);
    expect(canSeePayee(opsMgr, 'sales', staffRow, true)).toBe(false);
  });
  it('a Teachers member sees every teacher; a member of another department sees nobody', () => {
    expect(canSeePayee(teachersAdmin, 'teaching', { staffId: null, role: null }, false)).toBe(true);
    expect(canSeePayee(salesAdmin, 'teaching', { staffId: null, role: null }, false)).toBe(false);
    expect(canSeePayee(teachersAdmin, 'supervision', staffRow, true)).toBe(false);
  });
});

describe('submit, withdraw, approve', () => {
  it('only the manager of that department submits; the owner never submits to themself', () => {
    expect(canSubmitDepartment(opsMgr, ['d-ops'], 'd-ops')).toBe(true);
    expect(canSubmitDepartment(opsMgr, ['d-ops'], 'd-sales')).toBe(false);
    expect(canSubmitDepartment(owner, [], 'd-ops')).toBe(false);
    expect(canSubmitDepartment(teachersAdmin, [], 'd-teachers')).toBe(false);
  });
  it('the manager withdraws until the owner approves; the owner can send it back before approval', () => {
    expect(canWithdrawSubmission(opsMgr, true, 'submitted', false)).toBe(true);
    expect(canWithdrawSubmission(opsMgr, true, 'submitted', true)).toBe(false);
    expect(canWithdrawSubmission(opsMgr, true, 'approved', false)).toBe(false);
    expect(canWithdrawSubmission(opsMgr, false, 'submitted', false)).toBe(false);
    expect(canWithdrawSubmission(owner, false, 'submitted', true)).toBe(true);
    expect(canWithdrawSubmission(owner, false, 'approved', false)).toBe(false);
  });
  it('only the owner approves, a department or a slip, and never their own pay', () => {
    for (const v of [opsMgr, salesMgr, teachersMgr, teachersAdmin, salesAdmin]) {
      expect(canApproveDepartment(v)).toBe(false);
      expect(canApprove(v, 'p1')).toBe(false);
    }
    expect(canApproveDepartment(owner)).toBe(true);
    expect(canApprove(owner, 'p1')).toBe(true);
    expect(canApprove(owner, 'owner')).toBe(false);
  });
  it('a submitted department locks the manager\'s inputs; the owner still edits', () => {
    expect(inputsOpen(opsMgr, false)).toBe(true);
    expect(inputsOpen(opsMgr, true)).toBe(false);
    expect(inputsOpen(teachersAdmin, true)).toBe(false);
    expect(inputsOpen(owner, true)).toBe(true);
  });
  it('the state of a month: the frozen slip wins, then submitted, then draft', () => {
    expect(slipStatus(null, false)).toBe('draft');
    expect(slipStatus(null, true)).toBe('submitted');
    expect(slipStatus('approved', true)).toBe('approved');
    expect(slipStatus('paid', false)).toBe('paid');
  });
});

describe('the route layer in front of the payroll routes admits every person the rules admit', () => {
  it('a Teachers supervisor (admin / coverage member) has chat.use but not org.view: the payroll routes ask chat.use', () => {
    const member = legacyBundle('supervisor', { kind: 'teachers', position: 'member' } as never);
    expect(member.has('chat.use')).toBe(true);
    expect(member.has('org.view')).toBe(false);
    for (const kind of ['operations', 'sales', 'teachers'] as const) expect(legacyBundle('manager', { kind, position: 'manager' } as never).has('chat.use')).toBe(true);
  });
});
