import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../data/message_search_repository.dart';

/// The WhatsApp-style filters under a message search: All, photos and videos, files, voice
/// messages, links, and a calendar button.
///
/// One widget for the chat's own search and for search across chats. The calendar button
/// means "jump to that day" inside a chat (the caller passes no [day]) and "only that
/// day" across chats (the caller passes the picked [day], shown as a removable chip).
class SearchFilterBar extends StatelessWidget {
  const SearchFilterBar({
    super.key,
    required this.kind,
    required this.onKind,
    required this.onPickDate,
    this.day,
    this.onClearDate,
  });

  final SearchKind? kind;
  final ValueChanged<SearchKind?> onKind;
  final VoidCallback onPickDate;
  final DateTime? day;
  final VoidCallback? onClearDate;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final locale = Localizations.localeOf(context).toLanguageTag();

    String label(SearchKind? k) => switch (k) {
          null => l10n.searchFilterAll,
          SearchKind.media => l10n.searchFilterMedia,
          SearchKind.files => l10n.searchFilterFiles,
          SearchKind.voice => l10n.searchFilterVoice,
          SearchKind.links => l10n.searchFilterLinks,
        };

    return SizedBox(
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
        children: [
          for (final k in <SearchKind?>[null, ...SearchKind.values])
            Padding(
              padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
              child: Center(
                child: ChoiceChip(
                  key: ValueKey('search-filter-${k?.name ?? 'all'}'),
                  label: Text(label(k)),
                  selected: kind == k,
                  onSelected: (_) => onKind(k),
                  showCheckmark: false,
                  selectedColor: tokens.colorBrandPrimary,
                  labelStyle: TextStyle(
                    color: kind == k ? tokens.colorTextInverse : tokens.colorTextPrimary,
                    fontWeight: kind == k ? FontWeight.w700 : FontWeight.w500,
                  ),
                ),
              ),
            ),
          Center(
            child: day == null
                ? IconButton(
                    key: const ValueKey('search-filter-date'),
                    icon: const Icon(Icons.calendar_month_outlined),
                    tooltip: l10n.searchPickDate,
                    onPressed: onPickDate,
                  )
                : InputChip(
                    key: const ValueKey('search-filter-date'),
                    avatar: const Icon(Icons.calendar_month_outlined, size: 18),
                    label: Text(DateFormat.yMMMd(locale).format(day!)),
                    onPressed: onPickDate,
                    onDeleted: onClearDate,
                    deleteButtonTooltipMessage: l10n.searchClearDate,
                  ),
          ),
        ],
      ),
    );
  }
}

/// Ask for a day. Null when the picker is dismissed.
Future<DateTime?> pickSearchDay(BuildContext context, {DateTime? initial}) {
  final now = DateTime.now();
  return showDatePicker(
    context: context,
    initialDate: initial ?? now,
    firstDate: DateTime(2020),
    lastDate: now,
  );
}
