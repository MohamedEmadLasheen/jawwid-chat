import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/realtime/call_realtime_client.dart';
import '../../../shared/models/user_role.dart';
import '../../calls/application/call_session.dart';
import '../data/management_chat_repository.dart';
import '../domain/management_feed.dart';
import '../domain/shift_handover.dart';

/// The management chat list's extras. Defaults to "nothing" so a build with no session (a widget test) needs no wiring;
/// bootstrap supplies the HTTP one.
final managementChatRepositoryProvider = Provider<ManagementChatRepository>(
  (ref) => const NoManagementChatRepository(),
);

/// Whether the signed-in account is staff (the app's one staff role). Only staff ask the management endpoints.
final _isStaffProvider = Provider<bool>(
  (ref) => ref.watch(currentRoleProvider) == UserRole.sales,
);

/// The supervisor tabs (`GET /me/supervisor-tabs`), by name so the row never reshuffles when the list moves. Empty for
/// anyone who is not staff, and when the server says nothing (an older server): then the list has no tab row.
final supervisorTabsProvider = FutureProvider<List<SupervisorTab>>((ref) async {
  ref.watch(principalIdProvider);
  if (!ref.watch(_isStaffProvider)) return const [];
  try {
    final tabs = [
      ...await ref.watch(managementChatRepositoryProvider).supervisorTabs(),
    ];
    tabs.sort((a, b) {
      final byName = a.name.compareTo(b.name);
      return byName != 0 ? byName : a.id.compareTo(b.id);
    });
    return tabs;
  } catch (_) {
    return const [];
  }
});

/// The shift handovers the server shows this viewer; empty on any refusal (the banners and the button then draw nothing).
final shiftHandoversProvider = FutureProvider<List<ShiftHandover>>((ref) async {
  ref.watch(principalIdProvider);
  if (!ref.watch(_isStaffProvider)) return const [];
  try {
    return await ref.watch(managementChatRepositoryProvider).handovers();
  } catch (_) {
    return const [];
  }
});

/// Whose chats the viewer may hand over and to whom. The hand-over entry is offered only when `primaries` is not empty:
/// the server's answer, never a role name.
final handoverCandidatesProvider = FutureProvider<HandoverCandidates>((
  ref,
) async {
  ref.watch(principalIdProvider);
  if (!ref.watch(_isStaffProvider)) return const HandoverCandidates();
  try {
    return await ref
        .watch(managementChatRepositoryProvider)
        .handoverCandidates();
  } catch (_) {
    return const HandoverCandidates();
  }
});

/// The viewer's own cover (`GET /me/cover`): away under a backup, or covering a supervisor. Empty on any refusal.
final myCoverProvider = FutureProvider<MyCover>((ref) async {
  ref.watch(principalIdProvider);
  if (!ref.watch(_isStaffProvider)) return const MyCover();
  try {
    return await ref.watch(managementChatRepositoryProvider).myCover();
  } catch (_) {
    return const MyCover();
  }
});

/// Whether the live connection is up. The chats screen shows its offline banner from this (after
/// a delay of its own, so a blink is not shown); no widget owns the realtime client.
final chatsConnectedProvider = StreamProvider<bool>((ref) async* {
  final client = ref.watch(callRealtimeClientProvider);
  if (client == null) return;
  yield client.state == CallRealtimeState.connected;
  await for (final state in client.states) {
    yield state == CallRealtimeState.connected;
  }
});
