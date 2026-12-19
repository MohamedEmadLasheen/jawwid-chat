import { invalid } from '../finance/finance-rules';

/**
 * PD-75 payroll tabs: the pure rules (no database), so the whole who-sees-what matrix is unit-testable.
 *
 *  - Four pay tabs hold salaries per person (sales, operations, supervision, marketing); the fifth, "other", records expenses into the
 *    existing expenses ledger. The sixth tab, teacher pay, is the old PD-18 screen and is not part of this module.
 *  - A manager (PD-86: whoever is set as the manager of a department, whatever their staff role) sees and edits only the tab(s) of the
 *    department they manage, and only the people of that department. Marketing is the owner's alone.
 *  - A manager's own salary row, and any other manager's, is entered by the owner only, and is never shown to a manager.
 *  - Flow: entered -> approved by the owner (never by the person paid) -> read-only.
 */
export const PAY_TABS = ['sales', 'operations', 'supervision', 'marketing'] as const;
export type PayTab = (typeof PAY_TABS)[number];
export const TABS = [...PAY_TABS, 'other'] as const;
export type Tab = (typeof TABS)[number];

/** The organization department kind whose manager runs a tab; null: nobody but the owner. */
export const TAB_DEPARTMENT_KIND: Readonly<Record<Tab, 'sales' | 'operations' | 'teachers' | null>> = {
  sales: 'sales', operations: 'operations', supervision: 'teachers', marketing: null, other: 'operations',
};
/** The finance department an approved salary of a tab counts under in نتيجة الشهر. Marketing is its own department line (the owner's decision): it is not counted under Sales. */
export const TAB_FINANCE_DEPARTMENT: Readonly<Record<PayTab, string>> = {
  sales: 'sales', operations: 'operations', supervision: 'supervision', marketing: 'marketing',
};
/** The money lines the "other expenses" tab may record (rent, maintenance, entertainment, and the catch-all line). */
export const OTHER_EXPENSE_LINES: readonly string[] = ['office_rent', 'maintenance', 'entertainment', 'other_expenses'];

export interface TabViewer {
  staffId: string;
  role: string;
  /** Organization department kinds the viewer manages (empty unless the manager of a department). */
  managedKinds: ReadonlySet<string>;
  /** PD-86: organization department kinds the viewer belongs to as a member (a Teachers member reads and edits the teachers' payroll). */
  memberKinds?: ReadonlySet<string>;
}

export interface Payee {
  staffId: string | null;
  role: string | null;
  /** The viewer's payee is the manager of the tab's department (or any manager) */
  isManager: boolean;
  /** Belongs, as a member, to the department of the tab's kind. */
  inTabDepartment: boolean;
}

export const isTab = (v: unknown): v is Tab => typeof v === 'string' && (TABS as readonly string[]).includes(v);
export const isPayTab = (v: unknown): v is PayTab => typeof v === 'string' && (PAY_TABS as readonly string[]).includes(v);

export function parseTab(v: unknown): Tab {
  if (isTab(v)) return v;
  throw invalid('tab must be sales, operations, supervision, marketing or other');
}
export function parsePayTab(v: unknown): PayTab {
  if (isPayTab(v)) return v;
  throw invalid('tab must be sales, operations, supervision or marketing');
}

export const isOwner = (v: TabViewer) => v.role === 'super_admin';

/** The manager of at least one department (never the owner). */
export const isDepartmentManager = (v: TabViewer) => !isOwner(v) && v.managedKinds.size > 0;
/** A member of a Teachers Supervision department (its manager or any other member). */
export const inTeachersDepartment = (v: TabViewer) => !isOwner(v) && (v.managedKinds.has('teachers') || v.memberKinds?.has('teachers') === true);

/** The tabs this person sees: the owner all five; a manager the tabs of the department they manage; everyone else none (a Teachers member has the engine's teachers payroll, not a PD-75 tab). */
export function tabsFor(v: TabViewer): Tab[] {
  if (isOwner(v)) return [...TABS];
  if (!isDepartmentManager(v)) return [];
  return TABS.filter((t) => {
    const k = TAB_DEPARTMENT_KIND[t];
    return k !== null && v.managedKinds.has(k);
  });
}
export const canSeeTab = (v: TabViewer, t: Tab) => tabsFor(v).includes(t);

/** The owner records anywhere; a manager records on their own tabs. */
export const canRecordOnTab = (v: TabViewer, t: Tab) => canSeeTab(v, t);

/**
 * May `viewer` record a salary for `payee` on `tab`? The owner: anyone of that tab (a department's members or its manager; on marketing
 * any staff member or a typed name). A manager: only a non-manager member of their own department, never themselves.
 */
export function canRecordFor(viewer: TabViewer, tab: PayTab, payee: Payee): boolean {
  if (!canRecordOnTab(viewer, tab)) return false;
  if (isOwner(viewer)) {
    if (tab === 'marketing') return true;
    return payee.staffId !== null && payee.inTabDepartment;
  }
  if (payee.staffId === null || payee.staffId === viewer.staffId) return false;
  if (payee.isManager || payee.role === 'super_admin' || payee.role === 'manager') return false;
  return payee.inTabDepartment;
}

/** Only the owner un-approves an approved salary (with a reason; the service and the database both check). */
export const canUnapproveSalary = (v: TabViewer, status: string) => isOwner(v) && status === 'approved';

/** Only the owner approves, and never their own pay. */
export function canApproveSalary(viewer: TabViewer, payeeStaffId: string | null): boolean {
  return isOwner(viewer) && viewer.staffId !== payeeStaffId;
}

/** A salary can be changed or removed while it is only entered: by the owner, or by the manager of its tab who entered it. */
export function canEditSalary(viewer: TabViewer, tab: PayTab, status: string, enteredBy: string): boolean {
  if (status !== 'entered') return false;
  if (isOwner(viewer)) return true;
  return canSeeTab(viewer, tab) && enteredBy === viewer.staffId;
}

/** The first and last day of a month "YYYY-MM-01" and the day to read the rate on: today, or the month's last day if it is over. */
export function rateDayFor(first: string, today: string): string {
  const [y, m] = first.split('-').map(Number) as [number, number];
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const end = `${first.slice(0, 8)}${String(last).padStart(2, '0')}`;
  return today < end ? today : end;
}
