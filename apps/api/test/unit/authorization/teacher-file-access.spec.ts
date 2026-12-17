/**
 * PD-10: the whole Teacher File access matrix, every role against every
 * relation to the Teachers department. DB-free: the relation is an input.
 */
import { decideTeacherFileAccess, type TeachersDepartmentRole } from '@platform/teacher-file-policy';
import type { Actor } from '@platform/types';
import { StaffRole } from '@communication/contracts/vocab';

const ORG = '11111111-1111-4111-8111-111111111111';
const OTHER_ORG = '22222222-2222-4222-8222-222222222222';

const staff = (role: string, over: Partial<Actor> = {}): Actor => ({
  actorId: 'a', kind: 'staff', displayName: 'x', locale: 'ar', isActive: true,
  staffRole: role as Actor['staffRole'], organizationId: ORG, ...over,
});

const NONE = { canView: false, canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, recordsReader: false };
const READ_WRITE = { canView: true, canEditPersonal: false, canWriteSupervision: true, canViewFinance: false, recordsReader: false };
// PD-43 N2 (owner 2026-10-27, "Full teacher finance"): the Teachers manager holds payroll too.
const MANAGER = { canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false };
const OWNER = { canView: true, canEditPersonal: true, canWriteSupervision: true, canViewFinance: true, recordsReader: false };
// Owner 2026-12-17: Operations and Sales read the list and the file -- `canView` stays false, so no route that is not
// deliberately open to them (evaluations, deletion requests, search) opens, and they never write or see pay.
const READER = { canView: false, canEditPersonal: false, canWriteSupervision: false, canViewFinance: false, recordsReader: true };

const decide = (actor: Actor, rel: TeachersDepartmentRole, org = ORG) =>
  decideTeacherFileAccess(actor, { organizationId: org, teachersDepartmentRole: rel });

describe('PD-10 Teacher File access', () => {
  it('the super admin has everything, finance included, whatever the relation', () => {
    for (const rel of ['manager', 'member', null] as const) {
      expect(decide(staff(StaffRole.SUPER_ADMIN), rel)).toEqual(OWNER);
    }
  });

  it('the Teachers manager reads, edits personal info, writes the timeline and holds payroll (PD-43 N2)', () => {
    expect(decide(staff(StaffRole.MANAGER), 'manager')).toEqual(MANAGER);
  });

  it.each([StaffRole.ADMIN, StaffRole.COVERAGE])('a Teachers-department %s member reads and writes the timeline only', (role) => {
    expect(decide(staff(role), 'member')).toEqual(READ_WRITE);
  });

  it('no relation to the Teachers department means nothing, for every non-owner role', () => {
    for (const role of Object.values(StaffRole).filter((r) => r !== StaffRole.SUPER_ADMIN)) {
      expect({ role, access: decide(staff(role), null) }).toEqual({ role, access: NONE });
    }
  });

  it('a relation never upgrades a role it does not fit (stale or forged rows are harmless)', () => {
    expect(decide(staff(StaffRole.ADMIN), 'manager')).toEqual(NONE);
    expect(decide(staff(StaffRole.MANAGER), 'member')).toEqual(NONE);
    for (const role of [StaffRole.FINANCE, StaffRole.TECHNICAL, StaffRole.ACADEMIC]) {
      expect(decide(staff(role), 'member')).toEqual(NONE);
      expect(decide(staff(role), 'manager')).toEqual(NONE);
    }
  });

  it('teachers and parents get nothing, even with a forged relation', () => {
    for (const kind of ['teacher', 'contact', 'system'] as const) {
      for (const rel of ['manager', 'member', null] as const) {
        expect(decide(staff(StaffRole.SUPER_ADMIN, { kind }), rel)).toEqual(NONE);
      }
    }
  });

  it('an inactive actor, an actor without an organization, or another tenant gets nothing', () => {
    expect(decide(staff(StaffRole.SUPER_ADMIN, { isActive: false }), null)).toEqual(NONE);
    expect(decide(staff(StaffRole.SUPER_ADMIN, { organizationId: undefined }), null)).toEqual(NONE);
    expect(decide(staff(StaffRole.SUPER_ADMIN), null, OTHER_ORG)).toEqual(NONE);
    expect(decide(staff(StaffRole.MANAGER), 'manager', OTHER_ORG)).toEqual(NONE);
  });

  describe('Operations and Sales (owner 2026-12-17)', () => {
    const asClerk = (actor: Actor, rel: 'manager' | 'member' | null, org = ORG) =>
      decideTeacherFileAccess(actor, { organizationId: org, teachersDepartmentRole: null, recordsDepartmentRole: rel });

    it('a manager and a member read the file and nothing else: no edit, no write, no pay', () => {
      expect(asClerk(staff(StaffRole.MANAGER), 'manager')).toEqual(READER);
      for (const role of [StaffRole.ADMIN, StaffRole.COVERAGE]) expect(asClerk(staff(role), 'member')).toEqual(READER);
    });

    it('the role is re-checked: a stale or forged relation grants nothing', () => {
      expect(asClerk(staff(StaffRole.ADMIN), 'manager')).toEqual(NONE);
      expect(asClerk(staff(StaffRole.MANAGER), 'member')).toEqual(NONE);
      for (const role of [StaffRole.FINANCE, StaffRole.TECHNICAL, StaffRole.ACADEMIC]) expect(asClerk(staff(role), 'member')).toEqual(NONE);
      expect(asClerk(staff(StaffRole.MANAGER), null)).toEqual(NONE);
    });

    it('another tenant, an inactive account or a non-staff actor gets nothing', () => {
      expect(asClerk(staff(StaffRole.MANAGER), 'manager', OTHER_ORG)).toEqual(NONE);
      expect(asClerk(staff(StaffRole.MANAGER, { isActive: false }), 'manager')).toEqual(NONE);
      expect(asClerk(staff(StaffRole.MANAGER, { kind: 'teacher' }), 'manager')).toEqual(NONE);
    });

    it('the Teachers department wins when someone is in both: their rights are whole, not narrowed', () => {
      const both = decideTeacherFileAccess(staff(StaffRole.MANAGER), { organizationId: ORG, teachersDepartmentRole: 'manager', recordsDepartmentRole: 'member' });
      expect(both).toEqual(MANAGER);
    });
  });
});
