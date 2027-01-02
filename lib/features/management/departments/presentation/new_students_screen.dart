import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../../../app/router.dart';
import '../../../../design/tokens.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/utils/text_direction.dart';
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import '../domain/department_models.dart';
import 'dept_widgets.dart';

/// الطلاب الجدد: the subscriptions Sales recorded, and whether Operations has set each family up. A row opens the
/// family's details here; from there the family's group chat (when it exists) and the parent's phone open their own
/// places. Assigning a supervisor stays on the web for now and says so.
class NewStudentsScreen extends ConsumerWidget {
  const NewStudentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final students = ref.watch(newStudentsProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptNsTitle)),
      body: DeptAsync<List<NewStudentRow>>(
        value: students,
        onRetry: () => ref.invalidate(newStudentsProvider),
        isEmpty: (r) => r.isEmpty,
        emptyText: l10n.deptNsEmpty,
        builder: (context, rows) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(newStudentsProvider),
          child: ListView.separated(
            key: const ValueKey('dept-new-students'),
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: rows.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (context, i) {
              final r = rows[i];
              return DeptRow(
                key: ValueKey('new-student-${r.trialId}'),
                icon: Icons.person_add_alt_outlined,
                title: r.prospectName,
                subtitle: r.children.isEmpty ? null : r.children.map((c) => c.name).join('، '),
                chips: [
                  r.assigned ? DeptChip(l10n.deptNsSupervisor(r.supervisor?.name ?? ''), tone: DeptTone.good) : DeptChip(l10n.deptNsUnassigned, tone: DeptTone.warning),
                  DeptChip(l10n.deptNsChildren(r.children.length)),
                ],
                onTap: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  showDragHandle: true,
                  builder: (_) => NewStudentSheet(row: r),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

class NewStudentSheet extends ConsumerWidget {
  const NewStudentSheet({super.key, required this.row});
  final NewStudentRow row;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toString();
    final signup = switch (row.signupState) {
      'not_started' => l10n.deptNsSignupNotStarted,
      'code_waiting' => l10n.deptNsSignupCode,
      'signed_up' => l10n.deptNsSignupDone,
      _ => null,
    };
    void go(String location) => closeSheetAndOpen(context, location);

    return SafeArea(
      child: SingleChildScrollView(
        key: const ValueKey('new-student-sheet'),
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ContentText(row.prospectName, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
            if (row.recordedAt != null)
              Text('${l10n.deptNsRecordedBy(row.recordedByName)} · ${DateFormat.yMMMd(locale).format(row.recordedAt!)}', style: theme.textTheme.bodySmall),
            const SizedBox(height: Spacing.spacing4),
            for (final c in row.children)
              Padding(
                padding: const EdgeInsets.only(bottom: Spacing.spacing3),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    ContentText(c.name, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700)),
                    ContentText([c.course, if (c.teacherName.isNotEmpty) l10n.deptNsTeacher(c.teacherName), if (c.subjectCount > 1) l10n.deptNsSubjects(c.subjectCount)].join(' · '), style: theme.textTheme.bodySmall),
                  ],
                ),
              ),
            if (signup != null) Padding(padding: const EdgeInsets.only(bottom: Spacing.spacing3), child: DeptChip(signup, tone: DeptTone.info)),
            if (row.parentName.isNotEmpty || row.parentPhone != null)
              ListTile(
                key: const ValueKey('new-student-call'),
                contentPadding: EdgeInsets.zero,
                leading: const Icon(Icons.phone_outlined),
                title: ContentText(row.parentName.isEmpty ? l10n.deptNsParent : row.parentName),
                subtitle: row.parentPhone == null ? null : Directionality(textDirection: TextDirection.ltr, child: Text(row.parentPhone!, textAlign: TextAlign.start)),
                trailing: row.parentPhone == null ? null : Text(l10n.deptNsCall, style: TextStyle(color: theme.colorScheme.primary, fontWeight: FontWeight.w700)),
                onTap: row.parentPhone == null ? null : () => ref.read(deptUrlLauncherProvider)(Uri(scheme: 'tel', path: row.parentPhone)),
              ),
            if (row.groupConversationId != null)
              FilledButton.icon(
                key: const ValueKey('new-student-open-group'),
                onPressed: () => go(Routes.conversation(row.groupConversationId!)),
                icon: const Icon(Icons.forum_outlined),
                label: Text(l10n.deptNsOpenGroup),
              ),
            if (row.supervisor != null)
              TextButton.icon(
                key: const ValueKey('new-student-open-supervisor'),
                onPressed: () => go(DeptRoutes.supervisorChats(row.supervisor!.id)),
                icon: const Icon(Icons.person_outline),
                label: Text(l10n.deptNsSupervisor(row.supervisor!.name)),
              ),
            if (!row.assigned)
              OutlinedButton.icon(
                key: const ValueKey('new-student-assign'),
                onPressed: () => go(DeptRoutes.web('/trials/new-students')),
                icon: const Icon(Icons.open_in_new),
                label: Text(l10n.deptNsAssign),
              ),
          ],
        ),
      ),
    );
  }
}
