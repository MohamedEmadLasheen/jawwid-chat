import { Module } from '@nestjs/common';
import { OccasionsController } from './occasions.controller';
import { OccasionsService } from './occasions.service';

/** PD-74 occasions. PlatformModule is @Global: Prisma, identity and the audit seam arrive without an import. */
@Module({
  controllers: [OccasionsController],
  providers: [OccasionsService],
  exports: [OccasionsService],
})
export class OccasionsModule {}
