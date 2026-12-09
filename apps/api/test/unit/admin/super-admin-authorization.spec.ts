/**
 * super_admin — the authorization decisions, exercised directly (PD-5).
 *
 * Two halves, and both matter:
 *
 *   1. canInspectOrganization admits the super admin and NOBODY else -- not a
 *      manager, not a department, not a parent or teacher, not a deactivated
 *      super admin, not one without an organization.
 *   2. super_admin is NOT (yet) a family-facing role. The SQL helpers still
 *      admit only ('admin', 'coverage', 'manager'), so the API must refuse the
 *      same writes the database would, rather than allow one and 500 at commit.
 *      When Phase 1 normalizes the roles, these assertions are the ones that
 *      should change -- deliberately, in the same commit as the SQL.
 *
 * Pure: no database, no clock.
 */
import { CommErrorCode } from '@platform/errors';
import { StaffRole } from '@communication/contracts/vocab';
import { StaffAccessBasis } from '@platform/staff-scope';
import {
  academicStaff,
  admin,
  authzWithOnDuty,
  authzWithScope,
  conversation,
  studentGroup,
  financeStaff,
  manager,
  parent,
  teacher,
} from '../../support/fixtures';

const authz = authzWithOnDuty();
const superAdmin = (id = 'super-1') => admin(id, StaffRole.SUPER_ADMIN);

describe('who may inspect the organization (/admin)', () => {
  it('the super admin may', () => {
    expect(authz.canInspectOrganization(superAdmin()).allowed).toBe(true);
  });

  it('every other staff role is refused -- a manager included', () => {
    for (const actor of [admin(), admin('cov-1', 'coverage'), manager(), financeStaff(), academicStaff()]) {
      const d = authz.canInspectOrganization(actor);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ADMIN_INSPECTION_DENIED);
    }
  });

  it('a parent and a teacher are refused', () => {
    for (const actor of [parent(), teacher()]) {
      const d = authz.canInspectOrganization(actor);
      expect(d.allowed).toBe(false);
      if (!d.allowed) expect(d.code).toBe(CommErrorCode.ADMIN_INSPECTION_DENIED);
    }
  });

  it('a contact or teacher carrying staffRole super_admin is still refused: kind decides first', () => {
    for (const actor of [
      { ...parent(), staffRole: StaffRole.SUPER_ADMIN },
      { ...teacher(), staffRole: StaffRole.SUPER_ADMIN },
    ]) {
      expect(authz.canInspectOrganization(actor).allowed).toBe(false);
    }
  });

  it('a DEACTIVATED super admin is refused, before the role is even read', () => {
    const d = authz.canInspectOrganization({ ...superAdmin(), isActive: false });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.code).toBe(CommErrorCode.ACTOR_INACTIVE);
  });

  it('a super admin with no organization is refused: every query behind it filters on one', () => {
    const d = authz.canInspectOrganization({ ...superAdmin(), organizationId: undefined });
    expect(d.allowed).toBe(false);
    if (!d.allowed) expect(d.code).toBe(CommErrorCode.ADMIN_INSPECTION_DENIED);
  });
});

describe('super_admin takes part in conversations (PD-8, owner decision 2026-10-15: full read + write)', () => {
  it('reads a family conversation on its resolved basis, and only on it', () => {
    expect(authz.canRead(superAdmin(), conversation(), null, true).allowed).toBe(true);
    // Fail closed: an unresolved basis is still a refusal, for the super admin too.
    expect(authz.canRead(superAdmin(), conversation(), null).allowed).toBe(false);
    // ...and never another organization's.
    expect(authz.canRead(superAdmin(), conversation({ organizationId: 'org-2' }), null, true).allowed).toBe(false);
  });

  it('approves and manages membership on its basis; publishes stories (owner decision 2026-10-17)', () => {
    expect(authz.canApprove(superAdmin(), StaffAccessBasis.SUPER_ADMIN).allowed).toBe(true);
    expect(authz.canApprove(superAdmin(), null).allowed).toBe(false);
    expect(authz.canManageMembership(superAdmin()).allowed).toBe(true);
    expect(authz.canPublishStory(superAdmin()).allowed).toBe(true);
    expect(authz.canManageStoryAudienceData(superAdmin()).allowed).toBe(true);
  });

  it('opens a direct conversation with a parent (it reaches every family of its organization)', () => {
    expect(authz.canOpenDirect(superAdmin(), parent(), true).allowed).toBe(true);
    expect(authz.canOpenDirect(superAdmin(), parent(), false).allowed).toBe(false);
  });

  it('sends as a step-in, attributed ASSIST (in a group)', async () => {
    const scoped = authzWithScope({ 'super-1': StaffAccessBasis.SUPER_ADMIN });
    const d = await scoped.canSend(superAdmin(), studentGroup(), null, { visibility: 'customer' }, new Date());
    expect(d.allowed).toBe(true);
    if (d.allowed) expect(d.onBehalfMode).toBe('assist');
  });

  it('reads any private chat; writes in a parent-facing one (2026-12-08) but not in one with no family', async () => {
    const scoped = authzWithScope({ 'super-1': StaffAccessBasis.SUPER_ADMIN });
    expect(scoped.canRead(superAdmin(), conversation(), null, true).allowed).toBe(true);
    const parentFacing = await scoped.canSend(superAdmin(), conversation(), null, { visibility: 'customer' }, new Date());
    expect(parentFacing.allowed).toBe(true);
    const staffOnly = await scoped.canSend(superAdmin(), conversation({ familyId: null }), null, { visibility: 'customer' }, new Date());
    expect(staffOnly.allowed).toBe(false);
    if (!staffOnly.allowed) expect(staffOnly.code).toBe('COMM.NOT_CONVERSATION_MEMBER');
  });

});
