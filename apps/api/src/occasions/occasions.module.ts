import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { OccasionsController } from './occasions.controller';
import { OccasionsService } from './occasions.service';
import { OccasionSettingsService } from './occasion-settings.service';
import { OccasionGreetingService } from './occasion-greeting.service';
import { MeOccasionsController } from './me-occasions.controller';
import { MeOccasionsService } from './me-occasions.service';

/** PD-74 occasions. PlatformModule is @Global: Prisma, identity and the audit seam arrive without an import. */
@Module({
  imports: [CommunicationModule],
  controllers: [OccasionsController, MeOccasionsController],
  providers: [OccasionsService, OccasionSettingsService, OccasionGreetingService, MeOccasionsService],
  exports: [OccasionsService, OccasionGreetingService],
})
export class OccasionsModule {}
