import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { BillingModule } from '../billing/billing.module';
import { StudentSubjectsController } from './student-subjects.controller';
import { StudentSubjectsService } from './student-subjects.service';

/** PD-97: several subjects per private student. */
@Module({
  imports: [CommunicationModule, BillingModule],
  controllers: [StudentSubjectsController],
  providers: [StudentSubjectsService],
  exports: [StudentSubjectsService],
})
export class StudentSubjectsModule {}
