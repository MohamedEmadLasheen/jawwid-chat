import '../../../core/data/wire/wire_mappers.dart';
import '../../../core/network/api_client.dart';

/// One person's presence, as `GET /presence` and `presence.changed` say it.
class PresenceInfo {
  const PresenceInfo({required this.actorId, required this.online, this.lastSeenAt});

  final String actorId;
  final bool online;

  /// Null while online, and when the person hides their last seen.
  final DateTime? lastSeenAt;
}

/// Chat basics: who is online, who was last seen when. Any role may see anyone they share a
/// live conversation with (the server decides; this asks for the peers it already knows).
abstract interface class PresenceRepository {
  bool get isAvailable;

  /// [staff], [teachers] and [contacts] are actor ids grouped by the member's `actorKind`.
  Future<List<PresenceInfo>> fetch({
    List<String> staff = const [],
    List<String> teachers = const [],
    List<String> contacts = const [],
  });
}

class NoPresenceRepository implements PresenceRepository {
  const NoPresenceRepository();

  @override
  bool get isAvailable => false;

  @override
  Future<List<PresenceInfo>> fetch({
    List<String> staff = const [],
    List<String> teachers = const [],
    List<String> contacts = const [],
  }) async =>
      const [];
}

class HttpPresenceRepository implements PresenceRepository {
  HttpPresenceRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  bool get isAvailable => true;

  @override
  Future<List<PresenceInfo>> fetch({
    List<String> staff = const [],
    List<String> teachers = const [],
    List<String> contacts = const [],
  }) async {
    if (staff.isEmpty && teachers.isEmpty && contacts.isEmpty) return const [];
    final response = await _client.get<Map<String, Object?>>('/presence', query: {
      if (staff.isNotEmpty) 'staff': staff.join(','),
      if (teachers.isNotEmpty) 'teachers': teachers.join(','),
      if (contacts.isNotEmpty) 'contacts': contacts.join(','),
    });
    return [
      for (final row in (response.data?['presence'] as List?) ?? const [])
        if (row is Map && row['actorId'] is String)
          PresenceInfo(
            actorId: row['actorId'] as String,
            online: row['online'] == true,
            lastSeenAt: WireMappers.parseTime(row['lastSeenAt']),
          ),
    ];
  }
}
