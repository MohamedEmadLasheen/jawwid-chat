import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/network/error_mapper.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/presentation/conversation_tile.dart'
    show LabelChip, labelTone;
import '../application/labels_controller.dart';
import '../domain/chat_label.dart';

/// The words of a refusal: the server's own when it sent one, else the plain error text. A refused action is never a
/// generic "something went wrong".
String refusalText(Object error, L10n l10n) {
  final app = error is AppError ? error : ErrorMapper.map(error);
  final presented = ErrorPresenter.present(app, l10n);
  return app.serverMessage ?? presented.body ?? presented.title;
}

/// Opens the labels of one chat (the web's `LabelsDialog`): tick a label to put it on the chat or take it off (saved at
/// once, the chips on the row update), make a label, rename or recolour it, delete it. [ownerId]: work with a supervisor's
/// labels the viewer covers (shared with her); omitted: the viewer's own.
Future<void> showLabelsSheet(
  BuildContext context, {
  required String conversationId,
  String? ownerId,
}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) =>
        LabelsSheet(conversationId: conversationId, ownerId: ownerId),
  );
}

class LabelsSheet extends ConsumerStatefulWidget {
  const LabelsSheet({super.key, required this.conversationId, this.ownerId});

  final String conversationId;
  final String? ownerId;

  @override
  ConsumerState<LabelsSheet> createState() => _LabelsSheetState();
}

