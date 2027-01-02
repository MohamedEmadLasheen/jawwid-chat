import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../data/family_ownership_repository.dart';

/// The family's history (who entered it, who owns it, its packages), oldest first. Where the server refuses this
/// viewer, the provider errors and the screen offers no such section.
final familyHistoryProvider = FutureProvider.autoDispose.family<List<HistoryEntry>, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyOwnershipRepositoryProvider).history(familyId);
});

/// What the family sent from the app about their children's teachers, read only.
final familyFeedbackProvider = FutureProvider.autoDispose.family<List<FeedbackEntry>, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyOwnershipRepositoryProvider).feedback(familyId);
});

String historyLabel(L10n l10n, String action) => switch (action) {
      'new_student.enrolled' => l10n.pfHistEnrolled,
      'family.entered' => l10n.pfHistEntered,
      'family.children_added' => l10n.pfHistChildren,
      'family.sales_owner_set' => l10n.pfHistOwnerSet,
      'family.sales_owner_changed' => l10n.pfHistOwnerChanged,
      'family.supervisor_suggested' => l10n.pfHistSuggested,
      'family.operations_supervisor_set' => l10n.pfHistSupervisorSet,
      'learner.supervisor_assigned' => l10n.pfHistPlaced,
      'learner.supervision_imported' => l10n.pfHistImported,
      'subscription.carried_over' => l10n.pfHistCarried,
      'subscription.voided' => l10n.pfHistPackageVoided,
      'parent.sign_in_email_set' => l10n.pfHistSignInSet,
      _ => action,
    };

class ParentFileHistory extends ConsumerWidget {
  const ParentFileHistory({super.key, required this.familyId});

  final String familyId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();
    final history = ref.watch(familyHistoryProvider(familyId)).value;
    final feedback = ref.watch(familyFeedbackProvider(familyId));
    String when(DateTime? d) => d == null ? '' : DateFormat.yMMMd(locale).add_jm().format(d.toLocal());
    return ListView(
      key: const ValueKey('pf-history'),
      children: [
        if (history != null)
          InfoSection(
            title: l10n.pfHistoryTitle,
            children: [
              if (history.isEmpty)
                Text(l10n.pfHistoryEmpty, key: const ValueKey('pf-history-empty'))
              else
                for (final e in history)
                  ListTile(
                    key: ValueKey('pf-history-${e.id}'),
                    contentPadding: EdgeInsets.zero,
                    title: Text([historyLabel(l10n, e.action), ?e.subjectName, ...e.facts].join(' · ')),
                    subtitle: Text([e.actorName ?? l10n.pfSystem, when(e.at), ?e.reason].join(' · '), style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary)),
                  ),
            ],
          ),
        if (feedback.hasValue)
          InfoSection(
            title: l10n.pfFeedbackTitle,
            children: [
              if (feedback.requireValue.isEmpty)
                Text(l10n.pfFeedbackEmpty, key: const ValueKey('pf-feedback-empty'))
              else
                for (final f in feedback.requireValue)
                  ListTile(
                    key: ValueKey('pf-feedback-${f.id}'),
                    contentPadding: EdgeInsets.zero,
                    title: Text(f.body),
                    subtitle: Text([
                      switch (f.category) { 'praise' => l10n.pfPraise, 'suggestion' => l10n.pfSuggestion, 'complaint' => l10n.pfComplaint, _ => f.category },
                      ?f.parentName,
                      ?f.childName,
                      ?f.teacherName,
                      when(f.createdAt),
                      ?f.response,
                    ].join(' · ')),
                  ),
            ],
          ),
      ],
    );
  }
}
