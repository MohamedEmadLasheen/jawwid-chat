import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../shared/models/user_role.dart';
import '../../management/application/role_tabs_flag.dart';
import '../data/lesson_record_repository.dart';

/// The lesson record actions (correct the outcome, delete and resend a report, history, ask the teacher). A harmless
/// default: a build without a lesson server offers none.
final lessonRecordRepositoryProvider = Provider<LessonRecordRepository>(
  (ref) => const NoLessonRecordRepository(),
);

/// Whether a lesson card offers "Lesson record": a management account (never a teacher or a parent) and, until the role
/// tabs ship, only behind [kRoleTabs]. The build only OFFERS it; the server decides every read and write.
final lessonRecordOfferedProvider = Provider<bool>(
  (ref) =>
      kRoleTabs &&
      ref.watch(currentRoleProvider) == UserRole.sales &&
      ref.watch(lessonRecordRepositoryProvider).isAvailable,
);
