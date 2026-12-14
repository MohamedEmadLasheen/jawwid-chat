import { Module } from '@nestjs/common';
import { TEACHER_PAY_TYPES } from '../communication/announcements/pay-type.port';
import { TeacherPayTypesReader } from './teacher-pay-types.reader';

/**
 * PD-72 phase 2: provides the narrow pay-type port to the announcements. Imports nothing from the communication
 * module (the port file is a leaf), so CommunicationModule can import it without a cycle with TeacherFileModule.
 */
@Module({
  providers: [TeacherPayTypesReader, { provide: TEACHER_PAY_TYPES, useExisting: TeacherPayTypesReader }],
  exports: [TEACHER_PAY_TYPES],
})
export class TeacherPayTypesModule {}
