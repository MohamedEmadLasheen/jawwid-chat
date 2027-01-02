import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../lessons/presentation/lesson_ticket_sheet.dart';
import '../../tasks/presentation/todo_list.dart' show TaskLevelChip;
import '../application/management_home_providers.dart';
import '../domain/managed_task.dart';
import 'managed_task_title.dart';

/// A task a manager decides on, opened: what it is, and exactly what the server lets this viewer do with it now
/// (`GET /tasks/:id` `actions`), read fresh on the tap. Returns true when something changed.
Future<bool> openManagedTaskSheet(
  BuildContext context,
  WidgetRef ref,
  String taskId,
) async {
  final l10n = L10n.of(context);
  final messenger = ScaffoldMessenger.of(context);
  final TaskDetail detail;
  try {
    detail = await ref.read(managementHomeRepositoryProvider).task(taskId);
  } on AppError catch (e) {
    messenger.showSnackBar(
      SnackBar(content: Text(e.serverMessage ?? l10n.todoLoadFailed)),
    );
    return false;
  } on FormatException {
    messenger.showSnackBar(SnackBar(content: Text(l10n.todoLoadFailed)));
    return false;
  }
  if (!context.mounted) return false;
  final note = await showModalBottomSheet<String>(
    context: context,
    useRootNavigator: true,
    showDragHandle: true,
    isScrollControlled: true,
    builder: (_) => _ManagedTaskSheet(detail: detail),
  );
  if (note == null) return false;
  messenger.showSnackBar(SnackBar(content: Text(note)));
  return true;
}

class _ManagedTaskSheet extends ConsumerStatefulWidget {
  const _ManagedTaskSheet({required this.detail});

  final TaskDetail detail;

  @override
  ConsumerState<_ManagedTaskSheet> createState() => _ManagedTaskSheetState();
}

enum _Form { none, returning, removing }

