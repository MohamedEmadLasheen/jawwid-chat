import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/error_presenter.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../l10n/app_localizations.dart';
import '../../profile/application/profile_controller.dart';
import '../../staff_groups/application/staff_group_grouping.dart';
import '../../staff_groups/data/staff_group_repository.dart';
import '../application/group_staff_providers.dart';

/// "Add a team member" in a student / family group's info: the group's supervisor searches every addable staff member
/// (any department) and brings one in, with a reason. Absent (not disabled) for everyone the server does not allow --
/// teachers, parents, staff not in charge of this group -- because the candidates call answers 403 for them.
class AddStaffToGroupTile extends ConsumerStatefulWidget {
  const AddStaffToGroupTile({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<AddStaffToGroupTile> createState() =>
      _AddStaffToGroupTileState();
}

class _AddStaffToGroupTileState extends ConsumerState<AddStaffToGroupTile> {
  bool _busy = false;

  Future<void> _add(List<StaffGroupPerson> people) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final picked = await showSearchablePicker<StaffGroupPerson>(
      context,
      title: l10n.addStaffToGroupPickerTitle,
      options: groupedPickerOptions(
        people,
        excludeIds: const {},
        teachersLabel: l10n.staffGroupTeachersHeading,
        otherStaffLabel: l10n.staffGroupOtherStaff,
      ),
    );
    if (picked == null || !mounted) return;
    final reason = await showDialog<String>(
      context: context,
      builder: (_) => _ReasonDialog(
        person: picked.value.name,
        initial: l10n.addStaffToGroupDefaultReason,
      ),
    );
    if (reason == null || reason.trim().isEmpty || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref
          .read(groupStaffRepositoryProvider)
          .addStaff(widget.conversationId, picked.value, reason: reason);
      ref.invalidate(conversationProfileProvider(widget.conversationId));
      ref.invalidate(addableStaffProvider(widget.conversationId));
    } catch (error) {
      // A 403 / 409 is a sentence, never a crash.
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            ErrorPresenter.present(asAppErrorOf(error), l10n).title,
          ),
        ),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final people = ref.watch(addableStaffProvider(widget.conversationId)).value;
    if (people == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return ListTile(
      key: const ValueKey('add-staff-to-group'),
      leading: const Icon(Icons.person_add_alt_1_outlined),
      title: Text(l10n.addStaffToGroupAction),
      enabled: !_busy,
      onTap: () => _add(people),
    );
  }
}

/// Owns its own controller, so it is disposed with the dialog and not while the dialog is still animating out.
class _ReasonDialog extends StatefulWidget {
  const _ReasonDialog({required this.person, required this.initial});

  final String person;
  final String initial;

  @override
  State<_ReasonDialog> createState() => _ReasonDialogState();
}

class _ReasonDialogState extends State<_ReasonDialog> {
  late final _controller = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return AlertDialog(
      title: Text(widget.person),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          TextField(
            controller: _controller,
            autofocus: true,
            maxLength: 200,
            decoration: InputDecoration(
              labelText: l10n.addStaffToGroupReasonLabel,
            ),
          ),
          Text(
            l10n.addStaffToGroupHint,
            style: Theme.of(context).textTheme.bodySmall,
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: Text(l10n.cancelAction),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, _controller.text.trim()),
          child: Text(l10n.addStaffToGroupConfirm),
        ),
      ],
    );
  }
}
