import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/management/data/management_home_repository.dart';
import 'package:jawwid_chat/features/management/domain/managed_task.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// The management home and tasks over the wire.
void main() {
  late TestServer server;
  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpManagementHomeRepository repo() => HttpManagementHomeRepository(
    client: buildApiClient(
      config: ApiConfig(baseUrl: server.baseUrl),
      tokens: _NoTokens(),
    ),
  );

  test('dashboard keeps only the tiles the server sent', () async {
    server.on('GET', '/dashboard/lessons', [
      Reply.ok({
        'tiles': [
          {
            'key': 'lessons.needs_outcome',
            'count': 4,
            'oldestAt': null,
            'capped': false,
          },
        ],
      }),
    ]);
    final tiles = await repo().dashboard('lessons');
    expect(tiles.keys, ['lessons.needs_outcome']);
    expect(tiles['lessons.needs_outcome']!.count, 4);
  });

  test('a refusal reaches the caller as forbidden, not as zero', () async {
    server.on('GET', '/dashboard/tasks', [
      Reply.commError(403, 'COMM.FORBIDDEN'),
    ]);
    await expectLater(
      repo().dashboard('tasks'),
      throwsA(
        isA<AppError>().having((e) => e.kind, 'kind', AppErrorKind.forbidden),
      ),
    );
  });

  test('payroll waiting for approval reads statuses.submitted.value; a shape it does not know is absent', () async {
    server.on('GET', '/payroll-engine/summary/academy', [
      Reply.ok({
        'statuses': {
          'submitted': {'value': 3},
        },
      }),
      Reply.ok({'statuses': {}}),
    ]);
    expect(await repo().payrollAwaitingApproval(), 3);
    await expectLater(
      repo().payrollAwaitingApproval(),
      throwsA(isA<AppError>()),
    );
  });

  test(
    'hiring waiting for the final decision reads counts.management_meeting',
    () async {
      server.on('GET', '/hiring-applications', [
        Reply.ok({
          'counts': {'management_meeting': 2},
        }),
      ]);
      expect(await repo().hiringAwaitingFinalDecision(), 2);
      expect(
        server.lastRequestTo('GET', '/hiring-applications')!.query['stage'],
        'management_meeting',
      );
    },
  );

  test('task lists: mine uses /me/tasks, the rest /tasks with their view and flags', () async {
    final row = {
      'id': 't1',
      'kind': 'system',
      'state': 'awaiting_decision',
      'title': '',
      'assigneeName': 'Fake Person',
      'unmanaged': true,
      'needsReassignment': false,
      'source': {'type': 'lesson_ruling', 'id': 's1'},
      'titleParams': {'learnerName': 'Fake Learner'},
    };
    server.on('GET', '/tasks', [
      Reply.ok({
        'items': [row],
        'nextCursor': 'c2',
      }),
    ]);
    server.on('GET', '/me/tasks', [
      Reply.ok({'items': [], 'nextCursor': null}),
    ]);
    final page = await repo().tasks(
      const TaskQuery(view: 'all', unmanaged: true),
    );
    expect(page.items.single.assigneeName, 'Fake Person');
    expect(page.items.single.unmanaged, isTrue);
    expect(page.more, isTrue);
    final q = server.lastRequestTo('GET', '/tasks')!.query;
    expect(q['view'], 'all');
    expect(q['unmanaged'], 'true');

    await repo().tasks(const TaskQuery(view: 'mine'));
    expect(server.lastRequestTo('GET', '/me/tasks')!.query['state'], 'open');
  });

  test('task detail keeps the actions the server listed', () async {
    server.on('GET', '/tasks/t1', [
      Reply.ok({
        'id': 't1',
        'kind': 'manual',
        'state': 'open',
        'title': 'Call',
        'actions': ['return', 'remove', 'reassign', 'bogus'],
      }),
    ]);
    final detail = await repo().task('t1');
    expect(detail.actions, {'return', 'remove', 'reassign', 'bogus'});
  });

  test(
    'assignees: people and departments; reassign posts the chosen target',
    () async {
      server.on('GET', '/tasks/assignees', [
        Reply.ok({
          'people': [
            {'kind': 'staff', 'id': 'p1', 'name': 'Fake Staff'},
          ],
          'departments': [
            {'kind': 'sales', 'managerName': 'Fake Manager'},
          ],
        }),
      ]);
      final options = await repo().assignees('t1');
      expect(
        [for (final o in options) (o.kind, o.id)],
        [('staff', 'p1'), ('department', 'sales')],
      );

      server.on('POST', '/tasks/t1/reassign', [Reply.ok({})]);
      await repo().reassign('t1', options[1], instructions: 'please');
      expect(server.lastRequestTo('POST', '/tasks/t1/reassign')!.json, {
        'to': {'department': 'sales'},
        'instructions': 'please',
      });
      await repo().reassign('t1', options[0]);
      expect(server.lastRequestTo('POST', '/tasks/t1/reassign')!.json, {
        'to': {'kind': 'staff', 'id': 'p1'},
      });
    },
  );

  test('return and remove post their words', () async {
    server.on('POST', '/tasks/t1/return', [Reply.ok({})]);
    server.on('POST', '/tasks/t1/remove', [Reply.ok({})]);
    await repo().returnTask('t1', 'redo it');
    await repo().removeTask('t1', 'duplicate');
    expect(server.lastRequestTo('POST', '/tasks/t1/return')!.json, {
      'instructions': 'redo it',
    });
    expect(server.lastRequestTo('POST', '/tasks/t1/remove')!.json, {
      'reason': 'duplicate',
    });
  });
}
