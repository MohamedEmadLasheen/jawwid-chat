import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/realtime/chat_signal.dart';
import '../../../core/realtime/realtime_socket.dart';
import '../../../shared/models/user_role.dart';
import '../../messages/application/messages_controller.dart';
import '../data/presence_repository.dart';

/// The presence half of the session's one socket: sends `presence.heartbeat` every
/// [heartbeatEvery] while connected (without it the server marks this account offline after
/// 45 s) and decodes `presence.changed` frames. Opens no connection of its own.
class PresenceChannel {
  PresenceChannel(this._socket, {this.heartbeatEvery = const Duration(seconds: 20)}) {
    _frames = _socket.frames.listen((frame) {
      final signal = decodePresenceSignal(frame.event, frame.payload);
      if (signal != null && !_signals.isClosed) _signals.add(signal);
    });
    // The beat never stops while the channel lives: `emit` is a no-op on a socket that is not connected, and a
    // channel built after the socket connected (it is created lazily) would otherwise never start beating.
    _beat = Timer.periodic(heartbeatEvery, (_) => _socket.emitToServer('presence.heartbeat'));
    // A (re)connection announces itself at once instead of waiting for the next beat.
    _states = _socket.states.listen((state) {
      if (state == RealtimeSocketState.connected) _socket.emitToServer('presence.heartbeat');
    });
  }

  final RealtimeSocket _socket;
  final Duration heartbeatEvery;
  final _signals = StreamController<PresenceSignal>.broadcast();
  late final StreamSubscription<RealtimeFrame> _frames;
  late final StreamSubscription<RealtimeSocketState> _states;
  Timer? _beat;

  Stream<PresenceSignal> get signals => _signals.stream;

  void dispose() {
    _beat?.cancel();
    unawaited(_frames.cancel());
    unawaited(_states.cancel());
    unawaited(_signals.close());
  }
}

/// Null by default (a widget test, a fixture build); the signed-in app builds it on the session's socket.
final presenceChannelProvider = Provider<PresenceChannel?>((ref) => null);

final presenceRepositoryProvider = Provider<PresenceRepository>((ref) => const NoPresenceRepository());

/// Every presence this session has heard of, by actor id: filled by `GET /presence` and kept live by `presence.changed`.
class PresenceStore extends Notifier<Map<String, PresenceInfo>> {
  StreamSubscription<PresenceSignal>? _sub;

  @override
  Map<String, PresenceInfo> build() {
    _sub = ref.watch(presenceChannelProvider)?.signals.listen((s) {
      state = {...state, s.actorId: PresenceInfo(actorId: s.actorId, online: s.online, lastSeenAt: s.lastSeenAt)};
    });
    ref.onDispose(() {
      final sub = _sub;
      if (sub != null) unawaited(sub.cancel());
    });
    return const {};
  }

  /// Ask the server about [peers] (grouped by their `actorKind`) and remember the answer.
  Future<void> load(List<GroupMember> peers) async {
    final repo = ref.read(presenceRepositoryProvider);
    if (!repo.isAvailable) return;
    final staff = <String>[], teachers = <String>[], contacts = <String>[];
    for (final p in peers) {
      switch (p.actorKind) {
        case 'staff':
          staff.add(p.id);
        case 'teacher':
          teachers.add(p.id);
        case 'contact':
          contacts.add(p.id);
      }
    }
    try {
      final rows = await repo.fetch(staff: staff, teachers: teachers, contacts: contacts);
      state = {...state, for (final r in rows) r.actorId: r};
    } catch (_) {
      // Advisory: no presence line is better than a wrong one.
    }
  }
}

final presenceStoreProvider = NotifierProvider<PresenceStore, Map<String, PresenceInfo>>(PresenceStore.new);

/// The other people of a chat: its members, AND whoever authored a message there without being a member (a teacher
/// cannot learn the super admin's id from the member list; the message author names it). Never this account.
final chatPeersProvider = FutureProvider.autoDispose.family<List<GroupMember>, String>((ref, conversationId) async {
  // Recomputed only when the SET of other authors changes, not on every message.
  final authorKey = ref.watch(messagesControllerProvider(conversationId).select((s) {
    final keys = <String>{
      for (final m in s.log.messages)
        if (!m.isMine && (m.authorId ?? '').isNotEmpty && !m.isSystem) '${m.authorId}|${m.authorRole.name}',
    }.toList()
      ..sort();
    return keys.join(',');
  }));
  try {
    final group = await ref.watch(groupRepositoryProvider).group(conversationId);
    final me = ref.read(viewerActorIdProvider)?.call();
    final peers = <GroupMember>[for (final m in group.members) if (m.id != me) m];
    final known = {for (final p in peers) p.id};
    for (final entry in authorKey.split(',')) {
      if (entry.isEmpty) continue;
      final parts = entry.split('|');
      final id = parts[0];
      if (id == me || !known.add(id)) continue;
      final role = ParticipantRole.values.byName(parts[1]);
      peers.add(GroupMember(
        id: id,
        displayName: '',
        role: role,
        // The wire's three kinds: a parent is a `contact`; staff and an unknown role (the super admin) ask as staff.
        actorKind: switch (role) {
          ParticipantRole.parent => 'contact',
          ParticipantRole.teacher => 'teacher',
          _ => 'staff',
        },
      ));
    }
    // Hold the peers' presence in the store before the header asks for it.
    await ref.read(presenceStoreProvider.notifier).load(peers);
    return peers;
  } catch (_) {
    return const [];
  }
});

/// What the header says about the other side of a DIRECT chat: online if any peer is, else the latest last seen.
/// Null for a group, or while nothing is known.
final chatPresenceProvider = Provider.autoDispose.family<PresenceInfo?, ({String conversationId, bool direct})>((ref, key) {
  if (!key.direct) return null;
  final peers = ref.watch(chatPeersProvider(key.conversationId)).value ?? const <GroupMember>[];
  final store = ref.watch(presenceStoreProvider);
  PresenceInfo? best;
  for (final p in peers) {
    final info = store[p.id];
    if (info == null) continue;
    if (info.online) return info;
    final seen = info.lastSeenAt;
    final bestSeen = best?.lastSeenAt;
    if (best == null || (seen != null && (bestSeen == null || seen.isAfter(bestSeen)))) best = info;
  }
  return best;
});
