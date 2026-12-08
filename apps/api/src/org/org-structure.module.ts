import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { OrgStructureController } from './org-structure.controller';
import { OrgStructureService } from './org-structure.service';
import { SupervisorCoverController } from './supervisor-cover.controller';
import { GroupSubstitutionController } from './group-substitution.controller';
import { GroupSubstitutionService } from './group-substitution.service';
import { SupervisorCoverService } from './supervisor-cover.service';
import { DepartmentRoomService } from './department-room.service';
import { BookHandoverController } from './book-handover.controller';
import { BookHandoverService } from './book-handover.service';
import { TaskModule } from '../tasks/task.module';

/**
 * PD-8: departments, per-learner supervision and backup supervisors.
 * PlatformModule is @Global (Prisma, authorization, audit, revocation);
 * ConversationService comes from CommunicationModule because a reassignment
 * moves the child's groups in the same transaction.
 * PD-33: SupervisorCoverService -- hand over to a backup, automatic return.
 * PD-35 B6: DepartmentRoomService -- each department's staff-only room.
 * Manager phase: BookHandoverService -- a supervisor's whole book handed to one or two colleagues, and taken back.
 */
@Module({
  imports: [CommunicationModule, TaskModule],
  controllers: [OrgStructureController, SupervisorCoverController, GroupSubstitutionController, BookHandoverController],
  providers: [OrgStructureService, SupervisorCoverService, GroupSubstitutionService, DepartmentRoomService, BookHandoverService],
  exports: [OrgStructureService, SupervisorCoverService, DepartmentRoomService],
})
export class OrgStructureModule {}
