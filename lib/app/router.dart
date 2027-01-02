import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../core/crash/crash_reporting.dart';
import '../core/orientation/orientation_policy.dart';
import '../features/auth/domain/auth_state.dart';
import '../features/auth/presentation/sign_in_screen.dart';
import '../features/billing/presentation/my_payments_screen.dart';
import '../features/calls/presentation/call_route_screen.dart';
import '../features/calls/presentation/calls_screen.dart';
import '../features/conversations/application/chat_realtime.dart';
import '../features/conversations/application/realtime_keeper.dart';
import '../features/conversations/presentation/chat_archive_screen.dart';
import '../features/conversations/domain/management_feed.dart';
import '../features/conversations/presentation/chats_screen.dart';
import '../features/feedback/presentation/teacher_feedback_screen.dart';
import '../features/lessons/presentation/child_schedule_screen.dart';
import '../features/management/application/role_tabs_flag.dart';
import '../features/schedule/presentation/schedule_screen.dart';
import '../features/lessons/presentation/teacher_schedule_screen.dart';
import '../features/materials/presentation/child_materials_screen.dart';
import '../features/messages/application/chat_activity.dart';
import '../features/messages/presentation/chat_screen_route.dart';
import '../features/messages/presentation/conversation_media_screen.dart';
import '../features/messages/presentation/starred_messages_screen.dart';
import '../features/moderation/presentation/blocked_people_screen.dart';
import '../features/moderation/presentation/my_reports_screen.dart';
import '../features/management/application/admin_web_config.dart';
import '../features/management/presentation/admin_web_screen.dart';
import '../features/management/domain/managed_task.dart';
import '../features/management/domain/management_home.dart';
import '../features/management/departments/domain/department_hub.dart';
import '../features/management/departments/presentation/dept_web_screen.dart';
import '../features/management/departments/presentation/department_tab_entry.dart';
import '../features/management/departments/presentation/leads_screen.dart';
import '../features/management/departments/presentation/new_students_screen.dart';
import '../features/management/departments/presentation/teacher_files_screen.dart';
import '../features/management/departments/presentation/team_screen.dart';
import '../features/management/departments/presentation/trials_screen.dart';
import '../features/management/presentation/manage_home_entry.dart';
import '../features/management/presentation/manage_placeholder_screen.dart';
import '../features/management/presentation/manage_web_page_screen.dart';
import '../features/management/presentation/managed_task_list_screen.dart';
import '../features/management/presentation/my_tasks_screen.dart';
import '../features/notifications/presentation/notification_center_screen.dart';
import '../features/notifications/presentation/notification_settings_screen.dart';
import '../features/presence/application/presence.dart';
<<<<<<< HEAD
import '../features/applicants/domain/applicant_models.dart';
import '../features/applicants/presentation/applicant_detail_screen.dart';
import '../features/applicants/presentation/applicants_list_screen.dart';
=======
import '../features/academy/presentation/academy_routes.dart';
import '../l10n/app_localizations.dart';
import '../features/academy/presentation/academy_screen.dart';
import '../features/academy/presentation/finance_screens.dart';
import '../features/academy/presentation/supervisor_month_screen.dart';
>>>>>>> origin/feat/mgmt-academy
import '../features/payroll/domain/payroll_models.dart';
import '../features/payroll/presentation/payroll_format.dart';
import '../features/payroll/presentation/payroll_screen.dart';
import '../features/payroll/presentation/payroll_slip_screen.dart';
import '../features/profile/presentation/my_profile_screen.dart';
import '../features/profile/presentation/profile_screen.dart';
import '../features/sales_payments/presentation/family_billing_screen.dart';
import '../features/sales_payments/presentation/parent_file_screen.dart';
import '../features/sales_payments/presentation/payments_desk_screen.dart';
import '../features/sessions/presentation/devices_screen.dart';
import '../features/settings/presentation/change_password_screen.dart';
import '../features/settings/presentation/date_time_screen.dart';
import '../features/settings/presentation/delete_account_screen.dart';
import '../features/settings/presentation/settings_screen.dart';
import '../features/chat_info/presentation/conversation_info_entry.dart';
import '../features/staff_groups/presentation/new_staff_group_screen.dart';
import '../features/staff_groups/presentation/staff_group_info_screen.dart';
import '../features/stories/presentation/story_viewer_screen.dart';
import '../features/students_mgmt/application/students_mgmt_providers.dart';
import '../features/students_mgmt/application/students_route_rule.dart';
import '../features/students_mgmt/presentation/student_page_entry.dart';
import '../features/students_mgmt/presentation/students_list_screen.dart';
import '../features/supervision/presentation/my_leave_screen.dart';
import '../features/teacher_profile/presentation/teacher_profile_screen.dart';
import '../features/whiteboards/presentation/board_editor_screen.dart';
import '../features/whiteboards/presentation/boards_screen.dart';
import '../shared/models/user_role.dart';
import 'providers.dart';
import 'shells/app_shell.dart';

/// Route paths, named once so deep links and in-app navigation cannot drift apart (§52).
abstract final class Routes {
  static const splash = '/';
  static const signIn = '/sign-in';
  static const chats = '/chats';
  static const calls = '/calls';
  static const settings = '/settings';

  /// PD-9/PD-10: the teacher's own schedule. A parent who follows a link here is sent
  /// to Chats (see the redirect).
  static const schedule = '/schedule';

