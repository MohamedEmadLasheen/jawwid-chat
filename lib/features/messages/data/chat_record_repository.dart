import 'dart:typed_data';

import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';

/// One row of the full record (`GET /admin/conversations/:id/messages`): what the chat itself does not show.
class RecordedMessage {
  const RecordedMessage({
    required this.id,
    required this.authorKind,
    required this.type,
    required this.visibility,
    required this.moderation,
    required this.deleted,
    required this.attachments,
    required this.createdAt,
    this.authorName,
    this.body,
  });

  final String id;

  /// `contact` | `staff` | `teacher` | `system`.
  final String authorKind;
  final String? authorName;
  final String type;
  final String visibility;

  /// `published` | `pending` | `rejected`.
  final String moderation;
  final String? body;
  final bool deleted;
  final int attachments;
  final DateTime createdAt;

  bool get isInternal => visibility == 'internal';
  bool get isSystem => authorKind == 'system' || type == 'system';
}

/// An export the server built: the bytes and the name it gave the file.
class ChatExport {
  const ChatExport({required this.bytes, required this.fileName});

  final Uint8List bytes;
  final String fileName;
}

/// Export and the full record of one chat: the super admin's alone. The server refuses everyone else (and logs every
/// export before a byte leaves), and its refusal is what the person reads; this only offers the two.
abstract interface class ChatRecordRepository {
  bool get isAvailable;

  /// The most messages the inspection read returns (the server's own cap).
  static const recordLimit = 100;

  Future<List<RecordedMessage>> fullRecord(String conversationId);

  Future<ChatExport> export(String conversationId);
}

class NoChatRecordRepository implements ChatRecordRepository {
  const NoChatRecordRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<List<RecordedMessage>> fullRecord(String conversationId) async =>
      const [];
  @override
  Future<ChatExport> export(String conversationId) =>
      Future.error(StateError('export is not available in this build'));
}

class HttpChatRecordRepository implements ChatRecordRepository {
  HttpChatRecordRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  @override
  Future<List<RecordedMessage>> fullRecord(String conversationId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/admin/conversations/$conversationId/messages',
    );
    final rows = response.data?['messages'];
    return [
      if (rows is List)
        for (final r in rows)
          if (r is Map && r['id'] is String) _row(r),
    ];
  }

  static RecordedMessage _row(Map<dynamic, dynamic> r) => RecordedMessage(
    id: r['id'] as String,
    authorKind: r['authorKind'] is String ? r['authorKind'] as String : '',
    authorName: r['authorName'] is String ? r['authorName'] as String : null,
    type: r['type'] is String ? r['type'] as String : 'text',
    visibility: r['visibility'] is String
        ? r['visibility'] as String
        : 'customer',
    moderation: r['moderation'] is String
        ? r['moderation'] as String
        : 'published',
    body: r['body'] is String ? r['body'] as String : null,
    deleted: r['deleted'] == true,
    attachments: r['attachments'] is num
        ? (r['attachments'] as num).toInt()
        : 0,
    createdAt:
        DateTime.tryParse(
          r['createdAt'] is String ? r['createdAt'] as String : '',
        ) ??
        DateTime.fromMillisecondsSinceEpoch(0),
  );

  @override
  Future<ChatExport> export(String conversationId) async {
    final response = await _client.get<List<int>>(
      '/conversations/$conversationId/export',
      // A refusal's body comes back as bytes too: the error mapper decodes it.
      options: Options(
        responseType: ResponseType.bytes,
        receiveTimeout: const Duration(minutes: 5),
      ),
    );
    final disposition = response.headers.value('content-disposition') ?? '';
    final name = RegExp(r'filename="?([^";]+)"?')
        .firstMatch(disposition)
        ?.group(1);
    final safe = (name ?? '')
        .replaceAll(RegExp(r'[\\/:*?"<>|\x00-\x1f]+'), '_')
        .trim();
    return ChatExport(
      bytes: Uint8List.fromList(response.data ?? const []),
      fileName: safe.isEmpty
          ? 'jawwid-chat-${conversationId.length > 8 ? conversationId.substring(0, 8) : conversationId}.zip'
          : safe,
    );
  }
}
