import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/text_direction.dart';
import '../application/drafts_controller.dart';
import '../application/messages_controller.dart';
import '../data/message_draft_repository.dart';

/// PD-95: a colleague's shared draft in this chat, above the message box (staff only; the server never hands one to
/// a teacher or a parent, so there is nothing to hide here). "مسودة من اسم-الكاتب", what it holds, and three buttons:
/// send (as me, once), edit (the same draft, for everyone) and delete (after a short confirmation, for everyone).
/// My own message box is not touched. Several drafts: one compact row each, in a strip that scrolls instead of
/// growing over the messages.
class ColleagueDraftsStrip extends ConsumerStatefulWidget {
  const ColleagueDraftsStrip({super.key, required this.conversationId});

  final String conversationId;

  @override
  ConsumerState<ColleagueDraftsStrip> createState() => _ColleagueDraftsStripState();
}

class _ColleagueDraftsStripState extends ConsumerState<ColleagueDraftsStrip> {
  /// Drafts with a button press still being answered: a second press (or tap) does nothing.
  final _busy = <String>{};

  void _say(Object error) {
    if (!mounted) return;
    final l10n = L10n.of(context);
    final text = error.isDraftStale
        ? l10n.draftStale
        : error.isDraftBusy
            ? l10n.draftBusy
            : error.isDraftGone
                ? l10n.draftGone
                : l10n.draftFailed;
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(text)));
  }

  Future<void> _run(ServerDraft draft, Future<void> Function() action) async {
    if (!_busy.add(draft.id)) return;
    setState(() {});
    try {
      await action();
    } on Object catch (error) {
      _say(error);
    } finally {
      _busy.remove(draft.id);
      if (mounted) setState(() {});
    }
  }

  Future<void> _send(ServerDraft draft) => _run(draft, () async {
        await ref.read(serverDraftsProvider.notifier).sendColleague(draft);
        if (!mounted) return;
        // The message is the server's; bring it onto the screen at once (the realtime event does it too).
        final thread = messagesControllerProvider(widget.conversationId);
        if (ref.exists(thread)) unawaited(ref.read(thread.notifier).refreshLatest());
      });

  Future<void> _delete(ServerDraft draft) async {
    final l10n = L10n.of(context);
    final sure = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: Text(l10n.draftDeleteConfirmTitle),
        content: Text(l10n.draftDeleteConfirmBody),
        actions: [
          TextButton(onPressed: () => Navigator.of(context).pop(false), child: Text(l10n.cancelAction)),
          TextButton(
            key: const ValueKey('draft-delete-confirm'),
            onPressed: () => Navigator.of(context).pop(true),
            child: Text(l10n.draftDelete),
          ),
        ],
      ),
    );
    if (sure != true || !mounted) return;
    await _run(draft, () => ref.read(serverDraftsProvider.notifier).deleteColleague(draft));
  }

  Future<void> _edit(ServerDraft draft) async {
    final text = await showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      useRootNavigator: true,
      showDragHandle: true,
      builder: (_) => _EditDraftSheet(draft: draft),
    );
    if (text == null || !mounted || text == draft.text) return;
    await _run(draft, () async {
      await ref.read(serverDraftsProvider.notifier).editColleague(draft, text);
    });
  }

  @override
  Widget build(BuildContext context) {
    final all = ref.watch(serverDraftsProvider.select((d) => d.value?[widget.conversationId]));
    final drafts = [
      for (final d in all ?? const <ServerDraft>[])
        if (!d.mine) d,
    ];
    if (drafts.isEmpty) return const SizedBox.shrink();
    final theme = Theme.of(context);
    // Never more than a few lines of a phone: past that the strip scrolls.
    final maxHeight = (MediaQuery.sizeOf(context).height * 0.22).clamp(96.0, 168.0);
    return Material(
      key: const ValueKey('colleague-drafts-strip'),
      color: theme.colorScheme.surfaceContainerHigh,
      child: DecoratedBox(
        decoration: BoxDecoration(border: Border(top: BorderSide(color: theme.colorScheme.outlineVariant))),
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: maxHeight),
          child: ListView.separated(
            shrinkWrap: true,
            padding: EdgeInsets.zero,
            itemCount: drafts.length,
            separatorBuilder: (_, _) => Divider(height: 1, color: theme.colorScheme.outlineVariant),
            itemBuilder: (context, i) => _DraftRow(
              key: ValueKey('colleague-draft-${drafts[i].id}'),
              draft: drafts[i],
              busy: _busy.contains(drafts[i].id),
              onSend: () => _send(drafts[i]),
              onEdit: () => _edit(drafts[i]),
              onDelete: () => _delete(drafts[i]),
            ),
          ),
        ),
      ),
    );
  }
}