  /// Retired destinations. They are not routes any more — Home and Groups both dissolved
  /// into Chats — but they are kept named here because notifications, saved links and
  /// earlier installs still point at them, and a stale link must land somewhere sensible
  /// rather than on a 404.
  static const retiredHome = '/home';
  static const retiredGroups = '/groups';

  static String conversation(String id) => '/chats/$id';

  /// A conversation opened at one message (a search hit): the thread loads older
  /// history until that message is on screen.
  static String conversationAt(String id, String messageId) =>
      '/chats/$id?m=${Uri.encodeQueryComponent(messageId)}';

  /// The live call (W7). Outside the tab shell and outside `/chats`, because a
  /// call is not a section of the app and is not a child of one conversation: an
  /// incoming call can arrive while the user is anywhere.
  static const activeCall = '/call';

  /// A person's profile, or a group's info. Reached only by tapping an avatar or a name —
  /// there is no Profile tab, and there never will be.
  static String conversationProfile(String id) => '/chats/$id/info';
  static const newStaffGroup = '/staff-groups/new';
  static const chatArchive = '/chat-archive';
  static String staffGroupInfo(String id) => '/staff-groups/$id';

  /// What has been shared in one conversation. Secondary navigation, reached only from
  /// conversation info — never a section of the app (§29).
  static String conversationMedia(String id) => '/chats/$id/media';

  /// The signed-in user's own account. Deliberately under Settings rather than alongside
  /// the profiles above: "my account" and "someone else's profile" are different things.
  static const myAccount = '/settings/account';

  /// TEACHER-023: change your own password, any role.
  static const changePassword = '/settings/password';

  /// PD-56: delete your own account (parents and teachers).
  static const deleteAccount = '/settings/delete-account';

  /// PD-12: a teacher's own leave balance and requests.
  static const myLeave = '/settings/leave';

  /// PD-39: the teacher's Boards tab, and one board full screen.
  static const boards = '/boards';
  static String board(String boardId) => '$boards/$boardId';

  /// The viewer's starred messages (their private bookmarks).
  static const starred = '/settings/starred';

  /// PD-23: the account's own sessions -- every device signed in, and signing them out.
  static const devices = '/settings/devices';

  /// PD-34: the account's own Notification Center (the bell on Chats).
  static const notifications = '/notifications';

  /// PD-34: quiet hours, names on the lock screen, which kinds push.
  static const notificationSettings = '/settings/notifications';

  /// PD-22: the account's time zone -- follow the phone, or a zone picked by hand.
  static const dateTime = '/settings/date-time';

  /// PD-57: the user's own reports and our answers.
  static const myReports = '/settings/reports';

  /// PD-57 (WP-2B): the people the user blocked, each with Unblock.
  static const blockedPeople = '/settings/blocked';

  /// The teacher's professional profile. A SEPARATE destination from
  /// [myAccount]: that screen is who you are, this one is what families read
  /// about you, and the two have different audiences and different lifecycles.
  static const teacherProfile = '/settings/professional-profile';

  /// The parent's own EDITABLE profile — photo, name and About, and the same three for each
  /// of their children. Separate from [myAccount], which is a read-only summary shared with
  /// the teacher role: conflating them would hand a teacher controls that do not apply.
  static const myProfile = '/settings/profile';

  /// PD-17: the parent's own payments. Parents only -- anyone else following a link here
  /// is sent to Chats (see the redirect) -- and of parents, the server answers only the
  /// one who holds billing for the family.
  ///
  /// PD-30: retired as a screen -- it forwards to [subscriptions], so earlier pushes and
  /// deep links still land on the parent's payments.
  static const myPayments = '/settings/payments';

  /// PD-30: the parent's Subscriptions tab -- each child's subscription above the
  /// family's payments. Parents only (see the redirect).
  static const subscriptions = '/subscriptions';

  /// Subscriptions opened at one child's card (the locked banner's button).
  static String subscriptionsFor(String learnerId) =>
      '$subscriptions?child=${Uri.encodeQueryComponent(learnerId)}';

  /// PD-20: Sales' Payments tab -- find a family by a parent's name. Sales only (see the
  /// redirect); the server decides again on every request.
  static const salesPayments = '/payments';

  /// 1.0.5: Admin Web's real pages in the app, for management accounts only (see the redirect).
  static const managePrefix = '/manage';
  static String manage(String area) => '$managePrefix/$area';

  /// One family's instalments, opened from a search result.
  static String salesFamilyBilling(String familyId) => '$salesPayments/families/$familyId';

  /// The family file (a parent's record) for management accounts; the screen draws nothing for anyone else.
  static String parentFile(String contactId) => '$salesPayments/parents/${Uri.encodeComponent(contactId)}';

  /// One story, opened full-screen from the rail.
  ///
  /// A real route rather than a bare `Navigator.push`, for the same reason the media screen is
  /// one: the back button, the Android system back gesture and a notification deep link all
  /// have to land somewhere, and a story that lapsed before the link was followed must reach a
  /// screen that says so rather than a 404.
  static String story(String id) => '/stories/$id';

  /// PD-17: one of the signed-in teacher's own students. Teachers only -- anyone else
  /// following a link here is sent to Chats (see the redirect) -- and the server answers
  /// a teacher who is not this child's with a 404 regardless.
  static String studentProfile(String learnerId) => '$studentsPrefix/$learnerId';
  static const studentsPrefix = '/students';

