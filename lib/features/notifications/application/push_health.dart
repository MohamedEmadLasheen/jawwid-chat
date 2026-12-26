import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/push/device_push_state.dart';
import '../../../core/push/push_permission_explainer.dart';
import '../../../core/push/push_registration.dart';

/// What this phone can do about a call, read from the phone itself (PD-64). Null where there is nothing to read (iOS, the
/// web, a test): then there is nothing to warn about either.
///
/// Not cached across screens: it is read again when the app comes back to the front (the person may have just changed a
/// setting), by invalidating this provider.
final devicePushStateProvider = FutureProvider.autoDispose<DevicePushState?>((ref) async {
  return ref.watch(pushTokensProvider).deviceState();
});

/// The one thing to tell the person, or null: their own settings would keep a call from ringing.
final pushIssueProvider = Provider.autoDispose<PushIssue?>((ref) {
  final issue = ref.watch(devicePushStateProvider).maybeWhen(data: (state) => state?.issue, orElse: () => null);
  // "Notifications off" before the person was ever asked (or while the explanation is up) only means "not asked yet".
  if (issue == PushIssue.notificationsOff && !ref.watch(pushPermissionSettledProvider)) return null;
  return issue;
});
