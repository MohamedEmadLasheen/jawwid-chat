import '../../../core/data/wire/wire_mappers.dart';
import '../../../core/network/api_client.dart';
import '../../../shared/models/message.dart';

/// One page of matches inside a chat, newest first.
class MessageSearchPage {
  const MessageSearchPage({this.hits = const [], this.nextBefore});

  final List<Message> hits;

  /// Pass back as `before` for older matches; null when there are none.
  final String? nextBefore;
}

/// A match across chats: the message and the chat it is in.
class MessageSearchHit {
  const MessageSearchHit({required this.conversationId, required this.message});

  final String conversationId;
  final Message message;
}

/// The WhatsApp-style type filters of a chat search. [wire] is the server's `kind`.
enum SearchKind {
  media('media'),
  files('files'),
  voice('voice'),
  links('links');

  const SearchKind(this.wire);
  final String wire;
}

/// The start of the local day [day] and of the next one, as UTC instants: the server compares
/// them with message times, so a "day" is the viewer's own.
({String since, String until}) searchDayRange(DateTime day) {
  final start = DateTime(day.year, day.month, day.day);
  final next = DateTime(day.year, day.month, day.day + 1);
  return (since: start.toUtc().toIso8601String(), until: next.toUtc().toIso8601String());
}

/// Message search (owner decision 2026-10-20): inside one chat, and across all
/// of the viewer's chats. The server decides what matches and answers only
/// from messages this viewer may read.
///
/// A separate seam, like [MessageMarksRepository], so a build -- or a test
/// fake -- without the routes keeps working and simply offers no search.
abstract interface class MessageSearchRepository {
  bool get isAvailable;

  /// With a [kind] the text may be empty (the "media, files and links" screen). [day] limits to that local day.
  Future<MessageSearchPage> searchIn(String conversationId, String query, {String? before, SearchKind? kind, DateTime? day});

  /// Across every chat in the viewer's list; same filters.
  Future<List<MessageSearchHit>> searchAll(String query, {SearchKind? kind, DateTime? day});

  /// "Jump to a date": the first message the viewer can see from [day] (local) on, or null when none.
  Future<String?> firstMessageIdFrom(String conversationId, DateTime day);
}

class NoMessageSearchRepository implements MessageSearchRepository {
  const NoMessageSearchRepository();

  @override
  bool get isAvailable => false;
  @override
  Future<MessageSearchPage> searchIn(String conversationId, String query,
          {String? before, SearchKind? kind, DateTime? day}) async =>
      const MessageSearchPage();
  @override
  Future<List<MessageSearchHit>> searchAll(String query, {SearchKind? kind, DateTime? day}) async => const [];
  @override
  Future<String?> firstMessageIdFrom(String conversationId, DateTime day) async => null;
}

class HttpMessageSearchRepository implements MessageSearchRepository {
  HttpMessageSearchRepository({required ApiClient client, required String Function() viewerActorId})
      : _client = client,
        _viewerActorId = viewerActorId;

  final ApiClient _client;
  final String Function() _viewerActorId;

  @override
  bool get isAvailable => true;

  @override
  Future<MessageSearchPage> searchIn(String conversationId, String query,
      {String? before, SearchKind? kind, DateTime? day}) async {
    final range = day == null ? null : searchDayRange(day);
    final response = await _client.get<Map<String, Object?>>(
      '/conversations/$conversationId/messages/search',
      query: {
        if (query.isNotEmpty) 'q': query,
        'before': ?before,
        if (kind != null) 'kind': kind.wire,
        if (range != null) ...{'since': range.since, 'until': range.until},
      },
    );
    final data = response.data ?? const {};
    return MessageSearchPage(
      hits: [
        for (final row in (data['hits'] as List?) ?? const [])
          if (row is Map<String, Object?>) WireMappers.message(row, viewerActorId: _viewerActorId()),
      ],
      nextBefore: data['nextBefore'] is String ? data['nextBefore']! as String : null,
    );
  }

  @override
  Future<List<MessageSearchHit>> searchAll(String query, {SearchKind? kind, DateTime? day}) async {
    final range = day == null ? null : searchDayRange(day);
    final response = await _client.get<Map<String, Object?>>('/me/search', query: {
      if (query.isNotEmpty) 'q': query,
      if (kind != null) 'kind': kind.wire,
      if (range != null) ...{'since': range.since, 'until': range.until},
    });
    return [
      for (final row in (response.data?['hits'] as List?) ?? const [])
        if (row is Map && row['message'] is Map<String, Object?> && row['conversationId'] is String)
          MessageSearchHit(
            conversationId: row['conversationId']! as String,
            message: WireMappers.message(row['message']! as Map<String, Object?>, viewerActorId: _viewerActorId()),
          ),
    ];
  }

  @override
  Future<String?> firstMessageIdFrom(String conversationId, DateTime day) async {
    final response = await _client.get<Map<String, Object?>>(
      '/conversations/$conversationId/messages/first-from',
      query: {'since': searchDayRange(day).since},
    );
    final message = response.data?['message'];
    return message is Map && message['id'] is String ? message['id']! as String : null;
  }
}