  /// PD-29: one child's Materials (Library, Opened this week) -- for the family, the
  /// child's own teacher and staff the server allows; the server decides.
  /// `?tab=opened` opens on "Opened this week".
  static String childMaterials(String learnerId, {bool opened = false}) =>
      '/children/$learnerId/materials${opened ? '?tab=opened' : ''}';

  /// PD-31: one child's weekly times and lessons for the next four weeks, read-only,
  /// with "Change lesson time". The family's own; the server decides.
  static String childSchedule(String learnerId) => '/children/$learnerId/schedule';

  /// PD-32 amendment: one of the parent's own feedback items, with the administration's
  /// reply -- where "The administration has replied to your feedback" opens. Parents only.
  static const feedbackPrefix = '/feedback';
  static String feedbackItem(String feedbackId) => '$feedbackPrefix/${Uri.encodeComponent(feedbackId)}';
}

/// The tab pages of the signed-in shell (the [ShellRoute] below), and the old address
/// that forwards into one ([Routes.myPayments] -> [Routes.subscriptions]).
///
/// A tab is GONE to, never pushed (PARENT-021). Pushing one over the open shell put a
/// second page with the same key on the stack: "View payments" in the Notification
/// Center crashed the parent app (`!keyReservation.contains(key)`), and a release build
/// showed a broken screen. Kept beside the shell; a test holds the two together.
const shellTabPaths = <String>{
  Routes.chats,
  Routes.calls,
  Routes.settings,
  Routes.schedule,
  Routes.salesPayments,
  '/manage/schedule',
  '/manage/home',
  ..._roleTabPaths,
  Routes.boards,
  Routes.subscriptions,
  Routes.myPayments,
};

/// The management schedule tab: the native screen only while the role tabs flag is on; otherwise the embedded Admin Web
/// page stays exactly as it was (the old route is kept on purpose).
Widget managementScheduleScreen({bool roleTabs = kRoleTabs}) => roleTabs
    ? const ScheduleScreen(key: ValueKey('manage-schedule-native'))
    : const AdminWebScreen(key: ValueKey('manage-schedule'), area: ManageArea.schedule);

/// The extra tab paths of the per-role management tab sets (the `kRoleTabs` flag, off by default).
const _roleTabPaths = <String>[
  '/manage/payroll',
  '/manage/sales',
  '/manage/teachers',
  '/manage/students',
  '/manage/payments',
  '/manage/academy',
  '/manage/operations',
  '/manage/tasks',
  // Notification targets (the native applicant lists): reached by a tap, never a tab.
  '/manage/applicants',
  '/manage/hiring',
];

/// `?month=YYYY-MM` of a route, or null when absent or malformed.
String? _monthParam(GoRouterState state) {
  final m = state.uri.queryParameters['month'];
  return m != null && isMonthKey(m) ? m : null;
}

/// Whether [location] (a path, with or without a query) is one of the shell's tabs.
bool isShellTab(String location) => shellTabPaths.contains(Uri.parse(location).path);

/// Open [location] from a screen pushed over the shell: a tab is gone to, anything
/// else (a conversation, a child's schedule) is pushed with a Back.
void openFromOverlay(GoRouter router, String location) {
  if (isShellTab(location)) {
    router.go(location);
  } else {
    unawaited(router.push(location));
  }
}

/// Rebuilds on every authentication change, so a session ending immediately evicts every
/// protected screen rather than leaving stale data on screen (§7).
/// Leave the call screen for its conversation — "Message" or "Record voice
/// message" after a call that is over.
///
/// The call route is popped FIRST, by us: [CallPresenter] then finds nothing of
/// its own on top and pops nothing else. If the conversation is what is now
/// underneath (the call was placed from it) it is REPLACED rather than pushed a
/// second time, so Back never lands on the same chat.
void openConversationFromCall(
  GoRouter router,
  String conversationId, {
  required bool recordVoice,
}) {
  final target = Routes.conversation(conversationId);
  final location = recordVoice ? '$target?voice=1' : target;
  if (router.state.uri.path == Routes.activeCall && router.canPop()) {
    router.pop();
  }
  if (router.routerDelegate.currentConfiguration.uri.path == target) {
    router.replace(location);
  } else {
    router.push(location);
  }
}

/// Take the call route off the top: Back, or Close on a call that is over.
///
/// Only if it is still the one on top. On a locked phone this runs after the unlock
/// prompt (LR-46), by when CallPresenter may already have taken it down; popping again
/// would pop whatever was beneath the call.
void leaveCallRoute(GoRouter router) {
  if (topRoutePath(router) == Routes.activeCall && router.canPop()) router.pop();
}

/// The path of the route on top, or null before the router has one.
String? topRoutePath(GoRouter router) =>
    router.routerDelegate.currentConfiguration.isEmpty ? null : router.state.uri.path;

