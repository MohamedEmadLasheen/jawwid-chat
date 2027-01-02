import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/schedule_views/data/schedule_views_repository.dart';
import 'package:jawwid_chat/features/schedule_views/domain/saved_schedule_view.dart';

import '../../core/data/http/test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-38: the saved schedule filters' client over a REAL HTTP socket: the exact paths and bodies
/// apps/api/src/schedule-views answers, and the server's COMM.SCHEDULE_VIEW_* code reaching the caller intact.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpScheduleViewsRepository repository() => HttpScheduleViewsRepository(
    client: buildApiClient(
      config: ApiConfig(baseUrl: server.baseUrl),
      tokens: _NoTokens(),
    ),
  );

  Map<String, Object?> wire(
    String id,
    String name, {
    String view = 'day',
    Map<String, Object?>? lists,
    Map<String, Object?>? scalars,
    String? key,
  }) => {
    'id': id,
    'name': name,
    'view': view,
    'lists':
        lists ??
        {
          'categories': ['hourly'],
        },
    'scalars': scalars ?? {},
    'clientKey': key,
    'createdAt': '2027-01-02T10:00:00.000Z',
    'updatedAt': '2027-01-02T10:00:00.000Z',
  };

  test('lists the views in the server\'s order with their filters', () async {
    server.on('GET', '/me/schedule-views', [
      Reply.ok({
        'views': [
          wire(
            'a',
            'الساعات',
            lists: {
              'categories': ['hourly'],
              'supervisorIds': ['s1', 's2'],
            },
          ),
          wire(
            'b',
            'Week',
            view: 'week',
            lists: {},
            scalars: {'timeFrom': '09:00'},
          ),
          {'id': 'bad', 'name': 'unknown kind', 'view': 'year'},
        ],
        'limits': {'maxViews': 50, 'maxNameLength': 40},
      }),
    ]);
    final views = await repository().list();
    expect(views.map((v) => v.id), ['a', 'b']);
    expect(views.first.name, 'الساعات');
    expect(views.first.lists['supervisorIds'], ['s1', 's2']);
    expect(views.last.kind, ScheduleViewKind.week);
    expect(views.last.scalars, {'timeFrom': '09:00'});
  });

  test('creates a view: the name trimmed and cut to 40, only set filters, the key named', () async {
    server.on('POST', '/me/schedule-views', [
      Reply(201, {'view': wire('n1', 'Mine', key: 'app-1')}),
    ]);
    final saved = await repository().create(
      SavedScheduleView(
        id: '',
        name: '  ${'x' * 50} ',
        kind: ScheduleViewKind.month,
        lists: {
          'categories': ['hourly'],
          'kinds': [],
          'nope': ['x'],
        },
        scalars: {'timeTo': '12:00', 'nope': '1'},
      ),
      clientKey: 'app-1',
    );
    expect(saved.id, 'n1');
    final sent = server.requests.single;
    expect(sent.method, 'POST');
    expect(sent.path, '/me/schedule-views');
    expect(sent.json['name'], 'x' * 40);
    expect(sent.json['view'], 'month');
    expect(sent.json['lists'], {
      'categories': ['hourly'],
    });
    expect(sent.json['scalars'], {'timeTo': '12:00'});
    expect(sent.json['clientKey'], 'app-1');
  });

  test('renames and deletes by id, each on its own path', () async {
    server.on('PATCH', '/me/schedule-views/a%20b', [
      Reply.ok({'view': wire('a b', 'New')}),
    ]);
    server.on('DELETE', '/me/schedule-views/a%20b', [const Reply(204, null)]);
    final r = repository();
    expect((await r.rename('a b', ' New ')).name, 'New');
    await r.remove('a b');
    expect(server.requests.map((q) => q.method), ['PATCH', 'DELETE']);
    expect(server.requests.first.json, {'name': 'New'});
  });

  test('moves up a browser\'s list: each view under its key, and reads what was kept, existed or refused', () async {
    server.on('POST', '/me/schedule-views/import', [
      Reply.ok({
        'imported': ['k1'],
        'existing': ['k2'],
        'skipped': [
          {'clientKey': 'k3', 'reason': 'limit'},
          {'clientKey': 'k4', 'reason': 'invalid'},
        ],
        'views': [wire('a', 'One', key: 'k1'), wire('b', 'Two', key: 'k2')],
      }),
    ]);
    final result = await repository().importViews({
      'k1': const SavedScheduleView(
        id: '',
        name: 'One',
        kind: ScheduleViewKind.day,
      ),
      'k2': const SavedScheduleView(
        id: '',
        name: 'Two',
        kind: ScheduleViewKind.week,
      ),
    });
    final views = server.requests.single.json['views']! as List;
    expect(views.map((v) => (v as Map)['clientKey']), ['k1', 'k2']);
    expect(result.imported, ['k1']);
    expect(result.existing, ['k2']);
    expect(result.skipped, {'k3': 'limit', 'k4': 'invalid'});
    expect(result.views.map((v) => v.id), ['a', 'b']);
  });

  test('the server\'s refusals reach the caller with their code', () async {
    server.on('POST', '/me/schedule-views', [
      Reply.commError(409, 'COMM.SCHEDULE_VIEW_LIMIT'),
    ]);
    server.on('PATCH', '/me/schedule-views/other', [
      Reply.commError(404, 'COMM.SCHEDULE_VIEW_NOT_FOUND'),
    ]);
    final r = repository();
    await expectLater(
      r.create(
        const SavedScheduleView(id: '', name: 'x', kind: ScheduleViewKind.day),
      ),
      throwsA(
        isA<AppError>().having(
          (e) => e.code,
          'code',
          'COMM.SCHEDULE_VIEW_LIMIT',
        ),
      ),
    );
    await expectLater(
      r.rename('other', 'x'),
      throwsA(
        isA<AppError>().having(
          (e) => e.code,
          'code',
          'COMM.SCHEDULE_VIEW_NOT_FOUND',
        ),
      ),
    );
  });
}
