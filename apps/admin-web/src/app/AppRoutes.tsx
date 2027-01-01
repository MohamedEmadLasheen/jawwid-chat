import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom'
import { useSession } from '@/core/auth/SessionProvider'
import { canOpenArea, holdsAny, isDepartment, isSuperAdmin, type NavArea } from '@/core/permissions/capabilities'
import { LoadingState } from '@/shared/components/States'
import { AppShell } from './AppShell'
import { LoginPage } from '@/features/auth/LoginPage'
import { LegalGuard } from '@/features/legal/LegalGuard'
import { ChatPage } from '@/features/chat/ChatPage'
import { AnnouncementsPage } from '@/features/announcements/AnnouncementsPage'
import { StoriesStudio } from '@/features/stories/StoriesStudio'
import { StoryComposer } from '@/features/stories/StoryComposer'
import { StoryInsights } from '@/features/stories/StoryInsights'
import { SettingsPage } from '@/features/settings/SettingsPage'
import { AdminSectionPage } from '@/features/admin/AdminSectionPage'
import { DirectoryPage } from '@/features/staff-accounts/DirectoryPage'
import { adminSectionPath, FINANCE_SETTINGS_PATH } from '@/features/admin/sections'
import { ProfilePage } from '@/features/profile/ProfilePage'
import { TodayPage } from '@/features/today/TodayHub'
import { RequestsPage } from '@/features/requests/RequestsPage'
import { OrganizationPage } from '@/features/organization/OrganizationPage'
import { TeacherStatsPage } from '@/features/teachers/TeacherStatsPage'
import { NeedsActionPage } from '@/features/teachers/NeedsActionPage'
import { StudentsPage } from '@/features/teachers/StudentsPage'
import { ToToday } from '@/features/today/redirects'
import { TrialsPage } from '@/features/trials/TrialsPage'
import { NewStudentsPage } from '@/features/trials/NewStudentsPage'
import { SalesPipelinePage } from '@/features/sales-pipeline/SalesPipelinePage'
import { SALES_PIPELINE_PATH } from '@/features/sales-pipeline/paths'
import { LessonGroupsPage } from '@/features/lesson-groups/LessonGroupsPage'
import { GroupPage } from '@/features/lesson-groups/GroupPage'
import { LESSON_GROUPS_PATH } from '@/features/lesson-groups/paths'
import { TeacherFilesPage } from '@/features/teacher-files/TeacherFilesPage'
import { TeacherFilePage } from '@/features/teacher-files/TeacherFilePage'
import { ApplicantsPage } from '@/features/teacher-applicants/ApplicantsPage'
import { ApplicantPage } from '@/features/teacher-applicants/ApplicantPage'
import { HiringPage } from '@/features/hiring/HiringPage'
import { HiringApplicantPage } from '@/features/hiring/HiringApplicantPage'
import { CertificatesPage } from '@/features/certificates/CertificatesPage'
import type { Staff } from '@/shared/types/domain'
import { TeacherSupervisionPage } from '@/features/teacher-supervision/TeacherSupervisionPage'
import { TeacherAttendancePage } from '@/features/teacher-records/TeacherAttendancePage'
import { TeacherBoardsPage } from '@/features/teacher-boards/TeacherBoardsPage'
import { BoardViewerPage } from '@/features/teacher-boards/BoardViewerPage'
import { BOARD_KEYS } from '@/features/teacher-boards/api'
import { showUnfinishedAdminPages } from '@/core/featureFlags'
import { RouteErrorBoundary } from './ErrorBoundary'
import { ParentsPage } from '@/features/profiles/ParentsPage'
import { StudentDirectoryPage } from '@/features/students/StudentDirectoryPage'
import { LessonPackagesPage } from '@/features/lesson-panel/LessonPackagesPage'
import { ParentProfilePage } from '@/features/profiles/ParentProfilePage'
import { StudentProfilePage } from '@/features/profiles/StudentProfilePage'
import { ParentMoneyPage } from '@/features/parent-money/ParentMoneyPage'
import { ExpensesPage } from '@/features/money-out/ExpensesPage'
import { MonthResultPage } from '@/features/month-result/MonthResultPage'
import { FinanceHubPage } from '@/features/finance-hub/FinanceHubPage'
import { PayslipPage } from '@/features/finance-hub/PayslipPage'
import { ItemsPage } from '@/features/finance-hub/ItemsPage'
import { hubPath } from '@/features/finance-hub/paths'
import { usePayrollTabsAccess } from '@/features/payroll-tabs/hooks'
import { MaterialsPage } from '@/features/materials/MaterialsPage'
import { CallsPage } from '@/features/calls-page/CallsPage'
import { JoinLinkPage } from '@/features/calls-page/JoinLinkPage'
import { PayrollSettingsPage, TeacherPayPage } from '@/features/teacher-files/TeacherPayPage'
import { TAB_ORDER } from '@/features/payroll-tabs/api'
import { payrollTabPath } from '@/features/payroll-tabs/paths'
import { tabPage } from '@/features/payroll-tabs/PayrollTabsPages'
import { AccountsPage } from '@/features/accounts/AccountsPage'
import { StaffAccountsPage } from '@/features/staff-accounts/StaffAccountsPage'
import { RolesPage } from '@/features/staff-accounts/RolesPage'
import { ROLE_PAGE_KEYS } from '@/features/staff-accounts/AccountsTabs'
import { SupportSessionPage } from '@/features/support/SupportSessionPage'
import { DevicesPage } from '@/features/devices/DevicesPage'
import { NotificationsPage } from '@/features/notification-center/NotificationsPage'
import { SchedulePage } from '@/features/schedule/SchedulePage'
import { ForbiddenPage } from './ForbiddenPage'
import type { ReactElement } from 'react'

