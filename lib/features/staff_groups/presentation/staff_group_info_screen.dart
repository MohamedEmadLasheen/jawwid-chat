import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/providers.dart';
import '../../../app/router.dart';
import '../../../core/data/repositories.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../messages/presentation/chat_screen_route.dart';
import '../../new_chat/application/new_chat_providers.dart';
import '../application/staff_group_grouping.dart';
import '../application/staff_groups_providers.dart';
import '../data/staff_group_repository.dart';

final staffGroupInfoProvider = FutureProvider.autoDispose.family<StudentGroup, String>(
  (ref, conversationId) => ref.watch(groupRepositoryProvider).group(conversationId),
);

/// Group info for a staff group: the members; for the group admin (and the super admin) rename, add and remove;
/// for any member, leave. The server enforces every one of these: the buttons only reflect what it will accept.
class StaffGroupInfoScreen extends ConsumerStatefulWidget {
  const StaffGroupInfoScreen({super.key, required this.conversationId, this.onLeft});

  final String conversationId;

  /// Overridable so a test can observe leaving without a router.
  final VoidCallback? onLeft;

  @override
  ConsumerState<StaffGroupInfoScreen> createState() => _StaffGroupInfoScreenState();
}

class _StaffGroupInfoScreenState extends ConsumerState<StaffGroupInfoScreen> {
  bool _busy = false;

  StaffGroupRepository get _repo => ref.read(staffGroupRepositoryProvider);

