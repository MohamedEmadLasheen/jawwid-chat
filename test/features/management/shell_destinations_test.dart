import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/shells/app_shell.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

AuthUser user(
  UserRole role, {
  StaffAccess access = StaffAccess.none,
  bool superAdmin = false,
}) => AuthUser(
  id: 'u',
  displayName: 'U',
  role: role,
  access: access,
  isSuperAdmin: superAdmin,
);

List<String> routes(AuthUser u) =>
    Shells.forUser(u).map((d) => d.route).toList();

void main() {
  test('parents and teachers get exactly the tabs they had: no management tab, ever', () {
    expect(routes(user(UserRole.parent)), [
      '/chats',
      '/calls',
      '/subscriptions',
      '/settings',
    ]);
    expect(routes(user(UserRole.teacher)), [
      '/chats',
      '/schedule',
      '/calls',
      '/settings',
    ]);
    expect(
      routes(
        user(
          UserRole.parent,
          access: const StaffAccess(calendar: true, sales: true),
        ),
      ),
      isNot(contains('/manage/home')),
    );
    expect(
      routes(
        user(
          UserRole.teacher,
          access: const StaffAccess(calendar: true, sales: true),
        ),
      ),
      isNot(contains('/manage/home')),
    );
  });

  test('a supervisor / Operations account: chats, calls, schedule, management, settings -- no Payments', () {
    expect(
      routes(
        user(
          UserRole.sales,
          access: const StaffAccess(operations: true, calendar: true),
        ),
      ),
      ['/chats', '/calls', '/manage/schedule', '/manage/home', '/settings'],
    );
  });

  test('without the calendar the Schedule tab is not offered', () {
    expect(routes(user(UserRole.sales)), [
      '/chats',
      '/calls',
      '/manage/home',
      '/settings',
    ]);
  });

  test('Sales and the super admin keep Payments', () {
    expect(
      routes(user(UserRole.sales, access: const StaffAccess(sales: true))),
      contains('/payments'),
    );
    expect(
      routes(user(UserRole.sales, superAdmin: true)),
      contains('/payments'),
    );
  });
}
