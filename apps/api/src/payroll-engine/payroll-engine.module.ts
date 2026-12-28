import { TeacherPayFeedModule } from '../teacher-file/teacher-pay-feed.module';
import { Module } from '@nestjs/common';
import { PayrollTabsModule } from '../payroll-tabs/payroll-tabs.module';
import { PayrollAdvancesService } from './payroll-advances.service';
import { PayrollAwardsService } from './payroll-awards.service';
import { PayrollEngineController } from './payroll-engine.controller';
import { PayrollEngineService } from './payroll-engine.service';
import { PayrollSlipSendService } from './payroll-slip-send.service';
import { PayrollItemsService } from './payroll-items.service';
import { PayrollSummaryService } from './payroll-summary.service';
import { StudentTierReader } from './student-tier.reader';
import { StudentTierService } from './student-tier.service';
import { CommunicationModule } from '../communication/communication.module';

/** PD-82 payroll engine. PlatformModule is @Global (Prisma, audit); the gate is the PD-75 one, from PayrollTabsModule. */
@Module({
  imports: [PayrollTabsModule, TeacherPayFeedModule, CommunicationModule],
  controllers: [PayrollEngineController],
  providers: [PayrollEngineService, PayrollAdvancesService, PayrollSlipSendService, PayrollAwardsService, PayrollItemsService, PayrollSummaryService, StudentTierReader, StudentTierService],
  exports: [PayrollEngineService],
})
export class PayrollEngineModule {}
