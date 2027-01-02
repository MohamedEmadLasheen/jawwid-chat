import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../conversations/application/conversations_controller.dart';
import '../data/management_home_repository.dart';
import '../domain/managed_task.dart';
import '../domain/management_home.dart';

/// Defaults to "nothing" so a build with no session needs no wiring; bootstrap supplies the HTTP one.
final managementHomeRepositoryProvider = Provider<ManagementHomeRepository>(
  (ref) => const NoManagementHomeRepository(),
);

/// The server refused, or has no such thing: that section is simply not drawn (never a zero, never an error box).
bool isAbsent(Object error) =>
    error is AppError &&
    (error.kind == AppErrorKind.forbidden ||
        error.kind == AppErrorKind.notFound);

/// Asks for something the viewer may not have. Null means "the server does not offer it to this viewer".
Future<T?> orAbsent<T>(Future<T> Function() ask) async {
  try {
    return await ask();
  } catch (e) {
    if (isAbsent(e)) return null;
    rethrow;
  }
}

/// One dashboard section. Null: the server does not offer it to this viewer.
final dashSectionProvider = FutureProvider.autoDispose
    .family<Map<String, DashTile>?, String>(
      (ref, section) => orAbsent(
        () => ref.watch(managementHomeRepositoryProvider).dashboard(section),
      ),
    );

/// Payrolls sent to the owner for approval; null when the server does not show payroll to this viewer.
final payrollWaitingProvider = FutureProvider.autoDispose<int?>(
  (ref) => orAbsent(
    () => ref.watch(managementHomeRepositoryProvider).payrollAwaitingApproval(),
  ),
);

/// Applicants waiting for the final acceptance; null when the server does not show hiring to this viewer.
final hiringWaitingProvider = FutureProvider.autoDispose<int?>(
  (ref) => orAbsent(
    () => ref
        .watch(managementHomeRepositoryProvider)
        .hiringAwaitingFinalDecision(),
  ),
);

/// Families waiting for a reply, per supervisor, from the chat list the server returned.
final waitingGroupsProvider = Provider.autoDispose<List<WaitingGroup>>((ref) {
  final sections = ref.watch(conversationsControllerProvider).value;
  final viewerId = ref.watch(principalIdProvider);
  return waitingBySupervisor([
    for (final s in sections ?? const []) ...s.conversations,
  ], viewerId: viewerId);
});

/// A task list: every page the server gives, up to a bound (past it the screen says there are more).
final managedTasksProvider = FutureProvider.autoDispose
    .family<ManagedTaskPage?, TaskQuery>((ref, query) async {
      // A task changed somewhere (mine): read the list again.
      final signals = ref
          .watch(taskSignalChannelProvider)
          ?.signals
          .listen((_) => ref.invalidateSelf());
      if (signals != null) ref.onDispose(() => unawaited(signals.cancel()));
      final repo = ref.watch(managementHomeRepositoryProvider);
      return orAbsent(() async {
        final items = <ManagedTask>[];
        String? cursor;
        for (var page = 0; page < 10; page++) {
          final result = await repo.tasks(query, cursor: cursor);
          items.addAll(result.items);
          cursor = result.nextCursor;
          if (cursor == null) break;
        }
        return ManagedTaskPage(items, nextCursor: cursor);
      });
    });

/// Everything a pull to refresh re-reads.
void refreshManagementHome(WidgetRef ref) {
  ref.invalidate(dashSectionProvider);
  ref.invalidate(payrollWaitingProvider);
  ref.invalidate(hiringWaitingProvider);
  ref.invalidate(managedTasksProvider);
  unawaited(ref.read(conversationsControllerProvider.notifier).refresh());
}