final routerProvider = Provider<GoRouter>((ref) {
  final notifier = _AuthRefresh(ref);
  ref.onDispose(notifier.dispose);

  return GoRouter(
    initialLocation: Routes.splash,
    // PD-56: the crash reports' navigation breadcrumbs (none unless crash reporting is on).
    // LR-39: the full-screen board learns when a page (a call) opens over it.
    observers: [...crashReportingObservers(), orientationObserver],
    refreshListenable: notifier,
    redirect: (context, state) {
      // A notification tap on Android used to arrive as `jawwid-push://open/chat%3A<id>` (older builds, or an
      // intent the system re-delivers). It is not a page: it is turned into the place it names, and anything it
      // does not name well goes home -- never the error page.
      if (state.uri.scheme == 'jawwid-push') return pushLinkLocation(state.uri);
      return _redirect(ref, state.matchedLocation);
    },
    routes: [
      GoRoute(
        path: Routes.splash,
        pageBuilder: (context, state) => _still(state, const _SplashScreen()),
      ),
      GoRoute(
        path: Routes.signIn,
        pageBuilder: (context, state) => _still(state, const SignInScreen()),
      ),
      ShellRoute(
        pageBuilder: (context, state, child) => _still(state, _RoleShell(
          currentRoute: state.matchedLocation,
          child: child,
        )),
        routes: [
          GoRoute(
            path: Routes.chats,
            pageBuilder: (context, state) {
              // The management home opens the list already filtered (`?view=waiting&supervisor=<id>`); only the
              // management list reads them, so a parent's and a teacher's Chats tab is exactly what it was.
              final view = mgmtViewFromQuery(state.uri.queryParameters['view']);
              final supervisor = state.uri.queryParameters['supervisor'];
              return _still(
                state,
                view == null && supervisor == null
                    ? const ChatsScreen()
                    : ChatsScreen(
                        key: ValueKey('chats-${state.uri.query}'),
                        initialView: view ?? MgmtView.all,
                        initialSupervisor: supervisor,
                      ),
              );
            },
          ),
          GoRoute(
            path: Routes.calls,
            pageBuilder: (context, state) => _still(state, const CallsScreen()),
          ),
          GoRoute(
            path: Routes.settings,
            pageBuilder: (context, state) => _still(state, const SettingsScreen()),
          ),
          GoRoute(
            path: Routes.schedule,
            pageBuilder: (context, state) => _still(state, const TeacherScheduleScreen()),
          ),
          GoRoute(
            path: Routes.salesPayments,
            pageBuilder: (context, state) => _still(state, const SalesPaymentsEntry()),
          ),
          GoRoute(
            path: '/manage/schedule',
            pageBuilder: (context, state) =>
                _still(state, managementScheduleScreen()),
          ),
          GoRoute(
            path: '/manage/home',
            pageBuilder: (context, state) => _still(state, const ManageHomeEntry(key: ValueKey('manage-home'))),
          ),
          GoRoute(
            path: '/manage/payroll',
            pageBuilder: (context, state) =>
                _still(state, const PayrollScreen(key: ValueKey('manage-payroll'))),
          ),
          GoRoute(
            path: '/manage/sales',
            pageBuilder: (context, state) =>
                _still(state, const DepartmentTabEntry(key: ValueKey('manage-sales'), tab: DeptTab.sales)),
          ),
          GoRoute(
            path: '/manage/teachers',
            pageBuilder: (context, state) =>
                _still(state, const DepartmentTabEntry(key: ValueKey('manage-teachers'), tab: DeptTab.teachers)),
          ),
          GoRoute(
            path: '/manage/students',
            pageBuilder: (context, state) =>
                _still(state, const AdminWebScreen(key: ValueKey('manage-students'), area: ManageArea.students)),
          ),
          GoRoute(
            path: '/manage/payments',
            pageBuilder: (context, state) =>
                // The native Payments desk with the role tabs on (receipts, instalments, families); Admin Web's page with them
                // off. `?tab=` opens one tab: a home row and a notification land on the thing they are about.
                _still(state, ManagePaymentsEntry(
                  key: ValueKey('manage-payments-${state.uri.queryParameters['tab'] ?? ''}'),
                  tab: state.uri.queryParameters['tab'],
                )),
          ),
          GoRoute(
            path: '/manage/applicants',
            pageBuilder: (context, state) => _still(
              state,
              const ApplicantsListScreen(key: ValueKey('manage-applicants'), circle: ApplicantCircle.teachers),
            ),
          ),
          GoRoute(
            path: '/manage/hiring',
            pageBuilder: (context, state) => _still(
              state,
              ApplicantsListScreen(
                key: const ValueKey('manage-hiring'),
                circle: ApplicantCircle.hiring,
                initialStage: state.uri.queryParameters['stage'],
              ),
            ),
          ),
          GoRoute(
            path: AcademyRoutes.academy,
            pageBuilder: (context, state) =>
                _still(state, const AcademyScreen(key: ValueKey('manage-academy'))),
          ),
          GoRoute(
            path: '/manage/operations',
            pageBuilder: (context, state) =>
                _still(state, const DepartmentTabEntry(key: ValueKey('manage-operations'), tab: DeptTab.operations)),
          ),
          GoRoute(
            path: '/manage/tasks',
            pageBuilder: (context, state) => _still(state, const MyTasksScreen(key: ValueKey('manage-tasks'))),
          ),
          GoRoute(
            path: Routes.boards,
            pageBuilder: (context, state) => _still(state, const BoardsScreen()),
          ),
          GoRoute(
            path: Routes.subscriptions,
            pageBuilder: (context, state) => _still(state, MyPaymentsScreen(
              // A fresh key per child asked for, so following the banner again
              // scrolls again even when the tab is already open.
              key: ValueKey('subscriptions-${state.uri.queryParameters['child'] ?? ''}'),
              focusChildId: state.uri.queryParameters['child'],
            )),
          ),
        ],
      ),
      // PD-39: a board opens full screen, above the tab bar: the page needs the room.
      // The staff archive: chats nobody can answer, and chats quiet for 30 days.
      GoRoute(
        path: Routes.chatArchive,
        pageBuilder: (context, state) => _page(state, const ChatArchiveScreen()),
      ),
      GoRoute(
        path: Routes.newStaffGroup,
        pageBuilder: (context, state) => _page(state, const NewStaffGroupScreen()),
      ),
      GoRoute(
        path: '/staff-groups/:conversationId',
        pageBuilder: (context, state) =>
            _page(state, StaffGroupInfoScreen(conversationId: state.pathParameters['conversationId']!)),
      ),
      GoRoute(
        path: '${Routes.boards}/:boardId',
        pageBuilder: (context, state) => _page(state, BoardEditorScreen(boardId: state.pathParameters['boardId']!)),
      ),
      // The places a row of the management home or tasks screen opens: pushed over the shell, with a Back.
      GoRoute(
        path: '/manage/tasks/list',
        pageBuilder: (context, state) =>
            _page(state, ManagedTaskListScreen(query: TaskQuery.fromParameters(state.uri.queryParameters))),
      ),
      // The department tabs' own places (the role tabs flag decides whether a tab leads here at all).
      GoRoute(path: DeptRoutes.opsTeam, pageBuilder: (context, state) => _page(state, const TeamScreen())),
      GoRoute(path: DeptRoutes.newStudents, pageBuilder: (context, state) => _page(state, const NewStudentsScreen())),
      GoRoute(path: DeptRoutes.leads, pageBuilder: (context, state) => _page(state, const LeadsScreen())),
      GoRoute(
        path: '${DeptRoutes.leads}/:id',
        pageBuilder: (context, state) => _page(state, LeadScreen(leadId: state.pathParameters['id']!)),
      ),
      GoRoute(path: DeptRoutes.trials, pageBuilder: (context, state) => _page(state, const TrialsScreen())),
      GoRoute(path: DeptRoutes.teacherFiles, pageBuilder: (context, state) => _page(state, const TeacherFilesScreen())),
      // TEMPORARY stand-ins for places another part builds (حصيلة المشرفات) or that have no native screen yet.
      GoRoute(
        path: DeptRoutes.supervisorMonth,
        pageBuilder: (context, state) => _page(state, const DeptWebScreen(path: '/supervisor-month')),
      ),
      GoRoute(
        path: DeptRoutes.webStandIn,
        redirect: (context, state) => DeptWeb.permits(state.uri.queryParameters['path']) ? null : Routes.chats,
        pageBuilder: (context, state) {
          final q = {...state.uri.queryParameters}..remove('path');
          return _page(state, DeptWebScreen(path: state.uri.queryParameters['path']!, query: q));
        },
      ),
      GoRoute(
        path: '/manage/web/:page',
        // A fixed list: an unknown name is not a page.
        redirect: (context, state) => ManageWebPage.tryParse(state.pathParameters['page']) == null ? Routes.chats : null,
        pageBuilder: (context, state) =>
            _page(state, ManageWebPageScreen(page: ManageWebPage.tryParse(state.pathParameters['page'])!)),
      ),
      // Conversations open full-screen, above the tab bar, so the thread gets the whole
      // viewport — the composer and keyboard already claim a large share of a small screen.
      GoRoute(
        path: '${Routes.chats}/:conversationId',
        pageBuilder: (context, state) => _page(state, ChatScreenRoute(
          conversationId: state.pathParameters['conversationId']!,
          focusMessageId: state.uri.queryParameters['m'],
          startVoiceRecording: state.uri.queryParameters['voice'] == '1',
        )),
      ),
      // The profile sits outside the tab shell, like the conversation it belongs to: it is
      // pushed on top, keeps a back button, and never highlights a tab.
      GoRoute(
        path: '${Routes.chats}/:conversationId/info',
        // Management accounts (role tabs on) get the chat information of checklist 3.6; everyone else, the same screen as before.
        pageBuilder: (context, state) => _page(state, ConversationInfoEntry(
          conversationId: state.pathParameters['conversationId']!,
        )),
      ),
      GoRoute(
        path: '${Routes.chats}/:conversationId/media',
        pageBuilder: (context, state) => _page(state, ConversationMediaScreen(
          conversationId: state.pathParameters['conversationId']!,
        )),
      ),
      // W7. Pushed on top of everything, with no tab highlighted: a call takes the
      // screen while it lasts. Leaving it returns to whatever was underneath -- on a
      // locked phone only once unlocked (LR-46, CallRouteScreen).
      GoRoute(
        path: Routes.activeCall,
        // The page it has always had (no transition, no swipe-back), stated rather than
        // changed: the call UI is W7, closed, and whether an edge swipe may leave a live
        // call is a call-UI decision, not a navigation default.
        pageBuilder: (context, state) {
          final router = GoRouter.of(context);
          return _still(state, CallRouteScreen(
            onLeave: () => leaveCallRoute(router),
            onOpenConversation: (conversationId, {required recordVoice}) =>
                openConversationFromCall(
                  router,
                  conversationId,
                  recordVoice: recordVoice,
                ),
          ));
        },
      ),
      GoRoute(
        path: Routes.myAccount,
        pageBuilder: (context, state) => _page(state, const MyAccountScreen()),
      ),
      GoRoute(
        path: Routes.changePassword,
        pageBuilder: (context, state) => _page(state, const ChangePasswordScreen()),
      ),
      GoRoute(
        path: Routes.deleteAccount,
        pageBuilder: (context, state) => _page(state, const DeleteAccountScreen()),
      ),
      GoRoute(
        path: Routes.myLeave,
        pageBuilder: (context, state) => _page(state, const MyLeaveScreen()),
      ),
      GoRoute(
        path: Routes.starred,
        pageBuilder: (context, state) => _page(state, const StarredMessagesScreen()),
      ),
      GoRoute(
        path: Routes.devices,
        pageBuilder: (context, state) => _page(state, const DevicesScreen()),
      ),
      GoRoute(
        path: Routes.notifications,
        builder: (context, state) => const NotificationCenterScreen(),
      ),
      GoRoute(
        path: Routes.notificationSettings,
        builder: (context, state) => const NotificationSettingsScreen(),
      ),
      GoRoute(
        path: Routes.myReports,
        pageBuilder: (context, state) => _page(state, const MyReportsScreen()),
      ),
      GoRoute(
        path: Routes.blockedPeople,
        pageBuilder: (context, state) => _page(state, const BlockedPeopleScreen()),
      ),
      GoRoute(
        path: Routes.dateTime,
        pageBuilder: (context, state) => _page(state, const DateTimeScreen()),
      ),
      GoRoute(
        path: Routes.teacherProfile,
        pageBuilder: (context, state) => _page(state, const TeacherProfileScreen()),
      ),
      GoRoute(
        path: Routes.myProfile,
        pageBuilder: (context, state) => _page(state, const MyProfileScreen()),
      ),
      // PD-30: Payments moved into the parent's Subscriptions tab. The old address is
      // kept, purely to forward, so an earlier push or deep link is matched rather than
      // falling through to an error page.
      GoRoute(
        path: Routes.myPayments,
        redirect: (context, state) => Routes.subscriptions,
      ),
      // Outside the shell, like a conversation: pushed over the search, with a back
      // button. The family's name rides along only for the title while it loads.
      // الأكاديمية: the read-only screens its cards open (pushed with a Back). Recording expenses and closing the
      // month stay on the web; every screen draws only what the server's own answers allow.
      GoRoute(
        path: AcademyRoutes.supervisorMonth,
        pageBuilder: (context, state) => _page(state, SupervisorMonthScreen(initialMonth: _monthParam(state))),
      ),
      GoRoute(
        path: '${AcademyRoutes.supervisorMonth}/:staffId',
        pageBuilder: (context, state) => _page(state, SupervisorMonthDetailScreen(
          staffId: state.pathParameters['staffId']!,
          month: _monthParam(state) ?? monthKeyOf(DateTime.now()),
        )),
      ),
      GoRoute(
        path: AcademyRoutes.moneyIn,
        pageBuilder: (context, state) => _page(state, MoneyInScreen(initialMonth: _monthParam(state))),
      ),
      GoRoute(
        path: AcademyRoutes.moneyOut,
        pageBuilder: (context, state) => _page(state, MoneyOutScreen(initialMonth: _monthParam(state))),
      ),
      GoRoute(
        path: AcademyRoutes.monthResult,
        pageBuilder: (context, state) => _page(state, MonthResultScreen(initialMonth: _monthParam(state))),
      ),
      // TEMPORARY target of AcademyRoutes.people: the Admin Web organization page, until a native screen exists.
      GoRoute(
        path: AcademyRoutes.people,
        pageBuilder: (context, state) => _page(state, Scaffold(
          appBar: AppBar(title: Text(L10n.of(context).acPeople)),
          body: const AdminWebScreen(area: ManageArea.organization),
        )),
      ),
      // المرتبات: one payslip, pushed over the Payroll tab with a Back (the server decides what it shows).
      // New teachers / new staff: one applicant, pushed over its list with a Back. The circle is checked; the server decides the rest.
      GoRoute(
        path: '/manage/applicant/:circle/:id',
        redirect: (context, state) =>
            ApplicantCircle.values.any((c) => c.name == state.pathParameters['circle']) ? null : Routes.chats,
        pageBuilder: (context, state) => _page(
          state,
          ApplicantDetailScreen(
            circle: ApplicantCircle.values.byName(state.pathParameters['circle']!),
            id: state.pathParameters['id']!,
          ),
        ),
      ),
      GoRoute(
        path: '/manage/payroll/slip/:kind/:id',
        pageBuilder: (context, state) => _page(state, PayrollSlipScreen(
          kind: PayeeKind.parse(state.pathParameters['kind']),
          id: state.pathParameters['id']!,
          month: isMonthKey(state.uri.queryParameters['month'] ?? '') ? state.uri.queryParameters['month']! : monthKeyOf(DateTime.now()),
          dept: PayDept.tryParse(state.uri.queryParameters['dept']),
        )),
      ),
      GoRoute(
        path: '${Routes.salesPayments}/parents/:contactId',
        pageBuilder: (context, state) => _page(state, ParentFileScreen(
          contactId: state.pathParameters['contactId']!,
          name: state.extra is String ? state.extra! as String : null,
        )),
      ),
      GoRoute(
        path: '${Routes.salesPayments}/families/:familyId',
        pageBuilder: (context, state) => _page(state, FamilyBillingScreen(
          familyId: state.pathParameters['familyId']!,
          familyName: state.extra is String ? state.extra! as String : null,
        )),
      ),
      GoRoute(
        path: '/children/:learnerId/materials',
        pageBuilder: (context, state) => _page(state, ChildMaterialsScreen(
          learnerId: state.pathParameters['learnerId']!,
          childName: state.extra is String ? state.extra! as String : null,
          initialTab: state.uri.queryParameters['tab'] == 'opened' ? 1 : 0,
        )),
      ),
      GoRoute(
        path: '${Routes.feedbackPrefix}/:feedbackId',
        pageBuilder: (context, state) => _page(state, FeedbackItemScreen(
          feedbackId: state.pathParameters['feedbackId']!,
        )),
      ),
      GoRoute(
        path: '/children/:learnerId/schedule',
        pageBuilder: (context, state) => _page(state, ChildScheduleScreen(
          learnerId: state.pathParameters['learnerId']!,
          childName: state.extra is String ? state.extra! as String : null,
        )),
      ),
      GoRoute(
        path: '${Routes.studentsPrefix}/:learnerId',
        // A teacher gets the teacher's Student Profile, unchanged; a management account the native student page.
        pageBuilder: (context, state) => _page(state, StudentPageEntry(
          learnerId: state.pathParameters['learnerId']!,
          name: state.extra is String ? state.extra! as String : null,
        )),
      ),
      // The students list: management accounts only, and only while the native student page is on.
      GoRoute(
        path: Routes.studentsPrefix,
        pageBuilder: (context, state) => _page(state, const MgmtStudentsListScreen()),
      ),
      // Full-screen, above the tab bar: a story is the whole viewport for as long as it is
      // open, and a tab bar underneath it would be something to tap by accident.
      GoRoute(
        path: '/stories/:storyId',
        pageBuilder: (context, state) => _page(state, StoryViewerScreen(
          storyId: state.pathParameters['storyId']!,
        )),
      ),
      // The two retired destinations, registered purely to forward. Declared as real routes
      // rather than left to the top-level redirect so that an old link is *matched* and
      // forwarded, instead of falling through to an error page.
      GoRoute(
        path: Routes.retiredHome,
        redirect: (context, state) => Routes.chats,
      ),
      GoRoute(
        path: Routes.retiredGroups,
        redirect: (context, state) => Routes.chats,
      ),
    ],
  );
});

