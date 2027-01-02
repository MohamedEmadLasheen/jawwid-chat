import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_view_state.dart';
import 'schedule_text.dart';

/// The month on a phone: one row per day with its totals across the teachers shown; a day opens it. Days with empty time
/// say so in the free colour.
class MonthAgenda extends StatelessWidget {
  const MonthAgenda({super.key, required this.data, required this.onOpenDay});

  final CalendarSummary data;
  final void Function(String day) onOpenDay;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final c = ScheduleColors.of(context);
    final totals = <String, (int lessons, int empty)>{};
    for (final cell in data.cells) {
      final cur = totals[cell.day] ?? (0, 0);
      totals[cell.day] = (cur.$1 + cell.lessons, cur.$2 + cell.emptyMinutes);
    }
    final days = daysOf(data.from, data.to);
    return ListView.builder(
      padding: const EdgeInsets.all(12),
      itemCount: days.length,
      itemBuilder: (context, i) {
        final day = days[i];
        final (lessons, empty) = totals[day] ?? (0, 0);
        return Padding(
          padding: const EdgeInsets.only(bottom: 6),
          child: Material(
            color: theme.colorScheme.surface,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8), side: BorderSide(color: theme.dividerColor)),
            child: InkWell(
              borderRadius: BorderRadius.circular(8),
              onTap: () => onOpenDay(day),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 48),
                child: Padding(
                  padding: const EdgeInsetsDirectional.symmetric(horizontal: 12, vertical: 8),
                  child: Row(
                    children: [
                      Expanded(child: Text(t.dayLabel(day, 'EEE d MMM'), style: theme.textTheme.bodyMedium?.copyWith(fontWeight: FontWeight.w600))),
                      Text(
                        t.l10n.mgsDayTotals('$lessons', t.l10n.mgsHours(t.hours(empty))),
                        style: theme.textTheme.bodySmall?.copyWith(color: empty > 0 ? c.free : theme.colorScheme.onSurfaceVariant, fontWeight: empty > 0 ? FontWeight.w700 : null),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }
}
