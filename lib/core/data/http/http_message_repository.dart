import 'dart:convert';

import 'package:cross_file/cross_file.dart';

import '../../../shared/models/message.dart';
import '../../cache/cached_reads.dart';
import '../../cache/snapshot_store.dart';
import '../../errors/app_error.dart';
import '../../network/api_client.dart';
import '../repositories.dart';
import '../wire/wire_mappers.dart';
import '../wire/wire_vocab.dart';
import 'attachment_uploader.dart';

/// `MessageRepository` over the published REST contract.
///
/// Routes consumed (`apps/api/src/communication/api/message.controller.ts`), all under
/// `/conversations/:conversationId/messages`:
///
/// | Method | Path | Response |
/// |---|---|---|
/// | GET | `?before=&after=&limit=` | `{ messages: MessageDto[], nextBefore: string \| null }` |
/// | POST | `` | `MessageDto` |
/// | POST | `/attachments/authorize` | `{ objectKey, uploadUrl, method, headers, expiresAt }` |
/// | POST | `/:messageId/reactions` | `{ ok: true }` |
/// | DELETE | `/:messageId/reactions` | `{ ok: true }` |
///
/// ## Pagination semantics, taken from the service rather than assumed
///
/// `message.service.ts#list` orders **descending** by `seq` when paging backwards, and
/// **ascending** when `after` is supplied. `nextBefore` is non-null only when a full page was
/// returned. So:
///
/// * `before` walks back through history — the "load older" path.
/// * `after` catches up from a watermark — the reconnect path.
///
/// Arrival order does not matter to the app: `MessageLog` re-sorts by `seq`.
class HttpMessageRepository implements MessageRepository, CachedMessageReads {
  HttpMessageRepository({
    required ApiClient client,
    required String Function() viewerActorId,
    AttachmentUploader? uploads,
    SnapshotStore store = const NoSnapshotStore(),
    bool Function()? mayCache,
  })  : _client = client,
        _store = store,
        _mayCache = mayCache ?? _always,

        _viewerActorId = viewerActorId,
        _uploads = uploads ?? DioAttachmentUploader();

  final ApiClient _client;
  final SnapshotStore _store;

  /// False for a role whose history can be hidden by the server at any moment (a parent whose group package ended): its
  /// messages are never kept on the phone, so nothing a lock hides can be shown from storage.
  final bool Function() _mayCache;
  static bool _always() => true;

  /// Deliberately NOT [ApiClient].
  ///
  /// The upload URL is signed and self-authorizing, and in production it points
  /// at object storage rather than at this API. Sending it through the
  /// authenticated client would attach the user's bearer token to a request
  /// bound for a third-party host — handing a session credential to storage that
  /// has no business holding one.
  final AttachmentUploader _uploads;

  /// Needed to decide `isMine` and which reactions are the viewer's. Ownership is decided by
  /// actor id, never by role.
  final String Function() _viewerActorId;

  String _base(String conversationId) =>
      '/conversations/$conversationId/messages';

  @override
  Future<Page<Message>> history(
    String conversationId, {
    String? beforeCursor,
    int limit = 30,
  }) async {
    final response = await _client.get<Map<String, Object?>>(
      _base(conversationId),
      query: {'before': ?beforeCursor, 'limit': '$limit'},
    );

    final messages = _parseMessages(response.data?['messages']);
    final nextBefore = response.data?['nextBefore'] as String?;
    if (beforeCursor == null && limit == 30) _remember(conversationId, response.data);

    return Page(
      items: messages,
      nextCursor: nextBefore,
      // The server returns a cursor only when a full page came back, so its presence is
      // exactly "there may be more".
      hasMore: nextBefore != null,
    );
  }

  static String _key(String conversationId) => 'messages_$conversationId';

  void _remember(String conversationId, Map<String, Object?>? data) {
    final actor = _viewerActorId();
    if (actor.isEmpty || data == null || !_mayCache()) return;
    _store.write(actor, _key(conversationId), jsonEncode(data));
  }

