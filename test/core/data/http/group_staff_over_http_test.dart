import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/group_staff/data/group_staff_repository.dart';
import 'package:jawwid_chat/features/staff_groups/data/staff_group_repository.dart';

import 'test_server.dart';

class _StaticToken implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'access-token-value';

  @override
  Future<String?> refresh() async => null;

  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// The three existing endpoints behind "add a team member to a group" (commit 5b1f47375), over the real transport.
/// (Kept apart from widget tests: a `testWidgets` file installs flutter_test's HTTP stub.)
void main() {
  late TestServer server;
  late HttpGroupStaffRepository repo;

  setUp(() async {
    server = await TestServer.start();
    final ApiClient client = buildApiClient(
      config: ApiConfig(baseUrl: server.baseUrl),
      tokens: _StaticToken(),
    );
    repo = HttpGroupStaffRepository(client: client);
  });
  tearDown(() async => server.stop());

  test('candidates: GET staff-candidates, staff rows only', () async {
    server.on('GET', '/conversations/g1/staff-candidates', [
      const Reply.ok({
        'people': [
          {
            'actorId': 's9',
            'actorKind': 'staff',
            'name': 'Omar',
            'department': 'Teachers supervision',
            'roleLabel': 'admin',
          },
          {'actorId': 't1', 'actorKind': 'teacher', 'name': 'Mona'},
          {'actorId': 'p1', 'actorKind': 'contact', 'name': 'A parent'},
          {'name': 'no id'},
        ],
      }),
    ]);
    final people = await repo.addableStaff('g1');
    expect([for (final p in people) p.actorId], ['s9']);
    expect(people.single.department, 'Teachers supervision');
  });

  test('add: POST members with action add, actorKind staff, memberRole admin and the reason', () async {
    server.on('POST', '/conversations/g1/members', [
      const Reply.ok({'ok': true}),
    ]);
    await repo.addStaff(
      'g1',
      const StaffGroupPerson(actorId: 's9', actorKind: 'staff', name: 'Omar'),
      reason: '  To handle an issue ',
    );
    final body = server.requests.single.json;
    expect(body, {
      'action': 'add',
      'actorId': 's9',
      'actorKind': 'staff',
      'memberRole': 'admin',
      'reason': 'To handle an issue',
    });
  });

  test('leave: POST leave', () async {
    server.on('POST', '/conversations/g1/leave', [
      const Reply.ok({'ok': true}),
    ]);
    await repo.leave('g1');
    expect(server.requests.single.path, '/conversations/g1/leave');
    expect(server.requests.single.method, 'POST');
  });

  test(
    'a 403 reaches the caller as a forbidden AppError, not a crash',
    () async {
      server.on('GET', '/conversations/g1/staff-candidates', [
        Reply.commError(403, 'COMM.CANNOT_MANAGE_MEMBERSHIP'),
      ]);
      await expectLater(
        repo.addableStaff('g1'),
        throwsA(
          isA<AppError>().having((e) => e.kind, 'kind', AppErrorKind.forbidden),
        ),
      );
    },
  );
}
