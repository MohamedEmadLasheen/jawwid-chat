import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../../../shared/utils/text_direction.dart';
import '../../whiteboards/application/board_export.dart'
    show ExportOutcome, exportSaverProvider;
import '../data/chat_record_repository.dart';

/// Export a chat (web `ExportDialog`; owner decisions 2026-10-20): the super admin's alone, as a .zip of the transcript
/// and the media. The server refuses everyone else and logs every export before a byte leaves; this dialog says both
/// before it starts, and a refusal is shown in the server's own words.
///
/// Returns true when the file was saved or shared.
Future<bool> showExportChatDialog(
  BuildContext context, {
  required String conversationId,
}) async {
  final done = await showDialog<bool>(
    context: context,
    useRootNavigator: true,
    builder: (_) => ExportChatDialog(conversationId: conversationId),
  );
  return done ?? false;
}

class ExportChatDialog extends ConsumerStatefulWidget {
  const ExportChatDialog({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ExportChatDialog> createState() => _ExportChatDialogState();
}

class _ExportChatDialogState extends ConsumerState<ExportChatDialog> {
  bool _working = false;
  String? _error;

  Future<void> _run() async {
    final l10n = L10n.of(context);
    setState(() {
      _working = true;
      _error = null;
    });
    try {
      final file = await ref
          .read(chatRecordRepositoryProvider)
          .export(widget.conversationId);
      final outcome = await ref.read(exportSaverProvider)(
        file.bytes,
        file.fileName,
        'application/zip',
      );
      if (!mounted) return;
      switch (outcome) {
        case ExportOutcome.saved:
          Navigator.of(context).pop(true);
          return;
        case ExportOutcome.cancelled:
          setState(() => _working = false);
        default:
          setState(() {
            _working = false;
            _error = l10n.exportChatFailed;
          });
      }
    } on AppError catch (error) {
      if (!mounted) return;
      setState(() {
        _working = false;
        _error = ErrorPresenter.present(error, l10n).body;
      });
    } on Object {
      if (!mounted) return;
      setState(() {
        _working = false;
        _error = l10n.exportChatFailed;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return AlertDialog(
      key: const ValueKey('export-chat-dialog'),
      title: Text(l10n.exportChatAction),
      content: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(l10n.exportChatBody),
            const SizedBox(height: Spacing.spacing3),
            Text(l10n.exportChatLogged, style: theme.textTheme.bodySmall),
            if (_error != null) ...[
              const SizedBox(height: Spacing.spacing3),
              Text(
                _error!,
                key: const ValueKey('export-chat-error'),
                style: TextStyle(color: theme.colorScheme.error),
              ),
            ],
          ],
        ),
      ),
      actions: [
        TextButton(
          onPressed: _working ? null : () => Navigator.of(context).pop(false),
          child: Text(MaterialLocalizations.of(context).cancelButtonLabel),
        ),
        FilledButton(
          key: const ValueKey('export-chat-confirm'),
          onPressed: _working ? null : _run,
          child: Text(
            _working ? l10n.exportChatWorking : l10n.exportChatConfirm,
          ),
        ),
      ],
    );
  }
}

/// The full record of one conversation (web `FullRecordSheet`), for the super admin only: what the inspection read holds
/// that the chat does not show -- messages a moderator rejected, messages someone deleted only for themselves, and every
/// internal note -- each tagged. Read-only.
Future<void> showFullRecordSheet(
  BuildContext context, {
  required String conversationId,
}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => FractionallySizedBox(
      heightFactor: 0.92,
      child: FullRecordSheet(conversationId: conversationId),
    ),
  );
}

final _fullRecordProvider = FutureProvider.autoDispose
    .family<List<RecordedMessage>, String>((ref, conversationId) {
      ref.watch(principalIdProvider);
      return ref.watch(chatRecordRepositoryProvider).fullRecord(conversationId);
    });

class FullRecordSheet extends ConsumerWidget {
  const FullRecordSheet({super.key, required this.conversationId});

  final String conversationId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final record = ref.watch(_fullRecordProvider(conversationId));
    return SafeArea(
      child: Column(
        key: const ValueKey('full-record-sheet'),
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing5,
              vertical: Spacing.spacing2,
            ),
            child: Semantics(
              header: true,
              child: Text(
                l10n.fullRecordTitle,
                style: theme.textTheme.titleMedium,
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
            child: Text(l10n.fullRecordHint, style: theme.textTheme.bodySmall),
          ),
          const Divider(),
          Expanded(
            child: record.when(
              loading: () => const JawwidLoadingView(),
              error: (error, _) {
                final message = ErrorPresenter.present(
                  asAppErrorOf(error),
                  l10n,
                );
                return JawwidErrorView(
                  title: message.title,
                  body: message.body,
                  retryLabel: l10n.retryAction,
                  onRetry: () =>
                      ref.invalidate(_fullRecordProvider(conversationId)),
                );
              },
              data: (rows) => rows.isEmpty
                  ? JawwidEmptyView(
                      title: l10n.fullRecordEmpty,
                      body: '',
                      icon: Icons.chat_bubble_outline,
                    )
                  : ListView(
                      padding: const EdgeInsets.all(Spacing.spacing4),
                      children: [
                        if (rows.length >= ChatRecordRepository.recordLimit)
                          Padding(
                            padding: const EdgeInsets.only(
                              bottom: Spacing.spacing3,
                            ),
                            child: Text(
                              l10n.fullRecordLatest(
                                ChatRecordRepository.recordLimit,
                              ),
                              style: theme.textTheme.bodySmall,
                            ),
                          ),
                        for (final m in rows) RecordedMessageTile(message: m),
                      ],
                    ),
            ),
          ),
        ],
      ),
    );
  }
}

/// One message of the record, with its author, its tags (internal note, awaiting approval, rejected, deleted) and time.
class RecordedMessageTile extends StatelessWidget {
  const RecordedMessageTile({super.key, required this.message});

  final RecordedMessage message;

  static String kindLabel(L10n l10n, String kind) => switch (kind) {
    'contact' => l10n.fullRecordKindFamily,
    'teacher' => l10n.fullRecordKindTeacher,
    'staff' => l10n.fullRecordKindStaff,
    'system' => l10n.fullRecordKindSystem,
    _ => kind,
  };

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tags = <String>[
      if (message.isInternal) l10n.internalNoteLabel,
      if (message.moderation == 'pending') l10n.fullRecordAwaiting,
      if (message.moderation == 'rejected') l10n.fullRecordRejected,
    ];
    final time = formatClockTime(context, TimeOfDay.fromDateTime(message.createdAt.toLocal()));
    return Card(
      margin: const EdgeInsets.only(bottom: Spacing.spacing2),
      child: Padding(
        padding: const EdgeInsets.all(Spacing.spacing3),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Flexible(
                  child: ContentText(
                    '${message.authorName ?? l10n.fullRecordUnknownAuthor} · ${kindLabel(l10n, message.authorKind)}',
                    style: theme.textTheme.labelMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ],
            ),
            if (message.deleted)
              Text(
                l10n.fullRecordDeleted,
                style: theme.textTheme.bodyMedium?.copyWith(
                  fontStyle: FontStyle.italic,
                ),
              )
            else ...[
              if (message.attachments > 0)
                Text(
                  l10n.fullRecordAttachments(message.attachments),
                  style: theme.textTheme.labelSmall,
                ),
              if (message.body != null && message.body!.isNotEmpty)
                ContentText(message.body!),
            ],
            const SizedBox(height: Spacing.spacing1),
            Text(
              [...tags, time].join(' · '),
              style: theme.textTheme.labelSmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
