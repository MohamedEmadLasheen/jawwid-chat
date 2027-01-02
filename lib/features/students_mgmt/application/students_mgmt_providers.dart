import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../management/application/role_tabs_flag.dart';
import '../data/students_mgmt_repository.dart';

/// Whether management accounts are offered the native student page and list. Follows [kRoleTabs]: the entry points
/// (family file child rows, the chat information family tab, the students list) are dark until the role tabs ship,
/// and the router sends a management account away from the page while this is false. Overridden in tests.
final studentPageEnabledProvider = Provider<bool>((ref) => kRoleTabs);

/// One student as the administration reads it. Session-bound so one account's answer is never shown to the next.
final mgmtStudentProvider = FutureProvider.autoDispose.family<MgmtStudent, String>((ref, learnerId) {
  ref.watch(principalIdProvider);
  return ref.watch(studentsMgmtRepositoryProvider).profile(learnerId);
});

/// The student's subscription where the server answers this viewer; null (nothing drawn) where it does not.
final mgmtStudentSubscriptionProvider = FutureProvider.autoDispose.family<StudentSubscription?, String>((ref, learnerId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(studentsMgmtRepositoryProvider).subscription(learnerId);
  } catch (_) {
    return null;
  }
});

/// One page of the students list for a query; the server filters, pages and bounds it.
final mgmtStudentListProvider = FutureProvider.autoDispose.family<StudentList, StudentQuery>((ref, query) {
  ref.watch(principalIdProvider);
  return ref.watch(studentsMgmtRepositoryProvider).list(query);
});
