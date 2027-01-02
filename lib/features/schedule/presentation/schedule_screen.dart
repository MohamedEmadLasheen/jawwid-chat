import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/app_clock.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/schedule_actions_providers.dart';
import '../application/schedule_providers.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_issues.dart';
import '../domain/schedule_view_state.dart';
import 'day_board.dart';
import 'lesson_action_sheets.dart' show showBookTrialSheet;
import 'lesson_details_sheet.dart';
import 'month_agenda.dart';
import 'phone_week.dart';
import 'saved_views_sheet.dart';
import 'schedule_filters_sheet.dart';
import 'schedule_text.dart';
import 'students_board.dart';

/// The management schedule: a true grid (teachers x time), the web's own phone layout, the server's numbers.
/// A supervisor opens on his own students (`viewer.scope`), read from the server's answer and never from a role name.
class ScheduleScreen extends ConsumerStatefulWidget {
  const ScheduleScreen({super.key, this.initialDate});

  /// Tests and deep links open on a given academy day; null is today.
  final String? initialDate;

  @override
  ConsumerState<ScheduleScreen> createState() => _ScheduleScreenState();
}

class _ScheduleScreenState extends ConsumerState<ScheduleScreen> {
  late ScheduleViewState _s = ScheduleViewState(date: widget.initialDate ?? academyToday());
  bool _seeded = false;
  CalendarWindow? _last;

  void _seed(CalendarOptions o) {
    if (_seeded) return;
    _seeded = true;
    if (o.isSupervisorScope && o.staffId.isNotEmpty) {
      _s = _s.withList('supervisorIds', [o.staffId]);
    }
  }

  void _set(ScheduleViewState next) => setState(() => _s = next);

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final options = ref.watch(calendarOptionsProvider);
    final settings = ref.watch(scheduleSettingsProvider);
    final opts = options.asData?.value;
    if (opts != null) _seed(opts);
    // Until the options answer, a supervisor must not flash everyone's lessons: wait for them.
    final waiting = options.isLoading && !_seeded;
    final q = ScheduleQuery(_s.apiQuery(settings.weekStart));
    final today = academyToday();

    Widget body;
    if (waiting) {
      body = const JawwidLoadingView();
    } else if (_s.view == ScheduleViewMode.month) {
      final sum = ref.watch(calendarSummaryProvider(q));
      body = sum.when(
        loading: () => const JawwidLoadingView(),
        error: (e, _) => _Failure(error: e, onRetry: () => ref.invalidate(calendarSummaryProvider(q))),
        data: (d) => MonthAgenda(data: d, onOpenDay: (day) => _set(_s.copyWith(view: ScheduleViewMode.day, date: day))),
      );
    } else {
      final win = ref.watch(calendarWindowProvider(q));
      final data = win.asData?.value ?? _last;
      if (win.asData?.value != null) _last = win.asData!.value;
      if (data == null) {
        body = win.when(
          loading: () => const JawwidLoadingView(),
          error: (e, _) => _Failure(error: e, onRetry: () => ref.invalidate(calendarWindowProvider(q))),
          data: (_) => const SizedBox.shrink(),
        );
      } else if (data.teachers.isEmpty && _s.view != ScheduleViewMode.students) {
        body = JawwidEmptyView(title: l10n.mgsNoTeachers, icon: Icons.event_busy_outlined);
      } else {
        final findings = findIssues(data);
        void open(CalendarLesson lesson) async {
          final name = data.teachers.where((x) => x.id == lesson.teacherId).map((x) => x.name).firstOrNull ?? '';
          final changed = await showScheduleLessonDetails(context, lesson, teacherName: name);
          if (changed) ref.invalidate(calendarWindowProvider(q));
        }

        body = _s.view == ScheduleViewMode.week
            ? PhoneWeek(data: data, findings: findings, today: today, onLesson: open)
            : _s.view == ScheduleViewMode.students
            ? StudentsBoard(
                data: data,
                day: _s.date,
                learners: opts?.learners ?? const [],
                findings: findings,
                now: AppClock.now(),
                isToday: _s.date == today,
                zone: settings.zone,
                detailed: settings.detailed,
                hideEmpty: settings.hideEmpty,
                onLesson: open,
              )
            : DayBoard(
                data: data,
                day: _s.date,
                findings: findings,
                now: AppClock.now(),
                isToday: _s.date == today,
                zone: settings.zone,
                detailed: settings.detailed,
                hideEmpty: settings.hideEmpty,
                onLesson: open,
              );
      }
    }

