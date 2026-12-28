import { Module } from '@nestjs/common';
import { StudentArabMarkController } from './student-arab-mark.controller';
import { StudentArabMarkService } from './student-arab-mark.service';

/** PD-92. PlatformModule is @Global (Prisma, identity, audit). */
@Module({ controllers: [StudentArabMarkController], providers: [StudentArabMarkService] })
export class StudentArabMarkModule {}
