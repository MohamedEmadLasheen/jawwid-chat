import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../../../shared/models/message.dart';

/// PD-95: one attachment of a server-kept draft. `url` is a signed link bound to the viewer
/// (the object key never reaches a client).
class DraftAttachmentInfo {
  const DraftAttachmentInfo({
    required this.id,
    required this.kind,
    this.mimeType,
    this.byteSize,
    this.durationMs,
    this.originalName,
    this.url,
    this.thumbnailUrl,
  });

  final String id;
  final MessageKind kind;
  final String? mimeType;
  final int? byteSize;
  final int? durationMs;
  final String? originalName;
  final String? url;
  final String? thumbnailUrl;

  bool get isVoice => kind == MessageKind.voice;

  static DraftAttachmentInfo? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    if (id is! String || id.isEmpty) return null;
    return DraftAttachmentInfo(
      id: id,
      kind: kindFromWire(raw['kind']),
      mimeType: raw['mimeType'] as String?,
      byteSize: (raw['byteSize'] as num?)?.toInt(),
      durationMs: (raw['durationMs'] as num?)?.toInt(),
      originalName: raw['originalName'] as String?,
      url: raw['url'] as String?,
      thumbnailUrl: raw['thumbnailUrl'] as String?,
    );
  }

  static MessageKind kindFromWire(Object? raw) => switch (raw) {
        'image' => MessageKind.image,
        'video' => MessageKind.video,
        'voice' => MessageKind.voice,
        _ => MessageKind.file,
      };

  static String kindToWire(MessageKind kind) => switch (kind) {
        MessageKind.image => 'image',
        MessageKind.video => 'video',
        MessageKind.voice => 'voice',
        _ => 'file',
      };
}

/// PD-95: a draft as the server describes it. Whose it is and who may see it was decided by the server.
class ServerDraft {
  const ServerDraft({
    required this.id,
    required this.conversationId,
    required this.ownerId,
    required this.ownerName,
    required this.mine,
    required this.rev,
    this.text = '',
    this.attachments = const [],
    this.replyToMessageId,
    this.visibility = 'customer',
    this.mentions = const [],
    this.updatedAt,
  });

  final String id;
  final String conversationId;
  final String ownerId;
  final String ownerName;

  /// False: a colleague's shared staff draft.
  final bool mine;
  final int rev;
  final String text;
  final List<DraftAttachmentInfo> attachments;
  final String? replyToMessageId;
  final String visibility;
  final List<MessageMention> mentions;
  final DateTime? updatedAt;

  DraftAttachmentInfo? get media => attachments.isEmpty ? null : attachments.first;

  /// Null for a row that cannot be told apart from another (no id, chat or revision).
  static ServerDraft? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final id = raw['id'];
    final conversationId = raw['conversationId'];
    final rev = raw['rev'];
    if (id is! String || id.isEmpty || conversationId is! String || conversationId.isEmpty || rev is! num) return null;
    return ServerDraft(
      id: id,
      conversationId: conversationId,
      ownerId: (raw['ownerId'] as String?) ?? '',
      ownerName: (raw['ownerName'] as String?) ?? '',
      mine: raw['mine'] == true,
      rev: rev.toInt(),
      text: (raw['text'] as String?) ?? '',
      attachments: [
        for (final a in (raw['attachments'] as List?) ?? const [])
          ?DraftAttachmentInfo.tryParse(a),
      ],
      replyToMessageId: raw['replyToMessageId'] as String?,
      visibility: (raw['visibility'] as String?) ?? 'customer',
      mentions: [
        for (final m in (raw['mentions'] as List?) ?? const [])
          if (m is Map && m['start'] is num && m['length'] is num)
            MessageMention(
              start: (m['start'] as num).toInt(),
              length: (m['length'] as num).toInt(),
              actorId: m['actorId'] as String?,
              role: m['role'] as String?,
            ),
      ],
      updatedAt: DateTime.tryParse((raw['updatedAt'] as String?) ?? ''),
    );
  }
}

class DraftSaveResult {
  const DraftSaveResult(this.draft, {required this.merged});

  final ServerDraft draft;
  final bool merged;
}

/// What a save carries. `baseRev` is the revision the edit started from (0: never seen on the server).
class DraftSaveRequest {
  const DraftSaveRequest({
    this.text = '',
    this.attachments = const [],
    this.replyToMessageId,
    this.mentions = const [],
    this.baseRev = 0,
    this.internal = false,
  });

  final String text;

  /// `{id}` keeps a stored one; the upload result (`kind`, `objectKey`, ...) adds one.
  final List<Map<String, Object?>> attachments;
  final String? replyToMessageId;
  final List<MessageMention> mentions;
  final int baseRev;

  /// An internal note: sent as `visibility: internal`. An ordinary draft sends nothing (the server's default is the
  /// family message, and it resets a draft that was a note).
  final bool internal;

