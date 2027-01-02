import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../tasks/presentation/todo_list.dart' show openTaskSheet;
import '../application/management_home_providers.dart';
import '../domain/managed_task.dart';
import 'home_widgets.dart';
import 'managed_task_row.dart';
import 'managed_task_sheet.dart';

/// A list of tasks the home or the tasks screen opened, filtered the way the row that opened it counted
/// (`/manage/tasks/list?view=decisions|all|team|mine&unmanaged=&overdue=`). The action is on the row: it opens the task
/// with what the server lets this viewer do.
class ManagedTaskListScreen extends ConsumerWidget {
  const ManagedTaskListScreen({super.key, required this.query});

  final TaskQuery query;

  String _title(L10n l10n) {
    if (query.unmanaged) return l10n.mgTasksTitleUnmanaged;
    return switch (query.view) {
      'decisions' => l10n.mgTasksTitleDecisions,
      'team' => l10n.mgTasksTitleTeam,
      'all' => l10n.mgTasksTitleAll,
      _ => query.overdue ? l10n.mgTasksTitleOverdue : l10n.tabMyTasks,
    };
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final list = ref.watch(managedTasksProvider(query));
    return Scaffold(
      appBar: AppBar(title: Text(_title(l10n))),
      body: list.when(
        loading: () => const JawwidLoadingView(),
        error: (e, _) => loadError(
          context,
          e,
          () => ref.invalidate(managedTasksProvider(query)),
        ),
        // The server does not offer this list to this viewer: said plainly, never a blank screen.
        data: (page) {
          if (page == null || page.items.isEmpty) {
            return JawwidEmptyView(
              title: l10n.mgTasksListEmpty,
              icon: Icons.task_alt_outlined,
            );
          }
          return RefreshIndicator(
            onRefresh: () async => ref.invalidate(managedTasksProvider(query)),
            child: ListView(
              key: const ValueKey('managed-task-list'),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                for (final m in page.items)
                  ManagedTaskRow(
                    managed: m,
                    showAssignee: query.view != 'mine',
                    onTap: () => openTask(context, ref, m, query),
                  ),
                if (page.more)
                  Padding(
                    padding: const EdgeInsets.all(Spacing.spacing5),
                    child: Text(l10n.mgTasksMore, textAlign: TextAlign.center),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}

/// Opens a task: one of the viewer's own with the doer's sheet (done, not mine, comment), anyone's with the manager's.
Future<void> openTask(
  BuildContext context,
  WidgetRef ref,
  ManagedTask m,
  TaskQuery query,
) async {
  if (query.view == 'mine') {
    await openTaskSheet(context, ref, m.task.id);
  } else {
    await openManagedTaskSheet(context, ref, m.task.id);
  }
  ref.invalidate(managedTasksProvider);
  ref.invalidate(dashSectionProvider('tasks'));
}
