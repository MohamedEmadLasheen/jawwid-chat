import { Module } from '@nestjs/common';
import { ScheduleViewsController } from './schedule-views.controller';
import { ScheduleViewsService } from './schedule-views.service';

/** PD-38: saved schedule filters per person. PlatformModule is @Global (Prisma, identity). */
@Module({ controllers: [ScheduleViewsController], providers: [ScheduleViewsService] })
export class ScheduleViewsModule {}