  Future<void> _run(Future<void> Function() action, {bool refreshList = false}) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await action();
      ref.invalidate(staffGroupInfoProvider(widget.conversationId));
      ref.invalidate(conversationRouteProvider(widget.conversationId));
      if (refreshList) unawaited(ref.read(conversationsControllerProvider.notifier).refresh());
    } catch (error) {
      // The server's own sentence for a refusal, not a generic failure.
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _rename(String current) async {
    final value = await showDialog<String>(
      context: context,
      builder: (_) => _RenameDialog(current: current),
    );
    if (value == null || value.isEmpty || value == current || !mounted) return;
    await _run(() => _repo.rename(widget.conversationId, value), refreshList: true);
  }

  Future<void> _add(StudentGroup group) async {
    final l10n = L10n.of(context);
    List<StaffGroupPerson> people;
    try {
      people = await _repo.candidates();
    } catch (error) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(ErrorPresenter.present(asAppErrorOf(error), l10n).title)));
      return;
    }
    if (!mounted) return;
    final picked = await showSearchablePicker<StaffGroupPerson>(
      context,
      title: l10n.staffGroupPickerTitle,
      options: groupedPickerOptions(
        people,
        excludeIds: {for (final m in group.members) m.id},
        teachersLabel: l10n.staffGroupTeachersHeading,
        otherStaffLabel: l10n.staffGroupOtherStaff,
      ),
    );
    if (picked == null || !mounted) return;
    await _run(() => _repo.addMember(widget.conversationId, picked.value));
  }

  Future<void> _remove(GroupMember member) async {
    final l10n = L10n.of(context);
    final kind = member.actorKind;
    if (kind != 'staff' && kind != 'teacher') return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        content: Text(l10n.staffGroupRemoveConfirm(member.displayName)),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancelAction)),
          FilledButton(onPressed: () => Navigator.pop(dialog, true), child: Text(l10n.staffGroupRemoveMember)),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final person = StaffGroupPerson(actorId: member.id, actorKind: kind!, name: member.displayName);
    await _run(() => _repo.removeMember(widget.conversationId, person));
  }

  Future<void> _leave() async {
    final l10n = L10n.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        content: Text(l10n.staffGroupLeaveConfirm),
        actions: [
          TextButton(onPressed: () => Navigator.pop(dialog, false), child: Text(l10n.cancelAction)),
          FilledButton(onPressed: () => Navigator.pop(dialog, true), child: Text(l10n.staffGroupLeave)),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await _repo.leave(widget.conversationId);
      unawaited(ref.read(conversationsControllerProvider.notifier).refresh());
      if (!mounted) return;
      final done = widget.onLeft;
      if (done != null) {
        done();
      } else {
        context.go(Routes.chats);
      }
    } catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    // Nothing of the feature with the flag off.
    final enabled = ref.watch(staffGroupsEnabledProvider).value ?? false;
    if (!enabled) return Scaffold(appBar: AppBar(), body: const SizedBox.shrink());

    final state = ref.watch(staffGroupInfoProvider(widget.conversationId));
    final me = ref.watch(viewerActorIdProvider)?.call();
    final superAdmin = ref.watch(isSuperAdminProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.staffGroupInfoTitle)),
      body: switch (state) {
        AsyncLoading() => const JawwidLoadingView(),
        AsyncError(:final error) => JawwidErrorView(
            title: ErrorPresenter.present(asAppErrorOf(error), l10n).title,
            body: ErrorPresenter.present(asAppErrorOf(error), l10n).body,
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(staffGroupInfoProvider(widget.conversationId)),
          ),
        AsyncData(:final value) => _body(context, l10n, value, me, superAdmin),
      },
    );
  }

  Widget _body(BuildContext context, L10n l10n, StudentGroup group, String? me, bool superAdmin) {
    final mine = group.members.where((m) => m.id == me).firstOrNull;
    final canManage = superAdmin || (mine?.isGroupAdmin ?? false);
    final title = group.learner.displayName;

    return ListView(
      children: [
        Padding(
          padding: const EdgeInsets.all(Spacing.spacing5),
          child: Row(
            children: [
              JawwidAvatar(displayName: title, size: Sizes.avatarLg),
              const SizedBox(width: Spacing.spacing4),
              Expanded(child: Text(title, style: Theme.of(context).textTheme.titleLarge)),
              if (canManage)
                IconButton(
                  tooltip: l10n.staffGroupRename,
                  icon: const Icon(Icons.edit_outlined),
                  onPressed: _busy ? null : () => _rename(title),
                ),
            ],
          ),
        ),
        const Divider(height: 1),
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing4, Spacing.spacing5, Spacing.spacing2),
          child: Text(l10n.staffGroupMembersHeading(group.members.length), style: Theme.of(context).textTheme.titleSmall),
        ),
        if (canManage)
          ListTile(
            leading: const Icon(Icons.person_add_alt_1_outlined),
            title: Text(l10n.staffGroupAddPeople),
            enabled: !_busy,
            onTap: () => _add(group),
          ),
        for (final m in group.members)
          ListTile(
            leading: JawwidAvatar(displayName: m.displayName, imageUrl: m.avatarUrl),
            title: Text(m.displayName),
            subtitle: m.isGroupAdmin ? Text(l10n.staffGroupAdminBadge) : null,
            trailing: canManage && m.id != me && (m.actorKind == 'staff' || m.actorKind == 'teacher')
                ? IconButton(
                    tooltip: l10n.staffGroupRemoveMember,
                    icon: const Icon(Icons.person_remove_outlined),
                    onPressed: _busy ? null : () => _remove(m),
                  )
                : null,
          ),
        const Divider(height: 1),
        ListTile(
          leading: Icon(Icons.logout, color: Theme.of(context).colorScheme.error),
          title: Text(
            l10n.staffGroupLeave,
            style: TextStyle(color: Theme.of(context).colorScheme.error),
          ),
          enabled: !_busy,
          onTap: _leave,
        ),
      ],
    );
  }
}

/// Owns its own controller, so it is disposed with the dialog and not while the dialog is still animating out.
class _RenameDialog extends StatefulWidget {
  const _RenameDialog({required this.current});

  final String current;

  @override
  State<_RenameDialog> createState() => _RenameDialogState();
}

class _RenameDialogState extends State<_RenameDialog> {
  late final _controller = TextEditingController(text: widget.current);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return AlertDialog(
      title: Text(l10n.staffGroupRename),
      content: TextField(
        controller: _controller,
        autofocus: true,
        maxLength: 100,
        decoration: InputDecoration(labelText: l10n.staffGroupNameLabel),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(l10n.cancelAction)),
        FilledButton(
          onPressed: () => Navigator.pop(context, _controller.text.trim()),
          child: Text(l10n.saveAction),
        ),
      ],
    );
  }
}
