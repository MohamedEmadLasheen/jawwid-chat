import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/new_chat/data/new_chat_repository.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// The new-chat endpoints over the wire, with synthetic people only.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpNewChatRepository repository() => HttpNewChatRepository(
    client: buildApiClient(
      config: ApiConfig(baseUrl: server.baseUrl),
      tokens: _NoTokens(),
    ),
  );

  test('direct candidates: teachers and colleagues, anything else dropped', () async {
    server.on('GET', '/conversations/direct-candidates', [
      Reply.ok({
        'people': [
          {'id': 't1', 'kind': 'teacher', 'displayName': 'Teacher One', 'staffRole': null},
          {'id': 's1', 'kind': 'staff', 'displayName': 'Colleague One', 'staffRole': 'admin'},
          {'id': 'p1', 'kind': 'contact', 'displayName': 'Parent One'},
        ],
      }),
    ]);
    final people = await repository().directCandidates();
    expect(people.map((p) => p.id), ['t1', 's1']);
    expect(people.first.isTeacher, isTrue);
  });

  test('family candidates parse parents, children, their supervisor and teacher', () async {
    server.on('GET', '/org/group-candidates', [
      Reply.ok({
        'families': [
          {
            'familyId': 'f1',
            'displayName': 'Family One',
            'parents': [
              {'id': 'c1', 'name': 'Parent One'},
            ],
            'children': [
              {
                'id': 'l1',
                'name': 'Child Alpha',
                'supervisor': {'id': 's1', 'name': 'Supervisor One'},
                'teacher': {'id': 't1', 'name': 'Teacher One'},
              },
              {
                'id': 'l2',
                'name': 'Child Beta',
                'supervisor': {'id': 's2', 'name': 'Supervisor Two'},
                'teacher': null,
              },
            ],
          },
        ],
      }),
    ]);
    final families = await repository().familyCandidates();
    expect(families.single.parents.single.name, 'Parent One');
    expect(families.single.children.map((c) => c.supervisor.id), ['s1', 's2']);
    expect(families.single.children.first.teacher?.id, 't1');
    expect(families.single.children.last.teacher, isNull);
  });

  test('creating a family group posts learners, parents, teachers and the trimmed title', () async {
    server.on('POST', '/conversations/family-group', [
      const Reply.ok({'id': 'g9'}),
    ]);
    final id = await repository().createFamilyGroup(
      const NewFamilyGroup(learnerIds: ['l1'], contactIds: ['c1'], teacherIds: ['t1'], title: '  Alpha group '),
    );
    expect(id, 'g9');
    expect(server.lastRequestTo('POST', '/conversations/family-group')!.json, {
      'learnerIds': ['l1'],
      'contactIds': ['c1'],
      'teacherIds': ['t1'],
      'title': 'Alpha group',
    });
  });

  test('a blank title is not sent', () {
    expect(
      const NewFamilyGroup(
        learnerIds: ['l'],
        contactIds: [],
        teacherIds: [],
        title: '  ',
      ).toJson().containsKey('title'),
      isFalse,
    );
  });

  test('rename patches the group title', () async {
    server.on('PATCH', '/conversations/g1/title', [
      const Reply.ok({'ok': true}),
    ]);
    await repository().renameGroup('g1', ' New name ');
    expect(server.lastRequestTo('PATCH', '/conversations/g1/title')!.json, {'title': 'New name'});
  });

  test('seat candidates carry the search and the membership; joining posts the supervision reason', () async {
    server.on('GET', '/seats/candidates', [
      Reply.ok({
        'groups': [
          {
            'conversationId': 'g1',
            'type': 'student_group',
            'title': null,
            'teacher': {'id': 't1', 'name': 'Teacher One'},
            'learners': ['Child Alpha'],
            'membership': 'none',
          },
          {
            'conversationId': 'g2',
            'type': 'family_group',
            'title': 'Named',
            'teacher': {'id': 't1', 'name': 'Teacher One'},
            'learners': [],
            'membership': 'seated',
          },
        ],
      }),
    ]);
    server.on('POST', '/conversations/g1/join', [
      const Reply.ok({'seatId': 'x'}),
    ]);
    final groups = await repository().seatCandidates(query: 'alpha');
    expect(groups.map((g) => (g.conversationId, g.membership, g.displayTitle)), [
      ('g1', 'none', 'Child Alpha'),
      ('g2', 'seated', 'Named'),
    ]);
    await repository().joinSeat('g1');
    expect(server.lastRequestTo('POST', '/conversations/g1/join')!.json, {'reason': 'supervision'});
  });

  test('a refusal keeps its kind and the server\'s own sentence', () async {
    server.on('POST', '/conversations/family-group', [
      const Reply(403, {
        'error': {'code': 'COMM.FORBIDDEN', 'message': 'You do not supervise this child.'},
      }),
    ]);
    await expectLater(
      repository().createFamilyGroup(const NewFamilyGroup(learnerIds: ['l1'], contactIds: [], teacherIds: [])),
      throwsA(
        isA<AppError>()
            .having((e) => e.kind, 'kind', AppErrorKind.forbidden)
            .having((e) => e.serverMessage, 'message', 'You do not supervise this child.'),
      ),
    );
  });
}