/**
 * Route gating is navigation UX, not security. A role that reaches a page it
 * should not see still gets nothing, because every query behind the page is
 * authorised server-side.
 */
/** An address that moved: lands on the new one and keeps the old query (`?section=`, `?teacher=`, `?month=`). */
function MovedTo({ to, search, section }: { to: string; search?: string; section?: string }) {
  const here = useLocation()
  const params = new URLSearchParams(search ?? here.search)
  // The old page opened on its first tab: keep that when the old link named none.
  if (section && !params.get('section')) params.set('section', section)
  const q = params.toString()
  return <Navigate to={q ? `${to}?${q}` : to} replace />
}

/** The old Instalments and Money-in pages: tabs of parent payments now (the super admin's own copy under /admin). */
function ParentMoneyMoved({ section, tab }: { section: 'instalments' | 'income'; tab?: string }) {
  const { staff } = useSession()
  const here = useLocation()
  const params = new URLSearchParams(here.search)
  if (tab && !params.get('tab')) params.set('tab', tab)
  return <MovedTo to={staff && isSuperAdmin(staff.role) ? '/admin/payments' : '/payments'} search={params.toString()} section={section} />
}

/** The old /admin/conversations: ?c=<id> opens that conversation in Chat; ?state=waiting_on_jawwid is Chat's waiting view. */
function AdminConversationsMoved() {
  const here = useLocation()
  const params = new URLSearchParams(here.search)
  const id = params.get('c')
  if (id) return <Navigate to={`/chat/${encodeURIComponent(id)}`} replace />
  return <Navigate to={params.get('state') === 'waiting_on_jawwid' ? '/chat?view=waiting' : '/chat'} replace />
}

/** The old credential-review queue: the Teachers list, filtered to the teachers who still need a review. */
function CredentialReviewMoved() {
  const { staff } = useSession()
  return <MovedTo to={staff && isSuperAdmin(staff.role) ? '/admin/teachers' : '/teachers/files'} search="show=review" />
}

/** The old /moderation (البلاغات): now the Reports tab of Attendance & complaints (the super admin's own copy under /admin). */
function ReportsMoved() {
  const { staff } = useSession()
  return <MovedTo to={staff && isSuperAdmin(staff.role) ? '/admin/teacher-attendance' : '/teacher-attendance'} section="reports" />
}

/** The teachers' boards are unfinished: with VITE_SHOW_UNFINISHED_ADMIN_PAGES off, their addresses go to /teachers. */
function HiddenUnlessUnfinished({ children }: { children: ReactElement }) {
  return showUnfinishedAdminPages() ? children : <Navigate to="/teachers" replace />
}

