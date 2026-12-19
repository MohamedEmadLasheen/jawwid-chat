import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/cairo_time.dart';
import '../../../shared/utils/clock_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../data/scheduled_message_repository.dart';
import '../domain/scheduled_message.dart';
import 'schedule_send_sheet.dart';

/// PD-81: "Scheduled messages" -- this chat's list of the signed-in person's own held messages: edit the
/// text or the time, send now, or cancel before it goes. A failed one says why and can be dismissed.
Future<void> showScheduledMessagesSheet(BuildContext context, {required String conversationId}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (_) => ScheduledMessagesSheet(conversationId: conversationId),
  );
}

String scheduledErrorMessage(L10n l10n, Object error) =>
    ErrorPresenter.present(error is AppError ? error : const AppError(AppErrorKind.unknown), l10n).title;

class ScheduledMessagesSheet extends ConsumerStatefulWidget {
  const ScheduledMessagesSheet({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ScheduledMessagesSheet> createState() => _ScheduledMessagesSheetState();
}

class _ScheduledMessagesSheetState extends ConsumerState<ScheduledMessagesSheet> {
  String? _error;

  void _refresh() => ref.invalidate(scheduledMessagesProvider(widget.conversationId));

  Future<void> _sendNow(ScheduledMessage m) async {
    final l10n = L10n.of(context);
    final repo = ref.read(scheduledMessageRepositoryProvider);
    ScheduledMessage? result;
    await _run(() async => result = await repo.sendNow(m.id), done: () => result?.status == ScheduledMessageStatus.held ? l10n.scheduledHeldNow : l10n.scheduledSentNow);
  }

  Future<void> _run(Future<void> Function() action, {String Function()? done}) async {
    final l10n = L10n.of(context);
    setState(() => _error = null);
    try {
      await action();
      final doneText = done?.call();
      if (doneText != null && mounted) {
        ScaffoldMessenger.maybeOf(context)
          ?..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(doneText)));
      }
    } catch (error) {
      if (mounted) setState(() => _error = scheduledErrorMessage(l10n, error));
    } finally {
      _refresh();
    }
  }

  Future<void> _edit(ScheduledMessage m) async {
    final repo = ref.read(scheduledMessageRepositoryProvider);
    final text = TextEditingController(text: m.body ?? '');
    final l10n = L10n.of(context);
    final saved = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.scheduledEditTitle),
        content: TextField(
          controller: text,
          autofocus: true,
          minLines: 1,
          maxLines: 6,
          decoration: InputDecoration(labelText: l10n.scheduledMessageLabel),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.of(dialogContext).pop(false), child: Text(l10n.cancelAction)),
          FilledButton(onPressed: () => Navigator.of(dialogContext).pop(true), child: Text(l10n.saveAction)),
        ],
      ),
    );
    final newText = text.text;
    text.dispose();
    if (saved != true || !mounted) return;
    final choice = await showScheduleSendSheet(
      context,
      preview: newText,
      initial: m.sendAt,
      initialRespectQuietHours: m.respectQuietHours,
    );
    if (choice == null || !mounted) return;
    await _run(
      () => repo.edit(
        m.id,
        body: newText != (m.body ?? '') ? newText : null,
        sendAt: choice.sendAt != m.sendAt ? choice.sendAt : null,
        respectQuietHours: choice.respectQuietHours != m.respectQuietHours ? choice.respectQuietHours : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final repo = ref.watch(scheduledMessageRepositoryProvider);
    final items = ref.watch(scheduledMessagesProvider(widget.conversationId));

    return ConstrainedBox(
      constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.8),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing3),
            child: Text(l10n.scheduledListTitle, style: theme.textTheme.titleLarge),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
              child: Text(_error!, style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorStatusDangerFg)),
            ),
          Flexible(
            child: items.when(
              loading: () => const Padding(
                padding: EdgeInsets.all(Spacing.spacing6),
                child: Center(child: CircularProgressIndicator()),
              ),
              error: (e, _) => Padding(
                padding: const EdgeInsets.all(Spacing.spacing5),
                child: Text(scheduledErrorMessage(l10n, e)),
              ),
              data: (list) => list.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.all(Spacing.spacing5),
                      child: Text(l10n.scheduledListEmpty),
                    )
                  : ListView.separated(
                      shrinkWrap: true,
                      itemCount: list.length,
                      separatorBuilder: (_, _) => const Divider(height: 1),
                      itemBuilder: (context, i) => _Row(
                        message: list[i],
                        onEdit: () => _edit(list[i]),
                        onSendNow: () => _sendNow(list[i]),
                        onCancel: () => _run(() => repo.cancel(list[i].id)),
                      ),
                    ),
            ),
          ),
          const SizedBox(height: Spacing.spacing3),
        ],
      ),
    );
  }
}

class _Row extends StatelessWidget {
  const _Row({required this.message, required this.onEdit, required this.onSendNow, required this.onCancel});

  final ScheduledMessage message;
  final VoidCallback onEdit;
  final VoidCallback onSendNow;
  final VoidCallback onCancel;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final cairo = CairoTime.view(message.sendAt);
    final material = MaterialLocalizations.of(context);
    final when = '${material.formatMediumDate(cairo)} '
        '${formatClockTime(context, TimeOfDay(hour: cairo.hour, minute: cairo.minute))}';
    final body = message.body;
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5, vertical: Spacing.spacing3),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(l10n.scheduledWhen(when), style: theme.textTheme.labelLarge),
          if (body != null && body.isNotEmpty) ContentText(body, maxLines: 4, overflow: TextOverflow.ellipsis),
          if (message.attachmentCount > 0) Text(l10n.scheduledAttachments(message.attachmentCount), style: theme.textTheme.bodySmall),
          if (message.waitsForQuietHours) Text(l10n.scheduledWaitsQuiet, style: theme.textTheme.bodySmall),
          if (message.isFailed)
            Text(
              message.failureCode == 'COMM.SCHEDULED_MESSAGE_MISSED' ? l10n.scheduledMissed : l10n.scheduledFailed,
              style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorStatusDangerFg),
            ),
          Wrap(
            spacing: Spacing.spacing2,
            children: [
              if (message.isWaiting) ...[
                TextButton(onPressed: onEdit, child: Text(l10n.scheduledEdit)),
                TextButton(onPressed: onSendNow, child: Text(l10n.scheduledSendNow)),
              ],
              if (message.isWaiting || message.isFailed)
                TextButton(onPressed: onCancel, child: Text(message.isFailed ? l10n.scheduledDismiss : l10n.scheduledCancel)),
            ],
          ),
        ],
      ),
    );
  }
}
