import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/search_text.dart';
import '../domain/lesson_style.dart';

/// One choice of a checklist.
class ChecklistChoice {
  const ChecklistChoice(this.value, this.label, {this.swatchKey, this.hasSwatch = false});
  final String value;
  final String label;

  /// A supervisor's colour key: its dot beside the name (a supervisor with no colour still gets the plain dot).
  final String? swatchKey;
  final bool hasSwatch;
}

/// A multi-select list with a search field on top (owner 2026-10-29: every list can be typed into as well as chosen from).
/// Every filter of the schedule is one of these; choosing applies at once (the web applies on change too), and [onChanged]
/// hands back the whole selection.
Future<void> showChecklistSheet(
  BuildContext context, {
  required String title,
  required List<ChecklistChoice> choices,
  required List<String> selected,
  required void Function(List<String>) onChanged,
  bool searchable = false,
}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(sheet).bottom),
      child: FractionallySizedBox(heightFactor: 0.75, child: _Checklist(title: title, choices: choices, selected: selected, onChanged: onChanged, searchable: searchable)),
    ),
  );
}

class _Checklist extends StatefulWidget {
  const _Checklist({required this.title, required this.choices, required this.selected, required this.onChanged, required this.searchable});
  final String title;
  final List<ChecklistChoice> choices;
  final List<String> selected;
  final void Function(List<String>) onChanged;
  final bool searchable;

  @override
  State<_Checklist> createState() => _ChecklistState();
}

class _ChecklistState extends State<_Checklist> {
  late final List<String> _on = [...widget.selected];
  final _q = TextEditingController();

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  void _toggle(String v, bool on) {
    setState(() => on ? _on.add(v) : _on.remove(v));
    widget.onChanged([..._on]);
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final c = ScheduleColors.of(context);
    final shown = [for (final ch in widget.choices) if (SearchText.matches(ch.label, _q.text)) ch];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing2, Spacing.spacing5, Spacing.spacing3),
          child: Row(
            children: [
              Expanded(child: Text(widget.title, style: theme.textTheme.titleMedium)),
              FilledButton(onPressed: () => Navigator.of(context).pop(), child: Text(l10n.mgsDone)),
            ],
          ),
        ),
        if (widget.searchable)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
            child: TextField(
              controller: _q,
              textDirection: null,
              decoration: InputDecoration(hintText: l10n.mgsSearch, prefixIcon: const Icon(Icons.search)),
              onChanged: (_) => setState(() {}),
            ),
          ),
        Expanded(
          child: shown.isEmpty
              ? Center(child: Text(l10n.mgsNoOptions, style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.onSurfaceVariant)))
              : ListView.builder(
                  itemCount: shown.length,
                  itemBuilder: (context, i) {
                    final ch = shown[i];
                    return CheckboxListTile(
                      value: _on.contains(ch.value),
                      onChanged: (v) => _toggle(ch.value, v ?? false),
                      controlAffinity: ListTileControlAffinity.leading,
                      title: Row(
                        children: [
                          if (ch.hasSwatch) ...[SupervisorDot(colorKey: ch.swatchKey, colors: c), const SizedBox(width: 8)],
                          Expanded(child: Text(ch.label)),
                        ],
                      ),
                    );
                  },
                ),
        ),
      ],
    );
  }
}

/// A supervisor's colour as a dot (the filter, the legend and the summary all show it the same way).
class SupervisorDot extends StatelessWidget {
  const SupervisorDot({super.key, required this.colorKey, required this.colors, this.size = 14});
  final String? colorKey;
  final ScheduleColors colors;
  final double size;

  @override
  Widget build(BuildContext context) {
    final (fill, border) = colors.swatch(isPaletteKey(colorKey) ? colorKey : null);
    return Container(width: size, height: size, decoration: BoxDecoration(shape: BoxShape.circle, color: fill, border: Border.all(color: border, width: 1.5)));
  }
}
