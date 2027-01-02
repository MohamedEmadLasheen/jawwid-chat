import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/searchable_picker.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/app_clock.dart';
import '../../chat_info/presentation/info_common.dart';
import '../application/schedule_actions_providers.dart';
import '../application/schedule_providers.dart';
import '../domain/calendar_models.dart';
import '../domain/display_zones.dart';
import '../domain/schedule_issues.dart';
import '../domain/schedule_view_state.dart';
import 'attention_panel.dart';
import 'day_board.dart';
import 'lesson_action_sheets.dart' show showBookTrialSheet;
import 'find_free_sheet.dart';
import 'lesson_details_sheet.dart';
import 'month_agenda.dart';
import 'phone_week.dart';
import 'saved_views_sheet.dart';
import 'schedule_filters_sheet.dart';
import 'schedule_panels.dart';
import 'schedule_search_box.dart';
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

  // What needs attention is read from the lessons already loaded; it is worked out once per answer, not on every rebuild.
  CalendarWindow? _findingsFor;
  ScheduleFindings _findings = ScheduleFindings.none;

  // The phone's attention block starts folded (the web's narrow layout does too) and folds again once an item is chosen.
  bool _attentionFolded = true;

  // What an attention item points at, lit on the board until the day or view changes.
  ScheduleHighlight? _highlight;
  Set<String> _highlightIds = const {};
  int _revealToken = 0;

  ScheduleFindings _findingsOf(CalendarWindow data) {
    if (!identical(_findingsFor, data)) {
      _findingsFor = data;
      _findings = findIssues(data);
    }
    return _findings;
  }

  void _seed(CalendarOptions o) {
    if (_seeded) return;
    _seeded = true;
    if (o.isSupervisorScope && o.staffId.isNotEmpty) {
      _s = _s.withList('supervisorIds', [o.staffId]);
    }
  }

  void _set(ScheduleViewState next) => setState(() {
    if (next.view != _s.view || next.date != _s.date) {
      _highlight = null;
      _highlightIds = const {};
    }
    _s = next;
  });

  void _toggleSupervisor(String id) {
    final on = _s.list('supervisorIds');
    _set(_s.withList('supervisorIds', on.contains(id) ? [for (final x in on) if (x != id) x] : [...on, id]));
  }

  Future<void> _pickDate() async {
    final now = DateTime.parse(_s.date);
    final picked = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
      helpText: L10n.of(context).mgsRange,
    );
    if (picked != null && mounted) _set(_s.copyWith(date: formatDay(DateTime.utc(picked.year, picked.month, picked.day))));
  }

  void _reveal(ScheduleHighlight h, {required bool board, CalendarLesson? lesson, required void Function(CalendarLesson) open}) {
    // The week has no board to scroll: the item opens its lesson instead.
    if (!board) {
      if (lesson != null) open(lesson);
      return;
    }
    setState(() {
      _highlight = h;
      _highlightIds = h.lessonIds.toSet();
      _revealToken++;
      _attentionFolded = true;
    });
  }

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
    CalendarWindow? shown;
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
        shown = data;
        final findings = _findingsOf(data);
        void open(CalendarLesson lesson) async {
          final name = data.teachers.where((x) => x.id == lesson.teacherId).map((x) => x.name).firstOrNull ?? '';
          final changed = await showScheduleLessonDetails(context, lesson, teacherName: name);
          if (changed) ref.invalidate(calendarWindowProvider(q));
        }

        final isWeek = _s.view == ScheduleViewMode.week;
        final names = {for (final x in data.teachers) x.id: x.name};
        final deskAccess = ref.watch(scheduleDeskAccessProvider);
        final panel = AttentionPanel(
          issues: findings.issues,
          teacherName: (id) => names[id] ?? '',
          showDay: isWeek,
          folded: _attentionFolded,
          onFold: (v) => setState(() => _attentionFolded = v),
          onReveal: (h) => _reveal(h, board: !isWeek, lesson: h.lessonIds.isEmpty ? null : data.lessons.where((l) => l.id == h.lessonIds.first).firstOrNull, open: open),
          onOpenLesson: open,
          deskAccess: deskAccess,
          onOpenDesk: (teacherId) => _set(_s.copyWith(view: ScheduleViewMode.students).withList('teacherIds', [teacherId])),
          onOpenStudent: (learnerId, lesson) {
            final router = GoRouter.maybeOf(context);
            if (router == null) {
              open(lesson);
            } else {
              router.push(Routes.studentProfile(learnerId));
            }
          },
        );
        final board = isWeek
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
                highlight: _highlightIds,
                highlightTeacher: _highlight?.teacherId,
                revealTeacher: _highlight?.teacherId,
                revealToken: _revealToken,
              );
        // A phone's week: what needs attention above the agenda. A phone's day: the board first, the block under it.
        body = Column(
          children: [
            if (isWeek) Padding(padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing3, 0, Spacing.spacing3, Spacing.spacing2), child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.3), child: panel)),
            Expanded(child: board),
            if (!isWeek) Padding(padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing3, Spacing.spacing2, Spacing.spacing3, Spacing.spacing2), child: ConstrainedBox(constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.3), child: panel)),
          ],
        );
      }
    }

    final n = _s.activeFilterCount;
    final notifier = ref.read(scheduleSettingsProvider.notifier);
    final folded = settings.headerFolded;
    final isBoardView = _s.view == ScheduleViewMode.day || _s.view == ScheduleViewMode.week;
    // The figures and the by-teacher table read the same filters as the calendar, so they always agree with it.
    final stats = _s.view == ScheduleViewMode.students || waiting ? null : ref.watch(calendarStatsProvider(q)).asData?.value;
    final hasTeachers = stats != null ? stats.teachers.isNotEmpty : shown != null;
    final isCurrent = () {
      final r = _s.range(settings.weekStart);
      return r.from.compareTo(today) <= 0 && today.compareTo(r.to) < 0;
    }();
    final supervisors = opts?.supervisors ?? const <ScheduleSupervisor>[];

    final dateRow = Row(
      children: [
        IconButton(tooltip: l10n.mgsPrevious, onPressed: () => _set(_s.copyWith(date: _step(-1, settings.weekStart))), icon: const Icon(Icons.chevron_left)),
        Expanded(
          child: TextButton(
            key: const ValueKey('schedule-date'),
            onPressed: _pickDate,
            child: Text(_title(t, settings.weekStart), textAlign: TextAlign.center),
          ),
        ),
        if (!folded)
          Padding(
            padding: const EdgeInsetsDirectional.only(end: 2),
            child: isCurrent
                ? FilledButton.tonal(key: const ValueKey('schedule-today'), style: FilledButton.styleFrom(minimumSize: const Size(0, 36), padding: const EdgeInsets.symmetric(horizontal: 12)), onPressed: () => _set(_s.copyWith(date: today)), child: Text(l10n.mgsToday))
                : OutlinedButton(key: const ValueKey('schedule-today'), style: OutlinedButton.styleFrom(minimumSize: const Size(0, 36), padding: const EdgeInsets.symmetric(horizontal: 12)), onPressed: () => _set(_s.copyWith(date: today)), child: Text(l10n.mgsToday)),
          ),
        IconButton(tooltip: l10n.mgsNext, onPressed: () => _set(_s.copyWith(date: _step(1, settings.weekStart))), icon: const Icon(Icons.chevron_right)),
      ],
    );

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
          IconButton(
            key: const ValueKey('schedule-find-free'),
            tooltip: l10n.mgsFindButton,
            icon: const Icon(Icons.person_search_outlined),
            onPressed: () => showFindFree(context, onOpen: (teacherId, date) => _set(ScheduleViewState(view: ScheduleViewMode.week, date: date.isEmpty ? today : date).withList('teacherIds', [teacherId]))),
          ),
          IconButton(
            key: const ValueKey('schedule-legend'),
            tooltip: l10n.mgsLegendButton,
            icon: const Icon(Icons.help_outline),
            onPressed: () => showScheduleLegend(context, supervisors: supervisors, selected: _s.list('supervisorIds'), onToggle: _toggleSupervisor),
          ),
          IconButton(
            key: const ValueKey('schedule-header-toggle'),
            tooltip: folded ? l10n.mgsHeaderOpen : l10n.mgsHeaderFold,
            icon: Icon(folded ? Icons.unfold_more : Icons.unfold_less),
            onPressed: () => notifier.setHeaderFolded(!folded),
          ),
        ],
      ),
      body: Column(
        children: [
          // The tools may never crowd the grid out: on a small phone with large text they scroll inside a cap.
          ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.35),
            child: SingleChildScrollView(child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          if (!folded)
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
          dateRow,
          if (!folded) ...[
            if (_s.view != ScheduleViewMode.students)
              Padding(
                padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
                child: ScheduleSearchBox(options: opts, onPick: (h) => _set(h.applyTo(_s))),
              ),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3, vertical: Spacing.spacing1),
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
                      onWeekStart: notifier.setWeekStart,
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
                  if (isBoardView && shown != null && shown.teachers.isNotEmpty) ...[
                    const SizedBox(width: 8),
                    ActionChip(
                      key: const ValueKey('schedule-summary'),
                      avatar: const Icon(Icons.pie_chart_outline, size: 18),
                      label: Text(l10n.mgsDaySummary),
                      onPressed: () => showDaySummary(context, data: shown!, supervisors: supervisors, zone: settings.zone, now: AppClock.now(), isToday: _s.view == ScheduleViewMode.day && _s.date == today),
                    ),
                  ],
                  if (_s.view != ScheduleViewMode.students) ...[
                    const SizedBox(width: 8),
                    ActionChip(
                      key: const ValueKey('schedule-by-teacher'),
                      avatar: const Icon(Icons.table_rows_outlined, size: 18),
                      label: Text(l10n.mgsByTeacher),
                      onPressed: stats == null || stats.teachers.isEmpty ? null : () => showTeacherHours(context, state: _s, weekStart: settings.weekStart),
                    ),
                  ],
                  if (_s.view == ScheduleViewMode.day) ...[
                    const SizedBox(width: 8),
                    FilterChip(label: Text(l10n.mgsHideEmptyShort), selected: settings.hideEmpty, onSelected: notifier.setHideEmpty),
                    const SizedBox(width: 8),
                    FilterChip(label: Text(settings.detailed ? l10n.mgsZoomDetailed : l10n.mgsZoomCompact), selected: settings.detailed, onSelected: notifier.setDetailed),
                    const SizedBox(width: 8),
                    ActionChip(
                      key: const ValueKey('schedule-zone'),
                      avatar: const Icon(Icons.access_time, size: 18),
                      tooltip: l10n.mgsZoneDisplayOnly,
                      label: Text(t.zoneName(settings.zone)),
                      onPressed: () async {
                        final picked = await showSearchablePicker<String>(
                          context,
                          title: l10n.mgsZoneLabel,
                          options: [for (final z in displayZones) PickerOption(value: z.zone, label: t.zoneName(z.zone))],
                          selected: settings.zone,
                        );
                        if (picked != null) notifier.setZone(picked.value);
                      },
                    ),
                  ],
                ],
              ),
            ),
            if (hasTeachers && stats != null) FiguresBar(stats: stats),
            if (opts != null && opts.isSupervisorScope && _s.list('supervisorIds').contains(opts.staffId))
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing3, Spacing.spacing2, Spacing.spacing3, 0),
                child: Text(l10n.mgsMineDefault, style: theme.textTheme.bodySmall),
              ),
            if (stats != null && stats.lessonFilter)
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing3, Spacing.spacing1, Spacing.spacing3, 0),
                child: Text(l10n.mgsCapacityNote, style: theme.textTheme.bodySmall),
              ),
            const SizedBox(height: Spacing.spacing1),
          ],
            ])),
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