  @override
  Future<Page<Message>?> cachedHistory(String conversationId) async {
    final actor = _viewerActorId();
    if (actor.isEmpty || !_mayCache()) return null;
    final raw = await _store.read(actor, _key(conversationId));
    if (raw == null) return null;
    try {
      final data = jsonDecode(raw);
      if (data is! Map<String, Object?>) return null;
      final nextBefore = data['nextBefore'] as String?;
      return Page(items: _parseMessages(data['messages']), nextCursor: nextBefore, hasMore: nextBefore != null);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> forgetCached(String conversationId) async {
    final actor = _viewerActorId();
    if (actor.isNotEmpty) await _store.delete(actor, _key(conversationId));
  }

  @override
  Future<List<Message>> since(
    String conversationId, {
    required int afterSequence,
  }) async {
    final response = await _client.get<Map<String, Object?>>(
      _base(conversationId),
      // Stringified: seq is 64-bit and must not cross the wire as a JSON number.
      query: {'after': afterSequence.toString()},
    );
    return _parseMessages(response.data?['messages']);
  }

  @override
  Future<Message> send(OutgoingMessage message) async {
    final response = await _client.post<Map<String, Object?>>(
      _base(message.conversationId),
      data: {
        'type': _wireType(message.kind),
        'body': message.body,
        // The whole basis of the idempotency guarantee: the same value on every retry, so
        // the server returns the original message rather than creating a second one.
        'clientMessageId': message.clientMessageId,
        'replyToMessageId': ?message.replyToMessageId,
        // An internal note is staff only; speaking as the supervisor never applies to one.
        if (message.isInternal) 'visibility': 'internal',
        if (message.speakAsSupervisor && !message.isInternal) 'speakAs': 'supervisor',
        // PD-90: a ready sticker by id (no attachment), or one created from the single WebP.
        if (message.stickerId != null) 'sticker': {'id': message.stickerId}
        else if (message.stickerCreate) 'sticker': {'create': true},
        if (message.mentions.isNotEmpty) 'mentions': [for (final m in message.mentions) m.toWire()],
        if (message.attachments.isNotEmpty)
          'attachments': [
            // PD-90 PR 5: a video sticker goes as [poster, clip] whatever order the uploads finished in.
            for (final a in _stickerOrder(message))
              {
                'kind': _wireType(a.kind),
                'objectKey': a.objectKey,
                'mimeType': a.mimeType,
                'byteSize': a.byteSize,
                'durationMs': ?a.durationMs,
              },
          ],
      },
      // Marks the POST replayable, since it carries an idempotency key (§48).
      options: ApiClient.idempotent(message.clientMessageId),
    );

    final data = response.data;
    // A send must come back with a server id. Without one the message has no identity, and
    // mapping it anyway would put a ghost bubble in the log that can never be reconciled or
    // retried — a silent failure is worse here than a visible one.
    if (data == null || (data['id'] as String?)?.isNotEmpty != true) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_message_response',
        debugDetail: 'send response carried no message id',
      );
    }
    final confirmed = WireMappers.message(data, viewerActorId: _viewerActorId());

    // This is the response to *our* POST, so we know which composed message it is even if
    // the server did not echo `clientMessageId` back. Without this the log would key the
    // confirmation by its server id, fail to match the local echo, and show the message
    // twice.
    return confirmed.clientMessageId == message.clientMessageId
        ? confirmed
        : confirmed.withClientMessageId(message.clientMessageId);
  }

  /// The attachments in send order. A made sticker's poster (an image) is first, then its clip.
  static List<UploadedAttachment> _stickerOrder(OutgoingMessage message) {
    if (!message.stickerCreate) return message.attachments;
    int rank(UploadedAttachment a) => switch (a.kind) {
          MessageKind.image => 0,
          MessageKind.video => 1,
          _ => 2,
        };
    return [...message.attachments]..sort((a, b) => rank(a).compareTo(rank(b)));
  }

  @override
  Future<UploadedAttachment> uploadVoiceNote({
    required String conversationId,
    required PendingVoiceNote note,
    bool internal = false,
  }) async {
    final objectKey = await _authorizeAndPut(
      conversationId: conversationId,
      kind: Wire.messageVoice,
      filePath: note.filePath,
      mimeType: note.mimeType,
      byteSize: note.byteSize,
      sizeChangedCode: 'voice_note_size_changed',
      internal: internal,
    );

    return UploadedAttachment(
      kind: MessageKind.voice,
      objectKey: objectKey,
      mimeType: note.mimeType,
      byteSize: note.byteSize,
      durationMs: note.duration.inMilliseconds,
    );
  }

  @override
  Future<UploadedAttachment> uploadAttachment({
    required String conversationId,
    required PendingAttachment attachment,
    void Function(int sent, int total)? onProgress,
    UploadCancel? cancel,
    bool internal = false,
  }) async {
    final objectKey = await _authorizeAndPut(
      conversationId: conversationId,
      kind: _wireType(attachment.kind),
      filePath: attachment.filePath,
      mimeType: attachment.mimeType,
      byteSize: attachment.byteSize,
      sizeChangedCode: 'attachment_size_changed',
      onProgress: onProgress,
      cancel: cancel,
      internal: internal,
    );

    return UploadedAttachment(
      kind: attachment.kind,
      objectKey: objectKey,
      mimeType: attachment.mimeType,
      byteSize: attachment.byteSize,
      durationMs: attachment.duration?.inMilliseconds,
    );
  }