  Map<String, Object?> toWire() => {
        'text': text,
        'attachments': attachments,
        'replyToMessageId': replyToMessageId,
        if (mentions.isNotEmpty) 'mentions': [for (final m in mentions) m.toWire()],
        if (baseRev > 0) 'baseRev': baseRev,
        if (internal) 'visibility': 'internal',
      };
}

/// How the server refused a draft call that the client answers by re-reading, not by failing.
extension DraftAppError on Object {
  bool get isDraftStale => this is AppError && ((this as AppError).code ?? '').contains('DRAFT_STALE');
  bool get isDraftBusy => this is AppError && ((this as AppError).code ?? '').contains('DRAFT_BUSY');
  bool get isDraftGone =>
      this is AppError &&
      (((this as AppError).code ?? '').contains('DRAFT_NOT_FOUND') || (this as AppError).kind == AppErrorKind.notFound);

  /// The network was down or too slow: keep the local copy and try again later.
  bool get isDraftOffline =>
      this is AppError && ((this as AppError).kind == AppErrorKind.network || (this as AppError).kind == AppErrorKind.timeout);
}

/// PD-95: server-kept message drafts (`/message-drafts`). A separate seam, like [MentionRepository], so a
/// build or a test without the routes keeps its device-only drafts.
abstract interface class MessageDraftRepository {
  bool get isAvailable;

  /// The drafts I may see in [conversationId]; without it, in every chat of my list.
  Future<List<ServerDraft>> list({String? conversationId});

  Future<DraftSaveResult> saveOwn(String conversationId, DraftSaveRequest request);

  /// A colleague's draft, changed by me.
  Future<DraftSaveResult> saveItem(String draftId, DraftSaveRequest request);

  /// [rev] is the revision I saw; a draft that changed since refuses (409) and nothing is deleted.
  Future<void> delete(String draftId, {required int rev});

  /// Send the draft once, as me, through the ordinary send checks. Returns the message id.
  Future<String?> send(String draftId, {int? rev});
}

class NoMessageDraftRepository implements MessageDraftRepository {
  const NoMessageDraftRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<List<ServerDraft>> list({String? conversationId}) async => const [];
  @override
  Future<DraftSaveResult> saveOwn(String conversationId, DraftSaveRequest request) =>
      throw UnimplementedError('message drafts are not available in this build');
  @override
  Future<DraftSaveResult> saveItem(String draftId, DraftSaveRequest request) =>
      throw UnimplementedError('message drafts are not available in this build');
  @override
  Future<void> delete(String draftId, {required int rev}) async {}
  @override
  Future<String?> send(String draftId, {int? rev}) =>
      throw UnimplementedError('message drafts are not available in this build');
}

/// A harmless default: a build without the routes keeps drafts on the device only. Overridden at startup.
final messageDraftRepositoryProvider = Provider<MessageDraftRepository>((ref) => const NoMessageDraftRepository());

class HttpMessageDraftRepository implements MessageDraftRepository {
  HttpMessageDraftRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  static String _id(String id) => Uri.encodeComponent(id);

  @override
  Future<List<ServerDraft>> list({String? conversationId}) async {
    final response = await _client.get<Object?>(
      '/message-drafts',
      query: {'conversationId': ?conversationId},
    );
    var data = response.data;
    if (data is Map) data = data['drafts'] ?? data['items'] ?? data['data'];
    if (data is! List) return const [];
    return [for (final row in data) ?ServerDraft.tryParse(row)];
  }

  DraftSaveResult _result(Object? data) {
    final draft = data is Map ? ServerDraft.tryParse(data['draft']) : null;
    if (draft == null) {
      throw const AppError(AppErrorKind.server, code: 'malformed_draft_response', debugDetail: 'save returned no draft');
    }
    return DraftSaveResult(draft, merged: (data as Map)['merged'] == true);
  }

  @override
  Future<DraftSaveResult> saveOwn(String conversationId, DraftSaveRequest request) async {
    final response = await _client.put<Object?>('/message-drafts/conversation/${_id(conversationId)}', data: request.toWire());
    return _result(response.data);
  }

  @override
  Future<DraftSaveResult> saveItem(String draftId, DraftSaveRequest request) async {
    final response = await _client.put<Object?>('/message-drafts/item/${_id(draftId)}', data: request.toWire());
    return _result(response.data);
  }

  @override
  Future<void> delete(String draftId, {required int rev}) async {
    await _client.delete<Object?>('/message-drafts/item/${_id(draftId)}', query: {'rev': rev});
  }

  @override
  Future<String?> send(String draftId, {int? rev}) async {
    final response = await _client.post<Object?>('/message-drafts/item/${_id(draftId)}/send', data: {'rev': ?rev});
    final data = response.data;
    return data is Map ? data['messageId'] as String? : null;
  }
}