class _LabelsSheetState extends ConsumerState<LabelsSheet> {
  final _newName = TextEditingController();
  final _renameName = TextEditingController();
  String _newColor = labelColorKeys.first;
  String? _editing;
  String _editColor = labelColorKeys.first;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _newName.dispose();
    _renameName.dispose();
    super.dispose();
  }

  String? get _owner => widget.ownerId ?? ref.read(principalIdProvider);

  bool _ofOwner(ChatLabel l) =>
      l.ownerId == null || _owner == null || l.ownerId == _owner;

  Conversation? _conversation() {
    final sections =
        ref.read(conversationsControllerProvider).value ?? const [];
    for (final s in sections) {
      for (final c in s.conversations) {
        if (c.id == widget.conversationId) return c;
      }
    }
    return null;
  }

  Set<String> _applied() {
    final c = _conversation();
    final owner = _owner;
    return {
      for (final l in c?.labels ?? const <ConversationLabel>[])
        if (l.ownerId == null || owner == null || l.ownerId == owner) l.id,
    };
  }

  Future<void> _run(Future<void> Function() action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (error) {
      if (mounted) setState(() => _error = refusalText(error, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  /// Puts exactly [ids] on the chat, saved at once (the chips on the row show it while the server answers).
  Future<void> _apply(Set<String> ids, List<ChatLabel> all) {
    final optimistic = [
      for (final l in all)
        if (ids.contains(l.id))
          ConversationLabel(
            id: l.id,
            name: l.name,
            color: l.color,
            ownerId: l.ownerId,
          ),
    ];
    return ref
        .read(conversationsControllerProvider.notifier)
        .setLabels(
          widget.conversationId,
          ids.toList(),
          optimistic: optimistic,
          ownerId: widget.ownerId,
        );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    // Watched so a tick shows at once and a chat refreshed by the server stays in step.
    ref.watch(conversationsControllerProvider);
    final labels = ref.watch(labelsControllerProvider);
    final all = [
      for (final l in labels.value ?? const <ChatLabel>[])
        if (_ofOwner(l)) l,
    ];
    final applied = _applied();

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          bottom: MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          padding: const EdgeInsets.symmetric(
            horizontal: Spacing.spacing5,
            vertical: Spacing.spacing3,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(
                header: true,
                child: Text(
                  l10n.labelsTitle,
                  style: theme.textTheme.titleMedium,
                ),
              ),
              const SizedBox(height: Spacing.spacing2),
              Text(
                l10n.labelsHint,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: tokens.colorTextSecondary,
                ),
              ),
              if (_error != null) ...[
                const SizedBox(height: Spacing.spacing3),
                Text(
                  _error!,
                  key: const ValueKey('labels-error'),
                  style: theme.textTheme.bodyMedium?.copyWith(
                    color: theme.colorScheme.error,
                  ),
                ),
              ],
              const SizedBox(height: Spacing.spacing3),
              if (labels.isLoading && !labels.hasValue)
                const Padding(
                  padding: EdgeInsets.all(Spacing.spacing4),
                  child: Center(child: CircularProgressIndicator()),
                )
              else if (all.isEmpty)
                Padding(
                  padding: const EdgeInsets.symmetric(
                    vertical: Spacing.spacing3,
                  ),
                  child: Text(
                    l10n.labelsNone,
                    key: const ValueKey('labels-none'),
                  ),
                )
              else
                for (final l in all) _row(context, l, all, applied),
              const Divider(height: Spacing.spacing6),
              _newForm(context, all, applied),
              const SizedBox(height: Spacing.spacing3),
              TextButton(
                key: const ValueKey('labels-close'),
                onPressed: () => Navigator.of(context).pop(),
                child: Text(l10n.closeAction),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _row(
    BuildContext context,
    ChatLabel l,
    List<ChatLabel> all,
    Set<String> applied,
  ) {
    final l10n = L10n.of(context);
    if (_editing == l.id) {
      return Padding(
        key: ValueKey('label-editing-${l.id}'),
        padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              key: const ValueKey('label-rename-field'),
              controller: _renameName,
              autofocus: true,
              maxLength: labelNameMaxLength,
              inputFormatters: [
                LengthLimitingTextInputFormatter(labelNameMaxLength),
              ],
              decoration: InputDecoration(labelText: l10n.labelsNameLabel),
            ),
            _swatches(
              _editColor,
              (c) => setState(() => _editColor = c),
              prefix: 'label-edit-color-',
            ),
            Row(
              children: [
                FilledButton(
                  key: const ValueKey('label-rename-save'),
                  style: FilledButton.styleFrom(
                    minimumSize: const Size(88, 48),
                  ),
                  onPressed: _busy
                      ? null
                      : () async {
                          final name = _renameName.text.trim();
                          if (name.isEmpty) return;
                          final id = l.id;
                          await _run(() async {
                            final controller = ref.read(
                              labelsControllerProvider.notifier,
                            );
                            if (name != l.name)
                              await controller.rename(id, name);
                            if (_editColor != l.color)
                              await controller.recolor(id, _editColor);
                            ref
                                .read(conversationsControllerProvider.notifier)
                                .relabel(id, name: name, color: _editColor);
                            if (mounted) setState(() => _editing = null);
                          });
                        },
                  child: Text(l10n.saveAction),
                ),
                const SizedBox(width: Spacing.spacing2),
                TextButton(
                  onPressed: () => setState(() => _editing = null),
                  child: Text(l10n.cancelAction),
                ),
              ],
            ),
          ],
        ),
      );
    }
    return Row(
      key: ValueKey('label-row-${l.id}'),
      children: [
        Expanded(
          child: CheckboxListTile(
            key: ValueKey('label-check-${l.id}'),
            contentPadding: EdgeInsets.zero,
            controlAffinity: ListTileControlAffinity.leading,
            value: applied.contains(l.id),
            onChanged: _busy
                ? null
                : (on) => _run(
                    () => _apply(
                      on == true
                          ? {...applied, l.id}
                          : ({...applied}..remove(l.id)),
                      all,
                    ),
                  ),
            title: Align(
              alignment: AlignmentDirectional.centerStart,
              child: LabelChip(name: l.name, color: l.color),
            ),
          ),
        ),
        if (l.canEdit) ...[
          IconButton(
            key: ValueKey('label-edit-${l.id}'),
            tooltip: l10n.labelsRename,
            icon: const Icon(Icons.edit_outlined, size: 20),
            onPressed: () => setState(() {
              _editing = l.id;
              _editColor = l.color;
              _renameName.text = l.name;
            }),
          ),
          IconButton(
            key: ValueKey('label-delete-${l.id}'),
            tooltip: l10n.labelsDelete,
            icon: const Icon(Icons.delete_outline, size: 20),
            onPressed: _busy
                ? null
                : () => _run(() async {
                    await ref
                        .read(labelsControllerProvider.notifier)
                        .remove(l.id);
                    ref
                        .read(conversationsControllerProvider.notifier)
                        .relabel(l.id, remove: true);
                  }),
          ),
        ],
      ],
    );
  }

  Widget _swatches(
    String selected,
    ValueChanged<String> onPick, {
    required String prefix,
  }) {
    final l10n = L10n.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2),
      child: Wrap(
        spacing: Spacing.spacing2,
        runSpacing: Spacing.spacing2,
        children: [
          for (final c in labelColorKeys)
            Semantics(
              button: true,
              selected: selected == c,
              label: l10n.labelsColorOption(c),
              child: InkResponse(
                key: ValueKey('$prefix$c'),
                onTap: () => onPick(c),
                child: Container(
                  width: 36,
                  height: 36,
                  decoration: BoxDecoration(
                    color: labelTone(c),
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: selected == c
                          ? Theme.of(context).colorScheme.onSurface
                          : Colors.transparent,
                      width: 3,
                    ),
                  ),
                  child: selected == c
                      ? Icon(
                          Icons.check,
                          size: 18,
                          color: Theme.of(context).colorScheme.onPrimary,
                        )
                      : null,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _newForm(
    BuildContext context,
    List<ChatLabel> all,
    Set<String> applied,
  ) {
    final l10n = L10n.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: TextField(
                key: const ValueKey('label-new-field'),
                controller: _newName,
                maxLength: labelNameMaxLength,
                inputFormatters: [
                  LengthLimitingTextInputFormatter(labelNameMaxLength),
                ],
                textDirection: null,
                onChanged: (_) => setState(() {}),
                decoration: InputDecoration(
                  labelText: l10n.labelsNewTitle,
                  hintText: l10n.labelsNameLabel,
                ),
              ),
            ),
            const SizedBox(width: Spacing.spacing3),
            Padding(
              padding: const EdgeInsets.only(top: Spacing.spacing2),
              child: FilledButton(
                key: const ValueKey('label-new-add'),
                style: FilledButton.styleFrom(minimumSize: const Size(88, 48)),
                onPressed: _busy || _newName.text.trim().isEmpty
                    ? null
                    : () => _run(() async {
                        final made = await ref
                            .read(labelsControllerProvider.notifier)
                            .create(
                              name: _newName.text,
                              color: _newColor,
                              ownerId: widget.ownerId,
                            );
                        _newName.clear();
                        // A label made here goes on this chat at once, as on the web.
                        await _apply({...applied, made.id}, [...all, made]);
                      }),
                child: Text(l10n.labelsAdd),
              ),
            ),
          ],
        ),
        _swatches(
          _newColor,
          (c) => setState(() => _newColor = c),
          prefix: 'label-new-color-',
        ),
      ],
    );
  }
}
