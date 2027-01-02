import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../chat_info/presentation/info_common.dart';
import '../data/family_ownership_repository.dart';

/// The family's sign-in / supervisor / Sales owner answer. A refusal leaves the section out, as on the web.
final familyOwnershipProvider = FutureProvider.autoDispose.family<FamilyOwnership, String>((ref, familyId) {
  ref.watch(principalIdProvider);
  return ref.watch(familyOwnershipRepositoryProvider).ownership(familyId);
});

/// Pick a supervisor (`assign` or `suggest`) or a Sales owner (`owner`) with the searchable picker, as a sheet.
/// Used by the section and by the family file's callout ("Assign a supervisor").
Future<void> openOwnershipChoice(BuildContext context, WidgetRef ref, FamilyOwnership o, String mode) async {
  final saved = await showInfoSheet<bool>(context, (_) => _ChooseSheet(ownership: o, mode: mode));
  if (saved == true) ref.invalidate(familyOwnershipProvider(o.familyId));
}

/// The Ownership section (the Admin Web's `OwnershipSection`): every button is one of the server's `can` answers,
/// each write is decided again by the server, and its refusal is shown as it worded it. Setting the sign-in
/// login is the contact screen's (`onSetSignIn`).
class ParentFileOwnership extends ConsumerWidget {
  const ParentFileOwnership({super.key, required this.familyId, required this.onSetSignIn});

  final String familyId;
  final VoidCallback onSetSignIn;

