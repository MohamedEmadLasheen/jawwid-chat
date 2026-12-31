import 'dart:convert';

import '../../../shared/models/archived_conversation.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/user_role.dart';
import '../../cache/cached_reads.dart';
import '../../cache/snapshot_store.dart';
import '../../errors/app_error.dart';
import '../../network/api_client.dart';
import '../repositories.dart';
import '../wire/wire_mappers.dart';

/// `ConversationRepository` over the published REST contract.
///
/// Routes consumed (`apps/api/src/communication/api/conversation.controller.ts`):
///
/// | Method | Path | Response |
/// |---|---|---|
/// | GET | `/conversations` | `{ conversations: ConversationDto[] }` |
/// | GET | `/conversations/:id` | `ConversationDto` |
/// | POST | `/conversations/:id/preferences` | `{ ok: true }` |
///
/// Nothing here invents an endpoint. Where the contract has no route for something the app
/// needs — search, and the display names behind a conversation title — the method says so
/// rather than approximating it locally.
///
/// `ConversationDto` now carries the learner and the caller's unread count, so
/// the chat list's child sections and its badges come from the server. Neither
/// is derived here: see `WireMappers.conversation`.
class HttpConversationRepository implements ConversationRepository, CachedConversationReads {
  HttpConversationRepository({
    required ApiClient client,
    SnapshotStore store = const NoSnapshotStore(),
    required UserRole Function() viewerRole,
    String Function()? viewerActorId,
  })  : _client = client,
        _store = store,
        _viewerRole = viewerRole,
        _viewerActorId = viewerActorId ?? _noActor;

  static String _noActor() => '';

  final ApiClient _client;
  final SnapshotStore _store;

  /// The signed-in role, read per call. Approval policy is per role, so the same DTO maps
  /// differently for a parent and a teacher (§26).
  final UserRole Function() _viewerRole;

  /// The signed-in actor, read per call: a direct row is named after the OTHER members,
  /// so the viewer must be told apart from them (`WireMappers.conversationTitle`).
  final String Function() _viewerActorId;

