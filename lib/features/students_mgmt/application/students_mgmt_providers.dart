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

/// The student's subjects (PD-97) where the server answers this viewer; null (nothing drawn) where it does not.
final mgmtStudentSubjectsProvider = FutureProvider.autoDispose.family<List<StudentSubjectRow>?, String>((ref, learnerId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(studentsMgmtRepositoryProvider).subjects(learnerId);
  } catch (_) {
    return null;
  }
});

/// The package carried over from Jawwid Core (PD-42), where the server answers this viewer.
final mgmtStudentCarriedOverProvider = FutureProvider.autoDispose.family<CarriedOver?, String>((ref, learnerId) async {
  ref.watch(principalIdProvider);
  try {
    return await ref.watch(studentsMgmtRepositoryProvider).carriedOver(learnerId);
  } catch (_) {
    return null;
  }
});

/// The student's active pause, or null. `ready` false when the server did not answer this viewer: then neither
/// "pause" nor "return now" is offered (the web's `useActivePause`).
final mgmtStudentPauseProvider = FutureProvider.autoDispose.family<({ActivePause? pause, bool ready}), String>((ref, learnerId) async {
  ref.watch(principalIdProvider);
  try {
    return (pause: await ref.watch(studentsMgmtRepositoryProvider).activePause(learnerId), ready: true);
  } catch (_) {
    return (pause: null, ready: false);
  }
});

/// The order the last students list showed its rows in, so an opened student can walk to the previous and next one
/// (the web's "walk the list"). Plain memory: it is remembered for the session only and is not reactive.
class StudentWalk {
  List<({String id, String name})> rows = const [];
}

final studentWalkProvider = Provider<StudentWalk>((ref) => StudentWalk());
