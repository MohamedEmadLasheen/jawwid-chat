import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../new_chat/application/new_chat_providers.dart';
import '../application/staff_group_grouping.dart';
import '../application/staff_groups_providers.dart';
import '../data/staff_group_repository.dart';

/// "جروب جديد": a name and the people, then Create. Staff only: the screen refuses to render for anyone else, so a
/// deep link by a teacher or a parent, or with the flag off, shows nothing of it.
class NewStaffGroupScreen extends ConsumerStatefulWidget {
  const NewStaffGroupScreen({super.key, this.onCreated});

  /// Overridable so a test can observe the result without a router.
  final void Function(String conversationId)? onCreated;

  @override
  ConsumerState<NewStaffGroupScreen> createState() => _NewStaffGroupScreenState();
}

class _NewStaffGroupScreenState extends ConsumerState<NewStaffGroupScreen> {
  final _name = TextEditingController();
  final _chosen = <StaffGroupPerson>[];
  List<StaffGroupPerson>? _candidates;
  bool _busy = false;
  String? _error;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<void> _addPeople() async {
    final l10n = L10n.of(context);
    try {
      _candidates ??= await ref.read(staffGroupRepositoryProvider).candidates();
    } catch (error) {
      if (mounted) setState(() => _error = ErrorPresenter.present(asAppErrorOf(error), l10n).title);
      return;
    }
    if (!mounted) return;
    final options = groupedPickerOptions(
      _candidates!,
      excludeIds: {for (final p in _chosen) p.actorId},
      teachersLabel: l10n.staffGroupTeachersHeading,
      otherStaffLabel: l10n.staffGroupOtherStaff,
    );
    final picked = await showSearchablePicker<StaffGroupPerson>(
      context,
      title: l10n.staffGroupPickerTitle,
      options: options,
    );
    if (picked != null && mounted) setState(() => _chosen.add(picked.value));
  }

  Future<void> _create() async {
    final l10n = L10n.of(context);
    if (_name.text.trim().isEmpty) {
      setState(() => _error = l10n.staffGroupNameRequired);
      return;
    }
    if (_chosen.isEmpty) {
      setState(() => _error = l10n.staffGroupNeedMembers);
      return;
    }
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final created = await ref
          .read(staffGroupRepositoryProvider)
          .create(title: _name.text, members: List.of(_chosen));
      unawaited(ref.read(conversationsControllerProvider.notifier).refresh());
      if (!mounted) return;
      final done = widget.onCreated;
      if (done != null) {
        done(created.id);
      } else {
        context.pushReplacement(Routes.conversation(created.id));
      }
    } catch (error) {
      if (mounted) {
        setState(() {
          _busy = false;
          _error = refusalText(error, l10n);
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    // Never rendered for a teacher, a parent, or with the flag off.
    if (!ref.watch(canCreateStaffGroupProvider)) {
      return Scaffold(appBar: AppBar(), body: const SizedBox.shrink());
    }

    return Scaffold(
      appBar: AppBar(title: Text(l10n.staffGroupNew)),
      body: ListView(
        padding: const EdgeInsets.all(Spacing.spacing5),
        children: [
          TextField(
            controller: _name,
            textInputAction: TextInputAction.next,
            maxLength: 100,
            decoration: InputDecoration(labelText: l10n.staffGroupNameLabel),
          ),
          const SizedBox(height: Spacing.spacing4),
          Wrap(
            spacing: Spacing.spacing2,
            runSpacing: Spacing.spacing2,
            children: [
              for (final p in _chosen)
                InputChip(
                  label: Text(p.name),
                  onDeleted: _busy ? null : () => setState(() => _chosen.remove(p)),
                ),
            ],
          ),
          const SizedBox(height: Spacing.spacing3),
          Align(
            alignment: AlignmentDirectional.centerStart,
            child: OutlinedButton.icon(
              onPressed: _busy ? null : _addPeople,
              icon: const Icon(Icons.person_add_alt_1_outlined),
              label: Text(l10n.staffGroupAddPeople),
            ),
          ),
          if (_error != null) ...[
            const SizedBox(height: Spacing.spacing3),
            Text(_error!, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ],
          const SizedBox(height: Spacing.spacing5),
          FilledButton(
            onPressed: _busy ? null : _create,
            child: Text(l10n.staffGroupCreate),
          ),
        ],
      ),
    );
  }
}
