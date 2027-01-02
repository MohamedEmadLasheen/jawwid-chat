import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../design/tokens.dart';
import '../../features/management/application/role_tabs_flag.dart';
import '../../features/conversations/application/conversations_controller.dart';
import '../../features/notifications/presentation/push_health_banner.dart';
import '../../features/notifications/presentation/push_permission_explainer_host.dart';
import '../../features/profile/presentation/location_prompt_gate.dart';
import '../../l10n/app_localizations.dart';
import '../../shared/models/auth.dart';
import '../../shared/models/management_kind.dart';
import '../../shared/models/user_role.dart';

/// One destination in a bottom tab bar.
class ShellDestination {
  const ShellDestination({
    required this.route,
    required this.icon,
    required this.selectedIcon,
    required this.label,
  });

  final String route;
  final IconData icon;
  final IconData selectedIcon;

  /// Resolved at render time from [L10n] — never a stored string (§46).
  final String Function(L10n) label;
}

/// **Chats · Calls · Settings**, for every role (plus Schedule for a teacher, Payments
/// for Sales, Subscriptions for a parent).
///
/// The shells used to differ (`decisions.md` DD-08): a parent got Home · Jawwid · Groups ·
/// Settings and a teacher got Home · Groups · Settings, on the reasoning that a parent's
/// centre of gravity is "my children" and a teacher's is "my groups".
///
/// That reasoning holds — and it is satisfied *inside* Chats, by the order the list is
/// already built in, not by giving the two roles different maps of the app. What the split
/// actually produced was three destinations that all led to conversations, so "where is my
/// child's group?" had three plausible answers: Home, Jawwid, or Groups. One list, filtered,
/// answers it once. Groups is now a filter chip; the Jawwid thread is the first row.
abstract final class Shells {
  static const chats = ShellDestination(
    route: '/chats',
    icon: Icons.chat_bubble_outline,
    selectedIcon: Icons.chat_bubble,
    label: _chatsLabel,
  );

  static const destinations = <ShellDestination>[
    chats,
    ShellDestination(
      route: '/calls',
      icon: Icons.phone_outlined,
      selectedIcon: Icons.phone,
      label: _callsLabel,
    ),
    ShellDestination(
      route: '/settings',
      icon: Icons.settings_outlined,
      selectedIcon: Icons.settings,
      label: _settingsLabel,
    ),
  ];

  /// PD-9/PD-10 (2026-10-18): a teacher's own Schedule -- the one surface the Teacher
  /// Account freeze reopened. Second, beside Chats: a teacher's day is their lessons and
  /// the chats they report in.
  static const schedule = ShellDestination(
    route: '/schedule',
    icon: Icons.calendar_month_outlined,
    selectedIcon: Icons.calendar_month,
    label: _scheduleLabel,
  );

  /// PD-39 (2026-10-29): the teacher's Boards -- the whiteboard they teach on and
  /// prepare lessons with. Teachers only; third, after Schedule.
  static const boards = ShellDestination(
    route: '/boards',
    icon: Icons.draw_outlined,
    selectedIcon: Icons.draw,
    label: _boardsLabel,
  );

  /// PD-20 (2026-10-22): Sales' Payments -- find a family, read its instalments, record
  /// a payment. Sales only; third, before Settings.
  static const salesPayments = ShellDestination(
    route: '/payments',
    icon: Icons.receipt_long_outlined,
    selectedIcon: Icons.receipt_long,
    label: _paymentsLabel,
  );

  /// PD-30 (2026-10-26): the parent's Subscriptions -- each child's plan, lessons left,
  /// grace and lock, then the family's payments (what Settings -> Payments was). Parents
  /// only; third, before Settings.
  static const subscriptions = ShellDestination(
    route: '/subscriptions',
    icon: Icons.card_membership_outlined,
    selectedIcon: Icons.card_membership,
    label: _subscriptionsLabel,
  );

  /// 1.0.5: a management account's Schedule -- the real Admin Web schedule grid, in the app.
  static const manageSchedule = ShellDestination(
    route: '/manage/schedule',
    icon: Icons.calendar_month_outlined,
    selectedIcon: Icons.calendar_month,
    label: _scheduleLabel,
  );

