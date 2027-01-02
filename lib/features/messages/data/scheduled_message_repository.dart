import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/repositories.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../domain/scheduled_message.dart';

/// PD-81: "Send later". Staff and teachers only -- the server refuses everyone else on every route, so a
/// build or a role without it simply never offers the control.
abstract interface class ScheduledMessageRepository {
  bool get isAvailable;

  /// [attachments] are objects already uploaded ([UploadedAttachment]); [mentions] are the wire form.
  Future<ScheduledMessage> create({
    required String conversationId,
    required DateTime sendAt,
    required bool respectQuietHours,
    String body = '',
    List<UploadedAttachment> attachments = const [],
    List<Map<String, Object?>> mentions = const [],
    String? replyToMessageId,
    bool internal = false,
    bool speakAsSupervisor = false,
  });

  Future<List<ScheduledMessage>> list(String conversationId);

  Future<ScheduledMessage> edit(String id, {String? body, DateTime? sendAt, bool? respectQuietHours});

  Future<ScheduledMessage> sendNow(String id);

  /// Cancel a waiting message, or dismiss a failed one.
  Future<void> cancel(String id);
}

class NoScheduledMessageRepository implements ScheduledMessageRepository {
  const NoScheduledMessageRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<ScheduledMessage> create({
    required String conversationId,
    required DateTime sendAt,
    required bool respectQuietHours,
    String body = '',
    List<UploadedAttachment> attachments = const [],
    List<Map<String, Object?>> mentions = const [],
    String? replyToMessageId,
    bool internal = false,
    bool speakAsSupervisor = false,
  }) => throw UnimplementedError('scheduled messages are not available in this build');
  @override
  Future<List<ScheduledMessage>> list(String conversationId) async => const [];
  @override
  Future<ScheduledMessage> edit(String id, {String? body, DateTime? sendAt, bool? respectQuietHours}) =>
      throw UnimplementedError('scheduled messages are not available in this build');
  @override
  Future<ScheduledMessage> sendNow(String id) =>
      throw UnimplementedError('scheduled messages are not available in this build');
  @override
  Future<void> cancel(String id) async {}
}

/// A harmless default: a build without the routes offers no "Send later". Overridden at startup.
final scheduledMessageRepositoryProvider = Provider<ScheduledMessageRepository>(
  (ref) => const NoScheduledMessageRepository(),
);

/// This chat's waiting (and recently failed) scheduled messages of the signed-in person.
final scheduledMessagesProvider = FutureProvider.autoDispose.family<List<ScheduledMessage>, String>(
  (ref, conversationId) => ref.watch(scheduledMessageRepositoryProvider).list(conversationId),
);

class HttpScheduledMessageRepository implements ScheduledMessageRepository {
  HttpScheduledMessageRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  ScheduledMessage _one(Object? data) {
    final parsed = ScheduledMessage.tryParse(data);
    if (parsed == null) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_scheduled_message',
        debugDetail: 'the scheduled message response was not readable',
      );
    }
    return parsed;
  }

  @override
  Future<ScheduledMessage> create({
    required String conversationId,
    required DateTime sendAt,
    required bool respectQuietHours,
    String body = '',
    List<UploadedAttachment> attachments = const [],
    List<Map<String, Object?>> mentions = const [],
    String? replyToMessageId,
    bool internal = false,
    bool speakAsSupervisor = false,
  }) async {
    final response = await _client.post<Map<String, Object?>>(
      '/scheduled-messages',
      data: {
        'conversationId': conversationId,
        'sendAt': sendAt.toUtc().toIso8601String(),
        'type': attachments.isEmpty ? 'text' : attachments.first.kind.name,
        if (body.isNotEmpty) 'body': body,
        'respectQuietHours': respectQuietHours,
        'replyToMessageId': ?replyToMessageId,
        if (internal) 'visibility': 'internal',
        if (speakAsSupervisor && !internal) 'speakAs': 'supervisor',
        if (mentions.isNotEmpty) 'mentions': mentions,
        if (attachments.isNotEmpty)
          'attachments': [
            for (final a in attachments)
              {
                'kind': a.kind.name,
                'objectKey': a.objectKey,
                'mimeType': a.mimeType,
                'byteSize': a.byteSize,
                'durationMs': ?a.durationMs,
              },
          ],
      },
    );
    return _one(response.data);
  }

  @override
  Future<List<ScheduledMessage>> list(String conversationId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/scheduled-messages',
      query: {'conversationId': conversationId},
    );
    return [
      for (final row in (response.data?['items'] as List?) ?? const []) ?ScheduledMessage.tryParse(row),
    ];
  }

  @override
  Future<ScheduledMessage> edit(String id, {String? body, DateTime? sendAt, bool? respectQuietHours}) async {
    final response = await _client.patch<Map<String, Object?>>(
      '/scheduled-messages/$id',
      data: {
        'body': ?body,
        'sendAt': ?sendAt?.toUtc().toIso8601String(),
        'respectQuietHours': ?respectQuietHours,
      },
    );
    return _one(response.data);
  }

  @override
  Future<ScheduledMessage> sendNow(String id) async =>
      _one((await _client.post<Map<String, Object?>>('/scheduled-messages/$id/send-now')).data);

  @override
  Future<void> cancel(String id) async {
    await _client.delete<Object?>('/scheduled-messages/$id');
  }
}
