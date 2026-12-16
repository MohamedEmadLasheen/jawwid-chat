import { Module } from '@nestjs/common';
import { MonthResultController } from './month-result.controller';
import { MonthResultService } from './month-result.service';

/** PD-75 phase 5: the month result. PlatformModule is @Global (Prisma, identity, audit). */
@Module({ controllers: [MonthResultController], providers: [MonthResultService] })
export class MonthResultModule {}
