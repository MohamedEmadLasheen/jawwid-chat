import { Module } from '@nestjs/common';
import { CommunicationModule } from '../communication/communication.module';
import { SupervisionModule } from '../supervision/supervision.module';
import { NewStudentsModule } from '../new-students/new-students.module';
import { OrgStructureModule } from '../org/org-structure.module';
import { BillingModule } from '../billing/billing.module';
import { LessonController } from './lesson.controller';
import { LessonService } from './lesson.service';
import { LessonGroupChatService } from './group-chat/lesson-group-chat.service';
import { ClassGroupLessonChat } from './group-chat/group-lesson-chat.adapter';
import { GROUP_LESSON_CHAT } from './group-lesson-chat';
import { LifecycleController } from './lifecycle.controller';
import { LifecycleService } from './lifecycle.service';
import { SchedulingController } from './scheduling.controller';
import { SupervisionService } from './supervision.service';
import { StatsController } from './stats.controller';
import { StatsService } from './stats.service';
import { TrialController, TrialTicketsController } from './trial.controller';
import { TrialGroupService } from './trial-group.service';
import { ReportCorrectionService } from './report-correction.service';
import { ReportCorrectionController } from './report-correction.controller';
import { TrialService } from './trial.service';
import { SchedulingService } from './scheduling.service';
import { ReactivationChoiceController } from './reactivation-choice.controller';
import { ReactivationChoiceService } from './reactivation-choice.service';
import { EnrollmentService } from './enrollment.service';
import { StudentDirectoryService } from './student-directory.service';
import { StudentSearchSource } from './student-search.source';
import { JourneyController } from './journey.controller';
import { LessonRecordService } from './lesson-record.service';
import { LessonCountingService } from './lesson-counting.service';
import { LessonLengthService } from './lesson-length.service';
import { LessonReasonService } from './lesson-reason.service';
import { LessonPanelService } from './lesson-panel.service';
import { NewStudentEnrolmentService } from '../new-students/enrolment.service';
import { FamilyIntakeService } from '../new-students/intake.service';
import { RegistrationSubjectsService } from '../student-subjects/registration-subjects.service';
import { SignupCodeIssuer } from '../new-students/signup-code-issuer';
import { FIRST_LOGIN_MAILER, selectMailSender } from '../account-recovery/recovery-delivery';
import { FamilyIntakeController } from '../new-students/intake.controller';
import { ReportMaterials } from '../materials/report-materials';
import { LessonEvents } from './lesson-events';
import { ReportDigestService } from './report-digest.service';

/**
 * PD-9 / PD-11: lessons, their one outcome, the tickets that record it, and
 * (T2) availability, regular times and make-ups.
 * PlatformModule is @Global (Prisma, authorization, audit, config);
 * ConversationService and OutboxService come from CommunicationModule because
 * every ticket posts its card in the same transaction as its record.
 */
@Module({
  // SupervisionModule: the teacher's supervision conversation (PD-12), where
  // the bonus and handover cards are posted. It depends on nothing here.
  // NewStudentsModule: the confined subscription form (G-07), written in the
  // outcome's own transaction.
  // OrgStructureModule: PD-24, a new student's supervisor changes through the one transfer.
  // BillingModule: PD-27, a trial's payment links before Assign, attached at Assign.
  imports: [CommunicationModule, SupervisionModule, NewStudentsModule, OrgStructureModule, BillingModule],
  controllers: [StatsController, SchedulingController, ReactivationChoiceController, LessonController, JourneyController, LifecycleController, TrialController, TrialTicketsController, ReportCorrectionController, FamilyIntakeController],
  providers: [
    StudentSearchSource,
    LessonService, LessonGroupChatService, ClassGroupLessonChat, { provide: GROUP_LESSON_CHAT, useExisting: ClassGroupLessonChat }, SchedulingService, ReactivationChoiceService, LifecycleService, SupervisionService, StatsService, TrialService, TrialGroupService,
    // PD-46: every lesson change announced once (lesson.changed / schedule.refreshed).
    LessonEvents,
    ReportDigestService,
    // PD-15: corrections and report edits / deletes; enrolment details and courses.
    LessonRecordService, LessonCountingService, LessonLengthService, LessonReasonService, LessonPanelService, EnrollmentService, StudentDirectoryService,
    // PD-16: enrolling a new student. The file lives in src/new-students (it reads
    // the confined form); it is provided here, beside the scheduling it calls.
    NewStudentEnrolmentService,
    // PD-42: entering families by hand (the intake from Jawwid Core), beside PD-16.
    FamilyIntakeService,
    RegistrationSubjectsService, // PD-97: extra subjects registered with a new student (used by Assign and the intake)
    SignupCodeIssuer,
    { provide: FIRST_LOGIN_MAILER, useFactory: () => selectMailSender() },
    // PD-29: a report's practice and memorization marks, written in the
    // report's transaction. The file lives in src/materials.
    ReportMaterials,
    // PD-35: report correction requests (resolved by the database when the report changes).
    ReportCorrectionService,
  ],
  // PD-35: TrialGroupService re-seats a trial group when a teacher's supervisor changes.
  // PD-44: the Dashboard's Enrolment section counts through TrialService and NewStudentEnrolmentService.
  exports: [StudentSearchSource, LessonService, LessonGroupChatService, LessonEvents, ReportDigestService, SchedulingService, ReportMaterials, LifecycleService, SupervisionService, StatsService, TrialService, TrialGroupService, NewStudentEnrolmentService],
})
export class LessonModule {}