    final n = _s.activeFilterCount;
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.mgsTitle),
        actions: [
          // Book a trial: drawn from the account's own `/lessons/access`; the server decides each booking.
          if (ref.watch(scheduleActionAccessProvider).trialDesk)
            IconButton(
              key: const ValueKey('mga-book-trial'),
              tooltip: l10n.mgaBookTrial,
              icon: const Icon(Icons.event_available_outlined),
              onPressed: () async {
                if (await showBookTrialSheet(context)) ref.invalidate(calendarWindowProvider(q));
              },
            ),
        ],
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing2),
            child: SegmentedButton<ScheduleViewMode>(
              showSelectedIcon: false,
              segments: [
                ButtonSegment(value: ScheduleViewMode.day, label: Text(l10n.mgsViewDay)),
                ButtonSegment(value: ScheduleViewMode.week, label: Text(l10n.mgsViewWeek)),
                ButtonSegment(value: ScheduleViewMode.month, label: Text(l10n.mgsViewMonth)),
                ButtonSegment(value: ScheduleViewMode.students, label: Text(l10n.mgsViewStudents)),
              ],
              selected: {_s.view},
              onSelectionChanged: (v) => _set(_s.copyWith(view: v.first)),
            ),
          ),
          Row(
            children: [
              IconButton(tooltip: l10n.mgsPrevious, onPressed: () => _set(_s.copyWith(date: _step(-1, settings.weekStart))), icon: const Icon(Icons.chevron_left)),
              Expanded(
                child: TextButton(
                  onPressed: () => _set(_s.copyWith(date: today)),
                  child: Text(_title(t, settings.weekStart), textAlign: TextAlign.center),
                ),
              ),
              IconButton(tooltip: l10n.mgsNext, onPressed: () => _set(_s.copyWith(date: _step(1, settings.weekStart))), icon: const Icon(Icons.chevron_right)),
            ],
          ),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
            child: Row(
              children: [
                ActionChip(
                  avatar: const Icon(Icons.filter_list, size: 18),
                  label: Text(n > 0 ? '${l10n.mgsFiltersButton} ($n)' : l10n.mgsFiltersButton),
                  onPressed: () => showScheduleFilters(
                    context,
                    state: _s,
                    options: opts,
                    onChange: _set,
                    weekStart: settings.weekStart,
                    onWeekStart: ref.read(scheduleSettingsProvider.notifier).setWeekStart,
                  ),
                ),
                const SizedBox(width: 8),
                ActionChip(
                  avatar: const Icon(Icons.bookmark_border, size: 18),
                  label: Text(l10n.mgsSavedViews),
                  onPressed: () => showSavedViewsSheet(
                    context,
                    onApply: (v) => _set(applySavedView(v, today)),
                    current: (name) => viewToSave(_s, name),
                  ),
                ),
                const SizedBox(width: 8),
                FilterChip(
                  label: Text(l10n.mgsHideEmptyShort),
                  selected: settings.hideEmpty,
                  onSelected: ref.read(scheduleSettingsProvider.notifier).setHideEmpty,
                ),
                const SizedBox(width: 8),
                FilterChip(
                  label: Text(settings.detailed ? l10n.mgsZoomDetailed : l10n.mgsZoomCompact),
                  selected: settings.detailed,
                  onSelected: ref.read(scheduleSettingsProvider.notifier).setDetailed,
                ),
              ],
            ),
          ),
          if (opts != null && opts.isSupervisorScope && _s.list('supervisorIds').contains(opts.staffId))
            Padding(
              padding: const EdgeInsets.all(Spacing.spacing3),
              child: Text(l10n.mgsMineDefault, style: theme.textTheme.bodySmall),
            ),
          Expanded(child: body),
        ],
      ),
    );
  }

  String _step(int dir, int weekStart) => switch (_s.calendarView) {
    ScheduleViewMode.week => addDays(_s.date, 7 * dir),
    ScheduleViewMode.month => addMonths(_s.date, dir),
    _ => addDays(_s.date, dir),
  };

  String _title(ScheduleText t, int weekStart) => switch (_s.calendarView) {
    ScheduleViewMode.month => t.dayLabel(monthStartOf(_s.date), 'LLLL y'),
    ScheduleViewMode.week => '${t.dayLabel(weekStartOf(_s.date, weekStart), 'd MMM')} – ${t.dayLabel(addDays(weekStartOf(_s.date, weekStart), 6), 'd MMM')}',
    _ => t.dayLabel(_s.date, 'EEEE d MMMM'),
  };
}

class _Failure extends StatelessWidget {
  const _Failure({required this.error, required this.onRetry});
  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return JawwidErrorView(title: refusalText(error, l10n), retryLabel: l10n.retryAction, onRetry: onRetry);
  }
}
