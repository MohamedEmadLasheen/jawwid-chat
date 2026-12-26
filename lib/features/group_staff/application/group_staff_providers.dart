import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../shared/models/user_role.dart';
import '../../staff_groups/data/staff_group_repository.dart';
import '../data/group_staff_repository.dart';

/// The add-a-team-member / leave endpoints. Defaults to "off" so a build with no session shows nothing of the feature.
final groupStaffRepositoryProvider = Provider<GroupStaffRepository>(
  (ref) => const DisabledGroupStaffRepository(),
);

/// The staff the viewer may bring into this group, or null when the viewer may not (the server said 403/404, the viewer is
/// a teacher or a parent, or nobody is left to add): then NOTHING of the feature is shown. FAILS CLOSED on any error.
/// The server is the authority: this client never decides who manages a group's members, it only asks.
final addableStaffProvider = FutureProvider.autoDispose
    .family<List<StaffGroupPerson>?, String>((ref, conversationId) async {
      // Bound to the principal: another person signing in on this device must not inherit the answer.
      ref.watch(principalIdProvider);
      // Only staff can manage members; a teacher or a parent does not even ask.
      if (ref.watch(currentRoleProvider) != UserRole.sales) return null;
      try {
        final people = await ref
            .watch(groupStaffRepositoryProvider)
            .addableStaff(conversationId);
        return people.isEmpty ? null : people;
      } on AppError {
        return null;
      } catch (_) {
        return null;
      }
    });
