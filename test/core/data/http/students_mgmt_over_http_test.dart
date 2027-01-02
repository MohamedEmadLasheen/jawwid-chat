import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart' show WeeklyTime;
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

  RecordedRequest last(String method, String path) => server.requests.lastWhere((r) => r.method == method && r.path == path);

  test("change teacher: the student's own preview and transfer, with the reason and the new weekly set", () async {
    server.on('GET', '/learners/k1/transfer-preview', [
      const Reply.ok({'toTeacher': {'id': 't2', 'name': 'Mona'}, 'locked': null, 'learners': <Object?>[]}),
    ]);
    server.on('POST', '/learners/k1/transfer', [const Reply.ok({'transferId': 'x', 'lessonsMoved': 1, 'lessonsRescheduled': 0})]);
    final p = await repo().teacherPreview('k1', toTeacherId: 't2');
    expect(p.toTeacherName, 'Mona');
    expect(last('GET', '/learners/k1/transfer-preview').query['toTeacherId'], 't2');
    await repo().changeTeacher('k1', toTeacherId: 't2', reason: 'family_request', handoverNote: ' note ', slots: const [WeeklyTime(1, '16:00')]);
    expect(last('POST', '/learners/k1/transfer').json, {
      'toTeacherId': 't2',
      'reason': 'family_request',
      'handoverNote': 'note',
      'slots': [{'weekday': 1, 'start': '16:00'}],
    });
  });

  test('active pause: read from the temporary, active suspension list and matched to the student', () async {
    server.on('GET', '/suspensions', [
      const Reply.ok({
        'suspensions': [
          {'id': 'p9', 'learner': {'id': 'k9', 'name': 'Other'}, 'returnOn': '2027-03-01'},
          {'id': 'p1', 'learner': {'id': 'k1', 'name': 'Sara'}, 'returnOn': '2027-02-01'},
        ],
      }),
    ]);
    final pause = await repo().activePause('k1');
    expect(pause?.id, 'p1');
    expect(pause?.returnOn, '2027-02-01');
    final q = last('GET', '/suspensions').query;
    expect(q['kind'], 'temporary');
    expect(q['status'], 'active');
    expect(await repo().activePause('k2'), isNull);
  });

  test('dates: only the named fields are sent, a cleared one as null', () async {
    server.on('POST', '/learners/k1/enrollment', [const Reply.ok({})]);
    await repo().setDates('k1', setBirth: true, birth: null);
    expect(last('POST', '/learners/k1/enrollment').json, {'birthDate': null});
  });

  test('subscription writes go to the web routes with the web bodies', () async {
    for (final path in ['/learners/k1/subscriptions', '/subscriptions/s1/void', '/learners/k1/subscription-exceptions', '/subscription-exceptions/x1/revoke', '/learners/k1/extra-lessons']) {
      server.on('POST', path, [const Reply.ok({})]);
    }
    final r = repo();
    await r.addSubscription('k1', lessons: 8, reason: ' free ', planMonths: 3, startsOn: '2027-01-02');
    expect(last('POST', '/learners/k1/subscriptions').json, {'lessonsIncluded': 8, 'reason': 'free', 'planMonths': 3, 'startsOn': '2027-01-02'});
    await r.voidSubscription('s1', 'twice');
    expect(last('POST', '/subscriptions/s1/void').json, {'reason': 'twice'});
    await r.grantException('k1', kind: 'both', reason: 'r', validUntil: '2027-01-10');
    expect(last('POST', '/learners/k1/subscription-exceptions').json, {'kind': 'both', 'reason': 'r', 'validUntil': '2027-01-10'});
    await r.revokeException('x1', 'paid');
    expect(last('POST', '/subscription-exceptions/x1/revoke').json, {'reason': 'paid'});
    await r.extraLessons('k1', lessons: 3, reason: 'exam');
    expect(last('POST', '/learners/k1/extra-lessons').json, {'lessons': 3, 'reason': 'exam'});
  });

  test('the subscription answer carries the server flags the buttons follow', () async {
    server.on('GET', '/learners/k1/subscription', [
      const Reply.ok({
        'enforced': true,
        'canRecord': true,
        'canAddSubscription': false,
        'canGrantException': true,
        'packageLock': {'locked': false, 'extraLessonsLeft': 0, 'canGrantExtraLessons': true},
        'standing': {'state': 'open', 'lessonsIncluded': 4, 'current': {'id': 'c', 'planMonths': 3, 'lessonsIncluded': 4}},
        'subscriptions': <Object?>[],
        'exceptions': <Object?>[],
      }),
    ]);
    final sub = (await repo().subscription('k1'))!;
    expect(sub.canRecord, isTrue);
    expect(sub.canAddSubscription, isFalse);
    expect(sub.canGrantException, isTrue);
    expect(sub.canGrantExtraLessons, isTrue);
    expect(sub.currentPlanMonths, 3);
  });

  test('subjects: main first; update sends only what changed; a package keeps the times (no schedule sent)', () async {
    server.on('GET', '/learners/k1/subjects', [
      const Reply.ok([
        {'id': 'b', 'isPrimary': false, 'course': {'id': 'c', 'name': 'Arabic'}, 'teacher': {'id': 't3', 'name': 'T3'}, 'supervisor': null, 'package': {'included': 8, 'used': 1, 'left': 7, 'state': 'open'}, 'extrasLeft': 2, 'times': [{'weekday': 3, 'time': '17:00'}]},
        {'id': 'a', 'isPrimary': true, 'course': null, 'teacher': {'id': 't1', 'name': 'T1'}, 'package': {'included': null, 'used': null, 'left': null, 'state': 'none'}, 'extrasLeft': 0, 'times': <Object?>[]},
      ]),
    ]);
    server.on('PATCH', '/learner-subjects/b', [const Reply.ok({})]);
    server.on('POST', '/learner-subjects/b/packages', [const Reply.ok({})]);
    server.on('POST', '/learner-subjects/b/extra-lessons', [const Reply.ok({})]);
    final subjects = await repo().subjects('k1');
    expect(subjects.map((x) => x.id), ['a', 'b']);
    expect(subjects.last.extrasLeft, 2);
    expect(subjects.last.times.single.time, '17:00');
    await repo().updateSubject('b', setSupervisor: true, supervisorId: null);
    expect(last('PATCH', '/learner-subjects/b').json, {'supervisorId': null});
    await repo().addSubjectPackage('b', lessons: 8, planMonths: 3);
    expect(last('POST', '/learner-subjects/b/packages').json, {'lessons': 8, 'planMonths': 3});
    // PD-102: with times, `schedule` + `durationMinutes` ride along and replace the subject's times.
    await repo().addSubjectPackage('b', lessons: 8, times: const [WeeklyTime(3, '17:00')], durationMinutes: 45);
    expect(last('POST', '/learner-subjects/b/packages').json, {'lessons': 8, 'schedule': [{'weekday': 3, 'time': '17:00'}], 'durationMinutes': 45});
    await repo().subjectExtraLessons('b', lessons: 2, reason: 'exam');
    expect(last('POST', '/learner-subjects/b/extra-lessons').json, {'lessons': 2, 'reason': 'exam'});
  });

  test('add a subject sends the course, teacher, package and weekly times in one body; courses lists the active ones', () async {
    server.on('GET', '/courses', [
      const Reply.ok({'canManage': false, 'courses': [{'id': 'c1', 'name': 'Arabic', 'isActive': true}, {'id': 'c2', 'name': 'Old', 'isActive': false}]}),
    ]);
    server.on('POST', '/learners/k1/subjects', [const Reply.ok({})]);
    expect((await repo().courses()).map((c) => c.id), ['c1']);
    await repo().addSubject('k1', const NewSubject(courseId: 'c1', teacherId: 't3', lessons: 8, times: [WeeklyTime(3, '17:00')], durationMinutes: 30));
    expect(last('POST', '/learners/k1/subjects').json, {
      'courseId': 'c1',
      'teacherId': 't3',
      'sameChat': false,
      'lessons': 8,
      'schedule': [{'weekday': 3, 'time': '17:00'}],
      'durationMinutes': 30,
    });
  });

  test('carried-over package: read as entered with the server flags; enter and correct', () async {
    server.on('GET', '/learners/k1/carried-over', [
      const Reply.ok({
        'learnerId': 'k1',
        'package': {'total': 20, 'completed': 8, 'remaining': 12, 'planMonths': 3, 'enteredBy': {'id': 's', 'name': 'Staff One'}, 'enteredAt': '2026-12-01T10:00:00Z'},
        'can': {'carryOver': false, 'correct': true},
      }),
    ]);
    server.on('POST', '/learners/k1/carried-over', [const Reply.ok({})]);
    server.on('POST', '/learners/k1/carried-over/void', [const Reply.ok({})]);
    final c = (await repo().carriedOver('k1'))!;
    expect((c.total, c.completed, c.remaining, c.planMonths, c.enteredBy), (20, 8, 12, 3, 'Staff One'));
    expect(c.canCorrect, isTrue);
    expect(c.canCarryOver, isFalse);
    await repo().carryOver('k1', total: 10, completed: 12, planMonths: null, confirmOver: true);
    expect(last('POST', '/learners/k1/carried-over').json, {'total': 10, 'completed': 12, 'planMonths': null, 'confirmOver': true});
    await repo().voidCarryOver('k1', 'wrong');
    expect(last('POST', '/learners/k1/carried-over/void').json, {'reason': 'wrong'});
  });
}
