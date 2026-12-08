import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { TeacherSupervisorController } from './teacher-supervisor.controller';
import { TeacherSupervisorService } from './teacher-supervisor.service';

/** The 'supervision' seat (CommunicationModule's seat primitive) and its candidate list. */
@Module({
  imports: [CommunicationModule],
  controllers: [TeacherSupervisorController],
  providers: [TeacherSupervisorService],
  exports: [TeacherSupervisorService],
})
export class TeacherSupervisorModule {}
