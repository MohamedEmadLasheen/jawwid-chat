/**
 * Seating a manager on a department (Admin Web: Organization -> "Assign manager",
 * POST /org/departments with managerId). DB-free: what the SEAT gives the account,
 * through the same pure functions the database mirrors (legacyBundle / chat.staff_access_profile)
 * and the policy the staff-accounts service asks.
 *
 *   - A manager-tier account that runs NO department holds no staff-account key,
 *     so it cannot create anyone.
 *   - The same account seated as the manager of Operations, Sales or Teachers holds
 *     staff_accounts.create / .view / .manage, and may then create a SPECIALIST in
 *     that department -- and only that one (PD-40 S1: never a supervisor or a
 *     manager, never another department).
 *   - The seat is by relation: a manager only LISTED as a department member, or a
 *     non-manager tier seated as the manager, gets nothing.
 *   - Only the super admin may seat a manager (authorization.canManageDepartments).
 * The SQL side (the unique one-department-per-manager index, the manager-role
 * trigger, the audit row) is the database's; see test/integration.
 */
import { StaffRole } from '@communication/contracts/vocab';
import { legacyBundle, legacyTierOf, NO_PLACEMENT, type DepartmentKind, type StaffPlacement } from '@platform/permissions/legacy-bundles';
import { decideStaffAccountCreate, type StaffAccountStanding } from '@platform/staff-account-policy';
import { PERMISSIONS } from '@platform/permissions/catalogue';
import { admin, authzWithOnDuty, parent } from '../../support/fixtures';

const ORG = parent().organizationId!;
const KINDS: DepartmentKind[] = ['operations', 'sales', 'teachers'];
const STAFF_KEYS = ['staff_accounts.create', 'staff_accounts.manage', 'staff_accounts.view'];
const seat = (kind: DepartmentKind): StaffPlacement => ({ kind, position: 'manager' });
const held = (role: string, placement: StaffPlacement) => legacyBundle(legacyTierOf(role), placement);

describe('what seating a manager on a department gives the account', () => {
  it.each(KINDS)('a manager seated on %s holds the three staff-account keys; unseated, none', (kind) => {
    for (const key of STAFF_KEYS) {
      expect(held(StaffRole.MANAGER, NO_PLACEMENT).has(key)).toBe(false);
      expect(held(StaffRole.MANAGER, seat(kind)).has(key)).toBe(true);
    }
  });

  it.each(KINDS)('the seat works by relation: listed as a %s member, or another tier seated, gives nothing', (kind) => {
    expect(held(StaffRole.MANAGER, { kind, position: 'member' }).has('staff_accounts.create')).toBe(false);
    for (const role of [StaffRole.ADMIN, StaffRole.COVERAGE, 'specialist']) {
      expect(held(role, seat(kind)).has('staff_accounts.create')).toBe(false);
    }
  });

  it('the staff-account keys are not something a role can hand out: the seat is the only way a manager gets them', () => {
    for (const key of STAFF_KEYS) expect(PERMISSIONS.find((p) => p.key === key)?.inRoles).toBe(false);
  });
});

describe('what the seated manager may then create', () => {
  const standing = (dept: string | null, kind: DepartmentKind | null): StaffAccountStanding => ({
    managedDepartmentId: dept,
    permissions: held(StaffRole.MANAGER, kind ? seat(kind) : NO_PLACEMENT),
  });
  const mgr = admin('seated-mgr', StaffRole.MANAGER);
  const create = (s: StaffAccountStanding, tier: string, dept: string | null) => decideStaffAccountCreate(mgr, s, { tier, departmentId: dept }).allowed;

  it.each(KINDS)('in %s: a specialist or a supervisor in their own department only, never a manager (owner 2026-12-02)', (kind) => {
    const s = standing(`dept-${kind}`, kind);
    for (const tier of ['specialist', 'admin', 'coverage']) {
      expect({ tier, own: create(s, tier, `dept-${kind}`) }).toEqual({ tier, own: true });
      expect({ tier, other: create(s, tier, 'dept-other') }).toEqual({ tier, other: false });
      expect({ tier, none: create(s, tier, null) }).toEqual({ tier, none: false });
    }
    expect(create(s, 'manager', `dept-${kind}`)).toBe(false);
  });

  it('not before the seat: the same account, running no department, creates nobody', () => {
    expect(create(standing(null, null), 'specialist', 'dept-sales')).toBe(false);
    expect(create(standing(null, 'sales'), 'specialist', 'dept-sales')).toBe(false);
  });
});

describe('who may seat a manager', () => {
  const authz = authzWithOnDuty();
  it.each([StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.COVERAGE, StaffRole.FINANCE])('%s may not', (role) => {
    expect(authz.canManageDepartments(admin('x', role), { organizationId: ORG }).allowed).toBe(false);
  });
  it('the super admin may', () => {
    expect(authz.canManageDepartments(admin('owner', StaffRole.SUPER_ADMIN), { organizationId: ORG }).allowed).toBe(true);
  });
});
