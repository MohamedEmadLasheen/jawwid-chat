import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/presentation/conversation_tile.dart' show waitedFor;
import '../application/management_home_providers.dart';
import '../domain/management_home.dart';
import 'home_widgets.dart';

/// "Waiting for your decision": what only this viewer can decide. Every row is drawn only when the server returned its
/// number and it is above zero, and opens the place where the decision is made.
class DecisionsCard extends ConsumerWidget {
  const DecisionsCard({super.key, required this.withApprovals});

  /// The home also lists payroll and final staff acceptance; the tasks screen lists the tasks only.
  final bool withApprovals;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final tasks = ref.watch(dashSectionProvider('tasks'));
    final payroll = withApprovals
        ? ref.watch(payrollWaitingProvider)
        : const AsyncData<int?>(null);
    final hiring = withApprovals
        ? ref.watch(hiringWaitingProvider)
        : const AsyncData<int?>(null);

    final taskTiles = tasks.value;
    final awaiting = taskTiles?['tasks.awaiting_decision'];
    final unmanaged = taskTiles?['tasks.unmanaged'];
    final payrollCount = payroll.value;
    final hiringCount = hiring.value;
    final known =
        awaiting != null ||
        unmanaged != null ||
        payrollCount != null ||
        hiringCount != null;
    final failed = [
      tasks,
      payroll,
      hiring,
    ].any((a) => a.hasError && !isAbsent(a.error!));
    if (!known && !failed) return const SizedBox.shrink();

    // "Only you can move" is a subset of the decisions, so the badge counts it once.
    final total =
        (payrollCount ?? 0) +
        (hiringCount ?? 0) +
        (awaiting?.count ?? unmanaged?.count ?? 0);
    final rows = <Widget>[
      if (payrollCount != null && payrollCount > 0)
        HomeRow(
          key: const ValueKey('home-decision-payroll'),
          icon: Icons.account_balance_wallet_outlined,
          label: l10n.mgHomePayroll,
          count: '$payrollCount',
          location: '/manage/payroll',
        ),
      if (hiringCount != null && hiringCount > 0)
        HomeRow(
          key: const ValueKey('home-decision-hiring'),
          icon: Icons.group_add_outlined,
          label: l10n.mgHomeHiring,
          count: '$hiringCount',
          location: HomeTarget.web(ManageWebPage.hiring),
        ),
      if (awaiting != null && awaiting.count > 0)
        HomeRow(
          key: const ValueKey('home-decision-tasks'),
          icon: Icons.task_alt_outlined,
          label: l10n.mgHomeDecisionTasks,
          count: countLabel(awaiting),
          location: HomeTarget.decisions,
        ),
      if (unmanaged != null && unmanaged.count > 0)
        HomeRow(
          key: const ValueKey('home-decision-unmanaged'),
          icon: Icons.lock_person_outlined,
          label: l10n.mgHomeUnmanaged,
          count: countLabel(unmanaged),
          location: HomeTarget.unmanagedTasks,
        ),
    ];
    return HomeCard(
      cardKey: const ValueKey('home-decisions'),
      title: l10n.mgHomeDecisionsTitle,
      count: total,
      children: [
        if (rows.isEmpty && known)
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(
              Spacing.spacing4,
              Spacing.spacing2,
              Spacing.spacing4,
              Spacing.spacing3,
            ),
            child: Text(
              l10n.mgHomeDecisionsEmpty,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
        ...rows,
        if (failed)
          PartFailed(
            onRetry: () {
              ref.invalidate(dashSectionProvider);
              ref.invalidate(payrollWaitingProvider);
              ref.invalidate(hiringWaitingProvider);
            },
          ),
      ],
    );
  }
}

/// "Families waiting for a reply", one row per supervisor, longest wait first. Computed from the chat list the server
/// returned with the chat list's own "waiting" rule; a row opens that list, filtered to the supervisor.
class WaitingFamiliesCard extends ConsumerWidget {
  const WaitingFamiliesCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final state = ref.watch(conversationsControllerProvider);
    if (state.hasError && state.value == null) {
      return PartFailed(
        onRetry: () => ref.invalidate(conversationsControllerProvider),
      );
    }
    if (state.value == null) return const SizedBox.shrink();
    final groups = ref.watch(waitingGroupsProvider);
    final total = groups.fold<int>(0, (a, g) => a + g.count);
    final now = DateTime.now();
    return HomeCard(
      cardKey: const ValueKey('home-families'),
      title: l10n.mgHomeFamiliesTitle,
      count: total,
      trailing: TextButton(
        key: const ValueKey('home-families-all'),
        onPressed: () => openHomeTarget(context, HomeTarget.chatsWaiting()),
        child: Text(l10n.mgHomeAll),
      ),
      children: [
        if (groups.isEmpty)
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(
              Spacing.spacing4,
              Spacing.spacing2,
              Spacing.spacing4,
              Spacing.spacing3,
            ),
            child: Text(
              l10n.mgHomeFamiliesEmpty,
              style: Theme.of(context).textTheme.bodyMedium,
            ),
          ),
        for (final g in groups)
          HomeRow(
            key: ValueKey('home-family-${g.supervisor?.id ?? 'none'}'),
            icon: Icons.person_outline,
            leading: JawwidAvatar(
              displayName: g.supervisor?.name ?? l10n.mgHomeNoSupervisor,
              size: 40,
            ),
            label: g.supervisor?.name ?? l10n.mgHomeNoSupervisor,
            subtitle: l10n.mgHomeOldest(
              waitedFor(l10n, now.difference(g.oldest)),
            ),
            count: '${g.count}',
            location: HomeTarget.chatsWaiting(supervisorId: g.supervisor?.id),
          ),
      ],
    );
  }
}
