import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/students_mgmt/data/students_mgmt_repository.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// The management student page and list, read off REAL HTTP responses in the shape of the Admin Web's contract
/// (apps/admin-web/src/features/students/api.ts, profiles/api.ts, subscriptions/api.ts). Made-up data only.
void main() {
  late TestServer server;
  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpStudentsMgmtRepository repo() => HttpStudentsMgmtRepository(client: buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens()));

  test('GET /learners maps rows, status, return day, filters and total', () async {
    server.on('GET', '/learners', [
      const Reply.ok({
        'page': 1,
        'limit': 25,
        'total': 30,
        'students': [
          {
            'id': 'k1',
            'name': 'Amal',
            'family': {'id': 'f1', 'displayName': 'Fam A'},
            'teacher': {'id': 't1', 'name': 'Teacher One'},
            'supervisor': {'id': 's1', 'name': 'Sup One'},
            'status': 'paused',
            'returnOn': '2027-02-01',
            'weeklySlots': 2,
          },
          {'id': 'k2', 'name': 'Bilal', 'family': {'id': 'f2', 'displayName': 'Fam B'}, 'teacher': null, 'supervisor': null, 'status': 'active', 'returnOn': null, 'weeklySlots': 0},
          {'name': 'no id is dropped'},
        ],
        'filters': {
          'teachers': [{'id': 't1', 'name': 'Teacher One'}],
          'supervisors': [{'id': 's1', 'name': 'Sup One'}],
        },
      }),
    ]);
    final list = await repo().list(const StudentQuery(q: ' Am ', teacher: 'none', status: StudentStatus.paused, page: 2));
    expect(list.total, 30);
    expect(list.hasMore, isTrue);
    expect(list.students.map((s) => s.id), ['k1', 'k2']);
    expect(list.students.first.status, StudentStatus.paused);
    expect(list.students.first.returnOn, '2027-02-01');
    expect(list.students.first.supervisorName, 'Sup One');
    expect(list.students.last.teacherId, isNull);
    expect(list.teachers.single.name, 'Teacher One');
    expect(list.supervisors.single.id, 's1');
    expect(server.countOf('GET', '/learners'), 1);
  });

  test('GET /learners/:id/profile maps the administration view, parents by id and name only', () async {
    server.on('GET', '/learners/k1/profile', [
      const Reply.ok({
        'id': 'k1',
        'name': 'Sara',
        'avatarUrl': null,
        'age': 9,
        'birthDate': '2017-03-04',
        'joinedOn': null,
        'canEditDates': true,
        'course': {'id': 'co1', 'name': 'Tajweed'},
        'teacher': {'id': 't1', 'name': 'Teacher One'},
        'schedule': [
          {'weekday': 1, 'start': '16:30', 'durationMinutes': 30, 'timezone': 'Africa/Cairo', 'nextStartsAt': '2027-01-04T14:30:00.000Z', 'subject': {'id': 'q', 'name': 'Quran'}},
        ],
        'requestedTimes': [{'weekday': 3, 'start': '17:00', 'durationMinutes': 30, 'reason': 'busy'}],
        'family': {
          'id': 'f1',
          'name': 'Fam',
          'parents': [{'id': 'c1', 'name': 'Parent One', 'phone': '+10000000001', 'email': 'p@example.test'}],
        },
        'viewer': 'staff',
      }),
    ]);
    final s = await repo().profile('k1');
    expect(s.name, 'Sara');
    expect(s.birthDate, '2017-03-04');
    expect(s.joinedOn, isNull);
    expect(s.courseName, 'Tajweed');
    expect(s.teacherName, 'Teacher One');
    expect(s.schedule.single.subjectName, 'Quran');
    expect(s.schedule.single.nextStartsAt, DateTime.utc(2027, 1, 4, 14, 30));
    expect(s.requestedTimes.single.weekday, 3);
    expect(s.familyName, 'Fam');
    expect(s.parents.single.id, 'c1');
    expect(s.parents.single.name, 'Parent One');
  });

  test('GET /learners/:id/subscription maps standing, ledger and exceptions; no standing is null', () async {
    server.on('GET', '/learners/k1/subscription', [
      const Reply.ok({
        'enforced': true,
        'standing': {
          'state': 'grace',
          'lessonsIncluded': 12,
          'lessonsUsed': 12,
          'lessonsLeft': 0,
          'graceLeft': 2,
          'lockReasons': ['overdue'],
          'overdue': {'instalmentId': 'i1', 'label': 'Month 2', 'dueDate': '2027-01-01'},
          'held': false,
        },
        'subscriptions': [
          {'id': 's1', 'lessonsIncluded': 12, 'startsOn': '2026-10-01', 'planMonths': 3, 'source': 'staff', 'voided': {'at': 'x'}},
        ],
        'exceptions': [
          {'id': 'x1', 'kind': 'overdue', 'reason': 'r', 'validUntil': '2027-01-10', 'active': true},
        ],
      }),
    ]);
    server.on('GET', '/learners/k2/subscription', [const Reply.ok({'standing': null, 'subscriptions': <Object?>[], 'exceptions': <Object?>[]})]);
    final sub = (await repo().subscription('k1'))!;
    expect(sub.state, 'grace');
    expect(sub.graceLeft, 2);
    expect(sub.lockReasons, ['overdue']);
    expect(sub.overdueLabel, 'Month 2');
    expect(sub.subscriptions.single.voided, isTrue);
    expect(sub.exceptions.single.active, isTrue);
    expect(sub.describes, isTrue);
    expect(await repo().subscription('k2'), isNull);
  });

  test("a refusal reaches the caller with the server's words", () async {
    server.on('GET', '/learners', [const Reply(403, {'error': {'code': 'COMM.LESSON_DENIED', 'message': 'the student list is for the administration'}})]);
    await expectLater(repo().list(const StudentQuery()), throwsA(isA<AppError>().having((e) => e.kind, 'kind', AppErrorKind.forbidden).having((e) => e.serverMessage, 'message', 'the student list is for the administration')));
  });
}
