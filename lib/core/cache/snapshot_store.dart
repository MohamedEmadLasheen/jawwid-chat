/// 1.0.5 speed: what the app already showed, kept on the phone, so the next open paints at once and the network only
/// refreshes it quietly (stale-while-revalidate).
///
/// RULES (privacy and safety, not style):
///  * Every entry belongs to ONE signed-in account (`actorId` is part of the key AND of the stored envelope, and a read
///    refuses an envelope written for someone else).
///  * `clearAll` runs on sign-out (the auth controller's `clearLocalData`), so nothing outlives the session.
///  * An entry is never authority: it is what the server said to THIS account earlier. Whenever the network answers, the
///    answer replaces it; a 403/404 for a chat deletes that chat's entry.
///  * Bounded: [maxMessageEntries] chats, newest touched first.
abstract interface class SnapshotStore {
  Future<String?> read(String actorId, String key);
  Future<void> write(String actorId, String key, String json);
  Future<void> delete(String actorId, String key);

  /// Deletes every entry of [actorId] whose key starts with [prefix] and is not in [keep].
  Future<void> retain(String actorId, String prefix, Set<String> keep);
  Future<void> clearAll();
}

/// Nothing is stored (tests, web, an unconfigured build).
class NoSnapshotStore implements SnapshotStore {
  const NoSnapshotStore();
  @override
  Future<String?> read(String actorId, String key) async => null;
  @override
  Future<void> write(String actorId, String key, String json) async {}
  @override
  Future<void> delete(String actorId, String key) async {}
  @override
  Future<void> retain(String actorId, String prefix, Set<String> keep) async {}
  @override
  Future<void> clearAll() async {}
}

/// In memory, for tests that exercise the cache path.
class MemorySnapshotStore implements SnapshotStore {
  final Map<String, String> entries = {};
  static String _k(String actorId, String key) => '$actorId|$key';
  @override
  Future<String?> read(String actorId, String key) async => entries[_k(actorId, key)];
  @override
  Future<void> write(String actorId, String key, String json) async => entries[_k(actorId, key)] = json;
  @override
  Future<void> delete(String actorId, String key) async => entries.remove(_k(actorId, key));
  @override
  Future<void> retain(String actorId, String prefix, Set<String> keep) async {
    entries.removeWhere((k, _) => k.startsWith('$actorId|$prefix') && !keep.contains(k.substring(actorId.length + 1)));
  }

  @override
  Future<void> clearAll() async => entries.clear();
}
