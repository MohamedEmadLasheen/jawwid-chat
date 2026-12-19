import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/staff_groups/data/staff_group_repository.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'test_server.dart';

class _Tokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'access-token';
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// Staff groups on the wire: the exact routes and bodies the API contract names.
void main() {
  late TestServer server;
  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpStaffGroupRepository repo() => HttpStaffGroupRepository(
        client: buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _Tokens()),
        viewerRole: () => UserRole.sales,
        viewerActorId: () => 'me',
      );

  const ali = StaffGroupPerson(actorId: 's1', actorKind: 'staff', name: 'Ali');
  const mona = StaffGroupPerson(actorId: 't1', actorKind: 'teacher', name: 'Mona');

  test('access reads the flag; anything but true is off', () async {
    server.on('GET', '/conversations/staff-groups/access', [const Reply.ok({'enabled': true})]);
    expect(await repo().access(), isTrue);
    server.on('GET', '/conversations/staff-groups/access', [const Reply.ok({'enabled': false})]);
    expect(await repo().access(), isFalse);
    server.on('GET', '/conversations/staff-groups/access', [const Reply.ok({})]);
    expect(await repo().access(), isFalse);
  });

  test('candidates: staff and teachers only; a parent row is dropped', () async {
    server.on('GET', '/conversations/staff-groups/candidates', [
      const Reply.ok({
        'people': [
          {'actorId': 's1', 'actorKind': 'staff', 'name': 'Ali', 'department': 'Sales', 'roleLabel': 'Manager'},
          {'actorId': 't1', 'actorKind': 'teacher', 'name': 'Mona', 'department': null, 'roleLabel': null},
          {'actorId': 'p1', 'actorKind': 'contact', 'name': 'A Parent'},
          {'actorId': 'p2', 'actorKind': 'parent', 'name': 'Another Parent'},
        ],
      }),
    ]);
    final people = await repo().candidates();
    expect(people.map((p) => p.actorId), ['s1', 't1']);
    expect(people.first.department, 'Sales');
    expect(people.last.isTeacher, isTrue);
  });

  test('create posts the title and members, and maps a staff_group conversation', () async {
    server.on('POST', '/conversations/staff-group', [
      const Reply.ok({
        'id': 'g1',
        'type': 'staff_group',
        'title': 'Planning',
        'lastActivityAt': '2026-12-17T10:00:00.000Z',
      }),
    ]);
    final created = await repo().create(title: '  Planning ', members: [ali, mona]);
    final body = server.lastRequestTo('POST', '/conversations/staff-group')!.body as Map;
    expect(body['title'], 'Planning');
    expect(body['members'], [
      {'actorId': 's1', 'actorKind': 'staff'},
      {'actorId': 't1', 'actorKind': 'teacher'},
    ]);
    expect(created.id, 'g1');
    expect(created.isStaffGroup, isTrue);
    expect(created.kind, ConversationKind.studentGroup);
  });

  test('rename patches the title', () async {
    server.on('PATCH', '/conversations/g1/title', [const Reply.ok({'ok': true})]);
    await repo().rename('g1', ' New name ');
    expect(server.lastRequestTo('PATCH', '/conversations/g1/title')!.body, {'title': 'New name'});
  });

  test('add and remove use the staff-group-members endpoint, with no role or reason', () async {
    server.on('POST', '/conversations/g1/staff-group-members', [const Reply.ok({'ok': true})]);
    await repo().addMember('g1', ali);
    await repo().removeMember('g1', mona);
    final bodies = [for (final r in server.requests.where((r) => r.path == '/conversations/g1/staff-group-members')) r.body];
    expect(bodies, [
      {'action': 'add', 'actorId': 's1', 'actorKind': 'staff'},
      {'action': 'remove', 'actorId': 't1', 'actorKind': 'teacher'},
    ]);
  });

  test('leave posts to /leave', () async {
    server.on('POST', '/conversations/g1/leave', [const Reply.ok({'ok': true})]);
    await repo().leave('g1');
    expect(server.countOf('POST', '/conversations/g1/leave'), 1);
  });
}
