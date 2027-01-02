import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../../design/tokens.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/utils/text_direction.dart';
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import '../domain/department_models.dart';
import 'dept_widgets.dart';

/// ملفات المعلمين: every teacher the server puts in this account's scope (the Teachers department's whole list; a
/// teachers' supervisor's own teachers), with their students, open complaints and whether they are away today. A row
/// opens the teacher; the full file and the records open from there. Pay appears only when the server offers it, and it
/// opens in Payroll.
class TeacherFilesScreen extends ConsumerWidget {
  const TeacherFilesScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final files = ref.watch(teacherFilesProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptTfTitle)),
      body: DeptAsync<TeacherFilesData>(
        value: files,
        onRetry: () => ref.invalidate(teacherFilesProvider),
        isEmpty: (d) => d.teachers.isEmpty,
        emptyText: l10n.deptTfEmpty,
        builder: (context, data) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(teacherFilesProvider),
          child: ListView.separated(
            key: const ValueKey('dept-teacher-files'),
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: data.teachers.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (context, i) {
              final t = data.teachers[i];
              return DeptRow(
                key: ValueKey('teacher-${t.id}'),
                icon: Icons.person_outline,
                title: t.name,
                subtitle: l10n.deptStudentsCount(t.studentCount),
                chips: _chips(l10n, t),
                onTap: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  showDragHandle: true,
                  builder: (_) => TeacherSheet(teacher: t, canViewFinance: data.canViewFinance),
                ),
              );
            },
          ),
        ),
      ),
    );
  }

  static String? awayText(L10n l10n, TeacherRow t) {
    final until = t.awayUntil ?? '';
    return switch (t.awayKind) {
      'leave' => l10n.deptTfAwayLeave(until),
      'suspended' => l10n.deptTfAwaySuspended(until),
      'day_off' => l10n.deptTfAwayDayOff(until),
      _ => null,
    };
  }

  static List<Widget> _chips(L10n l10n, TeacherRow t) => [
    if (!t.active) DeptChip(l10n.deptTfInactive, tone: DeptTone.neutral),
    if (awayText(l10n, t) case final a?) DeptChip(a, tone: DeptTone.warning),
    if (t.openComplaints > 0) DeptChip(l10n.deptTfComplaints(t.openComplaints), tone: DeptTone.danger),
    if (t.setupMissing > 0) DeptChip(l10n.deptTfSetup(t.setupMissing), tone: DeptTone.info),
  ];
}

class TeacherSheet extends StatelessWidget {
  const TeacherSheet({super.key, required this.teacher, required this.canViewFinance});
  final TeacherRow teacher;
  final bool canViewFinance;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return SafeArea(
      child: SingleChildScrollView(
        key: const ValueKey('teacher-sheet'),
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ContentText(teacher.name, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: Spacing.spacing2),
            Text(l10n.deptStudentsCount(teacher.studentCount)),
            const SizedBox(height: Spacing.spacing2),
            Wrap(spacing: Spacing.spacing2, runSpacing: Spacing.spacing1, children: TeacherFilesScreen._chips(l10n, teacher)),
            const SizedBox(height: Spacing.spacing4),
            FilledButton.icon(
              key: const ValueKey('teacher-open-file'),
              onPressed: () => closeSheetAndOpen(context, DeptRoutes.web('/teachers/files/${Uri.encodeComponent(teacher.id)}')),
              icon: const Icon(Icons.open_in_new),
              label: Text(l10n.deptTfOpenFile),
            ),
            const SizedBox(height: Spacing.spacing2),
            OutlinedButton.icon(
              key: const ValueKey('teacher-open-schedule'),
              onPressed: () => closeSheetAndOpen(context, '/manage/schedule'),
              icon: const Icon(Icons.calendar_month_outlined),
              label: Text(l10n.deptTfOpenSchedule),
            ),
            if (canViewFinance) ...[
              const SizedBox(height: Spacing.spacing2),
              OutlinedButton.icon(
                key: const ValueKey('teacher-open-pay'),
                onPressed: () => closeSheetAndOpen(context, DeptRoutes.payroll),
                icon: const Icon(Icons.payments_outlined),
                label: Text(l10n.deptTfOpenPay),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