class _DraftRow extends StatelessWidget {
  const _DraftRow({super.key, required this.draft, required this.busy, required this.onSend, required this.onEdit, required this.onDelete});

  final ServerDraft draft;
  final bool busy;
  final VoidCallback onSend;
  final VoidCallback onEdit;
  final VoidCallback onDelete;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final media = draft.media;
    final words = draft.text.trim().replaceAll(RegExp(r'\s+'), ' ');
    final mark = media == null ? null : (media.isVoice ? l10n.draftRecordingMark : (media.kind == MessageKind.image ? l10n.draftPhotoMark : null));
    final shown = [?mark, if (words.isNotEmpty) words].join('  ');
    final button = TextButton.styleFrom(
      minimumSize: const Size(0, 32),
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing2),
      visualDensity: VisualDensity.compact,
      tapTargetSize: MaterialTapTargetSize.shrinkWrap,
    );
    return Padding(
      padding: const EdgeInsetsDirectional.only(start: Spacing.spacing4, end: Spacing.spacing2, top: Spacing.spacing1, bottom: Spacing.spacing1),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          Row(
            children: [
              Icon(Icons.edit_note, size: 16, color: theme.colorScheme.primary),
              const SizedBox(width: Spacing.spacing2),
              Expanded(
                child: ContentText(
                  l10n.draftStripTitle(draft.ownerName),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: theme.textTheme.labelMedium?.copyWith(color: theme.colorScheme.primary, fontWeight: FontWeight.w700),
                ),
              ),
              TextButton(key: const ValueKey('draft-send'), style: button, onPressed: busy ? null : onSend, child: Text(l10n.draftSend)),
              TextButton(key: const ValueKey('draft-edit'), style: button, onPressed: busy ? null : onEdit, child: Text(l10n.draftEdit)),
              TextButton(
                key: const ValueKey('draft-delete'),
                style: button.copyWith(foregroundColor: WidgetStatePropertyAll(theme.colorScheme.error)),
                onPressed: busy ? null : onDelete,
                child: Text(l10n.draftDelete),
              ),
            ],
          ),
          if (shown.isNotEmpty)
            Padding(
              padding: const EdgeInsetsDirectional.only(start: 22, end: Spacing.spacing2, bottom: Spacing.spacing1),
              child: ContentText(shown, maxLines: 2, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodySmall),
            ),
        ],
      ),
    );
  }
}

class _EditDraftSheet extends StatefulWidget {
  const _EditDraftSheet({required this.draft});

  final ServerDraft draft;

  @override
  State<_EditDraftSheet> createState() => _EditDraftSheetState();
}

class _EditDraftSheetState extends State<_EditDraftSheet> {
  late final _text = TextEditingController(text: widget.draft.text);

  @override
  void initState() {
    super.initState();
    _text.addListener(() => setState(() {}));
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final hasMedia = widget.draft.media != null;
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing5),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l10n.draftStripTitle(widget.draft.ownerName), style: theme.textTheme.titleSmall),
              const SizedBox(height: Spacing.spacing3),
              TextField(
                key: const ValueKey('draft-edit-field'),
                controller: _text,
                autofocus: true,
                minLines: 2,
                maxLines: 8,
                maxLength: 4000,
                textCapitalization: TextCapitalization.sentences,
                decoration: const InputDecoration(
                  counterText: '',
                  border: OutlineInputBorder(borderRadius: BorderRadius.all(Radii.radiusLg)),
                ),
              ),
              const SizedBox(height: Spacing.spacing3),
              Row(
                mainAxisAlignment: MainAxisAlignment.end,
                children: [
                  TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancelAction)),
                  const SizedBox(width: Spacing.spacing2),
                  FilledButton(
                    key: const ValueKey('draft-edit-save'),
                    style: FilledButton.styleFrom(minimumSize: const Size(0, 44)),
                    // A draft needs words or a photo / recording.
                    onPressed: _text.text.trim().isEmpty && !hasMedia ? null : () => Navigator.of(context).pop(_text.text),
                    child: Text(l10n.draftEditSave),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}
