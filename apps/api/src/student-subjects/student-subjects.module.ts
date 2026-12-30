import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { BillingModule } from '../billing/billing.module';
import { LessonModule } from '../lessons/lesson.module';
import { StudentSubjectsController } from './student-subjects.controller';
import { StudentSubjectsService } from './student-subjects.service';
import { RegistrationPaymentService } from './registration-payment.service';

/** PD-97: several subjects per private student. */
@Module({
  imports: [CommunicationModule, BillingModule, LessonModule],
  controllers: [StudentSubjectsController],
  providers: [StudentSubjectsService, RegistrationPaymentService],
  exports: [StudentSubjectsService],
})
export class StudentSubjectsModule {}
