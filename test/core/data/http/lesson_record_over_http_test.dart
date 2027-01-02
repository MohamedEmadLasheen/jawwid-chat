import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/lessons/data/lesson_record_repository.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';

import 'test_server.dart';

class _Tokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'access-token';
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-15 on the wire, for the management app's lesson record: the routes the web's `journeyApi` calls, with the bodies
/// it sends. Proves the client speaks them; who may use them is the server's answer.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpLessonRecordRepository repo() => HttpLessonRecordRepository(
    client: buildApiClient(
      config: ApiConfig(baseUrl: server.baseUrl),
      tokens: _Tokens(),
    ),
  );

  const report = LessonReportDraft(
    coveredTopics: ['revision'],
    covered: 'Surah Al-Fatiha',
    rating: 4,
  );

  test('reads the record with its live report and its deleted mark', () async {
    server.on('GET', '/lessons/l1', [
      const Reply.ok({
        'id': 'l1',
        'learner': {'id': 'k1', 'name': 'Child One'},
        'teacher': {'id': 't1', 'name': 'Teacher One'},
        'subject': {'id': 's1', 'name': 'Quran'},
        'startsAt': '2026-10-31T19:00:00.000Z',
        'outcome': 'held',
        'outcomeNote': '  ',
        'report': {
          'version': 3,
          'lessonNumber': 5,
          'coveredTopics': ['revision'],
          'covered': 'Al-Fatiha',
          'rating': 4,
          'nextTasks': ['nothing'],
          'homework': null,
          'note': 'private',
          'deletedAt': null,
        },
      }),
    ]);
    final r = await repo().record('l1');
    expect(
      (r.learnerName, r.subjectName, r.teacherName, r.outcome, r.outcomeNote),
      ('Child One', 'Quran', 'Teacher One', 'held', null),
    );
    expect(r.hasLiveReport, isTrue);
    expect(
      (r.report!.version, r.report!.draft.lessonNumber, r.report!.draft.note),
      (3, 5, 'private'),
    );
    expect(r.isCorrectable, isTrue);

    server.on('GET', '/lessons/l2', [
      const Reply.ok({
        'id': 'l2',
        'startsAt': '2026-10-31T19:00:00.000Z',
        'outcome': 'voided',
        'report': {
          'version': 1,
          'coveredTopics': <String>[],
          'nextTasks': <String>[],
          'deletedAt': '2026-11-01T10:00:00.000Z',
        },
      }),
    ]);
    final gone = await repo().record('l2');
    expect(
      (gone.hasLiveReport, gone.report!.isDeleted, gone.isCorrectable),
      (false, true, false),
    );
  });

  test(
    'the history joins the corrections and the report revisions, oldest first',
    () async {
      server.on('GET', '/lessons/l1/history', [
        const Reply.ok({
          'lessonId': 'l1',
          'corrections': [
            {
              'id': 'c1',
              'from': 'student_no_show',
              'to': 'held',
              'apologyTiming': null,
              'reason': 'It was held',
              'by': 'x',
              'at': '2026-11-03T10:00:00.000Z',
            },
          ],
          'reportRevisions': [
            {
              'id': 'r1',
              'action': 'edit',
              'previous': {},
              'by': {'kind': 'staff', 'id': 'u'},
              'reason': null,
              'at': '2026-11-02T10:00:00.000Z',
            },
          ],
        }),
      ]);
      final rows = await repo().history('l1');
      expect(
        [for (final e in rows) e.revision ?? '${e.from}>${e.to}'],
        ['edit', 'student_no_show>held'],
      );
      expect(rows.last.reason, 'It was held');
    },
  );

  test('correct: an excuse is always before the start; a report goes along when given', () async {
    server.on('POST', '/lessons/l1/correction', [const Reply.ok({})]);
    await repo().correct(
      'l1',
      outcome: 'student_apology',
      reason: 'Parent called',
      apologyTiming: 'before_start',
    );
    expect(server.lastRequestTo('POST', '/lessons/l1/correction')!.json, {
      'outcome': 'student_apology',
      'reason': 'Parent called',
      'apologyTiming': 'before_start',
    });
    await repo().correct(
      'l1',
      outcome: 'held',
      reason: 'It was held',
      report: report,
    );
    final body = server.lastRequestTo('POST', '/lessons/l1/correction')!.json;
    expect(body['outcome'], 'held');
    expect((body['report'] as Map)['coveredTopics'], ['revision']);
    expect(body.containsKey('apologyTiming'), isFalse);
  });

  test('delete: a resend carries the corrected report, leaving it unsent carries none', () async {
    server.on('POST', '/lessons/l1/report/delete', [const Reply.ok({})]);
    await repo().deleteReport(
      'l1',
      reason: 'Wrong child',
      resend: true,
      report: report,
    );
    final resend = server
        .lastRequestTo('POST', '/lessons/l1/report/delete')!
        .json;
    expect(
      (resend['resend'], (resend['report'] as Map)['covered']),
      (true, 'Surah Al-Fatiha'),
    );
    await repo().deleteReport(
      'l1',
      reason: 'Wrong child',
      resend: false,
      report: report,
    );
    final unsent = server
        .lastRequestTo('POST', '/lessons/l1/report/delete')!
        .json;
    expect(unsent, {'reason': 'Wrong child', 'resend': false});
  });

  test('ask the teacher: a missing report or a correction', () async {
    server.on('POST', '/lessons/l1/correction-requests', [const Reply.ok({})]);
    await repo().requestCorrection(
      'l1',
      reason: 'Please file it',
      missing: true,
    );
    expect(
      server.lastRequestTo('POST', '/lessons/l1/correction-requests')!.json,
      {'reason': 'Please file it', 'kind': 'missing'},
    );
    await repo().requestCorrection('l1', reason: 'Wrong level', missing: false);
    expect(
      server
          .lastRequestTo('POST', '/lessons/l1/correction-requests')!
          .json['kind'],
      'correction',
    );
  });

  test('a refusal reaches the caller with the server\'s own words', () async {
    server.on('POST', '/lessons/l1/correction', [
      const Reply(403, {
        'error': {
          'code': 'COMM.LESSON_FORBIDDEN',
          'message': 'Only the child\'s supervisor may correct this.',
        },
      }),
    ]);
    await expectLater(
      repo().correct('l1', outcome: 'held', reason: 'x'),
      throwsA(
        isA<AppError>().having(
          (e) => e.serverMessage,
          'serverMessage',
          'Only the child\'s supervisor may correct this.',
        ),
      ),
    );
  });
}
