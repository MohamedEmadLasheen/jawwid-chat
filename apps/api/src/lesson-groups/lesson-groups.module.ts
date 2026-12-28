import { Module } from '@nestjs/common';
import { BillingModule } from '../billing/billing.module';
import { CommunicationModule } from '../communication/communication.module';
import { LessonModule } from '../lessons/lesson.module';
import { LessonGroupsController } from './lesson-groups.controller';
import { LessonGroupsService } from './lesson-groups.service';

/** PD-94: lesson groups. PlatformModule is @Global (Prisma, identity, audit); BillingModule for payment requests; CommunicationModule for the outbox. */
@Module({
  imports: [BillingModule, CommunicationModule, LessonModule],
  controllers: [LessonGroupsController],
  providers: [LessonGroupsService],
  exports: [LessonGroupsService],
})
export class LessonGroupsModule {}
