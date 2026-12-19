import '../../../core/network/api_client.dart';

/// A person the viewer may start (or continue) a 1:1 chat with, found by name.
class PersonHit {
  const PersonHit({
    required this.id,
    required this.displayName,
    this.kind,
    this.detail,
    this.conversationId,
  });

  final String id;
  final String displayName;

  /// The server's kind (`staff`, `teacher`, `contact`) when it said; null for a group-roster hit.
  final String? kind;

  /// A quiet second line: a staff role, a family name, or a role word. Null when there is none.
  final String? detail;

  /// The existing 1:1 with this person, when the server knows one.
  final String? conversationId;
}

/// `GET /conversations/people-search`: registered people the viewer may open a 1:1 with, by name.
///
/// The server answers for staff accounts only (everyone else gets an empty list) and filters every
/// hit through the same check as opening the chat, so this can never offer someone the open would
/// refuse. A separate seam, so a build or a test without the route simply finds no one this way.
abstract interface class PeopleSearchRepository {
  bool get isAvailable;

  Future<List<PersonHit>> search(String query);
}

class NoPeopleSearchRepository implements PeopleSearchRepository {
  const NoPeopleSearchRepository();

  @override
  bool get isAvailable => false;

  @override
  Future<List<PersonHit>> search(String query) async => const [];
}

class HttpPeopleSearchRepository implements PeopleSearchRepository {
  HttpPeopleSearchRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  @override
  Future<List<PersonHit>> search(String query) async {
    final response = await _client.get<Map<String, Object?>>('/conversations/people-search', query: {'q': query});
    return [
      for (final row in (response.data?['people'] as List?) ?? const [])
        if (row is Map && row['id'] is String && row['displayName'] is String)
          PersonHit(
            id: row['id']! as String,
            displayName: row['displayName']! as String,
            kind: row['kind'] as String?,
            detail: (row['familyName'] as String?) ?? (row['staffRole'] as String?),
            conversationId: row['conversationId'] as String?,
          ),
    ];
  }
}
