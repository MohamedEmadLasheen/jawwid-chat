import {
  TABS, canApproveSalary, canEditSalary, canRecordFor, canSeeTab, canUnapproveSalary, rateDayFor, TAB_FINANCE_DEPARTMENT, tabsFor, type Payee, type TabViewer,
} from '../../../src/payroll-tabs/payroll-tabs-rules';

const owner: TabViewer = { staffId: 'owner', role: 'super_admin', managedKinds: new Set() };
const salesMgr: TabViewer = { staffId: 'sm', role: 'manager', managedKinds: new Set(['sales']) };
const opsMgr: TabViewer = { staffId: 'om', role: 'manager', managedKinds: new Set(['operations']) };
const teachersMgr: TabViewer = { staffId: 'tm', role: 'manager', managedKinds: new Set(['teachers']) };
const admin: TabViewer = { staffId: 'ad', role: 'admin', managedKinds: new Set() };
const member: Payee = { staffId: 'p1', role: 'admin', isManager: false, inTabDepartment: true };

describe('which tabs each role sees', () => {
  it.each([
    ['owner', owner, [...TABS]],
    ['sales manager', salesMgr, ['sales']],
    ['operations manager', opsMgr, ['operations', 'other']],
    ['teachers manager (supervision)', teachersMgr, ['supervision']],
    ['an admin', admin, []],
  ] as const)('%s', (_n, v, tabs) => {
    expect(tabsFor(v)).toEqual(tabs);
  });
  it('marketing is the owner\'s alone', () => {
    for (const v of [salesMgr, opsMgr, teachersMgr, admin]) expect(canSeeTab(v, 'marketing')).toBe(false);
    expect(canSeeTab(owner, 'marketing')).toBe(true);
  });
  it('a manager sees nothing of another department\'s tab', () => {
    expect(canSeeTab(salesMgr, 'operations')).toBe(false);
    expect(canSeeTab(opsMgr, 'sales')).toBe(false);
    expect(canSeeTab(teachersMgr, 'other')).toBe(false);
  });
});

describe('who may record a salary for whom', () => {
  it('a manager records for a non-manager member of their own tab only', () => {
    expect(canRecordFor(salesMgr, 'sales', member)).toBe(true);
    expect(canRecordFor(salesMgr, 'operations', member)).toBe(false);
    expect(canRecordFor(salesMgr, 'sales', { ...member, inTabDepartment: false })).toBe(false);
  });
  it('a manager\'s own row, and any other manager\'s, is the owner\'s to enter', () => {
    expect(canRecordFor(salesMgr, 'sales', { ...member, staffId: 'sm', role: 'manager', isManager: true })).toBe(false);
    expect(canRecordFor(salesMgr, 'sales', { ...member, staffId: 'sm' })).toBe(false);
    expect(canRecordFor(salesMgr, 'sales', { ...member, role: 'manager', isManager: true })).toBe(false);
    expect(canRecordFor(owner, 'sales', { ...member, staffId: 'sm', role: 'manager', isManager: true })).toBe(true);
  });
  it('the owner records for their departments\' people, and on marketing for anyone or a typed name', () => {
    expect(canRecordFor(owner, 'operations', member)).toBe(true);
    expect(canRecordFor(owner, 'operations', { ...member, inTabDepartment: false })).toBe(false);
    expect(canRecordFor(owner, 'marketing', { staffId: null, role: null, isManager: false, inTabDepartment: false })).toBe(true);
    expect(canRecordFor(salesMgr, 'marketing', member)).toBe(false);
  });
});

describe('approval and editing', () => {
  it('only the owner approves, and never their own pay', () => {
    expect(canApproveSalary(owner, 'p1')).toBe(true);
    expect(canApproveSalary(owner, 'owner')).toBe(false);
    expect(canApproveSalary(salesMgr, 'p1')).toBe(false);
  });
  it('an approved row cannot be edited by anyone; an entered row by the owner or its own manager', () => {
    expect(canEditSalary(owner, 'sales', 'approved', 'sm')).toBe(false);
    expect(canEditSalary(salesMgr, 'sales', 'approved', 'sm')).toBe(false);
    expect(canEditSalary(salesMgr, 'sales', 'entered', 'sm')).toBe(true);
    expect(canEditSalary(salesMgr, 'sales', 'entered', 'owner')).toBe(false);
    expect(canEditSalary(opsMgr, 'sales', 'entered', 'om')).toBe(false);
    expect(canEditSalary(owner, 'marketing', 'entered', 'sm')).toBe(true);
  });
});

describe('un-approve and the finance department of each tab', () => {
  it('only the owner, and only an approved row', () => {
    expect(canUnapproveSalary(owner, 'approved')).toBe(true);
    expect(canUnapproveSalary(owner, 'entered')).toBe(false);
    for (const v of [salesMgr, opsMgr, teachersMgr, admin]) expect(canUnapproveSalary(v, 'approved')).toBe(false);
  });
  it('marketing is its own department line, never Sales', () => {
    expect(TAB_FINANCE_DEPARTMENT.marketing).toBe('marketing');
    expect(TAB_FINANCE_DEPARTMENT).toEqual({ sales: 'sales', operations: 'operations', supervision: 'supervision', marketing: 'marketing' });
  });
});

describe('rateDayFor', () => {
  it('reads the rate on today within the month, on the last day once it is over', () => {
    expect(rateDayFor('2026-12-01', '2026-12-17')).toBe('2026-12-17');
    expect(rateDayFor('2026-11-01', '2026-12-17')).toBe('2026-11-30');
    expect(rateDayFor('2027-02-01', '2026-12-17')).toBe('2026-12-17');
  });
});
