import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_search.dart';

/// One search box for the calendar (web `SearchBox.tsx`): type a teacher, a student or a family and pick the match. A
/// teacher or a student narrows the calendar to them; a family narrows it to all of that family's students. Matching is
/// local over the options the page already loaded, so it is instant.
class ScheduleSearchBox extends StatefulWidget {
  const ScheduleSearchBox({super.key, required this.options, required this.onPick});
  final CalendarOptions? options;
  final void Function(ScheduleSearchHit) onPick;

  @override
  State<ScheduleSearchBox> createState() => _ScheduleSearchBoxState();
}

class _ScheduleSearchBoxState extends State<ScheduleSearchBox> {
  final _controller = TextEditingController();
  final _focus = FocusNode();

  @override
  void dispose() {
    _controller.dispose();
    _focus.dispose();
    super.dispose();
  }

  String _kind(L10n l10n, ScheduleSearchHit h) => switch (h.kind) {
    SearchHitKind.teacher => l10n.mgsSearchTeacher,
    SearchHitKind.student => l10n.mgsSearchStudent,
    SearchHitKind.family => l10n.mgsSearchFamily,
  };

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return RawAutocomplete<ScheduleSearchHit>(
      textEditingController: _controller,
      focusNode: _focus,
      displayStringForOption: (h) => h.label,
      optionsBuilder: (v) => searchHits(widget.options, v.text),
      onSelected: (h) {
        widget.onPick(h);
        _controller.clear();
        _focus.unfocus();
      },
      fieldViewBuilder: (context, controller, focus, onSubmit) => TextField(
        key: const ValueKey('schedule-search'),
        controller: controller,
        focusNode: focus,
        textInputAction: TextInputAction.search,
        onSubmitted: (_) => onSubmit(),
        decoration: InputDecoration(
          isDense: true,
          hintText: l10n.mgsSearchPlaceholder,
          prefixIcon: const Icon(Icons.search, size: 20),
          suffixIcon: ValueListenableBuilder<TextEditingValue>(
            valueListenable: controller,
            builder: (_, v, _) => v.text.isEmpty ? const SizedBox.shrink() : IconButton(tooltip: l10n.mgsSearchClear, onPressed: controller.clear, icon: const Icon(Icons.close, size: 18)),
          ),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(10)),
        ),
      ),
      optionsViewBuilder: (context, onSelected, options) => Align(
        alignment: AlignmentDirectional.topStart,
        child: Material(
          elevation: 4,
          borderRadius: BorderRadius.circular(10),
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: 280, maxWidth: MediaQuery.sizeOf(context).width - Spacing.spacing6),
            child: ListView(
              padding: EdgeInsets.zero,
              shrinkWrap: true,
              children: [
                for (final h in options)
                  ListTile(
                    key: ValueKey('search-hit-${h.key}'),
                    dense: true,
                    title: Text(h.label, maxLines: 1, overflow: TextOverflow.ellipsis),
                    subtitle: Text(h.sub == null ? _kind(l10n, h) : '${_kind(l10n, h)} · ${h.sub}', style: theme.textTheme.bodySmall),
                    onTap: () => onSelected(h),
                  ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