/** الحسابات: open to whoever opens Payroll, Expenses or Month result; the page offers each tab on its own access, the server decides every request. */
function HubArea({ children }: { children: ReactElement }) {
  const { staff } = useSession()
  if (!staff) return null
  return (['payroll', 'expenses', 'month-result'] as const).some((a) => canOpenArea(staff.role, a)) ? children : <ForbiddenPage />
}

/** An old finance page whose content is now a tab of الحسابات: lead there when the payroll feature is on for this person, else show the page as before. */
function HubOr({ tab, children }: { tab: 'expenses' | 'result'; children: ReactElement }) {
  const access = usePayrollTabsAccess()
  if (access.isLoading) return null
  return access.data?.enabled === true ? <Navigate to={hubPath(tab)} replace /> : children
}

/** Parent money: open to whoever opens any of its three tabs (الأقساط، المدفوعات، الفلوس الداخلة); the page offers each tab on its own access. */
function ParentMoneyArea({ children }: { children: ReactElement }) {
  const { staff } = useSession()
  if (!staff) return null
  return (['payments', 'instalments', 'money-in'] as const).some((a) => canOpenArea(staff.role, a)) ? children : <ForbiddenPage />
}

function Area({ area, children }: { area: NavArea; children: ReactElement }) {
  const { staff } = useSession()
  if (!staff) return null
  return canOpenArea(staff.role, area) ? children : <ForbiddenPage />
}

/**
 * PD-40: a page that belongs to a permission, not a role -- open when GET /me
 * reports one of `any`. Same rule as Area: UX, not security.
 */
function RequirePermission({ any, children }: { any: readonly string[]; children: ReactElement }) {
  const { staff } = useSession()
  if (!staff) return null
  return holdsAny(staff, any) ? children : <ForbiddenPage />
}

/** The Admin Portal sections. Same rule as Area: UX, not security -- every
 *  `/admin/*` request is refused server-side for anyone but super_admin. */
function SuperAdminOnly({ children }: { children: ReactElement }) {
  const { staff } = useSession()
  if (!staff) return null
  return isSuperAdmin(staff.role) ? children : <ForbiddenPage />
}

/** Where "/" (and so a fresh sign-in with no deep link) lands: the role's
 *  conversations. The Dashboard stays at its own URL, under More. */
function homeFor(staff: Pick<Staff, 'role' | 'permissions'>): string {
  const role = staff.role
  if (isSuperAdmin(role)) return '/chat'
  // PD-40/PD-41: the Designer's whole Admin Web is the Certificates page. (A Pronunciation reviewer used to land
  // on Lesson audio, which is gone: they land here like any specialist.)
  if (role === 'specialist') return '/certificates'
  // The legacy department roles (finance, technical, academic) have no
  // conversations: they land on their Tasks (PD-47). Operators land in their
  // conversations: the chat workspace on the real API.
  return isDepartment(role) ? '/today?tab=mine' : '/chat'
}

