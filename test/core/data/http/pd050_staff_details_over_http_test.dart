import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_lesson_repository.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_reason.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';

import 'test_server.dart';

class _Tokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'access-token';
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// PD-15 / PD-50 on the wire: what a teacher or staff card reader fetches from
/// `GET /lessons/:id` -- the outcome note, the excuse category and a family's
/// late-apology words (`ruling.reason`), with blanks read as absent. Proves the client
/// reads the fields; proves nothing about who the server shows them to.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  ApiClient client() => buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _Tokens());

  test('reads the note, the category and the ruling\'s reason', () async {
    server.on('GET', '/lessons/l1', [
      const Reply.ok({
        'id': 'l1',
        'outcomeNote': 'Out of town',
        'excuseCategory': 'travel',
        'ruling': {
          'id': 'r1', 'kind': 'late_apology', 'reason': 'Our flight was delayed.', 'openedAt': '2026-10-27T14:00:00.000Z',
          'decision': null, 'decisionNote': null, 'decidedAt': null,
        },
      }),
    ]);
    final d = await HttpLessonRepository(client: client()).staffDetails('l1');
    expect((d.note, d.category, d.familyWords), ('Out of town', 'travel', 'Our flight was delayed.'));
  });

  test('PD-68: reads which apology of the month it was, for staff', () async {
    server.on('GET', '/lessons/l9', [
      const Reply.ok({'id': 'l9', 'apologyAllowance': {'ordinal': 2, 'allowance': 2, 'month': '2026-12'}}),
    ]);
    final d = await HttpLessonRepository(client: client()).staffDetails('l9');
    expect((d.apologyOrdinal, d.apologyAllowance), (2, 2));
    server.on('GET', '/lessons/l10', [const Reply.ok({'id': 'l10'})]);
    final e = await HttpLessonRepository(client: client()).staffDetails('l10');
    expect((e.apologyOrdinal, e.apologyAllowance), (null, null));
  });

  test('PD-68: the apology outlook of a ticket, and the reasons route', () async {
    server.on('GET', '/conversations/c1/lesson-tickets', [
      const Reply.ok({
        'tickets': [
          // Owner, 2026-12-12: an older server may still name an apology: this build does not believe it, and does not offer it.
          {
            'ticket': 'apology', 'lessonId': 'l1', 'startsAt': '2026-12-12T10:00:00.000Z', 'endsAt': '2026-12-12T10:30:00.000Z',
            'learner': {'id': 'k1', 'name': 'Child'},
            'apologyOutlook': {'used': 2, 'allowance': 2, 'month': '2026-12', 'willCount': true},
          },
          {
            'ticket': 'absence', 'lessonId': 'l2', 'startsAt': '2026-12-12T12:00:00.000Z', 'endsAt': '2026-12-12T12:30:00.000Z',
            'learner': {'id': 'k1', 'name': 'Child'},
          },
        ],
      }),
    ]);
    final t = await HttpLessonRepository(client: client()).tickets('c1');
    expect(t.map((x) => x.kind), [LessonTicketKind.absence]);

    server.on('GET', '/lesson-reasons', [
      const Reply.ok({
        'side': 'student',
        'reasons': [
          {'code': 'illness', 'labelAr': 'مرض', 'labelEn': 'Illness', 'requiresText': false},
          {'code': 'other', 'labelAr': 'أخرى', 'labelEn': 'Other', 'requiresText': true},
          {'code': '', 'labelAr': 'x', 'labelEn': 'x', 'requiresText': false},
          'not a reason',
        ],
      }),
    ]);
    final r = await HttpLessonReasonRepository(client: client()).reasons(LessonReasonSide.student);
    expect(r.map((x) => x.code), ['illness', 'other']);
    expect(r.last.requiresText, isTrue);
    expect(r.first.label('ar'), 'مرض');
    expect(r.first.label('en'), 'Illness');
    expect(server.requests.last.query['side'], 'student');
  });

  test('withheld or blank fields are null', () async {
    server.on('GET', '/lessons/l2', [
      const Reply.ok({'id': 'l2', 'outcomeNote': '  ', 'excuseCategory': null, 'ruling': {'reason': ''}}),
    ]);
    final d = await HttpLessonRepository(client: client()).staffDetails('l2');
    expect((d.note, d.category, d.familyWords), (null, null, null));

    server.on('GET', '/lessons/l3', [const Reply.ok({'id': 'l3', 'ruling': null})]);
    final e = await HttpLessonRepository(client: client()).staffDetails('l3');
    expect((e.note, e.category, e.familyWords), (null, null, null));
  });
}
