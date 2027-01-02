import '../../../core/network/api_client.dart';
import '../domain/chat_label.dart';

/// The staff labels (`apps/api/src/communication/api/staff-tools.controller.ts`):
/// `GET/POST /me/labels`, `PATCH/DELETE /me/labels/:id`, `PUT /conversations/:id/labels`.
///
/// The server decides who may do what with a label (the supervisor's own, shared with her backup, her manager and the
/// super admin); this only carries the calls and keeps the server's refusal.
abstract interface class LabelsRepository {
  Future<List<ChatLabel>> list();

  /// [ownerId]: create it for a supervisor the viewer covers (her labels are shared both ways); omitted: the viewer's own.
  Future<ChatLabel> create({
    required String name,
    required String color,
    String? ownerId,
  });

  Future<ChatLabel> update(String labelId, {String? name, String? color});

  Future<void> delete(String labelId);

  /// Replaces the labels on one chat with [labelIds] and returns what the server holds now.
  Future<List<ChatLabel>> setForConversation(
    String conversationId,
    List<String> labelIds, {
    String? ownerId,
  });
}

/// What the labels are before a real backend is wired in (the fixture build, most tests): none, and nothing to save.
class NoLabelsRepository implements LabelsRepository {
  const NoLabelsRepository();

  @override
  Future<List<ChatLabel>> list() async => const [];

  @override
  Future<ChatLabel> create({
    required String name,
    required String color,
    String? ownerId,
  }) async =>
      ChatLabel(id: 'local-$name', name: name, color: color, ownerId: ownerId);

  @override
  Future<ChatLabel> update(
    String labelId, {
    String? name,
    String? color,
  }) async => ChatLabel(id: labelId, name: name ?? '', color: color ?? '1');

  @override
  Future<void> delete(String labelId) async {}

  @override
  Future<List<ChatLabel>> setForConversation(
    String conversationId,
    List<String> labelIds, {
    String? ownerId,
  }) async => const [];
}

class HttpLabelsRepository implements LabelsRepository {
  HttpLabelsRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<List<ChatLabel>> list() async {
    final response = await _client.get<Map<String, Object?>>('/me/labels');
    return _parse(response.data?['labels']);
  }

  @override
  Future<ChatLabel> create({
    required String name,
    required String color,
    String? ownerId,
  }) async {
    final response = await _client.post<Map<String, Object?>>(
      '/me/labels',
      data: {'name': name, 'color': color, 'ownerId': ?ownerId},
    );
    return ChatLabel.fromWire(response.data) ??
        ChatLabel(id: '', name: name, color: color, ownerId: ownerId);
  }

  @override
  Future<ChatLabel> update(
    String labelId, {
    String? name,
    String? color,
  }) async {
    final response = await _client.patch<Map<String, Object?>>(
      '/me/labels/${Uri.encodeComponent(labelId)}',
      data: {'name': ?name, 'color': ?color},
    );
    return ChatLabel.fromWire(response.data) ??
        ChatLabel(id: labelId, name: name ?? '', color: color ?? '1');
  }

  @override
  Future<void> delete(String labelId) async {
    await _client.delete<Map<String, Object?>>(
      '/me/labels/${Uri.encodeComponent(labelId)}',
    );
  }

  @override
  Future<List<ChatLabel>> setForConversation(
    String conversationId,
    List<String> labelIds, {
    String? ownerId,
  }) async {
    final response = await _client.put<Map<String, Object?>>(
      '/conversations/$conversationId/labels',
      data: {'labelIds': labelIds, 'ownerId': ?ownerId},
    );
    return _parse(response.data?['labels']);
  }

  static List<ChatLabel> _parse(Object? raw) => [
    if (raw is List)
      for (final l in raw) ?ChatLabel.fromWire(l),
  ];
}
