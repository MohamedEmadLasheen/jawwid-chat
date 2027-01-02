import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../new_chat/application/new_chat_providers.dart';
import '../application/group_staff_providers.dart';

/// PD-35 (SeatParts.tsx SeatBar): the bar over the composer of a chat the viewer joined by choice, a teacher's
/// supervisor who took a seat in a student's group: a reminder that members see them, and the way out. Shown only
/// when the server says the viewer holds an open seat (`viewerState.seat`); a refusal is shown as the server worded it.
class SupervisionSeatBar extends ConsumerStatefulWidget {
  const SupervisionSeatBar({super.key, required this.conversationId, this.onLeft});

  final String conversationId;

  /// Overridable so a test can observe leaving without a router.
  final VoidCallback? onLeft;

  @override
  ConsumerState<SupervisionSeatBar> createState() => _SupervisionSeatBarState();
}

class _SupervisionSeatBarState extends ConsumerState<SupervisionSeatBar> {
  bool _busy = false;

  Future<void> _leave() async {
    final l10n = L10n.of(context);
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
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    return Container(
      key: const ValueKey('supervision-seat-bar'),
      width: double.infinity,
      color: tokens.colorStatusInfoBg,
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing2),
      child: Row(
        children: [
          Expanded(child: Text(l10n.supervisionSeatBar, style: Theme.of(context).textTheme.bodySmall)),
          const SizedBox(width: Spacing.spacing2),
          TextButton(
            key: const ValueKey('leave-supervision-seat'),
            onPressed: _busy ? null : _leave,
            child: Text(l10n.supervisionSeatLeave),
          ),
        ],
      ),
    );
  }
}
