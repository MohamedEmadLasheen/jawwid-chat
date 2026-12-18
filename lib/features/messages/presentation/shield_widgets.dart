import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/data/repositories.dart';
import '../../../core/data/wire/wire_vocab.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/legal/legal_links.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/text_direction.dart';
import '../application/messages_controller.dart';
import 'chat_screen_route.dart';

/// PD-79: the line under a sender's own held or refused message. The wording is the server's
/// (`shield.notice`); the localized fallback is used only when it is empty.
class ShieldNoticeLine extends StatelessWidget {
  const ShieldNoticeLine({super.key, required this.shield, required this.stamp});

  final MessageShield shield;

  /// The message time, shown beside the clock so the bubble still says when it was written.
  final String stamp;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final muted = theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant);
    final text = shield.notice.isNotEmpty
        ? shield.notice
        : shield.isHeld
            ? l10n.shieldHeldFallback
            : l10n.shieldRefusedFallback;
    return Column(
      key: const ValueKey('shield-notice'),
      crossAxisAlignment: CrossAxisAlignment.start,
      mainAxisSize: MainAxisSize.min,
      children: [
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(stamp, style: muted),
            const SizedBox(width: Spacing.spacing2),
            // A clock, never a tick: nothing has been delivered.
            Icon(shield.isHeld ? Icons.schedule : Icons.block, size: 14, color: theme.colorScheme.onSurfaceVariant),
          ],
        ),
        const SizedBox(height: Spacing.spacing1),
        ContentText(
          text,
          style: muted?.copyWith(color: shield.isHeld ? theme.colorScheme.onSurfaceVariant : theme.colorScheme.error),
        ),
      ],
    );
  }
}

/// PD-79: under a held message, for staff: "Send / Reject / Reject with warning".
///
/// Disabled while a request is in flight. On `409 COMM.SHIELD_DECIDED` somebody else decided
/// first: the thread is reloaded and shows the real state. After a decision the result is shown
/// in place of the buttons.
class ShieldDecisionBar extends ConsumerStatefulWidget {
  const ShieldDecisionBar({super.key, required this.message});

  final Message message;

  @override
  ConsumerState<ShieldDecisionBar> createState() => _ShieldDecisionBarState();
}

class _ShieldDecisionBarState extends ConsumerState<ShieldDecisionBar> {
  bool _busy = false;
  ShieldOutcome? _outcome;
  String? _error;

  Future<void> _decide(ShieldDecision decision) async {
    final messageId = widget.message.id;
    if (_busy || messageId == null) return;
    final conversationId = widget.message.conversationId;
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      final outcome = await ref.read(shieldRepositoryProvider).decide(
            conversationId: conversationId,
            messageId: messageId,
            decision: decision,
          );
      if (!mounted) return;
      setState(() {
        _busy = false;
        _outcome = outcome;
      });
      unawaited(ref.read(messagesControllerProvider(conversationId).notifier).loadInitial());
    } on AppError catch (error) {
      if (!mounted) return;
      final decided = error.code == WireErrors.shieldDecided;
      setState(() {
        _busy = false;
        _error = decided ? l10n.shieldAlreadyDecided : l10n.shieldDecideFailed;
      });
      if (decided) {
        unawaited(ref.read(messagesControllerProvider(conversationId).notifier).loadInitial());
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final outcome = _outcome;
    if (outcome != null) {
      return Padding(
        padding: const EdgeInsets.only(top: Spacing.spacing2),
        child: Text(
          switch (outcome) {
            ShieldOutcome.released => l10n.shieldStatusReleased,
            ShieldOutcome.rejected => l10n.shieldStatusRejected,
            ShieldOutcome.rejectedWarned => l10n.shieldStatusRejectedWarned,
          },
          key: const ValueKey('shield-status'),
          style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700),
        ),
      );
    }
    final enabled = !_busy;
    return Padding(
      padding: const EdgeInsets.only(top: Spacing.spacing2),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Wrap(
            spacing: Spacing.spacing2,
            runSpacing: Spacing.spacing1,
            children: [
              FilledButton(
                key: const ValueKey('shield-release'),
                onPressed: enabled ? () => unawaited(_decide(ShieldDecision.release)) : null,
                child: Text(l10n.shieldActionSend),
              ),
              OutlinedButton(
                key: const ValueKey('shield-reject'),
                onPressed: enabled ? () => unawaited(_decide(ShieldDecision.reject)) : null,
                child: Text(l10n.shieldActionReject),
              ),
              OutlinedButton(
                key: const ValueKey('shield-reject-warn'),
                onPressed: enabled ? () => unawaited(_decide(ShieldDecision.rejectWarn)) : null,
                child: Text(l10n.shieldActionRejectWarn),
              ),
            ],
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing1),
              child: Text(
                _error!,
                key: const ValueKey('shield-error'),
                style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.error),
              ),
            ),
        ],
      ),
    );
  }
}

