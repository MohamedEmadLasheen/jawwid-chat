import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_lesson_repository.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-31 on the wire, against the API contract: a child's schedule and lessons, the tickets, and the teacher's "moved"
/// count. (Moving a lesson and asking for new weekly times are gone from the app, 2026-12-12.)
///
/// No widget binding here: `TestWidgetsFlutterBinding` answers real requests with 400.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpLessonRepository repository() => HttpLessonRepository(
        client: buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens()),
      );

  test('GET /learners/:id/schedule and GET /lessons?learnerId= for the child\'s schedule', () async {
    server.on('GET', '/learners/k1/schedule', [
      const Reply.ok({
        'learnerId': 'k1',
        'timezone': 'Africa/Cairo',
        'teacher': {'id': 't1', 'name': 'teacher_t'},
        'slots': [
          {'id': 's1', 'weekday': 1, 'start': '17:00', 'durationMinutes': 30, 'validFrom': '2026-09-01', 'nextStartsAt': '2026-11-02T15:00:00.000Z'},
        ],
        'pendingRequest': {'id': 'r1', 'slots': <Object?>[], 'effectiveFrom': '2026-11-02', 'requestedBy': 'family'},
      }),
    ]);
    server.on('GET', '/lessons', [
      const Reply.ok({
        'lessons': [
          {
            'id': 'old', 'learner': {'id': 'k1', 'name': 'learner_k'}, 'teacher': {'id': 't1', 'name': 'teacher_t'},
            'kind': 'regular', 'startsAt': '2026-10-27T14:00:00.000Z', 'endsAt': '2026-10-27T14:30:00.000Z',
            'phase': 'closed', 'outcome': 'rescheduled', 'movedFrom': null, 'movedTo': '2026-10-29T15:30:00.000Z', 'movedBy': null,
          },
          {
            'id': 'new', 'learner': {'id': 'k1', 'name': 'learner_k'}, 'teacher': {'id': 't1', 'name': 'teacher_t'},
            'kind': 'regular', 'startsAt': '2026-10-29T15:30:00.000Z', 'endsAt': '2026-10-29T16:00:00.000Z',
            'phase': 'upcoming', 'outcome': null, 'movedFrom': 'old', 'movedTo': null, 'movedBy': 'family',
          },
        ],
      }),
    ]);
    final repo = repository();
    final s = await repo.childSchedule('k1');
    expect((s.teacherName, s.hasPendingRequest), ('teacher_t', true));
    expect(s.slots.single.nextStartsAt?.toUtc(), DateTime.utc(2026, 11, 2, 15));

    final from = DateTime.utc(2026, 10, 26);
    final lessons = await repo.learnerLessons('k1', from, from.add(const Duration(days: 28)));
    expect(server.lastRequestTo('GET', '/lessons')!.query, {
      'learnerId': 'k1',
      'from': '2026-10-26T00:00:00.000Z',
      'to': '2026-11-23T00:00:00.000Z',
    });
    expect(lessons.first.movedTo?.toUtc(), DateTime.utc(2026, 10, 29, 15, 30));
    expect((lessons.last.teacherName, lessons.last.movedFrom, lessons.last.movedBy, lessons.last.durationMinutes), ('teacher_t', 'old', 'family', 30));
  });

  test('tickets: "change_lesson_time" and the legacy request are not offered -- a parent and a teacher have no change of time (2026-12-12)', () async {
    server.on('GET', '/conversations/c1/lesson-tickets', [
      const Reply.ok({
        'tickets': [
          {'ticket': 'change_lesson_time', 'lessonId': null, 'learner': {'id': 'k1', 'name': 'learner_k'}},
          {'ticket': 'request_schedule_change', 'lessonId': null, 'learner': {'id': 'k1', 'name': 'learner_k'}},
        ],
      }),
    ]);
    expect(await repository().tickets('c1'), isEmpty);
  });

  test('GET /stats/me reads movesByTeacher', () async {
    server.on('GET', '/stats/me', [
      const Reply.ok({'categories': <Object?>[], 'movesByTeacher': 4}),
    ]);
    expect((await repository().myWorkload()).movesByTeacher, 4);
  });
}
