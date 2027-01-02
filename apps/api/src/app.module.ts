import { Module } from '@nestjs/common';
import { PlatformModule } from './platform/platform.module';
import { AuthModule } from './platform/auth/auth.module';
import { CommunicationModule } from './communication/communication.module';
import { HealthModule } from './infra/health/health.module';
import { AdminModule } from './admin/admin.module';
import { StaffProfileModule } from './staff-profile/staff-profile.module';
import { OccasionsModule } from './occasions/occasions.module';
import { AppUpdateModule } from './app-update/app-update.module';
import { HiringStageBarModule } from './hiring-stage-bar/hiring-stage-bar.module';
import { FinanceModule } from './finance/finance.module';
import { MoneyInModule } from './money-in/money-in.module';
import { SupervisorMonthModule } from './supervisor-month/supervisor-month.module';
import { ScheduleViewsModule } from './schedule-views/schedule-views.module';
import { MoneyOutModule } from './money-out/money-out.module';
import { MonthResultModule } from './month-result/month-result.module';
import { LessonGroupsModule } from './lesson-groups/lesson-groups.module';
import { PayrollTabsModule } from './payroll-tabs/payroll-tabs.module';
import { PayrollEngineModule } from './payroll-engine/payroll-engine.module';
import { StudentArabMarkModule } from './student-arab-mark/student-arab-mark.module';
import { OrgStructureModule } from './org/org-structure.module';
import { LessonModule } from './lessons/lesson.module';
import { SalesPipelineModule } from './sales-pipeline/sales-pipeline.module';
import { TeacherFileModule } from './teacher-file/teacher-file.module';
import { SupervisionModule } from './supervision/supervision.module';
import { CertificateModule } from './certificates/certificate.module';
import { RewardModule } from './rewards/reward.module';
import { LeaveModule } from './leave/leave.module';
import { DisciplineModule } from './discipline/discipline.module';
import { BillingModule } from './billing/billing.module';
import { StudentSubjectsModule } from './student-subjects/student-subjects.module';
import { ParentRecordModule } from './parent-profile/parent-record.module';
import { SearchModule } from './search/search.module';
import { CoreBoundaryModule } from './core-boundary/core-boundary.module';
import { ScheduledCallModule } from './scheduled-calls/scheduled-call.module';
import { ScheduledMessageModule } from './scheduled-messages/scheduled-message.module';
import { AccountAdminModule } from './account-admin/account-admin.module';
import { AccountDeletionModule } from './account-deletion/account-deletion.module';
import { StaffAccountsModule } from './staff-accounts/staff-accounts.module';
import { AccountRecoveryModule } from './account-recovery/account-recovery.module';
import { MaterialsModule } from './materials/materials.module';
import { QuranModule } from './quran/quran.module';
import { GeoModule } from './geo/geo.module';
import { LessonAudioModule } from './lesson-audio/lesson-audio.module';
import { LessonContentModule } from './lesson-content/lesson-content.module';
import { WhiteboardModule } from './whiteboards/whiteboard.module';
import { SubscriptionModule } from './subscriptions/subscription.module';
import { TeacherSupervisorModule } from './teacher-supervisors/teacher-supervisor.module';
import { CalendarModule } from './calendar/calendar.module';
import { SupervisionCaseModule } from './cases/supervision-case.module';
import { ActionLogModule } from './action-log/action-log.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { TaskModule } from './tasks/task.module';
import { ModerationModule } from './moderation/moderation.module';

/**
 * The root module. Composition only -- it declares no provider and no
 * controller of its own.
 *
 * PlatformModule (AI #1) is @Global and supplies identity, authorization,
 * coverage, audit and Prisma. CommunicationModule (AI #2) owns every HTTP
 * controller, the realtime gateway and the outbox worker. HealthModule (AI #7)
 * adds the probes the runtime needs. AdminModule is the Admin Portal's
 * read-only `/admin` inspection surface (super admin only).
 * StaffProfileModule serves `/staff-profiles` (profiles, responsibilities,
 * teams, the super admin's organization overview).
 *
 * AuthModule (PR-B) registers the global AuthenticatedGuard, so importing it
 * here protects EVERY route in every other module at once. That is deliberate:
 * a guard opted into per-controller leaves the next controller unauthenticated
 * until somebody remembers.
 *
 * Adding a feature means adding its module here, not adding code here.
 */
@Module({
  imports: [
    PlatformModule,
    AuthModule,
    CommunicationModule,
    HealthModule,
    AdminModule,
    StaffProfileModule,
    OccasionsModule,
    AppUpdateModule,
    HiringStageBarModule,
    FinanceModule,
    MoneyInModule,
    SupervisorMonthModule,
    ScheduleViewsModule,
    MoneyOutModule,
    MonthResultModule,
    LessonGroupsModule,
    PayrollTabsModule,
    PayrollEngineModule,
    StudentArabMarkModule,
    OrgStructureModule,
    LessonModule,
    SalesPipelineModule,
    TeacherFileModule,
    SupervisionModule,
    CertificateModule,
    RewardModule,
    LeaveModule,
    DisciplineModule,
    BillingModule,
    StudentSubjectsModule,
    ParentRecordModule,
    SearchModule,
    CoreBoundaryModule,
    ScheduledCallModule,
    ScheduledMessageModule,
    AccountAdminModule,
    // PD-56: a parent or teacher deletes their own account (store compliance).
    AccountDeletionModule,
    StaffAccountsModule,
    // PD-25: parents recover their own account from the sign-in screen.
    AccountRecoveryModule,
    // PD-29: the Materials library, practice this week and the memorization map.
    MaterialsModule,
    QuranModule,
    GeoModule,
    // PD-48: lesson voice-over (computer voice, two teacher approvals per clip). Never Quran audio.
    LessonAudioModule,
    // PD-49: the review of children's Quran content and game mechanics (teacher + scholar steps).
    LessonContentModule,
    // PD-39: the teacher whiteboard (boards, pages, the access log; staff read-only).
    WhiteboardModule,
    // PD-30: subscription locks -- cards, pushes, lesson holds, renewal requests.
    SubscriptionModule,
    // PD-35: teacher supervisors (assignment, the 'supervision' seat).
    TeacherSupervisorModule,
    // PD-38: the academy scheduling calendar, shifts and supervisor colors.
    CalendarModule,
    // PD-35 B5: escalation cases to the Teachers or Operations department.
    SupervisionCaseModule,
    // PD-35 B7: a staff member's action log.
    ActionLogModule,
    // PD-44: the manager Dashboard (counts from each page's own service).
    DashboardModule,
    // PD-47: tasks -- every person's responsibilities, with the four exits.
    TaskModule,
    // PD-57 WP-1: Report -- filing, the reporter's list, the moderation queue.
    ModerationModule,
  ],
})
export class AppModule {}
