import { Module } from '@nestjs/common';
import { AppUpdateController } from './app-update.controller';
import { AppUpdateService } from './app-update.service';

/** The app-update notice. PlatformModule is @Global: Prisma, identity and the audit seam arrive without an import. */
@Module({
  controllers: [AppUpdateController],
  providers: [AppUpdateService],
})
export class AppUpdateModule {}
