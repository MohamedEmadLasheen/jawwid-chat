import { TeacherPayFeedModule } from '../teacher-file/teacher-pay-feed.module';
import { Module } from '@nestjs/common';
import { PayrollTabsModule } from '../payroll-tabs/payroll-tabs.module';
import { PayrollAdvancesService } from './payroll-advances.service';
import { PayrollEngineController } from './payroll-engine.controller';
import { PayrollEngineService } from './payroll-engine.service';

/** PD-82 payroll engine. PlatformModule is @Global (Prisma, audit); the gate is the PD-75 one, from PayrollTabsModule. */
@Module({
  imports: [PayrollTabsModule, TeacherPayFeedModule],
  controllers: [PayrollEngineController],
  providers: [PayrollEngineService, PayrollAdvancesService],
  exports: [PayrollEngineService],
})
export class PayrollEngineModule {}
