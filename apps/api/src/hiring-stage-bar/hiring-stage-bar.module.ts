import { Module } from '@nestjs/common';
import { HiringStageBarController } from './hiring-stage-bar.controller';
import { HiringStageBarService } from './hiring-stage-bar.service';
import { HiringLinkModule } from '../teacher-file/hiring-link/hiring-link.module';

/** The hiring-stage bar. PlatformModule is @Global: Prisma, identity and the audit seam arrive without an import. */
@Module({
  imports: [HiringLinkModule],
  controllers: [HiringStageBarController],
  providers: [HiringStageBarService],
})
export class HiringStageBarModule {}
