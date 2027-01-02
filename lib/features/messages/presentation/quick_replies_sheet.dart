import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../data/quick_reply_repository.dart';

/// Quick replies (Admin Web's QuickRepliesDialog): the team's library any staff member may edit, and the viewer's
/// own. Insert hands the text to [onInsert] (the message box); nothing is sent. The server decides every change.
Future<void> showQuickRepliesSheet(BuildContext context, {required ValueChanged<String> onInsert}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    useSafeArea: true,
    builder: (sheetContext) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheetContext).bottom),
      child: QuickRepliesSheet(
        onInsert: (body) {
          Navigator.of(sheetContext).pop();
          onInsert(body);
        },
      ),
    ),
  );
}

class QuickRepliesSheet extends ConsumerStatefulWidget {
  const QuickRepliesSheet({super.key, required this.onInsert});

  final ValueChanged<String> onInsert;

  @override
  ConsumerState<QuickRepliesSheet> createState() => _QuickRepliesSheetState();
}

class _QuickRepliesSheetState extends ConsumerState<QuickRepliesSheet> {
  bool _team = true;

  /// The form: null = closed; an empty id = a new reply.
  String? _editingId;
  bool _formOpen = false;
  final _shortcut = TextEditingController();
  final _body = TextEditingController();
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _shortcut.dispose();
    _body.dispose();
    super.dispose();
  }

  void _openForm({QuickReply? reply}) {
    setState(() {
      _formOpen = true;
      _editingId = reply?.id;
      _shortcut.text = reply?.shortcut ?? '';
      _body.text = reply?.body ?? '';
      _error = null;
    });
  }

  String _message(Object error) => ErrorPresenter.present(
        error is AppError ? error : const AppError(AppErrorKind.unknown),
        L10n.of(context),
      ).title;

  bool get _canSave => _shortcut.text.trim().isNotEmpty && _body.text.trim().isNotEmpty && !_busy;

  Future<void> _run(Future<void> Function() action) async {
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
      ref.invalidate(quickRepliesProvider);
    } catch (error) {
      if (mounted) setState(() => _error = _message(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _save() async {
    final repo = ref.read(quickReplyRepositoryProvider);
    final id = _editingId;
    await _run(() async {
      if (id == null) {
        await repo.create(shortcut: _shortcut.text, body: _body.text, team: _team);
      } else {
        await repo.update(id, shortcut: _shortcut.text, body: _body.text);
      }
      if (mounted) setState(() => _formOpen = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final replies = ref.watch(quickRepliesProvider);

    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.85),
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(Spacing.spacing4),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(l10n.quickRepliesTitle, style: theme.textTheme.titleLarge),
              const SizedBox(height: Spacing.spacing1),
              Text(
                l10n.quickRepliesHint,
                style: theme.textTheme.bodySmall?.copyWith(color: tokens.colorTextSecondary),
              ),
              const SizedBox(height: Spacing.spacing3),
              SegmentedButton<bool>(
                key: const ValueKey('quick-scope'),
                showSelectedIcon: false,
                segments: [
                  ButtonSegment(
                    value: true,
                    label: Text('${l10n.quickTeam} (${replies.value?.team.length ?? 0})'),
                  ),
                  ButtonSegment(
                    value: false,
                    label: Text('${l10n.quickMine} (${replies.value?.mine.length ?? 0})'),
                  ),
                ],
                selected: {_team},
                onSelectionChanged: (s) => setState(() {
                  _team = s.first;
                  _formOpen = false;
                  _error = null;
                }),
              ),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(top: Spacing.spacing2),
                  child: Text(
                    _error!,
                    key: const ValueKey('quick-error'),
                    style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.error),
                  ),
                ),
              const SizedBox(height: Spacing.spacing2),
              replies.when(
                loading: () => const Padding(
                  padding: EdgeInsets.all(Spacing.spacing4),
                  child: Center(child: CircularProgressIndicator()),
                ),
                error: (error, _) => Text(_message(error)),
                data: (data) {
                  final rows = _team ? data.team : data.mine;
                  if (rows.isEmpty && !_formOpen) {
                    return Padding(
                      padding: const EdgeInsets.symmetric(vertical: Spacing.spacing3),
                      child: Text(l10n.quickNone, key: const ValueKey('quick-none')),
                    );
                  }
                  return Column(
                    children: [
                      for (final r in rows)
                        ListTile(
                          key: ValueKey('quick-row-${r.id}'),
                          contentPadding: EdgeInsets.zero,
                          title: Text('/${r.shortcut}', maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text(r.body, maxLines: 2, overflow: TextOverflow.ellipsis),
                          onTap: () => widget.onInsert(r.body),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(
                                key: ValueKey('quick-edit-${r.id}'),
                                tooltip: l10n.quickEdit,
                                icon: const Icon(Icons.edit_outlined),
                                onPressed: _busy ? null : () => _openForm(reply: r),
                              ),
                              IconButton(
                                key: ValueKey('quick-delete-${r.id}'),
                                tooltip: l10n.quickDelete,
                                icon: const Icon(Icons.delete_outline),
                                onPressed: _busy
                                    ? null
                                    : () => _run(() => ref.read(quickReplyRepositoryProvider).delete(r.id)),
                              ),
                            ],
                          ),
                        ),
                    ],
                  );
                },
              ),
              if (_formOpen) ...[
                TextField(
                  key: const ValueKey('quick-shortcut-field'),
                  controller: _shortcut,
                  maxLength: 24,
                  onChanged: (_) => setState(() {}),
                  inputFormatters: [_NoSpaces()],
                  decoration: InputDecoration(labelText: l10n.quickShortcut),
                ),
                TextField(
                  key: const ValueKey('quick-body-field'),
                  controller: _body,
                  maxLength: 2000,
                  minLines: 2,
                  maxLines: 5,
                  onChanged: (_) => setState(() {}),
                  decoration: InputDecoration(labelText: l10n.quickBody),
                ),
                const SizedBox(height: Spacing.spacing2),
                Row(
                  children: [
                    // The app's buttons are full width by theme: each takes half the row.
                    Expanded(
                      child: TextButton(
                        key: const ValueKey('quick-cancel'),
                        onPressed: () => setState(() => _formOpen = false),
                        child: Text(l10n.quickCancel),
                      ),
                    ),
                    const SizedBox(width: Spacing.spacing2),
                    Expanded(
                      child: FilledButton(
                        key: const ValueKey('quick-save'),
                        onPressed: _canSave ? _save : null,
                        child: Text(l10n.quickSave),
                      ),
                    ),
                  ],
                ),
              ] else
                Align(
                  alignment: AlignmentDirectional.centerStart,
                  child: TextButton.icon(
                    key: const ValueKey('quick-add'),
                    onPressed: _busy ? null : () => _openForm(),
                    icon: const Icon(Icons.add),
                    label: Text(l10n.quickAdd),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// A shortcut has no spaces (the server takes letters, digits, _ and -).
class _NoSpaces extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    final cleaned = newValue.text.replaceAll(RegExp(r'\s'), '');
    if (cleaned == newValue.text) return newValue;
    return TextEditingValue(text: cleaned, selection: TextSelection.collapsed(offset: cleaned.length));
  }
}