  Future<void> _choose(BuildContext context, WidgetRef ref, {required String mode, required FamilyOwnership o}) => openOwnershipChoice(context, ref, o, mode);

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final o = ref.watch(familyOwnershipProvider(familyId)).value;
    if (o == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    Widget row(String label, Widget value, {Key? key}) => Padding(
          key: key,
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing1),
          child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
            SizedBox(width: 110, child: Text(label, style: theme.textTheme.labelMedium?.copyWith(color: tokens.colorTextSecondary))),
            Expanded(child: value),
          ]),
        );
    return InfoSection(
      title: l10n.pfOwnership,
      children: [
        Card(
          key: const ValueKey('pf-ownership'),
          margin: EdgeInsets.zero,
          child: Padding(
            padding: const EdgeInsets.all(Spacing.spacing4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                row(l10n.pfSignIn, Text(o.hasSignIn ? l10n.pfHasSignIn : l10n.pfNoSignIn, key: const ValueKey('pf-own-signin'))),
                if (o.canSetSignIn) Align(alignment: AlignmentDirectional.centerStart, child: TextButton(key: const ValueKey('pf-own-set-signin'), onPressed: onSetSignIn, child: Text(l10n.pfSetSignIn))),
                row(
                  l10n.pfSupervisor,
                  Text(
                    [o.supervisorName ?? l10n.pfNone, if (o.needsSupervisor) l10n.pfNeedsSupervisor, if (o.needsSupervisor && o.suggestionName != null) l10n.pfSuggestedName(o.suggestionName!)].join(' · '),
                    key: const ValueKey('pf-own-supervisor'),
                  ),
                ),
                if (o.canAssignSupervisor)
                  Align(alignment: AlignmentDirectional.centerStart, child: TextButton(key: const ValueKey('pf-own-assign'), onPressed: () => _choose(context, ref, mode: 'assign', o: o), child: Text(l10n.pfChoose)))
                else if (o.canSuggestSupervisor)
                  Align(alignment: AlignmentDirectional.centerStart, child: TextButton(key: const ValueKey('pf-own-suggest'), onPressed: () => _choose(context, ref, mode: 'suggest', o: o), child: Text(l10n.pfSuggest))),
                row(l10n.pfSalesOwner, Text(o.salesOwnerName ?? l10n.pfNone, key: const ValueKey('pf-own-owner'))),
                if (o.canChangeSalesOwner)
                  Align(alignment: AlignmentDirectional.centerStart, child: TextButton(key: const ValueKey('pf-own-change-owner'), onPressed: () => _choose(context, ref, mode: 'owner', o: o), child: Text(l10n.pfChangeOwner))),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

/// Pick a person with the searchable picker; the Sales owner change also asks for a reason (the web's payload).
class _ChooseSheet extends ConsumerStatefulWidget {
  const _ChooseSheet({required this.ownership, required this.mode});

  final FamilyOwnership ownership;
  final String mode;

  @override
  ConsumerState<_ChooseSheet> createState() => _ChooseSheetState();
}

class _ChooseSheetState extends ConsumerState<_ChooseSheet> {
  StaffChoice? _chosen;
  final _reason = TextEditingController();
  bool _busy = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final o = widget.ownership;
    if (widget.mode != 'owner') {
      _chosen = o.supervisorChoices.where((c) => c.id == o.suggestionId).firstOrNull;
    }
  }

  @override
  void dispose() {
    _reason.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final owner = widget.mode == 'owner';
    final choices = owner ? widget.ownership.salesOwnerChoices : widget.ownership.supervisorChoices;
    final title = switch (widget.mode) { 'owner' => l10n.pfChangeOwner, 'suggest' => l10n.pfSuggest, _ => l10n.pfChoose };
    return SingleChildScrollView(
      padding: const EdgeInsets.all(Spacing.spacing4),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(title, style: Theme.of(context).textTheme.titleMedium),
          const SizedBox(height: Spacing.spacing3),
          OutlinedButton(
            key: const ValueKey('pf-own-pick'),
            onPressed: () async {
              final v = await showSearchablePicker<String>(
                context,
                title: owner ? l10n.pfSalesOwner : l10n.pfSupervisor,
                selected: _chosen?.id,
                options: [for (final c in choices) PickerOption(value: c.id, label: c.name)],
              );
              if (v != null) setState(() => _chosen = choices.firstWhere((c) => c.id == v.value));
            },
            child: Align(alignment: AlignmentDirectional.centerStart, child: Text(_chosen?.name ?? (owner ? l10n.pfSalesOwner : l10n.pfSupervisor))),
          ),
          if (owner) ...[
            const SizedBox(height: Spacing.spacing2),
            TextField(key: const ValueKey('pf-reason-field'), controller: _reason, maxLength: 500, minLines: 2, maxLines: 4, decoration: InputDecoration(labelText: l10n.pfReason)),
          ],
          if (_error != null) ...[const SizedBox(height: Spacing.spacing2), Text(_error!, key: const ValueKey('pf-sheet-error'), style: TextStyle(color: Theme.of(context).colorScheme.error))],
          const SizedBox(height: Spacing.spacing3),
          FilledButton(
            key: const ValueKey('pf-sheet-confirm'),
            onPressed: _busy || _chosen == null
                ? null
                : () async {
                    if (owner && _reason.text.trim().isEmpty) return setState(() => _error = l10n.pfReasonRequired);
                    setState(() {
                      _busy = true;
                      _error = null;
                    });
                    final repo = ref.read(familyOwnershipRepositoryProvider);
                    final familyId = widget.ownership.familyId;
                    try {
                      switch (widget.mode) {
                        case 'owner':
                          await repo.changeSalesOwner(familyId, staffId: _chosen!.id, reason: _reason.text);
                        case 'suggest':
                          await repo.suggestSupervisor(familyId, _chosen!.id);
                        default:
                          await repo.assignSupervisor(familyId, _chosen!.id);
                      }
                      if (context.mounted) Navigator.of(context).pop(true);
                    } catch (e) {
                      if (mounted) {
                        setState(() {
                          _busy = false;
                          _error = refusalText(e, l10n);
                        });
                      }
                    }
                  },
            child: Text(l10n.pfConfirm),
          ),
        ],
      ),
    );
  }
}
