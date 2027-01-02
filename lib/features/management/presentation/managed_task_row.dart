import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../lessons/presentation/lesson_ticket_sheet.dart';
import '../../tasks/presentation/todo_list.dart' show TaskLevelChip, taskState;
import '../domain/managed_task.dart';
import 'managed_task_title.dart';

/// One task as a manager reads it: its words, its level, its due date, whose it is, and the two flags only a manager's
/// list carries. Everything shown is the server's.
class ManagedTaskRow extends StatelessWidget {
  const ManagedTaskRow({
    super.key,
    required this.managed,
    required this.onTap,
    this.showAssignee = true,
  });

  final ManagedTask managed;
  final VoidCallback onTap;
  final bool showAssignee;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final t = managed.task;
    final state = taskState(l10n, t);
    final notes = [
      t.dueAt == null
          ? l10n.taskNoDue
          : l10n.taskDue(lessonWhen(context, t.dueAt!)),
      if (showAssignee && managed.assigneeName.isNotEmpty)
        l10n.mgTaskAssignedTo(managed.assigneeName),
      ?state,
    ];
    return ListTile(
      key: ValueKey('managed-task-${t.id}'),
      onTap: onTap,
      title: Text(managedTaskTitle(context, t)),
      subtitle: Padding(
        padding: const EdgeInsetsDirectional.only(top: Spacing.spacing1),
        child: Wrap(
          spacing: Spacing.spacing2,
          runSpacing: Spacing.spacing1,
          crossAxisAlignment: WrapCrossAlignment.center,
          children: [
            TaskLevelChip(task: t),
            Text(notes.join(' · '), style: theme.textTheme.bodySmall),
            if (managed.unmanaged)
              _Flag(
                text: l10n.mgTaskUnmanagedFlag,
                icon: Icons.lock_person_outlined,
                fg: tokens.colorStatusWarningFg,
                bg: tokens.colorStatusWarningBg,
              ),
            if (managed.needsReassignment)
              _Flag(
                text: l10n.mgTaskGoneFlag,
                icon: Icons.person_off_outlined,
                fg: tokens.colorStatusDangerFg,
                bg: tokens.colorStatusDangerBg,
              ),
          ],
        ),
      ),
      trailing: const Icon(Icons.chevron_right),
    );
  }
}

class _Flag extends StatelessWidget {
  const _Flag({
    required this.text,
    required this.icon,
    required this.fg,
    required this.bg,
  });

  final String text;
  final IconData icon;
  final Color fg;
  final Color bg;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsetsDirectional.fromSTEB(
      Spacing.spacing2,
      Spacing.spacing1,
      Spacing.spacing2,
      Spacing.spacing1,
    ),
    decoration: BoxDecoration(
      color: bg,
      borderRadius: BorderRadius.circular(8),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 16, color: fg),
        const SizedBox(width: Spacing.spacing1),
        Flexible(
          child: Text(
            text,
            style: Theme.of(context).textTheme.labelMedium
                ?.copyWith(color: fg, fontWeight: FontWeight.w600),
          ),
        ),
      ],
    ),
  );
}