  static const _listKey = 'conversations';

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) async {
    final response = await _client.get<Map<String, Object?>>('/conversations');
    final rows = (response.data?['conversations'] as List?) ?? const [];
    final conversations = _parse(rows);
    _remember(rows, conversations);
    // The server has no `includeArchived` parameter, so the filter is applied here. This is
    // presentation, not authorization -- the server already decided which conversations this
    // actor may see at all.
    if (includeArchived) return conversations;
    return conversations.where((c) => !c.isArchived).toList(growable: false);
  }

  List<Conversation> _parse(List<Object?> rows) {
    final conversations = <Conversation>[];
    for (final row in rows) {
      if (row is! Map<String, Object?>) continue;
      conversations.add(WireMappers.conversation(row, viewerRole: _viewerRole(), viewerActorId: _viewerActorId()));
    }
    return conversations;
  }

  /// Keeps what the server just said, for the next open. Chats this account no longer has lose their stored messages too.
  void _remember(List<Object?> rows, List<Conversation> parsed) {
    final actor = _viewerActorId();
    if (actor.isEmpty) return;
    () async {
      await _store.write(actor, _listKey, jsonEncode(rows));
      await _store.retain(actor, 'messages_', {for (final c in parsed) 'messages_${c.id}'});
    }();
  }

  @override
  Future<List<Conversation>?> cachedList({bool includeArchived = false}) async {
    final actor = _viewerActorId();
    if (actor.isEmpty) return null;
    final raw = await _store.read(actor, _listKey);
    if (raw == null) return null;
    try {
      final rows = jsonDecode(raw);
      if (rows is! List) return null;
      final all = _parse(rows.cast<Object?>());
      return includeArchived ? all : all.where((c) => !c.isArchived).toList(growable: false);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<Conversation> byId(String conversationId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/conversations/$conversationId',
    );
    final data = response.data;
    if (data == null || (data['id'] as String?)?.isNotEmpty != true) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_conversation_response',
        debugDetail: 'conversation response carried no id',
      );
    }
    return WireMappers.conversation(
      data,
      viewerRole: _viewerRole(),
      viewerActorId: _viewerActorId(),
    );
  }

  /// `POST /conversations/direct` — the first conversation-CREATION call this
  /// client has ever made.
  ///
  /// The server decides three things this method deliberately does not:
  /// whether the pair may share a channel at all (`canOpenDirect`), whether one
  /// already exists (`direct_key` is unique, so a repeat returns the first), and
  /// what the conversation then looks like. So there is no "does it exist?"
  /// request before this one: asking would be a race, and the unique index is
  /// what makes losing that race harmless.
  ///
  /// A refusal keeps its code. `BR1_TEACHER_PARENT_DIRECT` and
  /// `TEACHER_PARENT_NOT_AUTHORIZED` are different facts — forbidden versus not
  /// currently authorized — and the transport maps both to a typed AppError so
  /// the UI can say which happened instead of "something went wrong".
  @override
  Future<Conversation> openDirect(String withActorId) async {
    final response = await _client.post<Map<String, Object?>>(
      '/conversations/direct',
      data: {'withActorId': withActorId},
    );

    final data = response.data;
    if (data == null || (data['id'] as String?)?.isNotEmpty != true) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_conversation_response',
        debugDetail: 'direct conversation response carried no id',
      );
    }
    return WireMappers.conversation(
      data,
      viewerRole: _viewerRole(),
      viewerActorId: _viewerActorId(),
    );
  }

  @override
  Future<void> setPinned(String conversationId, bool pinned) =>
      _preferences(conversationId, {'pinned': pinned});

  @override
  Future<void> setArchived(String conversationId, bool archived) =>
      _preferences(conversationId, {'archived': archived});

  @override
  Future<void> setMuted(String conversationId, bool muted) {
    // The contract models muting as an expiry (`mutedUntil`), not a boolean: null unmutes.
    // A far-future timestamp is the contract's own way of expressing an indefinite mute,
    // and it keeps the client from inventing a second representation.
    final until = muted
        ? DateTime.now().toUtc().add(const Duration(days: 3650)).toIso8601String()
        : null;
    return _preferences(conversationId, {'mutedUntil': until});
  }

  @override
  Future<void> markRead(
    String conversationId, {
    required int throughSequence,
  }) async {
    // `upToSeq` is a string on the wire: seq is 64-bit and JSON numbers are not safe at that
    // width, so it must not be sent as a number.
    await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/messages/read',
      data: {'upToSeq': throughSequence.toString()},
    );
  }

  @override
  Future<void> setMarkedUnread(String conversationId, bool unread) async {
    await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/unread',
      data: {'unread': unread},
    );
  }

  /// Per-conversation unread count.
  ///
  /// `GET /conversations/:id/messages/unread`. Deliberately **not** called from [list]: doing
  /// so would be one round trip per row, which is the cost the low-end/slow-network target
  /// cannot absorb. Recorded as O1 in `docs/mobile/backend-dependencies.md` — the count
  /// belongs on `ConversationDto`.
  Future<int> unreadCount(String conversationId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/conversations/$conversationId/messages/unread',
    );
    return (response.data?['unread'] as num?)?.toInt() ?? 0;
  }

  @override
  Future<List<Conversation>> search(String query) async {
    // The contract has no search route. Filtering the already-fetched list locally would
    // look like search while silently only covering what happens to be cached, so this
    // fails honestly instead. Recorded as a backend dependency.
    throw const AppError(
      AppErrorKind.notFound,
      code: 'search_not_supported',
      debugDetail: 'No search endpoint exists in the published contract.',
    );
  }

  Future<void> _preferences(
    String conversationId,
    Map<String, Object?> body,
  ) async {
    await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/preferences',
      data: body,
    );
  }
}

/// `ConversationArchiveRepository` over `GET /conversations/archive` and `POST /conversations/:id/delete-permanently`
/// (`apps/api/src/communication/api/conversation.controller.ts`). Staff only: the server refuses everyone else.
class HttpConversationArchiveRepository implements ConversationArchiveRepository {
  HttpConversationArchiveRepository({
    required ApiClient client,
    required UserRole Function() viewerRole,
    String Function()? viewerActorId,
  })  : _client = client,
        _viewerRole = viewerRole,
        _viewerActorId = viewerActorId ?? (() => '');

  final ApiClient _client;
  final UserRole Function() _viewerRole;
  final String Function() _viewerActorId;

  @override
  Future<List<ArchivedConversation>> list() async {
    final response = await _client.get<Map<String, Object?>>('/conversations/archive');
    final rows = (response.data?['conversations'] as List?) ?? const [];
    return [
      for (final row in rows)
        if (row is Map<String, Object?>)
          WireMappers.archivedConversation(
            row,
            viewerRole: _viewerRole(),
            viewerActorId: _viewerActorId(),
          ),
    ];
  }

  @override
  Future<void> deletePermanently(String conversationId) async {
    await _client.post<Map<String, Object?>>(
      '/conversations/$conversationId/delete-permanently',
      data: const {'confirm': true},
    );
  }
}
