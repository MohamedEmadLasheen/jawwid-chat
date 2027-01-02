import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../labels/presentation/labels_sheet.dart' show refusalText;
import '../application/management_chat_providers.dart';
import '../domain/shift_handover.dart';

/// Hand over chats to a substitute, and take them back (the web's `ShiftHandoverDialog`). Offered only where the server's
/// candidates say the viewer has chats to hand over; who may start or end one is the server's decision, and its refusal is
/// shown in its own words.
Future<void> showHandoverSheet(BuildContext context) =>
    showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (_) => const HandoverSheet(),
    );

class HandoverSheet extends ConsumerStatefulWidget {
  const HandoverSheet({super.key});

  @override
  ConsumerState<HandoverSheet> createState() => _HandoverSheetState();
}

class _HandoverSheetState extends ConsumerState<HandoverSheet> {
  String _primary = '';
  String _substitute = '';
  bool _busy = false;
  String? _error;

  Future<void> _run(Future<void> Function() action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
      ref.invalidate(shiftHandoversProvider);
    } catch (error) {
      if (mounted) setState(() => _error = refusalText(error, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final me = ref.watch(principalIdProvider);
    final people = ref.watch(handoverCandidatesProvider);
    final candidates = people.value ?? const HandoverCandidates();
    final handovers =
        ref.watch(shiftHandoversProvider).value ?? const <ShiftHandover>[];
    final repo = ref.read(managementChatRepositoryProvider);

    // A supervisor hands over her own chats: the only choice is herself, already chosen.
    final primaryId = _primary.isNotEmpty
        ? _primary
        : (candidates.primaries.length == 1
              ? candidates.primaries.first.id
              : '');
    final substitutes = [
      for (final p in candidates.substitutes)
        if (p.id != primaryId) p,
    ];
    final ready =
        primaryId.isNotEmpty &&
        _substitute.isNotEmpty &&
        _substitute != primaryId;
    final rows = [
      for (final h in handovers)
        if (candidates.primaries.any((p) => p.id == h.primaryStaffId)) h,
    ];

    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SingleChildScrollView(
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing5,
          vertical: Spacing.spacing3,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [
            Semantics(
              header: true,
              child: Text(
                l10n.handoverTitle,
                style: theme.textTheme.titleMedium,
              ),
            ),
            const SizedBox(height: Spacing.spacing2),
            Text(
              l10n.handoverHint,
              style: theme.textTheme.bodySmall?.copyWith(
                color: tokens.colorTextSecondary,
              ),
            ),
            const SizedBox(height: Spacing.spacing4),
            if (candidates.primaries.isEmpty && !people.isLoading)
              Text(
                l10n.handoverNothing,
                key: const ValueKey('handover-nothing'),
              )
            else ...[
              SearchablePickerField<String>(
                key: const ValueKey('handover-primary'),
                label: l10n.handoverPrimary,
                value: primaryId.isEmpty ? null : primaryId,
                options: [
                  for (final p in candidates.primaries)
                    PickerOption(value: p.id, label: p.name),
                ],
                onChanged: candidates.primaries.length == 1
                    ? null
                    : (id) => setState(() => _primary = id),
              ),
              const SizedBox(height: Spacing.spacing3),
              SearchablePickerField<String>(
                key: const ValueKey('handover-substitute'),
                label: l10n.handoverSubstitute,
                value: _substitute.isEmpty ? null : _substitute,
                options: [
                  for (final p in substitutes)
                    PickerOption(value: p.id, label: p.name),
                ],
                onChanged: (id) => setState(() => _substitute = id),
              ),
              const SizedBox(height: Spacing.spacing3),
              FilledButton(
                key: const ValueKey('handover-go'),
                onPressed: !ready || _busy
                    ? null
                    : () => _run(() async {
                        await repo.startHandover(
                          primaryStaffId: primaryId,
                          substituteStaffId: _substitute,
                        );
                        if (mounted) setState(() => _substitute = '');
                      }),
                child: Text(l10n.handoverGo),
              ),
            ],
            if (_error != null) ...[
              const SizedBox(height: Spacing.spacing3),
              Text(
                _error!,
                key: const ValueKey('handover-error'),
                style: theme.textTheme.bodyMedium?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
            ],
            const SizedBox(height: Spacing.spacing5),
            Semantics(
              header: true,
              child: Text(l10n.handoverNow, style: theme.textTheme.titleSmall),
            ),
            const SizedBox(height: Spacing.spacing2),
            if (rows.isEmpty)
              Text(l10n.handoverNone, key: const ValueKey('handover-none'))
            else
              for (final h in rows)
                ListTile(
                  key: ValueKey('handover-row-${h.id}'),
                  contentPadding: EdgeInsets.zero,
                  title: Text(
                    l10n.handoverLine(h.substituteName, h.primaryName),
                  ),
                  trailing: TextButton(
                    key: ValueKey('handover-end-${h.id}'),
                    onPressed: _busy
                        ? null
                        : () => _run(() => repo.endHandover(h.id)),
                    child: Text(
                      h.primaryStaffId == me
                          ? l10n.handoverTakeBack
                          : l10n.handoverEnd,
                    ),
                  ),
                ),
            const SizedBox(height: Spacing.spacing3),
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: Text(l10n.closeAction),
            ),
          ],
        ),
      ),
    );
  }
}