  /// 1.0.5: a management account's Management tab -- Admin Web's own pages (People, Finance, Payroll) in
  /// the app, with the web's own navigation and permissions.
  static const manage = ShellDestination(
    route: '/manage/home',
    icon: Icons.dashboard_customize_outlined,
    selectedIcon: Icons.dashboard_customize,
    label: _manageLabel,
  );

  static ShellDestination _manage(String area, IconData icon, IconData selected, String Function(L10n) label) =>
      ShellDestination(route: '/manage/$area', icon: icon, selectedIcon: selected, label: label);

  static final _roleHome = _manage('home', Icons.home_outlined, Icons.home, _homeLabel);
  static final _roleSchedule = _manage('schedule', Icons.calendar_month_outlined, Icons.calendar_month, _scheduleLabel);
  static final _rolePayroll = _manage('payroll', Icons.payments_outlined, Icons.payments, _payrollLabel);
  static final _roleAcademy = _manage('academy', Icons.school_outlined, Icons.school, _academyLabel);
  static final _roleOperations = _manage('operations', Icons.settings_suggest_outlined, Icons.settings_suggest, _operationsLabel);
  static final _roleSales = _manage('sales', Icons.trending_up_outlined, Icons.trending_up, _salesLabel);
  static final _roleTeachers = _manage('teachers', Icons.groups_outlined, Icons.groups, _teachersLabel);
  static final _roleStudents = _manage('students', Icons.child_care_outlined, Icons.child_care, _myStudentsLabel);
  static final _rolePayments = _manage('payments', Icons.receipt_long_outlined, Icons.receipt_long, _paymentsLabel);
  static final _roleTasks = _manage('tasks', Icons.task_alt_outlined, Icons.task_alt, _myTasksLabel);

  /// The per-role tab sets, first tab first. Search and the bell live at the top of the screens, and calls
  /// live inside each chat, so there is no Calls tab here. The same tab never appears twice.
  static List<ShellDestination> roleTabsFor(ManagementKind kind) => switch (kind) {
    ManagementKind.superAdmin => [_roleHome, chats, _roleSchedule, _rolePayroll, _roleAcademy],
    ManagementKind.operationsManager => [chats, _roleSchedule, _roleOperations, _rolePayroll, _roleTasks],
    ManagementKind.salesManager => [chats, _roleSchedule, _roleSales, _rolePayroll, _roleTasks],
    ManagementKind.teachersManager || ManagementKind.teachersSupervisor => [chats, _roleSchedule, _roleTeachers, _rolePayroll, _roleTasks],
    ManagementKind.supervisor => [chats, _roleSchedule, _roleStudents, _rolePayments, _roleTasks],
    // The Sales member's Payments is the native screen the Sales tabs already had.
    ManagementKind.salesMember => [chats, _roleSchedule, _roleSales, salesPayments, _roleTasks],
  };

  /// The tabs of one signed-in account. A management account (the app's `sales` role) gets Chats and Calls
  /// (native), the Schedule and Management pages of Admin Web when the server opens the calendar, and Settings;
  /// Payments stays the Sales department's (and the super admin's) as before. Offering a tab is UX only: the
  /// server answers every request. Parents and teachers are unchanged.
  ///
  /// [roleTabs] (default [kRoleTabs], off) gives a management account whose kind the server facts identify
  /// its own tab set; any other account, and every account while the flag is off, keeps the list below.
  static List<ShellDestination> forUser(AuthUser user, {bool roleTabs = kRoleTabs}) {
    if (user.role != UserRole.sales) return forRole(user.role);
    final kind = user.managementKind;
    if (roleTabs && kind != null) return roleTabsFor(kind);
    return [
      chats,
      destinations[1],
      if (user.access.calendar) manageSchedule,
      manage,
      if (user.access.sales || user.isSuperAdmin) salesPayments,
      destinations[2],
    ];
  }

  /// The destinations for a role: a parent's add [subscriptions] before Settings; a
  /// teacher's add [schedule] after Chats ([boards] is kept but not shown); Sales' add
  /// [salesPayments] before Settings.
  /// This is where a role difference belongs, not in a widget.
  static List<ShellDestination> forRole(UserRole role) => switch (role) {
    UserRole.parent => [chats, destinations[1], subscriptions, destinations[2]],
    // 2026-12-19: the Boards tab is hidden for teachers in this build. The [boards] destination, its routes and
    // screens stay, so putting `boards` back after `schedule` is the whole change to bring the tab back.
    UserRole.teacher => [chats, schedule, ...destinations.skip(1)],
    UserRole.sales => [chats, destinations[1], salesPayments, destinations[2]],
  };

