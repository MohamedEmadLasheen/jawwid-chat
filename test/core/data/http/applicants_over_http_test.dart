import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/applicants/data/applicant_repository.dart';
import 'package:jawwid_chat/features/applicants/domain/applicant_models.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// New teachers and new staff over the wire: the routes the web already uses, the bodies it sends, the server's own refusal.
/// Fake applicants only.
void main() {
  late TestServer server;
  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpApplicantRepository repo() => HttpApplicantRepository(
    client: buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens()),
  );

  Map<String, Object?> detail(String id) => {
    'id': id,
    'name': 'متقدم تجريبي',
    'email': 'fake@example.test',
    'whatsapp': '+200000000002',
    'stage': 'received',
    'stageLabel': 'x',
    'answers': <Object?>[],
    'history': <Object?>[],
    'notes': <Object?>[],
    'moves': <Object?>[],
    'can': {'move': true},
  };

  test('teachers: access, a filtered list, a detail', () async {
    server.on('GET', '/teacher-applications/access', [Reply.ok({'canView': true, 'canManage': false, 'role': 'member'})]);
    server.on('GET', '/teacher-applications', [
      Reply.ok({'items': [{'id': 'a', 'name': 'x', 'stage': 'received', 'stageLabel': 's'}], 'counts': {'received': 1}, 'total': 1}),
    ]);
    server.on('GET', '/teacher-applications/a', [Reply.ok(detail('a'))]);
    final r = repo();
    expect((await r.access(ApplicantCircle.teachers)).canView, isTrue);
    final list = await r.list(ApplicantCircle.teachers, stage: 'received', search: ' x ');
    expect(list.items.single.id, 'a');
    expect(list.counts['received'], 1);
    final sent = server.requests.firstWhere((q) => q.path == '/teacher-applications');
    expect(sent.query, {'stage': 'received', 'q': 'x'});
    expect((await r.detail(ApplicantCircle.teachers, 'a')).can.move, isTrue);
  });

  test('a move posts to the stage route with the times in UTC, and reads the e-mail answer and the first login', () async {
    server.on('POST', '/teacher-applications/a/stage', [
      Reply.ok({...detail('a'), 'emailed': true, 'account': {'teacherId': 't', 'signIn': 'fake.teacher', 'firstLogin': {'code': 'CODE-1', 'expiresAt': '2027-01-05T00:00:00Z', 'emailed': false}}}),
    ]);
    final out = await repo().move(
      ApplicantCircle.teachers,
      'a',
      ApplicantMoveRequest(to: 'first_interview', interviewAt: DateTime.utc(2027, 1, 3, 15), timeZone: 'Africa/Cairo', sendEmail: true),
    );
    expect(out.emailed, isTrue);
    expect(out.firstLogin?.code, 'CODE-1');
    final sent = server.requests.firstWhere((q) => q.method == 'POST').json;
    expect(sent, {'to': 'first_interview', 'interviewAt': '2027-01-03T15:00:00.000Z', 'timeZone': 'Africa/Cairo', 'sendEmail': true});
  });

  test('staff: the hiring routes, the evaluation body and a note', () async {
    server.on('GET', '/hiring-applications', [Reply.ok({'items': <Object?>[], 'counts': {'management_meeting': 2}, 'total': 0})]);
    server.on('PUT', '/hiring-applications/h/evaluation', [Reply.ok(detail('h'))]);
    server.on('POST', '/hiring-applications/h/notes', [Reply.ok(detail('h'))]);
    server.on('PUT', '/hiring-applications/h/meeting/note', [Reply.ok(detail('h'))]);
    final r = repo();
    expect((await r.list(ApplicantCircle.hiring, stage: 'management_meeting')).counts['management_meeting'], 2);
    await r.saveEvaluation(ApplicantCircle.hiring, 'h', opinion: 'جيد', trainingRating: 4, trainingNote: 'ن');
    await r.addNote(ApplicantCircle.hiring, 'h', 'مرحبا');
    await r.saveMeetingNote(ApplicantCircle.hiring, 'h', 'ممتاز');
    final bodies = {for (final q in server.requests.where((q) => q.method != 'GET')) q.path: q.json};
    expect(bodies['/hiring-applications/h/evaluation'], {'opinion': 'جيد', 'trainingRating': 4, 'trainingNote': 'ن'});
    expect(bodies['/hiring-applications/h/notes'], {'body': 'مرحبا'});
    expect(bodies['/hiring-applications/h/meeting/note'], {'note': 'ممتاز'});
  });

  test('a refusal keeps the server words; a file link is read from url', () async {
    server.on('GET', '/hiring-applications/h', [Reply.commError(403, 'COMM.FORBIDDEN')]);
    server.on('GET', '/hiring-applications/h/files/f/url', [Reply.ok({'url': 'https://files.example.test/x', 'mimeType': 'video/mp4'})]);
    final r = repo();
    await expectLater(r.detail(ApplicantCircle.hiring, 'h'), throwsA(isA<AppError>().having((e) => e.kind, 'kind', AppErrorKind.forbidden)));
    expect(await r.fileUrl(ApplicantCircle.hiring, 'h', 'f'), 'https://files.example.test/x');
  });
}
