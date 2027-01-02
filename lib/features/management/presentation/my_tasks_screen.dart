import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../notifications/presentation/notification_center_screen.dart';
import '../application/management_home_providers.dart';
import '../domain/managed_task.dart';
import '../domain/management_home.dart';
import 'home_cards.dart';
import 'home_widgets.dart';
import 'managed_task_list_screen.dart';
import 'managed_task_row.dart';

/// مهامي: the decisions waiting for this viewer, the families waiting for a reply, today's numbers, and the viewer's own
/// open tasks with their due dates. The server decides what each part holds; a part it refuses is not drawn.
class MyTasksScreen extends ConsumerWidget {
  const MyTasksScreen({super.key});

  static const _mine = TaskQuery(view: 'mine');

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final mine = ref.watch(managedTasksProvider(_mine));
    final tiles = ref.watch(dashSectionProvider('tasks')).value;
    final overdue = tiles?['tasks.mine_overdue'];
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.tabMyTasks),
        titleTextStyle: Theme.of(context).textTheme.titleLarge
            ?.copyWith(fontWeight: FontWeight.w700),
        actions: const [NotificationBell()],
      ),
      body: RefreshIndicator(
        onRefresh: () async => refreshManagementHome(ref),
        child: ListView(
          key: const ValueKey('my-tasks'),
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            const DecisionsCard(withApprovals: false),
            const WaitingFamiliesCard(),
            const TodayTiles(),
            if (mine.value case final page?)
              HomeCard(
                cardKey: const ValueKey('my-tasks-mine'),
                title: l10n.mgTasksMineTitle,
                count: page.items.length,
                children: [
                  if (overdue != null && overdue.count > 0)
                    HomeRow(
                      key: const ValueKey('my-tasks-overdue'),
                      icon: Icons.schedule,
                      label: l10n.mgTasksOverdueRow,
                      count: countLabel(overdue),
                      location: HomeTarget.overdueTasks,
                    ),
                  if (page.items.isEmpty)
                    Padding(
                      padding: const EdgeInsetsDirectional.fromSTEB(
                        Spacing.spacing4,
                        Spacing.spacing2,
                        Spacing.spacing4,
                        Spacing.spacing3,
                      ),
                      child: Text(l10n.mgTasksMineEmpty),
                    ),
                  for (final m in page.items)
                    ManagedTaskRow(
                      managed: m,
                      showAssignee: false,
                      onTap: () => openTask(context, ref, m, _mine),
                    ),
                  if (page.more)
                    Padding(
                      padding: const EdgeInsets.all(Spacing.spacing4),
                      child: Text(l10n.mgTasksMore),
                    ),
                ],
              )
            else if (mine.hasError)
              PartFailed(
                onRetry: () => ref.invalidate(managedTasksProvider(_mine)),
              ),
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}
