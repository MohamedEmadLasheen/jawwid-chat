import { Module } from '@nestjs/common';
import { PayrollEngineModule } from '../payroll-engine/payroll-engine.module';
import { SupervisorMonthController } from './supervisor-month.controller';
import { SupervisorMonthService } from './supervisor-month.service';

/** PD-103: the supervisor month. PlatformModule is @Global (Prisma, identity); the month's rate is the payroll engine's. */
@Module({
  imports: [PayrollEngineModule],
  controllers: [SupervisorMonthController],
  providers: [SupervisorMonthService],
})
export class SupervisorMonthModule {}