/// The page every pushed screen is built on: a [MaterialPage], whose route takes its
/// transition from the theme -- the Cupertino slide with the edge swipe-back on iOS,
/// predictive back on Android (`JawwidTheme.pageTransitions`).
///
/// Stated on every route rather than left to go_router, because go_router 18 picks its
/// default page by finding a `MaterialApp` from the separate `material_ui` package. This
/// app's `MaterialApp` is Flutter's own, so the check failed and every route fell back to
/// go_router's plain-widgets default, a `NoTransitionPage`: no slide, and no iOS
/// swipe-back on any screen.
Page<void> _page(GoRouterState state, Widget child) => MaterialPage<void>(
      key: state.pageKey,
      name: state.name ?? state.path,
      arguments: <String, String>{...state.pathParameters, ...state.uri.queryParameters},
      restorationId: state.pageKey.value,
      child: child,
    );

/// A page that arrives in place, with no slide and nothing beneath it to swipe back to:
///
///  * the tabs -- they replace one another inside the shell (`go`, never `push`), and a
///    tab bar switches in place;
///  * the shell itself, the splash and sign-in -- the app's entry points, which `go`
///    swaps rather than stacks (signing in should not slide the tabs in);
///  * the call screen -- unchanged, see its route.
///
/// This is exactly what go_router built for EVERY route until now. A screen pushed over
/// one of these still slides in and swipes back, and the page underneath still takes the
/// iOS parallax (Flutter hands it the pushed route's delegated transition).
Page<void> _still(GoRouterState state, Widget child) => NoTransitionPage<void>(
      key: state.pageKey,
      name: state.name ?? state.path,
      arguments: <String, String>{...state.pathParameters, ...state.uri.queryParameters},
      restorationId: state.pageKey.value,
      child: child,
    );

