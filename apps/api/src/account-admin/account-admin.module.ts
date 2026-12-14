import { Module } from '@nestjs/common';
import { AuthModule } from '../platform/auth/auth.module';
import { FIRST_LOGIN_MAILER, selectMailSender } from '../account-recovery/recovery-delivery';
import { AccountAdminController } from './account-admin.controller';
import { AccountAdminService } from './account-admin.service';
import { ImpersonationController } from './impersonation.controller';
import { ImpersonationService } from './impersonation.service';
import { FamilyAccessController } from './family-access.controller';
import { FamilyAccessService } from './family-access.service';
import { OBJECT_STORAGE } from '../platform/tokens';
import { selectObjectStorage } from '../communication/attachments/storage.provider';

/**
 * PD-21 account administration. PlatformModule is @Global (Prisma, audit,
 * AuthorizationService); AuthModule provides the session revocation and the
 * password-reset codes. The mailer carries the reset codes a manager issues
 * for a staff account, which are never shown to them (PD-40).
 */
@Module({
  imports: [AuthModule],
  controllers: [AccountAdminController, ImpersonationController, FamilyAccessController],
  // ADMIN-002: the worker's expiry sweep. PD-57: a report resolved as
  // account_suspended suspends through AccountAdminService's own rules.
  exports: [FamilyAccessService, AccountAdminService],
  providers: [AccountAdminService, ImpersonationService, FamilyAccessService, { provide: FIRST_LOGIN_MAILER, useFactory: () => selectMailSender() },
    // PD-73: the files of a deleted account.
    { provide: OBJECT_STORAGE, useFactory: () => selectObjectStorage().storage }],
})
export class AccountAdminModule {}
