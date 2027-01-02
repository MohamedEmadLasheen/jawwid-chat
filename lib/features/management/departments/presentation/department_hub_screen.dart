import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../app/providers.dart';
import '../../../../design/tokens.dart';
import '../../../../design/widgets/state_views.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../notifications/presentation/notification_center_screen.dart';
import '../../application/management_home_providers.dart';
import '../../domain/management_home.dart' show DashTile;
import '../../presentation/home_widgets.dart' show HomeCard, countLabel;
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import 'dept_widgets.dart';

/// العمليات، المبيعات، المعلمون: the tab of one department. What it lists comes from the account's own server facts
/// (the kind, `GET /lessons/access`, and the two access routes a few rows hang on); never from a role name typed here.
/// Every row opens its own place. A row whose screen another part builds opens a clearly marked temporary target.
class DepartmentHubScreen extends ConsumerWidget {
  const DepartmentHubScreen({super.key});

  String _title(L10n l10n, DeptTab? tab) => switch (tab) {
    DeptTab.operations => l10n.tabOperations,
    DeptTab.sales => l10n.tabSales,
    DeptTab.teachers => l10n.tabTeachers,
    null => l10n.tabManagement,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    final kind = user?.managementKind;
    final entries = kind == null ? const <DeptEntry>[] : deptEntriesFor(kind, user!.access);
    final hiring = ref.watch(hiringVisibleProvider).value ?? false;
    final records = ref.watch(teacherRecordsVisibleProvider).value ?? false;
    final visible = [
      for (final e in entries)
        if ((!e.needsHiringAccess || hiring) && (!e.needsRecordsAccess || records)) e,
    ];
    final enrolment = ref.watch(dashSectionProvider('enrolment')).value;

    String? subtitleOf(DeptEntryId id) => switch (id) {
      DeptEntryId.team => l10n.deptEntryTeamSub,
      DeptEntryId.newStudents => l10n.deptEntryNewStudentsSub,
      DeptEntryId.familyPayments => l10n.deptEntryFamilyPaymentsSub,
      DeptEntryId.supervisorMonth => l10n.deptEntrySupervisorMonthSub,
      DeptEntryId.staffApplicants => l10n.deptEntryStaffApplicantsSub,
      DeptEntryId.leads => l10n.deptEntryLeadsSub,
      DeptEntryId.trials => l10n.deptEntryTrialsSub,
      DeptEntryId.teacherFiles => l10n.deptEntryTeacherFilesSub,
      DeptEntryId.teacherRecords => l10n.deptEntryTeacherRecordsSub,
      DeptEntryId.teacherSupervision => l10n.deptEntryTeacherSupervisionSub,
      DeptEntryId.newTeachers => l10n.deptEntryNewTeachersSub,
      DeptEntryId.teachersPay => l10n.deptEntryTeachersPaySub,
    };
    String titleOf(DeptEntryId id) => switch (id) {
      DeptEntryId.team => l10n.deptEntryTeam,
      DeptEntryId.newStudents => l10n.deptEntryNewStudents,
      DeptEntryId.familyPayments => l10n.deptEntryFamilyPayments,
      DeptEntryId.supervisorMonth => l10n.deptEntrySupervisorMonth,
      DeptEntryId.staffApplicants => l10n.deptEntryStaffApplicants,
      DeptEntryId.leads => l10n.deptEntryLeads,
      DeptEntryId.trials => l10n.deptEntryTrials,
      DeptEntryId.teacherFiles => l10n.deptEntryTeacherFiles,
      DeptEntryId.teacherRecords => l10n.deptEntryTeacherRecords,
      DeptEntryId.teacherSupervision => l10n.deptEntryTeacherSupervision,
      DeptEntryId.newTeachers => l10n.deptEntryNewTeachers,
      DeptEntryId.teachersPay => l10n.deptEntryTeachersPay,
    };
    IconData iconOf(DeptEntryId id) => switch (id) {
      DeptEntryId.team => Icons.account_tree_outlined,
      DeptEntryId.newStudents => Icons.person_add_alt_outlined,
      DeptEntryId.familyPayments => Icons.receipt_long_outlined,
      DeptEntryId.supervisorMonth => Icons.bar_chart_outlined,
      DeptEntryId.staffApplicants => Icons.how_to_reg_outlined,
      DeptEntryId.leads => Icons.trending_up_outlined,
      DeptEntryId.trials => Icons.event_available_outlined,
      DeptEntryId.teacherFiles => Icons.folder_shared_outlined,
      DeptEntryId.teacherRecords => Icons.fact_check_outlined,
      DeptEntryId.teacherSupervision => Icons.supervisor_account_outlined,
      DeptEntryId.newTeachers => Icons.school_outlined,
      DeptEntryId.teachersPay => Icons.payments_outlined,
    };
    // A number the server returned, on the row it belongs to. A tile it left out is not drawn.
    DashTileChip? countOf(DeptEntryId id) => switch (id) {
      DeptEntryId.newStudents => DashTileChip(enrolment?['new_students.unassigned']),
      DeptEntryId.trials => DashTileChip(enrolment?['trials.awaiting']),
      _ => null,
    };

    final groups = [
      (DeptGroup.work, l10n.deptGroupWork),
      (DeptGroup.people, l10n.deptGroupPeople),
      (DeptGroup.money, l10n.deptGroupMoney),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(_title(l10n, kind == null ? null : deptTabOf(kind))),
        titleTextStyle: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
        actions: const [NotificationBell()],
      ),
      body: visible.isEmpty
          ? JawwidEmptyView(title: l10n.manageSoonTitle, body: l10n.manageSoonBody)
          : RefreshIndicator(
              onRefresh: () async {
                ref.invalidate(dashSectionProvider('enrolment'));
                ref.invalidate(hiringVisibleProvider);
                ref.invalidate(teacherRecordsVisibleProvider);
              },
              child: ListView(
                key: const ValueKey('dept-hub'),
                physics: const AlwaysScrollableScrollPhysics(),
                children: [
                  for (final (group, heading) in groups)
                    if (visible.any((e) => e.group == group))
                      HomeCard(
                        title: heading,
                        children: [
                          for (final e in visible.where((e) => e.group == group))
                            DeptRow(
                              key: ValueKey('dept-row-${e.id.name}'),
                              icon: iconOf(e.id),
                              title: titleOf(e.id),
                              subtitle: subtitleOf(e.id),
                              chips: [if (e.temporary) DeptChip(l10n.deptTempMark)],
                              trailing: countOf(e.id)?.build(context),
                              onTap: () => openDeptTarget(context, e.location),
                            ),
                        ],
                      ),
                  const SizedBox(height: Spacing.spacing7),
                ],
              ),
            ),
    );
  }
}

/// The number on a row, when the server sent one and it is not zero.
class DashTileChip {
  const DashTileChip(this.tile);
  final DashTile? tile;

  Widget? build(BuildContext context) {
    final t = tile;
    if (t == null || t.count <= 0) return null;
    return DeptChip(countLabel(t), tone: DeptTone.warning);
  }
}