export function AppRoutes() {
  const { isLoading, isAuthenticated, staff } = useSession()

  if (isLoading) return <LoadingState />
  if (!isAuthenticated || !staff) return <LoginPage />

  return (
    <LegalGuard>
    <AppShell>
      <RouteErrorBoundary>
      <Routes>
        <Route path="/" element={<Navigate to={homeFor(staff)} replace />} />
        <Route path="/chat" element={<Area area="chat"><ChatPage /></Area>} />
        <Route path="/chat/:conversationId" element={<Area area="chat"><ChatPage /></Area>} />
        {/* PD-13: the Calls page; the super admin reaches it as /admin/calls. A
            call link (members-only) lands on /calls/join/:id for both. */}
        <Route path="/calls" element={<Area area="calls"><CallsPage /></Area>} />
        <Route path="/calls/join/:scheduledCallId" element={<Area area="calls"><JoinLinkPage /></Area>} />
        <Route path="/organization" element={<Area area="organization"><OrganizationPage /></Area>} />
        {/* The Teachers area (features/teachers/area.tsx): Statistics is its base tab. */}
        <Route path="/teachers" element={<Area area="teachers"><TeacherStatsPage inTeachersArea /></Area>} />
        <Route path="/teachers/needs-action" element={<Area area="teachers"><NeedsActionPage /></Area>} />
        <Route path="/teachers/schedules" element={<Area area="teachers"><OldDeskRedirect /></Area>} />
        <Route path="/teachers/students" element={<Area area="teachers"><StudentsPage /></Area>} />
        {/* PD-38: the academy's scheduling calendar; the server decides each request (GET /calendar*). */}
        <Route path="/schedule" element={<Area area="schedule"><SchedulePage /></Area>} />
        <Route path="/schedule/students" element={<Area area="student-schedules"><OldDeskRedirect /></Area>} />
        {/* PD-10 Teacher Files: a tab of the same area; the server refuses anyone else. */}
        <Route path="/teachers/files" element={<Area area="teachers"><TeacherFilesPage basePath="/teachers/files" /></Area>} />
        <Route path="/teachers/files/:teacherId" element={<Area area="teachers"><TeacherFilePage basePath="/teachers/files" /></Area>} />
        {/* PD-92: المعلمون الجدد -- the applications of new teachers; the server decides who may open them. */}
        <Route path="/teachers/applicants" element={<Area area="teachers"><ApplicantsPage basePath="/teachers/applicants" /></Area>} />
        <Route path="/teachers/applicants/:id" element={<Area area="teachers"><ApplicantPage basePath="/teachers/applicants" /></Area>} />
        {/* PD-96: الموظفين الجدد -- staff hiring has its own page under People (it left the Teachers area 2026-12-29); the server decides who may open it. The old addresses redirect. */}
        <Route path="/hiring" element={<Area area="hiring"><HiringPage basePath="/hiring" /></Area>} />
        <Route path="/hiring/:id" element={<Area area="hiring"><HiringApplicantPage basePath="/hiring" /></Area>} />
        <Route path="/teachers/hiring" element={<HiringMoved />} />
        <Route path="/teachers/hiring/:id" element={<HiringMoved />} />
        {/* PD-12: the department's queues, tabs of the same area. */}
        {/* PD-41: certificates have their own page; the PD-12 tab lands there. */}
        <Route path="/certificates" element={<Area area="certificates"><CertificatesPage /></Area>} />
        {/* Lesson audio's admin page is gone (2026-12): its old address lands on the Academy calendar. */}
        <Route path="/lesson-audio" element={<Navigate to="/schedule" replace />} />
        {/* PD-57: the moderation queue; the server decides each request (GET /moderation/reports*). */}
        <Route path="/moderation" element={<ReportsMoved />} />
        <Route path="/teachers/certificates" element={<Navigate to="/certificates?category=student" replace />} />
        {/* PD-26's page: since PD-52 only where its old links land (the two teacher-records pages). */}
        <Route path="/teachers/supervision" element={<Area area="teachers"><TeacherSupervisionPage basePath="/teachers" /></Area>} />
        {/* PD-35 B5: escalation cases. They live on the Today page's Escalations tab (/cases redirects there); the old Teachers tab's link still lands there. */}
        <Route path="/teachers/cases" element={<Navigate to="/today?tab=cases" replace />} />
        {/* PD-39: the teachers' boards, read only; the server decides each teacher. */}
        <Route path="/teachers/boards" element={<HiddenUnlessUnfinished><Area area="teachers"><RequirePermission any={BOARD_KEYS}><TeacherBoardsPage basePath="/teachers" /></RequirePermission></Area></HiddenUnlessUnfinished>} />
        <Route path="/teachers/boards/:boardId" element={<HiddenUnlessUnfinished><Area area="teachers"><RequirePermission any={BOARD_KEYS}><BoardViewerPage basePath="/teachers" /></RequirePermission></Area></HiddenUnlessUnfinished>} />
        <Route path="/cases" element={<ToToday from="cases" />} />
        {/* PD-52: Attendance & Complaints, a page of its own (Operations, the Teachers department, and later Sales). */}
        <Route path="/teacher-attendance" element={<Area area="teacher-attendance"><TeacherAttendancePage basePath="/teachers" /></Area>} />
        {/* Grants & testimonials are tabs of Attendance & Complaints now; the old address lands on the tab. */}
        <Route path="/teacher-grants" element={<MovedTo to="/teacher-attendance" section="grants" />} />
        <Route path="/teachers/leave" element={<Navigate to="/teacher-attendance?section=leave" replace />} />
        {/* PD-11 T4: Sales' trials and Operations' new students (features/trials/area.tsx). */}
        <Route path="/trials" element={<Area area="trials"><TrialsPage /></Area>} />
        {/* PD-94: groups and courses; the server decides each request (/lesson-groups*). */}
        <Route path={LESSON_GROUPS_PATH} element={<Area area="lesson-groups"><LessonGroupsPage /></Area>} />
        <Route path={`${LESSON_GROUPS_PATH}/:id`} element={<Area area="lesson-groups"><GroupPage /></Area>} />
        <Route path={SALES_PIPELINE_PATH} element={<Area area="sales-pipeline"><SalesPipelinePage /></Area>} />
        <Route path="/trials/new-students" element={<Area area="trials"><NewStudentsPage /></Area>} />
        <Route path="/teachers/discipline" element={<Navigate to="/teacher-attendance?section=excuses" replace />} />
        {/* PD-12 S3: Operations; the super admin reaches it as /admin/instalments. */}
        {/* Parent money is one page now (الأقساط، المدفوعات، الفلوس الداخلة): the old addresses lead to their tab. */}
        <Route path="/instalments" element={<ParentMoneyMoved section="instalments" />} />
        {/* PD-17: the administration's Parent Profile (the super admin lists parents at /admin/parents). */}
        <Route path="/parents" element={<Area area="parents"><ParentsPage /></Area>} />
        <Route path="/parents/:contactId" element={<Area area="parents"><ParentProfilePage /></Area>} />
        {/* PD-27: receipts to verify and payment settings (the super admin reaches it as /admin/payments). */}
        <Route path="/payments" element={<ParentMoneyArea><ParentMoneyPage /></ParentMoneyArea>} />
        {/* Phase 3: Money in and the customer breakdown (tab); the section is shown only when GET /money-in/access enables it. */}
        <Route path="/money-in" element={<ParentMoneyMoved section="income" />} />
        {/* Phase 4: Expenses (money out), ads and recurring; shown only when GET /money-out/access enables it. */}
        {/* الحسابات (PD-82): the Expenses and Month-result pages are tabs of /finance; their old addresses lead there when the payroll feature is on. */}
        <Route path="/expenses" element={<HubOr tab="expenses"><Area area="expenses"><ExpensesPage /></Area></HubOr>} />
        {/* Phase 5: Month result; shown only when GET /month-result/access enables it. */}
        <Route path="/month-result" element={<HubOr tab="result"><Area area="month-result"><MonthResultPage /></Area></HubOr>} />
        {/* PD-103: the supervisor month is the first view of the "حصيلة المشرفات" tab; its own address leads there (month and staff kept). */}
        <Route path="/supervisor-month" element={<ParentMoneyMoved section="income" tab="supervisors" />} />
        <Route path="/finance" element={<HubArea><FinanceHubPage /></HubArea>} />
        <Route path="/finance/payslip/:kind/:id" element={<HubArea><PayslipPage /></HubArea>} />
        <Route path="/finance/items/:departmentId" element={<HubArea><ItemsPage /></HubArea>} />
        {/* PD-29: the Materials library (the super admin and the Teachers manager). */}
        <Route path="/materials" element={<Area area="materials"><MaterialsPage /></Area>} />
        {/* PD-17: the Student Profile. Several departments open it, so the server alone decides. */}
        {/* PD-60: People -> Students; the server decides each row. */}
        <Route path="/students" element={<Area area="students"><StudentDirectoryPage /></Area>} />
        <Route path="/students/packages" element={<Area area="students"><LessonPackagesPage /></Area>} />
        <Route path="/students/:learnerId" element={<StudentProfilePage />} />
        <Route path="/tasks" element={<ToToday from="tasks" />} />
        <Route path="/dashboard" element={<ToToday from="dashboard" />} />
        {/*
          Stories: one studio, two homes. Operators (admin, coverage, manager)
          publish under /stories; the super admin under /admin/stories. The
          server decides every request on its own (canPublishStory).
        */}
        <Route path="/stories" element={<Area area="stories"><StoriesStudio basePath="/stories" /></Area>} />
        <Route path="/stories/new" element={<Area area="stories"><StoryComposer basePath="/stories" /></Area>} />
        <Route path="/stories/:storyId" element={<Area area="stories"><StoryInsights basePath="/stories" /></Area>} />
        {/* Announcements for a supervisor (her own students' families) and the sent log for a department manager; the super admin uses /admin/notifications. The server decides every request. */}
        <Route path="/announcements" element={<Area area="announcements"><AnnouncementsPage /></Area>} />
        {/*
          Teacher qualification certificates: the review queue (Teacher Profile
          V2). Not PD-12's student certificates, which live under Teachers.
          The server decides every request (canReviewTeacherProfile).
        */}
        <Route
          path="/teacher-profiles"
          element={<CredentialReviewMoved />}
        />
        {/* PD-21: account administration -- every staff role; the server decides each account and action. */}
        <Route path="/accounts" element={<Area area="accounts"><AccountsPage /></Area>} />
        {/* PD-40: tabs of the Accounts page, each for the permission keys /me reports; the server decides every request. */}
        <Route
          path="/accounts/staff"
          element={<Area area="accounts"><StaffAccountsPage /></Area>}
        />
        <Route
          path="/accounts/roles"
          element={<Area area="accounts"><RequirePermission any={ROLE_PAGE_KEYS}><RolesPage /></RequirePermission></Area>}
        />
        {/* Users, folded in as the Directory tab (super admin; GET /admin/users is refused to anyone else). */}
        <Route path="/accounts/directory" element={<SuperAdminOnly><Area area="accounts"><DirectoryPage /></Area></SuperAdminOnly>} />
        <Route path="/admin/users" element={<MovedTo to="/accounts/directory" />} />
        {/* Teacher pay is finance, not login accounts: Finance > Payroll (المرتبات); the file's own flags and the server decide every figure. */}
        <Route path="/payroll" element={<Area area="payroll"><TeacherPayPage /></Area>} />
        <Route path="/payroll/settings" element={<Area area="payroll"><PayrollSettingsPage /></Area>} />
        {/* Payroll department tabs (feature.payroll_tabs): each tab for the roles GET /payroll-tabs/access reports; the server decides every request. */}
        {TAB_ORDER.map((tab) => (
          <Route key={tab} path={payrollTabPath(tab)} element={<Area area="payroll">{tabPage(tab)}</Area>} />
        ))}
        <Route path="/accounts/teacher-pay" element={<MovedTo to="/payroll" />} />
        {/* PD-21: a support session (acting as a parent or teacher); the token lives in memory only. */}
        <Route path="/support/:impersonationId" element={<Area area="accounts"><SupportSessionPage /></Area>} />
        {/*
          Staff profiles: every staff role, no Area gate. What a profile shows
          and what may be changed on it is decided by /staff-profiles per
          request; the route only names which profile to ask for.
        */}
        <Route path="/profile" element={<ProfilePage />} />
        {/* PD-23: the signed-in staff member's own devices and sessions, every
            role (GET /me/sessions answers only for the caller). A static
            segment, so it outranks /profile/:staffId. */}
        <Route path="/profile/devices" element={<DevicesPage />} />
        {/* PD-34: every staff member's own Notification Center; the server
            answers only for the caller. */}
        <Route path="/notifications" element={<NotificationsPage />} />
        {/* Today: reached from the logo, every role. Each figure on it comes from a
            list the account can already open; the server still answers each one. */}
        <Route path="/today" element={<TodayPage />} />
        {/* Team is the by-manager view of Accounts > Staff accounts now; /staff-profiles still decides who a viewer may list. */}
        <Route path="/team" element={<Navigate to="/accounts/staff?view=team" replace />} />
        {/* Requests: one read-only queue over the request pages the account already has
            (trials, new students, certificates, renewals, receipts). No gate of its own:
            each list is asked for only if its page is offered, and the server answers each. */}
        <Route path="/requests" element={<RequestsPage />} />
        <Route path="/profile/:staffId" element={<ProfilePage />} />
        {/* The read-only "All conversations" page is gone (owner, 2026-12-16): Chat shows the super admin every conversation.
            An old link opens the same conversation there. */}
        <Route path="/admin/conversations" element={<AdminConversationsMoved />} />
        {/* Settings (الإعدادات): one page, five sections. Each section is for whoever the server lets change it (the page lists only
            those); /settings/contact-shield keeps its old address as a section. The old addresses of the finance settings move here. */}
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/settings/:section" element={<SettingsPage />} />
        <Route path="/finance/settings" element={<MovedTo to={FINANCE_SETTINGS_PATH} />} />
        <Route path="/admin/settings" element={<MovedTo to={FINANCE_SETTINGS_PATH} />} />
        {/* Reports & analytics was the teacher statistics a second time: its address lands on the Statistics tab. */}
        <Route path="/admin/reports" element={<MovedTo to="/teachers" />} />
        <Route
          path="/admin/:section"
          element={<SuperAdminOnly><AdminSectionPage /></SuperAdminOnly>}
        />
        <Route path="/admin/teachers/certificates" element={<Navigate to="/certificates?category=student" replace />} />
        <Route path="/admin/teachers/discipline" element={<Navigate to="/admin/teacher-attendance?section=excuses" replace />} />
        <Route path="/admin/teachers/leave" element={<Navigate to="/admin/teacher-attendance?section=leave" replace />} />
        <Route
          path="/admin/teacher-attendance"
          element={<SuperAdminOnly><TeacherAttendancePage basePath={adminSectionPath('teachers')} /></SuperAdminOnly>}
        />
        <Route path="/admin/teacher-grants" element={<MovedTo to="/admin/teacher-attendance" section="grants" />} />
        <Route
          path="/admin/teachers/supervision"
          element={<SuperAdminOnly><TeacherSupervisionPage basePath={adminSectionPath('teachers')} /></SuperAdminOnly>}
        />
        <Route path="/admin/teachers/boards" element={<HiddenUnlessUnfinished><SuperAdminOnly><TeacherBoardsPage basePath={adminSectionPath('teachers')} /></SuperAdminOnly></HiddenUnlessUnfinished>} />
        <Route path="/admin/teachers/boards/:boardId" element={<HiddenUnlessUnfinished><SuperAdminOnly><BoardViewerPage basePath={adminSectionPath('teachers')} /></SuperAdminOnly></HiddenUnlessUnfinished>} />
        <Route path="/admin/teachers/applicants" element={<SuperAdminOnly><ApplicantsPage basePath="/admin/teachers/applicants" /></SuperAdminOnly>} />
        <Route path="/admin/teachers/applicants/:id" element={<SuperAdminOnly><ApplicantPage basePath="/admin/teachers/applicants" /></SuperAdminOnly>} />
        <Route path="/admin/teachers/hiring" element={<HiringMoved />} />
        <Route path="/admin/teachers/hiring/:id" element={<HiringMoved />} />
        <Route
          path="/admin/teachers/:teacherId"
          element={<SuperAdminOnly><TeacherFilePage basePath={adminSectionPath('teachers')} /></SuperAdminOnly>}
        />
        <Route
          path="/admin/stories/new"
          element={<SuperAdminOnly><StoryComposer basePath={adminSectionPath('stories')} /></SuperAdminOnly>}
        />
        <Route
          path="/admin/stories/:storyId"
          element={<SuperAdminOnly><StoryInsights basePath={adminSectionPath('stories')} /></SuperAdminOnly>}
        />
        {/*
          Reserved seam (docs/admin/backend-contract-required.md §10):
          /approvals is intentionally unregistered. It exists in the AI #4
          role assignment but in no part of the product brief, so it is not
          built. Adding it is a single Route here plus a nav registry entry —
          no refactor. (/calls was the other seam; PD-13 filled it.)
        */}
        <Route path="*" element={<Navigate to={homeFor(staff)} replace />} />
      </Routes>
      </RouteErrorBoundary>
    </AppShell>
    </LegalGuard>
  )
}

/**
 * The two old scheduling desks (/teachers/schedules, /schedule/students) are the Students view of the one
 * calendar now: the same teacher / student / times keys carry over, and the old address is replaced, not kept
 * in the history. (A single-page app can only redirect in the browser; no server rule exists for it.)
 */
/** PD-96: the old addresses of staff hiring (under Teachers) land on its own page, the applicant and the filters kept. */
function HiringMoved() {
  const { id } = useParams()
  const { search } = useLocation()
  return <Navigate to={`/hiring${id ? `/${id}` : ''}${search}`} replace />
}

function OldDeskRedirect() {
  const { search } = useLocation()
  const next = new URLSearchParams(search)
  next.set('students', '1')
  return <Navigate to={`/schedule?${next.toString()}`} replace />
}
