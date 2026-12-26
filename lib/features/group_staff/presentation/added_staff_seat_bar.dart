import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../application/group_staff_providers.dart';

/// The bar over the composer for a staff member a supervisor brought into this group: members can see them, they may
/// write, and "Leave group" is there at any time. Only shown when the server says the viewer holds an `added` seat.
class AddedStaffSeatBar extends ConsumerStatefulWidget {
  const AddedStaffSeatBar({
    super.key,
    required this.conversationId,
    this.onLeft,
  });

  final String conversationId;

  /// Overridable so a test can observe leaving without a router.
  final VoidCallback? onLeft;

  @override
  ConsumerState<AddedStaffSeatBar> createState() => _AddedStaffSeatBarState();
}

class _AddedStaffSeatBarState extends ConsumerState<AddedStaffSeatBar> {
  bool _busy = false;

  Future<void> _leave() async {
    final l10n = L10n.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (dialog) => AlertDialog(
        content: Text(l10n.leaveAddedGroupConfirm),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialog, false),
            child: Text(l10n.cancelAction),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(dialog, true),
            child: Text(l10n.leaveAddedGroupAction),
          ),
        ],
      ),
    );
    if (ok != true || !mounted) return;
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await ref.read(groupStaffRepositoryProvider).leave(widget.conversationId);
      unawaited(ref.read(conversationsControllerProvider.notifier).refresh());
      if (!mounted) return;
      final done = widget.onLeft;
      if (done != null) {
        done();
      } else {
        context.go(Routes.chats);
      }
    } catch (error) {
      messenger.showSnackBar(
        SnackBar(
          content: Text(
            ErrorPresenter.present(asAppErrorOf(error), l10n).title,
          ),
        ),
      );
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Container(
      key: const ValueKey('added-staff-seat-bar'),
      width: double.infinity,
      color: tokens.colorStatusInfoBg,
      padding: const EdgeInsets.symmetric(
        horizontal: Spacing.spacing5,
        vertical: Spacing.spacing2,
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              l10n.addedStaffSeatBar,
              style: theme.textTheme.bodySmall,
            ),
          ),
          const SizedBox(width: Spacing.spacing2),
          TextButton(
            key: const ValueKey('leave-added-group'),
            onPressed: _busy ? null : _leave,
            child: Text(l10n.leaveAddedGroupAction),
          ),
        ],
      ),
    );
  }
}
