import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_message_repository.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/features/messages/data/quick_reply_repository.dart';
import 'package:jawwid_chat/features/messages/data/scheduled_message_repository.dart';
import 'package:jawwid_chat/features/presence/data/presence_privacy_repository.dart';
import 'package:jawwid_chat/shared/models/message.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// Chapter 3.5: what the staff writing tools put on the wire, read off a REAL HTTP server. Synthetic people only.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  ApiClient client() => buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens());

  Map<String, Object?> dto(String id, {String visibility = 'customer'}) => {
        'id': id,
        'conversationId': 'c1',
        'seq': '1',
        'authorKind': 'staff',
        'authorId': 'staff-1',
        'authorDisplayName': 'Staff One',
        'type': 'text',
        'body': 'hello',
        'visibility': visibility,
        'moderation': 'published',
        'origin': 'user',
        'deletedForAll': false,
        'createdAt': DateTime.utc(2026, 9, 30).toIso8601String(),
        'attachments': <Object?>[],
        'reactions': <Object?>[],
        'receipts': <Object?>[],
      };

  Future<Message> send(OutgoingMessage m) {
    server.on('POST', '/conversations/c1/messages', [Reply.ok(dto('m1', visibility: m.isInternal ? 'internal' : 'customer'))]);
    return HttpMessageRepository(client: client(), viewerActorId: () => 'staff-1').send(m);
  }

  OutgoingMessage out({bool internal = false, bool speakAs = false}) => OutgoingMessage(
        clientMessageId: 'k1',
        conversationId: 'c1',
        kind: MessageKind.text,
        body: 'hello',
        isInternal: internal,
        speakAsSupervisor: speakAs,
      );

  group('send', () {
    test('an ordinary message carries neither visibility nor speakAs (nothing changes for anyone else)', () async {
      await send(out());
      final body = server.lastRequestTo('POST', '/conversations/c1/messages')!.json;
      expect(body.containsKey('visibility'), isFalse);
      expect(body.containsKey('speakAs'), isFalse);
    });

    test('a note goes as visibility internal, and the answer is read as a note', () async {
      final sent = await send(out(internal: true));
      expect(server.lastRequestTo('POST', '/conversations/c1/messages')!.json['visibility'], 'internal');
      expect(sent.isInternal, isTrue);
    });

    test('speak as the supervisor goes as speakAs: supervisor, and never together with a note', () async {
      await send(out(speakAs: true));
      expect(server.lastRequestTo('POST', '/conversations/c1/messages')!.json['speakAs'], 'supervisor');
      await send(out(internal: true, speakAs: true));
      final note = server.lastRequestTo('POST', '/conversations/c1/messages')!.json;
      expect(note['visibility'], 'internal');
      expect(note.containsKey('speakAs'), isFalse, reason: 'the server refuses a note under another name');
    });

    test('the flags survive the upload step of a retry', () {
      final again = out(internal: true).withUploaded(
        const UploadedAttachment(kind: MessageKind.file, objectKey: 'k', mimeType: 'text/plain', byteSize: 1),
      );
      expect(again.isInternal, isTrue);
    });
  });

  group('scheduled message', () {
    test('a scheduled note stays a note and keeps its name choice', () async {
      server.on('POST', '/scheduled-messages', [
        Reply.ok({
          'id': 's1',
          'conversationId': 'c1',
          'body': 'later',
          'sendAt': '2030-03-05T12:00:00.000Z',
          'dueAt': '2030-03-05T12:00:00.000Z',
          'respectQuietHours': false,
          'status': 'pending',
        }),
      ]);
      final repo = HttpScheduledMessageRepository(client: client());
      await repo.create(conversationId: 'c1', sendAt: DateTime.utc(2030, 3, 5, 12), respectQuietHours: false, body: 'later', internal: true);
      expect(server.lastRequestTo('POST', '/scheduled-messages')!.json['visibility'], 'internal');
      await repo.create(conversationId: 'c1', sendAt: DateTime.utc(2030, 3, 5, 12), respectQuietHours: false, body: 'later', speakAsSupervisor: true);
      final second = server.lastRequestTo('POST', '/scheduled-messages')!.json;
      expect(second['speakAs'], 'supervisor');
      expect(second.containsKey('visibility'), isFalse);
    });
  });

  group('quick replies', () {
    Map<String, Object?> row(String id, String shortcut, String scope) =>
        {'id': id, 'shortcut': shortcut, 'body': 'text of $shortcut', 'scope': scope, 'updatedAt': '2030-01-01T00:00:00Z'};

    test('loads both libraries; the viewer\'s own come first in the suggestions', () async {
      server.on('GET', '/quick-replies', [
        Reply.ok({
          'team': [row('t1', 'hello', 'team'), row('t2', 'hours', 'team')],
          'mine': [row('m1', 'hi', 'mine'), {'id': 'broken'}],
        }),
      ]);
      final all = await HttpQuickReplyRepository(client: client()).load();
      expect(all.team.map((r) => r.shortcut), ['hello', 'hours']);
      expect(all.mine.map((r) => r.shortcut), ['hi'], reason: 'a malformed row is skipped');
      expect(all.all.first.shortcut, 'hi');
      expect(all.matching('H').map((r) => r.shortcut), ['hi', 'hello', 'hours']);
      expect(all.matching('hou').map((r) => r.shortcut), ['hours']);
      expect(all.matching('zzz'), isEmpty);
    });

    test('create, edit and delete go to the routes the web dialog uses', () async {
      final repo = HttpQuickReplyRepository(client: client());
      server.on('POST', '/quick-replies', [Reply.ok(row('m2', 'bye', 'mine'))]);
      final created = await repo.create(shortcut: ' bye ', body: ' see you ', team: false);
      expect(created.isTeam, isFalse);
      expect(server.lastRequestTo('POST', '/quick-replies')!.json, {'shortcut': 'bye', 'body': 'see you', 'scope': 'mine'});
      await repo.create(shortcut: 'hi', body: 'x', team: true);
      expect(server.lastRequestTo('POST', '/quick-replies')!.json['scope'], 'team');

      server.on('PATCH', '/quick-replies/m2', [Reply.ok(row('m2', 'ciao', 'mine'))]);
      await repo.update('m2', shortcut: 'ciao', body: 'y');
      expect(server.lastRequestTo('PATCH', '/quick-replies/m2')!.json, {'shortcut': 'ciao', 'body': 'y'});

      server.on('DELETE', '/quick-replies/m2', [Reply.ok({'ok': true})]);
      await repo.delete('m2');
      expect(server.countOf('DELETE', '/quick-replies/m2'), 1);
    });

    test('a refusal from the server reaches the caller (a duplicate shortcut)', () async {
      server.on('POST', '/quick-replies', [Reply.commError(409, 'COMM.STAFF_TOOL_CONFLICT')]);
      await expectLater(
        HttpQuickReplyRepository(client: client()).create(shortcut: 'hi', body: 'x', team: true),
        throwsA(isA<AppError>()),
      );
    });
  });

  group('hide my last seen', () {
    test('reads the switch and saves it at once', () async {
      server.on('GET', '/me/presence', [Reply.ok({'hideLastSeen': false})]);
      server.on('PATCH', '/me/presence', [Reply.ok({'hideLastSeen': true})]);
      final repo = HttpPresencePrivacyRepository(client: client());
      expect(await repo.hideLastSeen(), isFalse);
      expect(await repo.setHideLastSeen(true), isTrue);
      expect(server.lastRequestTo('PATCH', '/me/presence')!.json, {'hideLastSeen': true});
    });
  });
}
