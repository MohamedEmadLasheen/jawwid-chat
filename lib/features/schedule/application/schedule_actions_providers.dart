import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart' show authControllerProvider;
import '../../../shared/models/auth.dart' show AuthUser;
import '../data/schedule_actions_repository.dart';

/// Defaults to "none" so a build with no session (a widget test) needs no wiring; bootstrap supplies the HTTP one.
final scheduleActionsRepositoryProvider = Provider<ScheduleActionsRepository>((ref) => const NoScheduleActionsRepository());

/// What the server said this account may do from the schedule (`GET /lessons/access`, the account's own facts). Only a hint
/// for which buttons are drawn; every write is decided again by the server and its refusal is shown as sent.
class ScheduleActionAccess {
  const ScheduleActionAccess({this.desk = false, this.trialDesk = false});

  /// Cancel a lesson, record the teacher's absence, enter a teacher's days off: the Teachers desk and the super admin
  /// (the web's `deskAccess`).
  final bool desk;

  /// Book a trial: Sales, Operations, the Teachers desk and the super admin (the web's trial desk).
  final bool trialDesk;

  static const none = ScheduleActionAccess();
}

final scheduleActionAccessProvider = Provider<ScheduleActionAccess>((ref) {
  // No session wired in (a widget test of the board alone): nothing is offered.
  final AuthUser? user;
  try {
    user = ref.watch(authControllerProvider).user;
  } catch (_) {
    return ScheduleActionAccess.none;
  }
  if (user == null) return ScheduleActionAccess.none;
  final superAdmin = user.staffRole == 'super_admin' || user.isSuperAdmin;
  final desk = superAdmin || user.access.lessonManager;
  return ScheduleActionAccess(desk: desk, trialDesk: desk || user.access.sales || user.access.operations);
});