/// Where an unauthenticated or undecided session may go.
///
/// A deep link's target id is *not* validated here — the backend remains the authority on
/// whether this user may see that conversation (§52). This only decides signed-in vs not,
/// and forwards the two retired destinations.
String? _redirect(Ref ref, String location) {
  final auth = ref.read(authControllerProvider);

  // Decide nothing until the stored session has been read, or the app flashes the login
  // screen on every cold start.
  if (auth is AuthUnknown) {
    return location == Routes.splash ? null : Routes.splash;
  }

  final atEntry = location == Routes.signIn || location == Routes.splash;

  // Signed out: go to sign-in unless already there. Treating the splash as an acceptable
  // destination here is what stranded the app on the loading spinner — the splash is a
  // waiting state for AuthUnknown only, never somewhere to come to rest.
  if (!auth.isAuthenticated) {
    return location == Routes.signIn ? null : Routes.signIn;
  }

  // Signing in lands on the conversations, with nothing in between. "I opened Jawwid Chat,
  // so I see my chats" is the whole mental model, and a dashboard stop on the way would
  // undo it on every single launch.
  if (atEntry) return Routes.chats;

  // Stories are for parents and teachers: management accounts (super admin, managers, supervisors) have none.
  if (location.startsWith('/stories/') && ref.read(currentRoleProvider) == UserRole.sales) return Routes.chats;

  // Home and Groups are gone. Both were views of the same conversations, so both forward
  // to the list that now holds them; Groups arrives at Chats, where the Groups chip is one
  // tap away.
  if (location == Routes.retiredHome || location == Routes.retiredGroups) {
    return Routes.chats;
  }

  // The Schedule is a teacher's (PD-10). A parent following a stale or shared link lands
  // on their chats, where their children's lessons already arrive as cards.
  if (location == Routes.schedule && ref.read(currentRoleProvider) != UserRole.teacher) {
    return Routes.chats;
  }

  // PD-39: Boards are a teacher's. Anyone else following a link lands on their chats;
  // the server refuses them regardless.
  if ((location == Routes.boards || location.startsWith('${Routes.boards}/')) && ref.read(currentRoleProvider) != UserRole.teacher) {
    return Routes.chats;
  }

  // A Student Profile is a teacher's (PD-17). A parent never reaches one: their own
  // children are in their own screens, and nothing of another family is theirs to open.
  // A management account (the server's facts: staffRole and lessons access) gets the native student page and list
  // while it is on ([studentPageEnabledProvider]); a teacher keeps hers and never the list.
  final studentsMoved = studentsRedirect(
    location: location,
    role: ref.read(currentRoleProvider),
    kind: ref.read(authControllerProvider).user?.managementKind,
    enabled: ref.read(studentPageEnabledProvider),
    studentsPrefix: Routes.studentsPrefix,
    chats: Routes.chats,
  );
  if (studentsMoved != null) return studentsMoved;

  // Payments are a parent's (PD-17), and so is Subscriptions (PD-30), where they now
  // live. A teacher never sees a family's money.
  if ((location == Routes.myPayments || location == Routes.subscriptions) &&
      ref.read(currentRoleProvider) != UserRole.parent) {
    return Routes.chats;
  }

  // PD-20: the remaining one-role screens. A parent's own editable profile is a
  // parent's; a teacher's professional profile and leave are a teacher's. Sales -- staff,
  // whom the server refuses on every one of them -- reaches none.
  final role = ref.read(currentRoleProvider);
  if (location == Routes.myProfile && role != UserRole.parent) return Routes.chats;
  // PD-32: a feedback item is the parent's own; nobody else has one to open.
  if (location.startsWith('${Routes.feedbackPrefix}/') && role != UserRole.parent) return Routes.chats;
  if ((location == Routes.teacherProfile || location == Routes.myLeave) && role != UserRole.teacher) {
    return Routes.chats;
  }

  // 1.0.5: Admin Web's pages are for management accounts. A parent or a teacher following a link here lands on
  // their chats; the web's own pages and the API refuse them regardless.
  if ((location == Routes.managePrefix || location.startsWith('${Routes.managePrefix}/')) && role != UserRole.sales) {
    return Routes.chats;
  }

  // Sales' Payments (find a family, its instalments, record a payment) is Sales' alone.
  if ((location == Routes.salesPayments || location.startsWith('${Routes.salesPayments}/')) && role != UserRole.sales) {
    return Routes.chats;
  }

  return null;
}