  /// Authorize, then PUT. Returns the object key the message is sent with.
  ///
  /// Two steps behind one call, as the contract publishes them:
  ///
  /// 1. **Authorize.** The backend re-checks conversation membership and
  ///    enforces the MIME and size limits *here*, so an over-limit file is
  ///    refused before the user spends a single byte of mobile data on it.
  /// 2. **PUT the bytes** to the signed URL. They never pass through the API.
  Future<String> _authorizeAndPut({
    required String conversationId,
    required String kind,
    required String filePath,
    required String mimeType,
    required int byteSize,
    required String sizeChangedCode,
    void Function(int sent, int total)? onProgress,
    UploadCancel? cancel,
    bool internal = false,
  }) async {
    final authorized = await _client.post<Map<String, Object?>>(
      '${_base(conversationId)}/attachments/authorize',
      // An internal note's file is judged as an internal send (staff only), like the web.
      data: {'kind': kind, 'mimeType': mimeType, 'byteSize': byteSize, if (internal) 'visibility': 'internal'},
    );

    final grant = authorized.data;
    final objectKey = grant?['objectKey'] as String?;
    final uploadUrl = grant?['uploadUrl'] as String?;
    if (objectKey == null || uploadUrl == null) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_upload_authorization',
        debugDetail: 'authorize response carried no objectKey or uploadUrl',
      );
    }

    final bytes = await XFile(filePath).readAsBytes();
    // The authorization bound the size it signed for. Sending a different length
    // would be refused by storage, so fail here with something diagnosable
    // rather than as an opaque 403.
    if (bytes.length != byteSize) {
      throw AppError(
        AppErrorKind.server,
        code: sizeChangedCode,
        debugDetail: 'the file changed size between authorization and upload',
      );
    }

    await _uploads.put(
      uploadUrl,
      bytes: bytes,
      headers: _stringHeaders(grant?['headers']),
      onProgress: onProgress,
      cancel: cancel,
    );

    return objectKey;
  }

  /// The headers the authorization told us to send — chiefly the content type,
  /// which storage signed and therefore verifies.
  static Map<String, String> _stringHeaders(Object? raw) {
    final out = <String, String>{};
    if (raw is! Map) return out;
    raw.forEach((key, value) {
      if (key is String && value is String) out[key] = value;
    });
    return out;
  }

  @override
  Future<void> react({
    required String conversationId,
    required String messageId,
    required String emoji,
  }) async {
    // Every message route is nested under its conversation. This used to post to
    // `/messages/:id/reactions`, which is not a route the API has — so every
    // reaction was a 404 waiting for a caller.
    await _client.post<Map<String, Object?>>(
      '${_base(conversationId)}/$messageId/reactions',
      data: {'emoji': emoji},
    );
  }

  @override
  Future<void> removeReaction({
    required String conversationId,
    required String messageId,
    required String emoji,
  }) async {
    // The emoji is sent even though today's server ignores it: API-CONTRACT §3.5
    // makes `?emoji=` required, so sending it now is what stops this call
    // becoming a silent no-op the day the server starts reading it.
    await _client.delete<Map<String, Object?>>(
      '${_base(conversationId)}/$messageId/reactions',
      query: {'emoji': emoji},
    );
  }

  @override
  Future<void> deleteForMe({
    required String conversationId,
    required String messageId,
  }) async {
    await _client.delete<Map<String, Object?>>(
      '${_base(conversationId)}/$messageId/me',
    );
  }

  @override
  Future<void> deleteForEveryone({
    required String conversationId,
    required String messageId,
  }) async {
    // No `reason` is sent. The route defaults it to "deleted by author", which
    // is the truth for the only caller this client has; inventing a reason on
    // the user's behalf would put words into an audit log.
    await _client.delete<Map<String, Object?>>(
      '${_base(conversationId)}/$messageId',
    );
  }

  @override
  Future<void> editMessage({
    required String conversationId,
    required String messageId,
    required String body,
  }) async {
    await _client.patch<Object?>('${_base(conversationId)}/$messageId', data: {'body': body});
  }

  @override
  Future<void> setTyping(String conversationId, {required bool isTyping}) async {
    // Typing is a realtime-gateway concern, not a REST route, and the gateway is not
    // reachable yet. Silently doing nothing is correct here: a missing typing indicator is
    // cosmetic, and throwing would surface an error for something the user did not ask for.
  }

  List<Message> _parseMessages(Object? raw) {
    final rows = (raw as List?) ?? const [];
    final viewer = _viewerActorId();

    final messages = <Message>[];
    for (final row in rows) {
      // A single malformed row must not blank the conversation.
      if (row is! Map<String, Object?>) continue;
      messages.add(WireMappers.message(row, viewerActorId: viewer));
    }
    return messages;
  }

  static String _wireType(MessageKind kind) => switch (kind) {
        MessageKind.image => 'image',
        MessageKind.video => 'video',
        MessageKind.voice => 'voice',
        MessageKind.file => 'file',
        MessageKind.system => 'system',
        MessageKind.card => 'card',
        MessageKind.text => 'text',
      };
}