class _ManagedTaskSheetState extends ConsumerState<_ManagedTaskSheet> {
  final _words = TextEditingController();
  _Form _form = _Form.none;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _words.dispose();
    super.dispose();
  }

  Future<void> _run(Future<void> Function() act, String done) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await act();
      if (mounted) Navigator.of(context).pop(done);
    } on AppError catch (e) {
      // The server's own refusal says why (a task that follows its source cannot be handed on, for one).
      if (mounted)
        setState(
          () => _error = e.serverMessage ?? L10n.of(context).taskActionFailed,
        );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _reassign() async {
    final l10n = L10n.of(context);
    final task = widget.detail.task;
    final List<AssigneeOption> options;
    try {
      options = await ref
          .read(managementHomeRepositoryProvider)
          .assignees(task.id);
    } on AppError catch (e) {
      if (mounted)
        setState(() => _error = e.serverMessage ?? l10n.taskActionFailed);
      return;
    }
    if (!mounted) return;
    if (options.isEmpty) {
      setState(() => _error = l10n.mgTaskNobody);
      return;
    }
    final picked = await showSearchablePicker<AssigneeOption>(
      context,
      title: l10n.mgTaskChoosePerson,
      options: [
        for (final o in options)
          PickerOption(
            value: o,
            label: o.kind == 'department'
                ? l10n.mgTaskDepartmentOf(o.name)
                : o.name,
          ),
      ],
    );
    if (picked == null || !mounted) return;
    await _run(
      () => ref
          .read(managementHomeRepositoryProvider)
          .reassign(task.id, picked.value),
      l10n.mgTaskHandedOn,
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final t = widget.detail.task;
    final can = widget.detail.actions;
    final repo = ref.read(managementHomeRepositoryProvider);
    final offered = {
      'complete',
      'acknowledge',
      'return',
      'remove',
      'reassign',
    }.any(can.contains);
    return SafeArea(
      child: Padding(
        padding: EdgeInsetsDirectional.fromSTEB(
          Spacing.spacing5,
          0,
          Spacing.spacing5,
          Spacing.spacing5 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                managedTaskTitle(context, t),
                style: theme.textTheme.titleMedium,
              ),
              const SizedBox(height: Spacing.spacing2),
              Align(
                alignment: AlignmentDirectional.centerStart,
                child: TaskLevelChip(task: t),
              ),
              const SizedBox(height: Spacing.spacing2),
              Text(
                t.dueAt == null
                    ? l10n.taskNoDue
                    : l10n.taskDue(lessonWhen(context, t.dueAt!)),
                style: theme.textTheme.bodySmall,
              ),
              if (t.body != null)
                Padding(
                  padding: const EdgeInsets.only(top: Spacing.spacing3),
                  child: Text(t.body!),
                ),
              if (t.instructions != null)
                Padding(
                  padding: const EdgeInsets.only(top: Spacing.spacing3),
                  child: Text('${l10n.taskInstructions}: ${t.instructions}'),
                ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: Spacing.spacing3),
                  child: Text(
                    _error!,
                    style: TextStyle(color: theme.colorScheme.error),
                  ),
                ),
              const SizedBox(height: Spacing.spacing4),
              if (!offered)
                Text(
                  l10n.mgTaskNoActions,
                  key: const ValueKey('managed-task-no-actions'),
                ),
              if (_form != _Form.none) ...[
                TextField(
                  key: const ValueKey('managed-task-words'),
                  controller: _words,
                  minLines: 2,
                  maxLines: 5,
                  decoration: InputDecoration(
                    labelText: _form == _Form.returning
                        ? l10n.mgTaskInstructionsLabel
                        : l10n.mgTaskReasonLabel,
                  ),
                ),
                const SizedBox(height: Spacing.spacing3),
                FilledButton(
                  key: const ValueKey('managed-task-send'),
                  onPressed: _busy
                      ? null
                      : () {
                          final words = _words.text.trim();
                          if (words.isEmpty) return;
                          if (_form == _Form.returning) {
                            _run(
                              () => repo.returnTask(t.id, words),
                              l10n.mgTaskReturned,
                            );
                          } else {
                            _run(
                              () => repo.removeTask(t.id, words),
                              l10n.mgTaskRemoved,
                            );
                          }
                        },
                  child: Text(l10n.taskSend),
                ),
                TextButton(
                  onPressed: _busy
                      ? null
                      : () => setState(() => _form = _Form.none),
                  child: Text(l10n.cancelAction),
                ),
              ] else ...[
                if (can.contains('complete'))
                  FilledButton(
                    key: const ValueKey('managed-task-complete'),
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () =>
                                ref.read(taskRepositoryProvider).complete(t.id),
                            l10n.taskDoneSnack,
                          ),
                    child: Text(l10n.taskMarkDone),
                  ),
                if (can.contains('acknowledge'))
                  FilledButton(
                    key: const ValueKey('managed-task-acknowledge'),
                    onPressed: _busy
                        ? null
                        : () => _run(
                            () => ref
                                .read(taskRepositoryProvider)
                                .acknowledge(t.id),
                            l10n.taskDoneSnack,
                          ),
                    child: Text(l10n.taskAcknowledge),
                  ),
                if (can.contains('reassign'))
                  OutlinedButton(
                    key: const ValueKey('managed-task-reassign'),
                    onPressed: _busy ? null : _reassign,
                    child: Text(l10n.mgTaskReassign),
                  ),
                if (can.contains('return'))
                  OutlinedButton(
                    key: const ValueKey('managed-task-return'),
                    onPressed: _busy
                        ? null
                        : () => setState(() => _form = _Form.returning),
                    child: Text(l10n.mgTaskReturn),
                  ),
                if (can.contains('remove'))
                  OutlinedButton(
                    key: const ValueKey('managed-task-remove'),
                    onPressed: _busy
                        ? null
                        : () => setState(() => _form = _Form.removing),
                    child: Text(l10n.mgTaskRemove),
                  ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