  static String _homeLabel(L10n l10n) => l10n.tabHome;
  static String _payrollLabel(L10n l10n) => l10n.tabPayroll;
  static String _academyLabel(L10n l10n) => l10n.tabAcademy;
  static String _operationsLabel(L10n l10n) => l10n.tabOperations;
  static String _salesLabel(L10n l10n) => l10n.tabSales;
  static String _teachersLabel(L10n l10n) => l10n.tabTeachers;
  static String _myStudentsLabel(L10n l10n) => l10n.tabMyStudents;
  static String _myTasksLabel(L10n l10n) => l10n.tabMyTasks;
  static String _manageLabel(L10n l10n) => l10n.tabManagement;
  static String _chatsLabel(L10n l10n) => l10n.tabChats;
  static String _callsLabel(L10n l10n) => l10n.callHistoryTitle;
  static String _settingsLabel(L10n l10n) => l10n.settingsTitle;
  static String _scheduleLabel(L10n l10n) => l10n.tabSchedule;
  static String _boardsLabel(L10n l10n) => l10n.tabBoards;
  static String _paymentsLabel(L10n l10n) => l10n.tabPayments;
  static String _subscriptionsLabel(L10n l10n) => l10n.tabSubscriptions;
}

/// The tabbed frame around every signed-in screen.
///
/// Icon **and** label are always shown, never icon-only (`design-system.md` §7.5), and the
/// bar is 56dp plus the safe-area inset.
class AppShell extends ConsumerWidget {
  const AppShell({
    super.key,
    required this.role,
    required this.currentRoute,
    required this.onDestinationSelected,
    required this.child,
    this.user,
  });

  /// The signed-in account, when known: a management account's tabs follow what the server opens for it.
  final AuthUser? user;
  final UserRole role;
  final String currentRoute;
  final void Function(String route) onDestinationSelected;
  final Widget child;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final user = this.user;
    final destinations = user == null
        ? Shells.forRole(role)
        : Shells.forUser(user);

    // Real, from the loaded conversations — the same number the Unread chip shows. Zero
    // renders no badge at all rather than a "0".
    final unread = ref.watch(totalUnreadProvider);

    // An unrecognised route (a deep link into a detail screen) selects nothing rather than
    // falsely highlighting the first tab.
    final selected = destinations.indexWhere(
      (d) => currentRoute == d.route || currentRoute.startsWith('${d.route}/'),
    );

    return Scaffold(
      // PD-45: a parent whose family has no location is asked once (the server decides).
      // PD-64: a strip when the phone's own settings would keep a call from ringing (notifications off, call ring muted).
      // LR-11: every role -- the notification explanation, before the system prompt.
      body: PushPermissionExplainerHost(
        child: Column(
          children: [
            const PushHealthBanner(),
            Expanded(
              child: role != UserRole.parent
                  ? child
                  : LocationPromptGate(child: child),
            ),
          ],
        ),
      ),
      bottomNavigationBar: DecoratedBox(
        decoration: BoxDecoration(
          border: Border(top: BorderSide(color: tokens.colorBorderSubtle)),
        ),
        child: NavigationBar(
          selectedIndex: selected < 0 ? 0 : selected,
          onDestinationSelected: (index) =>
              onDestinationSelected(destinations[index].route),
          destinations: [
            for (final destination in destinations)
              NavigationDestination(
                icon: _badged(destination, destination.icon, unread),
                // Badged in the selected state too: the count is about the whole list,
                // not about which tab you happen to be looking at, and a number that
                // vanishes when you tap the tab reads as a bug.
                selectedIcon: _badged(
                  destination,
                  destination.selectedIcon,
                  unread,
                ),
                label: destination.label(l10n),
              ),
          ],
        ),
      ),
    );
  }

  /// The unread count rides the Chats tab only, and only when it is non-zero — a badge
  /// showing "0" is noise.
  static Widget _badged(
    ShellDestination destination,
    IconData icon,
    int unread,
  ) {
    if (destination.route != Shells.chats.route || unread <= 0)
      return Icon(icon);
    return Badge.count(count: unread, child: Icon(icon));
  }
}
