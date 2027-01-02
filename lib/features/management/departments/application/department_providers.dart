import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../application/management_home_providers.dart' show orAbsent;
import '../data/department_repository.dart';
import '../domain/department_models.dart';

/// Defaults to "nothing" so a build with no session needs no wiring; bootstrap supplies the HTTP one.
final departmentRepositoryProvider = Provider<DepartmentRepository>((ref) => const NoDepartmentRepository());

final orgStructureProvider = FutureProvider.autoDispose<List<OrgDepartment>>(
  (ref) => ref.watch(departmentRepositoryProvider).structure(),
);

final newStudentsProvider = FutureProvider.autoDispose<List<NewStudentRow>>(
  (ref) => ref.watch(departmentRepositoryProvider).newStudents(),
);

/// A pipeline query: the stage chip, the follow-up filter and the search text.
class LeadQuery {
  const LeadQuery({this.stage, this.followUpDue = false, this.text = ''});
  final String? stage;
  final bool followUpDue;
  final String text;

  @override
  bool operator ==(Object other) => other is LeadQuery && other.stage == stage && other.followUpDue == followUpDue && other.text == text;
  @override
  int get hashCode => Object.hash(stage, followUpDue, text);
}

final leadsProvider = FutureProvider.autoDispose.family<LeadPage, LeadQuery>(
  (ref, q) => ref.watch(departmentRepositoryProvider).leads(stage: q.stage, followUpDue: q.followUpDue, query: q.text),
);

final leadProvider = FutureProvider.autoDispose.family<LeadDetailData, String>(
  (ref, id) => ref.watch(departmentRepositoryProvider).lead(id),
);

final trialsProvider = FutureProvider.autoDispose<List<TrialRow>>(
  (ref) => ref.watch(departmentRepositoryProvider).trials(),
);

final teacherFilesProvider = FutureProvider.autoDispose<TeacherFilesData>(
  (ref) => ref.watch(departmentRepositoryProvider).teacherFiles(),
);

/// Null when the server does not offer applicants to this account: the row is then not drawn.
final hiringVisibleProvider = FutureProvider.autoDispose<bool>((ref) async {
  final ok = await orAbsent(() => ref.watch(departmentRepositoryProvider).hiringCanView());
  return ok ?? false;
});

/// Whether the teachers' attendance and complaints records open for this account (the server's word).
final teacherRecordsVisibleProvider = FutureProvider.autoDispose<bool>((ref) async {
  final access = await orAbsent(() => ref.watch(departmentRepositoryProvider).teacherRecordsAccess());
  return access?.attendance ?? false;
});

/// Opens a phone number, address or link outside the app. A provider so a test can hold the call.
final deptUrlLauncherProvider = Provider<Future<bool> Function(Uri)>(
  (ref) => (uri) => launchUrl(uri, mode: LaunchMode.externalApplication),
);