class _RoleShell extends ConsumerWidget {
  const _RoleShell({required this.currentRoute, required this.child});

  final String currentRoute;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final role = ref.watch(currentRoleProvider);
    if (role == null) return const _SplashScreen();

    // Live chat for as long as a signed-in shell is on screen: the list and
    // open threads follow the server without a pull-to-refresh.
    ref.watch(chatRealtimeProvider);
    // Chat basics: the heartbeat that keeps this account "online", and the typing/recording state the chat list shows.
    ref.watch(presenceChannelProvider);
    ref.watch(chatActivityProvider.select((_) => null));
    // ... and comes back after the API restarts (PARENT-015).
    ref.watch(realtimeKeeperProvider);

    // Android back on another tab returns to Chats first, and only Back on Chats
    // leaves the app -- the start-destination rule of every Android app with a tab
    // bar (WhatsApp included). Nothing is pushed here, so this never stands in the
    // way of a screen above the tabs; and a tab root has no iOS swipe-back to lose.
    final onChats = currentRoute == Routes.chats || currentRoute.startsWith('${Routes.chats}/');
    return PopScope(
      canPop: onChats,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) context.go(Routes.chats);
      },
      child: AppShell(
        role: role,
        user: ref.watch(authControllerProvider.select((state) => state.user)),
        currentRoute: currentRoute,
        onDestinationSelected: (route) => context.go(route),
        child: child,
      ),
    );
  }
}

class _SplashScreen extends StatelessWidget {
  const _SplashScreen();

  @override
  Widget build(BuildContext context) => const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
}

class _AuthRefresh extends ChangeNotifier {
  _AuthRefresh(this._ref) {
    _subscription = _ref.listen(
      authControllerProvider,
      (_, _) => notifyListeners(),
    );
  }

  final Ref _ref;
  late final ProviderSubscription<AuthState> _subscription;

  @override
  void dispose() {
    _subscription.close();
    super.dispose();
  }
}


/// Where a `jawwid-push://...` location goes: the start page, which sends the person home.
///
/// Android no longer hands the router such a link at all (the notification's intent carries no data). One that still
/// arrives (an older build, an intent the system re-delivers) is never a page, and must never be turned into a route
/// here: opening a chat from a redirect would stack a second page over the one the push bridge opens (a duplicate
/// page key). The tap itself is routed, once, by the push bridge (`PushOpenCoordinator`), which only ever puts an
/// id-shaped conversation id into a route.
@visibleForTesting
String pushLinkLocation(Uri uri) => Routes.splash;
