import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart' hide TextDirection;

import '../../../../design/tokens.dart';
import '../../../../l10n/app_localizations.dart';
import '../../../../shared/utils/text_direction.dart';
import '../application/department_providers.dart';
import '../domain/department_hub.dart';
import '../domain/department_models.dart';
import 'dept_widgets.dart';

String trialOutcomeLabel(L10n l10n, String o) => switch (o) {
  'awaiting' => l10n.deptTrialAwaiting,
  'no_show' => l10n.deptTrialNoShow,
  'subscribed' => l10n.deptTrialSubscribed,
  'not_subscribed' => l10n.deptTrialNotSubscribed,
  'cancelled' => l10n.deptTrialCancelled,
  _ => l10n.deptTrialUpcoming,
};

DeptTone trialOutcomeTone(String o) => switch (o) {
  'awaiting' => DeptTone.warning,
  'subscribed' => DeptTone.good,
  'no_show' || 'not_subscribed' => DeptTone.danger,
  'cancelled' => DeptTone.neutral,
  _ => DeptTone.info,
};

/// الحصص التجريبية: the trials in the server's own window, newest first. A row opens the trial. Booking a trial and
/// recording its result belong to the schedule, which the detail links to.
class TrialsScreen extends ConsumerWidget {
  const TrialsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final locale = Localizations.localeOf(context).toString();
    final trials = ref.watch(trialsProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptTrialsTitle)),
      body: DeptAsync<List<TrialRow>>(
        value: trials,
        onRetry: () => ref.invalidate(trialsProvider),
        isEmpty: (r) => r.isEmpty,
        emptyText: l10n.deptTrialsEmpty,
        builder: (context, rows) => RefreshIndicator(
          onRefresh: () async => ref.invalidate(trialsProvider),
          child: ListView.separated(
            key: const ValueKey('dept-trials'),
            physics: const AlwaysScrollableScrollPhysics(),
            itemCount: rows.length,
            separatorBuilder: (_, _) => const Divider(height: 1),
            itemBuilder: (context, i) {
              final r = rows[i];
              final when = r.startsAt == null ? null : DateFormat.MMMEd(locale).add_jm().format(r.startsAt!);
              return DeptRow(
                key: ValueKey('trial-${r.id}'),
                icon: Icons.event_available_outlined,
                title: r.studentNames.isEmpty ? r.prospectName : r.studentNames.join('، '),
                subtitle: [?when, l10n.deptTrialWith(r.teacherName)].join(' · '),
                chips: [DeptChip(trialOutcomeLabel(l10n, r.outcome), tone: trialOutcomeTone(r.outcome))],
                onTap: () => showModalBottomSheet<void>(
                  context: context,
                  isScrollControlled: true,
                  showDragHandle: true,
                  builder: (_) => TrialSheet(row: r),
                ),
              );
            },
          ),
        ),
      ),
    );
  }
}

class TrialSheet extends StatelessWidget {
  const TrialSheet({super.key, required this.row});
  final TrialRow row;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final locale = Localizations.localeOf(context).toString();
    return SafeArea(
      child: SingleChildScrollView(
        key: const ValueKey('trial-sheet'),
        padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            ContentText(row.studentNames.isEmpty ? row.prospectName : row.studentNames.join('، '), style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: Spacing.spacing2),
            Align(alignment: AlignmentDirectional.centerStart, child: DeptChip(trialOutcomeLabel(l10n, row.outcome), tone: trialOutcomeTone(row.outcome))),
            const SizedBox(height: Spacing.spacing3),
            ContentText(l10n.deptTrialWith(row.teacherName)),
            if (row.startsAt != null) Text('${DateFormat.yMMMEd(locale).add_jm().format(row.startsAt!)} · ${l10n.deptTrialDuration(row.durationMinutes)}'),
            if (row.reportCovered != null) ContentText(l10n.deptTrialCovered(row.reportCovered!)),
            const SizedBox(height: Spacing.spacing4),
            FilledButton.icon(
              key: const ValueKey('trial-open-schedule'),
              onPressed: () => closeSheetAndOpen(context, '/manage/schedule'),
              icon: const Icon(Icons.calendar_month_outlined),
              label: Text(l10n.deptTrialOpenSchedule),
            ),
            const SizedBox(height: Spacing.spacing2),
            OutlinedButton.icon(
              key: const ValueKey('trial-open-web'),
              onPressed: () => closeSheetAndOpen(context, DeptRoutes.web('/trials')),
              icon: const Icon(Icons.open_in_new),
              label: Text(l10n.deptTrialOpenWeb),
            ),
          ],
        ),
      ),
    );
  }
}
