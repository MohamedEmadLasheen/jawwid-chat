/**
 * PD-43: who may add a teacher, which supervisor they may name, and who may
 * offboard one -- every role against every relation to the Teachers
 * department. DB-free: the relation is an input. The database repeats the
 * same rule in chat.create_teacher (pd043-teacher-onboarding.spec.ts).
 *
 *   Q1 (owner 2026-10-27): "Also teacher supervisors" add teachers.
 *   N1: "They may leave it empty" -- a supervisor names themselves or nobody.
 *   Q6: "Manager or super admin, after students move" -- offboarding.
 */
import { decideTeacherOnboarding, NO_TEACHER_ONBOARDING } from '@platform/teacher-onboarding-policy';
import type { TeachersDepartmentRole } from '@platform/teacher-file-policy';
import type { Actor } from '@platform/types';
import { StaffRole } from '@communication/contracts/vocab';

const ORG = '11111111-1111-4111-8111-111111111111';

const staff = (role: string, over: Partial<Actor> = {}): Actor => ({
  actorId: 'a', kind: 'staff', displayName: 'x', locale: 'ar', isActive: true,
  staffRole: role as Actor['staffRole'], organizationId: ORG, ...over,
});

const OWNER = { canCreate: true, canManageSignIn: true, seesFirstLoginCode: true, canOffboard: true, canReactivate: true };
const MANAGER = { canCreate: true, canManageSignIn: true, seesFirstLoginCode: true, canOffboard: true, canReactivate: false };
const SUPERVISOR = { canCreate: true, canManageSignIn: true, seesFirstLoginCode: false, canOffboard: false, canReactivate: false };
// Owner 2026-12-17: Operations and Sales add a teacher as a Teachers member does, but go no further than adding.
const CLERK = { canCreate: true, canManageSignIn: false, seesFirstLoginCode: false, canOffboard: false, canReactivate: false };

const RELATIONS: TeachersDepartmentRole[] = ['manager', 'member', null];

describe('PD-43 adding and offboarding teachers', () => {
  it('the super admin does everything, whatever the relation, and alone reactivates a former teacher', () => {
    for (const rel of RELATIONS) expect(decideTeacherOnboarding(staff(StaffRole.SUPER_ADMIN), rel)).toEqual(OWNER);
  });

  it('the Teachers manager adds, sees the first sign-in code, and offboards', () => {
    expect(decideTeacherOnboarding(staff(StaffRole.MANAGER), 'manager')).toEqual(MANAGER);
  });

  it.each([StaffRole.ADMIN, StaffRole.COVERAGE])('a Teachers-department %s adds a teacher (a teacher has no single supervisor), sees no first sign-in code, and never offboards', (role) => {
    expect(decideTeacherOnboarding(staff(role), 'member')).toEqual(SUPERVISOR);
  });

  it('no relation to the Teachers department means nothing, for every role but the super admin', () => {
    for (const role of [StaffRole.MANAGER, StaffRole.ADMIN, StaffRole.COVERAGE, StaffRole.FINANCE, StaffRole.TECHNICAL, StaffRole.ACADEMIC, 'specialist']) {
      expect(decideTeacherOnboarding(staff(role), null)).toEqual(NO_TEACHER_ONBOARDING);
    }
  });

  it('a stale relation widens nothing: the role is re-checked', () => {
    expect(decideTeacherOnboarding(staff(StaffRole.MANAGER), 'member')).toEqual(NO_TEACHER_ONBOARDING);
    expect(decideTeacherOnboarding(staff(StaffRole.ADMIN), 'manager')).toEqual(NO_TEACHER_ONBOARDING);
    expect(decideTeacherOnboarding(staff(StaffRole.FINANCE), 'member')).toEqual(NO_TEACHER_ONBOARDING);
  });

  it('nobody who is not live staff of an organization', () => {
    const teacher: Actor = { actorId: 't', kind: 'teacher', displayName: 'x', locale: 'ar', isActive: true, organizationId: ORG };
    expect(decideTeacherOnboarding(teacher, 'manager')).toEqual(NO_TEACHER_ONBOARDING);
    expect(decideTeacherOnboarding(staff(StaffRole.SUPER_ADMIN, { isActive: false }), null)).toEqual(NO_TEACHER_ONBOARDING);
    expect(decideTeacherOnboarding(staff(StaffRole.MANAGER, { organizationId: undefined }), 'manager')).toEqual(NO_TEACHER_ONBOARDING);
  });

  describe('Operations and Sales (owner 2026-12-17)', () => {
    it('a manager and a member add a teacher, never see the first sign-in code, never manage or end a login', () => {
      expect(decideTeacherOnboarding(staff(StaffRole.MANAGER), null, 'manager')).toEqual(CLERK);
      for (const role of [StaffRole.ADMIN, StaffRole.COVERAGE]) expect(decideTeacherOnboarding(staff(role), null, 'member')).toEqual(CLERK);
    });

    it('the role is re-checked: a stale relation grants nothing', () => {
      expect(decideTeacherOnboarding(staff(StaffRole.ADMIN), null, 'manager')).toEqual(NO_TEACHER_ONBOARDING);
      expect(decideTeacherOnboarding(staff(StaffRole.MANAGER), null, 'member')).toEqual(NO_TEACHER_ONBOARDING);
      for (const role of [StaffRole.FINANCE, StaffRole.TECHNICAL, StaffRole.ACADEMIC, 'specialist']) {
        expect(decideTeacherOnboarding(staff(role), null, 'member')).toEqual(NO_TEACHER_ONBOARDING);
      }
    });

    it('a Teachers-department account in Operations too keeps the Teachers department\'s whole rights', () => {
      expect(decideTeacherOnboarding(staff(StaffRole.MANAGER), 'manager', 'member')).toEqual(MANAGER);
    });
  });
});
