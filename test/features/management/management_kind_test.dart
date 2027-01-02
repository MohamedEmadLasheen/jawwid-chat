import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/shells/app_shell.dart';
import 'package:jawwid_chat/core/data/http/http_auth_repository.dart';
import 'package:jawwid_chat/features/management/application/role_tabs_flag.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/management_kind.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// A principal built the way the app builds it: `/me` body + `GET /lessons/access` body.
AuthUser fromServer(String staffRole, Map<String, Object?> access) => HttpAuthRepository.principalFrom(
  {'actorId': 'a1', 'displayName': 'X', 'kind': 'staff', 'staffRole': staffRole},
  access: StaffAccess.fromBody(access),
);

List<String> routes(AuthUser u, {required bool roleTabs}) =>
    Shells.forUser(u, roleTabs: roleTabs).map((d) => d.route).toList();

void main() {
  // kind -> (staffRole, access) -> tabs in order, first opens.
  final cases = <String, ({String role, Map<String, Object?> access, ManagementKind kind, List<String> tabs})>{
    'super admin': (
      role: 'super_admin',
      access: {'lessonManager': true, 'sales': true, 'operations': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.superAdmin,
      tabs: ['/manage/home', '/chats', '/manage/schedule', '/manage/payroll', '/manage/academy'],
    ),
    'operations manager': (
      role: 'manager',
      access: {'operations': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.operationsManager,
      tabs: ['/chats', '/manage/schedule', '/manage/operations', '/manage/payroll', '/manage/tasks'],
    ),
    'sales manager': (
      role: 'manager',
      access: {'sales': true, 'calendar': true, 'teacherFiles': true},
      kind: ManagementKind.salesManager,
      tabs: ['/chats', '/manage/schedule', '/manage/sales', '/manage/payroll', '/manage/tasks'],
    ),
    'teachers manager': (
      role: 'manager',
      access: {'lessonManager': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.teachersManager,
      tabs: ['/chats', '/manage/schedule', '/manage/teachers', '/manage/payroll', '/manage/tasks'],
    ),
    'supervisor (primary, admin)': (
      role: 'admin',
      access: {'operations': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.supervisor,
      tabs: ['/chats', '/manage/schedule', '/manage/students', '/manage/payments', '/manage/tasks'],
    ),
    'supervisor (backup, coverage)': (
      role: 'coverage',
      access: {'operations': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.supervisor,
      tabs: ['/chats', '/manage/schedule', '/manage/students', '/manage/payments', '/manage/tasks'],
    ),
    "teachers' supervisor (teachers department member)": (
      role: 'admin',
      access: {'lessonManager': true, 'calendar': true, 'supervisionPage': true, 'teacherFiles': true},
      kind: ManagementKind.teachersSupervisor,
      tabs: ['/chats', '/manage/schedule', '/manage/teachers', '/manage/payroll', '/manage/tasks'],
    ),
    'sales member': (
      role: 'admin',
      access: {'sales': true, 'calendar': true, 'teacherFiles': true},
      kind: ManagementKind.salesMember,
      tabs: ['/chats', '/manage/schedule', '/manage/sales', '/payments', '/manage/tasks'],
    ),
  };

  for (final entry in cases.entries) {
    test('${entry.key}: kind from server facts, tabs in order, no Calls tab', () {
      final u = fromServer(entry.value.role, entry.value.access);
      expect(u.role, UserRole.sales);
      expect(u.managementKind, entry.value.kind);
      expect(routes(u, roleTabs: true), entry.value.tabs);
      expect(routes(u, roleTabs: true), isNot(contains('/calls')));
      expect(routes(u, roleTabs: true).toSet().length, entry.value.tabs.length, reason: 'no tab twice');
    });
  }

  test('the two kinds of supervision are told apart by the department flag, not by the role', () {
    expect(fromServer('admin', {'operations': true}).managementKind, ManagementKind.supervisor);
    expect(fromServer('admin', {'lessonManager': true}).managementKind, ManagementKind.teachersSupervisor);
  });

  test('facts that identify no kind fall back to the current tabs even with the flag on', () {
    final u = fromServer('manager', {'calendar': true});
    expect(u.managementKind, isNull);
    expect(routes(u, roleTabs: true), routes(u, roleTabs: false));
    expect(fromServer('admin', const {}).managementKind, isNull);
  });

  test('a parent and a teacher never get a management kind', () {
    final parent = HttpAuthRepository.principalFrom({'actorId': 'p', 'kind': 'contact'});
    final teacher = HttpAuthRepository.principalFrom({'actorId': 't', 'kind': 'teacher'});
    expect(parent.managementKind, isNull);
    expect(teacher.managementKind, isNull);
  });

  test('the flag is off by default', () {
    expect(kRoleTabs, isFalse);
  });

  test('flag off: every kind keeps exactly its current tab list', () {
    for (final c in cases.values) {
      final u = fromServer(c.role, c.access);
      expect(routes(u, roleTabs: false), contains('/calls'));
      expect(routes(u, roleTabs: false), contains('/manage/home'));
      expect(Shells.forUser(u).map((d) => d.route), routes(u, roleTabs: false), reason: 'default is the flag, off');
    }
  });

  test('parent and teacher tab lists are identical with the flag on or off', () {
    final parent = HttpAuthRepository.principalFrom({'actorId': 'p', 'kind': 'contact'});
    final teacher = HttpAuthRepository.principalFrom({'actorId': 't', 'kind': 'teacher'});
    for (final on in [true, false]) {
      expect(routes(parent, roleTabs: on), ['/chats', '/calls', '/subscriptions', '/settings']);
      expect(routes(teacher, roleTabs: on), ['/chats', '/schedule', '/calls', '/settings']);
    }
  });
}
