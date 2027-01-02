import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../domain/payroll_models.dart';
import 'payroll_format.dart';

/// A status chip: draft / with the owner / approved / paid. Colour never carries the state alone (the word does).
class SlipStatusChip extends StatelessWidget {
  const SlipStatusChip({super.key, required this.status});
  final SlipStatus status;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final scheme = Theme.of(context).colorScheme;
    final (Color bg, Color fg) = switch (status) {
      SlipStatus.paid => (scheme.primaryContainer, scheme.onPrimaryContainer),
      SlipStatus.approved => (scheme.secondaryContainer, scheme.onSecondaryContainer),
      SlipStatus.submitted => (scheme.tertiaryContainer, scheme.onTertiaryContainer),
      SlipStatus.draft => (scheme.surfaceContainerHighest, scheme.onSurfaceVariant),
    };
    return Container(
      padding: const EdgeInsetsDirectional.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing2),
      decoration: BoxDecoration(color: bg, borderRadius: const BorderRadius.all(Radii.radiusFull)),
      child: Text(statusLabel(status, l10n), style: Theme.of(context).textTheme.labelMedium?.copyWith(color: fg, fontWeight: FontWeight.w600)),
    );
  }
}

/// A calm note (or, with [alert], a warning) in a tinted box; [onTop] notes (the owner's return note) are bold.
class PayNote extends StatelessWidget {
  const PayNote({super.key, required this.text, this.alert = false, this.bold = false, this.keyValue});
  final String text;
  final bool alert;
  final bool bold;
  final Key? keyValue;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return Semantics(
      liveRegion: alert,
      child: Container(
        key: keyValue,
        width: double.infinity,
        margin: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
        padding: const EdgeInsets.all(Spacing.spacing4),
        decoration: BoxDecoration(
          color: alert ? scheme.errorContainer : scheme.surfaceContainerHigh,
          borderRadius: Radii.card,
        ),
        child: Text(
          text,
          style: Theme.of(context).textTheme.bodyMedium?.copyWith(
            color: alert ? scheme.onErrorContainer : scheme.onSurface,
            fontWeight: bold ? FontWeight.w700 : null,
          ),
        ),
      ),
    );
  }
}

/// The server's refusal of the last action, in its own words.
class RefusalLine extends StatelessWidget {
  const RefusalLine({super.key, required this.text});
  final String? text;

  @override
  Widget build(BuildContext context) {
    if (text == null) return const SizedBox.shrink();
    return Padding(
      padding: const EdgeInsetsDirectional.only(top: Spacing.spacing3),
      child: Semantics(
        liveRegion: true,
        child: Text(text!, key: const ValueKey('pr-refusal'), style: TextStyle(color: Theme.of(context).colorScheme.error)),
      ),
    );
  }
}

/// A dialog that asks for one required note (a return note, an unapprove reason). Resolves to the trimmed text, or null.
Future<String?> askNote(
  BuildContext context, {
  required String title,
  required String label,
  required String confirm,
  String? hint,
  int maxLength = 300,
}) {
  return showDialog<String>(
    context: context,
    builder: (_) => _NoteDialog(title: title, label: label, confirm: confirm, hint: hint, maxLength: maxLength),
  );
}

class _NoteDialog extends StatefulWidget {
  const _NoteDialog({required this.title, required this.label, required this.confirm, this.hint, required this.maxLength});
  final String title;
  final String label;
  final String confirm;
  final String? hint;
  final int maxLength;

  @override
  State<_NoteDialog> createState() => _NoteDialogState();
}

class _NoteDialogState extends State<_NoteDialog> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return AlertDialog(
      title: Text(widget.title),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          if (widget.hint != null) Padding(padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3), child: Text(widget.hint!)),
          TextField(
            key: const ValueKey('pr-note-field'),
            controller: _c,
            autofocus: true,
            maxLength: widget.maxLength,
            minLines: 2,
            maxLines: 4,
            textInputAction: TextInputAction.newline,
            decoration: InputDecoration(labelText: widget.label),
            onChanged: (_) => setState(() {}),
          ),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.cancelAction)),
        FilledButton(
          key: const ValueKey('pr-note-confirm'),
          onPressed: _c.text.trim().isEmpty ? null : () => Navigator.of(context).pop(_c.text.trim()),
          child: Text(widget.confirm),
        ),
      ],
    );
  }
}

/// A label with a value on the same row; the value keeps its own direction (numbers stay left-to-right).
class PayRow extends StatelessWidget {
  const PayRow({super.key, required this.label, required this.value, this.strong = false});
  final String label;
  final String value;
  final bool strong;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium?.copyWith(fontWeight: strong ? FontWeight.w700 : null);
    return Padding(
      padding: const EdgeInsetsDirectional.symmetric(vertical: Spacing.spacing2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: Text(label, style: style)),
          const SizedBox(width: Spacing.spacing3),
          Flexible(child: Text(value, style: style, textAlign: TextAlign.end, textDirection: TextDirection.ltr)),
        ],
      ),
    );
  }
}
