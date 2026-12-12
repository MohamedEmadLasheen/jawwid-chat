import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';

import '../../../app/providers.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/time/time_zone_controller.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/clock_time.dart';
import '../domain/working_hours.dart';

/// The teacher's own working hours.
///
/// Every lesson and trial lesson is booked only inside these hours, so a teacher with none can be given nothing: this
/// screen is where they say when they can teach. The Teachers department can enter them too (Admin Web); whoever
/// saved last wins, and the server records who.
final myHoursProvider = FutureProvider.autoDispose<WorkingHours>((ref) {
  return ref.watch(teacherHoursRepositoryProvider).mine();
});

class MyHoursScreen extends ConsumerStatefulWidget {
  const MyHoursScreen({super.key});

  @override
  ConsumerState<MyHoursScreen> createState() => _MyHoursScreenState();
}

class _MyHoursScreenState extends ConsumerState<MyHoursScreen> {
  /// null until the saved hours arrive; then the teacher's working copy.
  List<HoursWindow>? _windows;
  String? _zone;
  bool _saving = false;
  Object? _saveError;
  bool _saved = false;

  void _adopt(WorkingHours hours) {
    if (_windows != null) return;
    _windows = [...hours.windows];
    _zone = hours.timezone;
  }

  Future<void> _add(int weekday) async {
    final start = await showTime12(
      context,
      helpText: L10n.of(context).myHoursPickStart,
      initialTime: const TimeOfDay(hour: 16, minute: 0),
    );
    if (start == null || !mounted) return;
    final end = await showTime12(
      context,
      helpText: L10n.of(context).myHoursPickEnd,
      initialTime: TimeOfDay(hour: (start.hour + 2) % 24, minute: start.minute),
    );
    if (end == null || !mounted) return;
    setState(() {
      _windows = [
        ...?_windows,
        HoursWindow(
          weekday: weekday,
          start: hhmmOf(start.hour * 60 + start.minute),
          // 00:00 as an end means the end of the day.
          end: end.hour == 0 && end.minute == 0 ? '24:00' : hhmmOf(end.hour * 60 + end.minute),
        ),
      ];
      _saved = false;
      _saveError = null;
    });
  }

  Future<void> _save() async {
    final windows = _windows ?? const <HoursWindow>[];
    if (problemWith(windows) != null) return;
    final zone = _zone ?? ref.read(timeZoneControllerProvider).value?.effectiveZone ?? 'Africa/Cairo';
    setState(() {
      _saving = true;
      _saveError = null;
    });
    try {
      final saved = await ref.read(teacherHoursRepositoryProvider).save(timezone: zone, windows: windows);
      ref.invalidate(myHoursProvider);
      if (!mounted) return;
      setState(() {
        _windows = [...saved.windows];
        _zone = saved.timezone ?? zone;
        _saving = false;
        _saved = true;
      });
    } catch (error) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _saveError = error;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final hours = ref.watch(myHoursProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.myHoursTitle)),
      body: switch (hours) {
        AsyncData(:final value) => _body(context, l10n, value),
        AsyncError(:final error) => Builder(builder: (context) {
            final message = ErrorPresenter.present(asAppErrorOf(error), l10n);
            return JawwidErrorView(
              title: message.title,
              body: message.body,
              retryLabel: l10n.retryAction,
              onRetry: () => ref.invalidate(myHoursProvider),
            );
          }),
        _ => const JawwidLoadingView(),
      },
    );
  }

  Widget _body(BuildContext context, L10n l10n, WorkingHours loaded) {
    _adopt(loaded);
    final windows = _windows!;
    final problem = problemWith(windows);
    final theme = Theme.of(context);
    final zone = _zone ?? ref.watch(timeZoneControllerProvider).value?.effectiveZone ?? 'Africa/Cairo';
    final locale = Localizations.localeOf(context).toString();
    // 2024-01-01 was a Monday: the seven names, in the reader's language.
    String dayName(int weekday) => DateFormat.EEEE(locale).format(DateTime(2024, 1, weekday));

    return ListView(
      padding: const EdgeInsets.all(Spacing.spacing5),
      children: [
        Text(l10n.myHoursIntro, style: theme.textTheme.bodyMedium),
        const SizedBox(height: Spacing.spacing3),
        if (windows.isEmpty)
          Card(
            key: const ValueKey('my-hours-empty'),
            color: theme.colorScheme.errorContainer,
            child: Padding(
              padding: const EdgeInsets.all(Spacing.spacing4),
              child: Text(l10n.myHoursEmpty, style: TextStyle(color: theme.colorScheme.onErrorContainer)),
            ),
          ),
        Padding(
          padding: const EdgeInsets.symmetric(vertical: Spacing.spacing2),
          child: Text(l10n.myHoursZone(zone), style: theme.textTheme.labelMedium),
        ),
        for (var weekday = 1; weekday <= 7; weekday++)
          Card(
            key: ValueKey('my-hours-day-$weekday'),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing2),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      Expanded(child: Text(dayName(weekday), style: theme.textTheme.titleSmall)),
                      TextButton.icon(
                        key: ValueKey('my-hours-add-$weekday'),
                        onPressed: _saving ? null : () => _add(weekday),
                        icon: const Icon(Icons.add),
                        label: Text(l10n.myHoursAdd),
                      ),
                    ],
                  ),
                  for (final w in windows.where((w) => w.weekday == weekday))
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text('${w.start} – ${w.end}'),
                      trailing: IconButton(
                        tooltip: l10n.myHoursRemove,
                        icon: const Icon(Icons.delete_outline),
                        onPressed: _saving
                            ? null
                            : () => setState(() {
                                  _windows = windows.where((x) => x != w).toList();
                                  _saved = false;
                                }),
                      ),
                    ),
                ],
              ),
            ),
          ),
        if (problem != null)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing3),
            child: Text(
              problem == HoursProblem.endBeforeStart ? l10n.myHoursEndAfterStart : l10n.myHoursOverlap,
              key: const ValueKey('my-hours-problem'),
              style: TextStyle(color: theme.colorScheme.error),
            ),
          ),
        if (_saveError != null)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing3),
            child: Builder(builder: (context) {
              final message = ErrorPresenter.present(asAppErrorOf(_saveError!), l10n);
              return Text('${message.title}. ${message.body}', key: const ValueKey('my-hours-error'), style: TextStyle(color: theme.colorScheme.error));
            }),
          ),
        if (_saved)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing3),
            child: Text(l10n.myHoursSaved, key: const ValueKey('my-hours-saved')),
          ),
        const SizedBox(height: Spacing.spacing4),
        FilledButton(
          key: const ValueKey('my-hours-save'),
          onPressed: (_saving || problem != null) ? null : _save,
          child: _saving
              ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : Text(l10n.myHoursSave),
        ),
      ],
    );
  }
}
