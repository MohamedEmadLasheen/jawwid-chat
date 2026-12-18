import { Module } from '@nestjs/common';
import { TeacherPayFeedReader } from './teacher-pay-feed.reader';

/** PD-82: provides the narrow pay read to the payroll engine without importing the whole Teacher File module. */
@Module({ providers: [TeacherPayFeedReader], exports: [TeacherPayFeedReader] })
export class TeacherPayFeedModule {}
