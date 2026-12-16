/**
 * The super admin's "full record" (GET /admin/conversations/:id/messages) shows what Chat hides:
 * messages rejected by moderation, deleted by their author, and internal notes. The server must
 * refuse it to everyone else, before its first query (the web menu entry is only UX).
 * Pure: the database stub throws if it is ever touched.
 */
import { CommErrorCode } from '@platform/errors';
import { StaffRole } from '@communication/contracts/vocab';
import { AdminInspectionService } from '../../../src/admin/admin-inspection.service';
import { academicStaff, admin, authzWithOnDuty, financeStaff, manager, parent, teacher } from '../../support/fixtures';

const touched = () => {
  throw new Error('the database must not be read for a refused caller');
};
const prisma = new Proxy({}, { get: touched }) as never;
const identity = { resolveActors: touched } as never;
const service = new AdminInspectionService(prisma, authzWithOnDuty(), identity);
const CONVERSATION = '11111111-1111-4111-8111-111111111111';

describe('GET /admin/conversations/:id/messages', () => {
  it('refuses every caller but the super admin, before any query', async () => {
    for (const actor of [admin(), admin('cov-1', 'coverage'), manager(), financeStaff(), academicStaff(), parent(), teacher()]) {
      await expect(service.messages(actor, CONVERSATION)).rejects.toMatchObject({ code: CommErrorCode.ADMIN_INSPECTION_DENIED });
    }
  });

  it('is not widened by a staff role alone: a super_admin role on a non-staff actor is refused too', async () => {
    await expect(service.messages({ ...parent(), staffRole: StaffRole.SUPER_ADMIN } as never, CONVERSATION)).rejects.toMatchObject({
      code: CommErrorCode.ADMIN_INSPECTION_DENIED,
    });
  });
});
