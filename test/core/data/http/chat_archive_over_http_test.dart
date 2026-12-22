import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/http/http_conversation_repository.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/network/api_config.dart';
import 'package:jawwid_chat/core/network/error_mapper.dart';
import 'package:jawwid_chat/core/network/http_stack.dart';
import 'package:jawwid_chat/shared/models/archived_conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'test_server.dart';

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;
  @override
  Future<String?> refresh() async => null;
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

/// The staff archive over the wire: `GET /conversations/archive` and `POST /conversations/:id/delete-permanently`.
void main() {
  late TestServer server;

  setUp(() async => server = await TestServer.start());
  tearDown(() async => server.stop());

  HttpConversationArchiveRepository repository() => HttpConversationArchiveRepository(
        client: buildApiClient(config: ApiConfig(baseUrl: server.baseUrl), tokens: _NoTokens()),
        viewerRole: () => UserRole.sales,
      );

  Map<String, Object?> row(String id, {String? kind, bool mayDelete = false}) => {
        'id': id,
        'type': 'direct',
        'title': 'Chat $id',
        'state': 'open',
        'lastSeq': '3',
        'lastActivityAt': DateTime.utc(2026, 11, 1).toIso8601String(),
        'teacherRequiresApproval': false,
        'parentRequiresApproval': false,
        'unreadCount': 0,
        'archiveKind': ?kind,
        'viewerMayDeleteArchived': mayDelete,
      };

  test('maps archiveKind and viewerMayDeleteArchived per row', () async {
    server.on('GET', '/conversations/archive', [
      Reply.ok({
        'conversations': [
          row('a', kind: 'dead', mayDelete: true),
          row('b', kind: 'idle'),
        ],
      }),
    ]);

    final rows = await repository().list();

    expect(rows.map((r) => r.conversation.id), ['a', 'b']);
    expect(rows[0].kind, ArchiveKind.dead);
    expect(rows[0].mayDelete, isTrue);
    expect(rows[1].kind, ArchiveKind.idle);
    expect(rows[1].mayDelete, isFalse);
  });

  test('delete-permanently posts confirm true to the chat\'s own route', () async {
    server.on('POST', '/conversations/a/delete-permanently', [const Reply.ok({'ok': true})]);

    await repository().deletePermanently('a');

    final request = server.lastRequestTo('POST', '/conversations/a/delete-permanently')!;
    expect(request.json, {'confirm': true});
  });

  test('a 409 keeps its code and the server\'s message', () async {
    server.on('POST', '/conversations/a/delete-permanently', [
      const Reply(409, {
        'error': {
          'code': 'COMM.ARCHIVE_DELETE_BLOCKED',
          'message': 'this conversation holds a record (lesson) that must be handled first',
        },
      }),
    ]);

    Object? caught;
    try {
      await repository().deletePermanently('a');
    } catch (e) {
      caught = e;
    }
    final error = ErrorMapper.map(caught!);
    expect(error.code, 'COMM.ARCHIVE_DELETE_BLOCKED');
    expect(error.serverMessage, 'this conversation holds a record (lesson) that must be handled first');
  });
}