/// PD-79: the lesson link pinned at the top of a family/lesson chat. Tap opens it, long-press
/// copies it. Nothing when the conversation has no link.
class LessonLinkBar extends ConsumerWidget {
  const LessonLinkBar({super.key, required this.link});

  final LessonLink? link;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final value = link;
    if (value == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final theme = Theme.of(context);
    final messenger = ScaffoldMessenger.maybeOf(context);

    Future<void> open() async {
      final uri = Uri.tryParse(value.url);
      var ok = false;
      if (uri != null && uri.hasScheme) {
        try {
          ok = await ref.read(legalLinkOpenerProvider)(uri);
        } on Object {
          ok = false;
        }
      }
      if (!ok) messenger?.showSnackBar(SnackBar(content: Text(l10n.lessonLinkOpenFailed)));
    }

    Future<void> copy() async {
      await Clipboard.setData(ClipboardData(text: value.url));
      messenger?.showSnackBar(SnackBar(content: Text(l10n.lessonLinkCopied)));
    }

    return Material(
      key: const ValueKey('lesson-link-bar'),
      color: tokens.colorBrandSubtle,
      child: InkWell(
        onTap: () => unawaited(open()),
        onLongPress: () => unawaited(copy()),
        child: Semantics(
          button: true,
          label: value.label,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing2),
            child: Row(
              children: [
                Icon(Icons.videocam_outlined, size: 18, color: theme.colorScheme.primary),
                const SizedBox(width: Spacing.spacing2),
                Expanded(
                  child: ContentText(
                    value.label,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: theme.textTheme.labelLarge?.copyWith(color: theme.colorScheme.primary),
                  ),
                ),
                Icon(Icons.open_in_new, size: 16, color: theme.colorScheme.primary),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// PD-79, staff only: set this chat's own lesson link, or clear it back to the organization's.
Future<void> editLessonLink(BuildContext context, WidgetRef ref, Conversation conversation) async {
  final l10n = L10n.of(context);
  final controller = TextEditingController(text: conversation.lessonLink?.overridden == true ? conversation.lessonLink!.url : '');
  // `null` = cancelled; empty string = back to the organization's link.
  final result = await showDialog<String>(
    context: context,
    builder: (dialog) => AlertDialog(
      title: Text(l10n.lessonLinkOverrideAction),
      content: TextField(
        key: const ValueKey('lesson-link-field'),
        controller: controller,
        keyboardType: TextInputType.url,
        textDirection: TextDirection.ltr,
        decoration: InputDecoration(hintText: l10n.lessonLinkOverrideHint),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(dialog), child: Text(l10n.cancelAction)),
        TextButton(
          key: const ValueKey('lesson-link-reset'),
          onPressed: () => Navigator.pop(dialog, ''),
          child: Text(l10n.lessonLinkOverrideReset),
        ),
        FilledButton(
          key: const ValueKey('lesson-link-save'),
          onPressed: () => Navigator.pop(dialog, controller.text.trim()),
          child: Text(l10n.saveAction),
        ),
      ],
    ),
  );
  if (result == null || !context.mounted) return;
  final messenger = ScaffoldMessenger.maybeOf(context);
  try {
    await ref.read(shieldRepositoryProvider).setLessonLink(
          conversationId: conversation.id,
          url: result.isEmpty ? null : result,
        );
    ref.invalidate(conversationRouteProvider(conversation.id));
  } on AppError {
    messenger?.showSnackBar(SnackBar(content: Text(l10n.lessonLinkSaveFailed)));
  }
}
