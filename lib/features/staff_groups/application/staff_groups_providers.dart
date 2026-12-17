import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../shared/models/user_role.dart';
import '../data/staff_group_repository.dart';

/// The staff-group endpoints. Defaults to "off" so a build with no session (a widget test) shows nothing of the feature.
final staffGroupRepositoryProvider = Provider<StaffGroupRepository>(
  (ref) => const DisabledStaffGroupRepository(),
);

/// Whether the `staff_groups` flag is on for the signed-in person. FAILS CLOSED: a parent, a signed-out build, or any
/// error (an older server without the route) is `false`, and then nothing of the feature is shown or listed.
final staffGroupsEnabledProvider = FutureProvider<bool>((ref) async {
  // Bound to the principal: another person signing in on this device must not inherit the answer.
  ref.watch(principalIdProvider);
  final role = ref.watch(currentRoleProvider);
  if (role == null || role == UserRole.parent) return false;
  try {
    return await ref.watch(staffGroupRepositoryProvider).access();
  } catch (_) {
    return false;
  }
});

/// Whether the "new group" entry is shown: the flag is on AND the viewer is staff (the app's staff role is Sales,
/// the super admin included). A teacher never creates a group, even with the flag on.
final canCreateStaffGroupProvider = Provider<bool>((ref) {
  final role = ref.watch(currentRoleProvider);
  if (role != UserRole.sales) return false;
  return ref.watch(staffGroupsEnabledProvider).value ?? false;
});
