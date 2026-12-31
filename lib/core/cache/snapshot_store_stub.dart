import 'snapshot_store.dart';

/// The browser keeps nothing on disk for chats (its own storage rules apply).
SnapshotStore platformSnapshotStore() => const NoSnapshotStore();
