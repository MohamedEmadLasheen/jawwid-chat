import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../application/schedule_providers.dart';
import '../domain/calendar_models.dart';
import '../domain/display_zones.dart';
import '../domain/lesson_style.dart';
import '../domain/schedule_summary.dart';
import '../domain/schedule_view_state.dart';
import 'lesson_block.dart';
import 'schedule_text.dart';

/// The schedule's read-only panels (web `DaySummary.tsx`, `Panels.tsx`): today's summary, the figures bar, each teacher's
/// hours and the symbols legend. Every number is the server's or is `summarize()` over the lessons already loaded.

Future<void> showScheduleSheet(BuildContext context, {required String title, required Widget Function(BuildContext) body, double height = 0.85}) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    useSafeArea: true,
    showDragHandle: true,
    builder: (sheet) => FractionallySizedBox(
      heightFactor: height,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing2),
            child: Row(
              children: [
                Expanded(child: Text(title, style: Theme.of(sheet).textTheme.titleMedium)),
                IconButton(tooltip: L10n.of(sheet).mgsClose, onPressed: () => Navigator.of(sheet).pop(), icon: const Icon(Icons.close)),
              ],
            ),
          ),
          Expanded(child: body(sheet)),
        ],
      ),
    ),
  );
}

// -- Day summary ------------------------------------------------------------------------------------------------------

Future<void> showDaySummary(
  BuildContext context, {
  required CalendarWindow data,
  required List<ScheduleSupervisor> supervisors,
  required String zone,
  required DateTime now,
  required bool isToday,
}) {
  final t = ScheduleText.of(context);
  final oneDay = daysOf(data.from, data.to).length <= 1;
  final sum = summarize(data, supervisors, now, isToday: isToday);
  return showScheduleSheet(
    context,
    title: oneDay ? t.l10n.mgsSummaryTitleDay : t.l10n.mgsSummaryTitleRange,
    body: (_) => DaySummaryBody(sum: sum, zone: zone, oneDay: oneDay),
  );
}

class DaySummaryBody extends StatefulWidget {
  const DaySummaryBody({super.key, required this.sum, required this.zone, required this.oneDay});
  final DaySummary sum;
  final String zone;
  final bool oneDay;

  @override
  State<DaySummaryBody> createState() => _DaySummaryBodyState();
}

class _DaySummaryBodyState extends State<DaySummaryBody> {
  static const _top = 5;
  bool _all = false;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    final sum = widget.sum;
    String hours(int m) => l10n.mgsSumHoursUnit(hoursText(m));
    String stateLabel(StateKey s) => s.isOutcome ? t.outcome(s.key) : (s.key == 'trial' ? l10n.mgsStatusTrial : l10n.mgsSumStateActive);

    Widget heading(String text, {String? sub}) => Padding(
      padding: const EdgeInsets.only(top: Spacing.spacing4, bottom: Spacing.spacing1),
      child: Text.rich(TextSpan(children: [TextSpan(text: text, style: theme.textTheme.titleSmall), if (sub != null) TextSpan(text: '  $sub', style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant))])),
    );

    Widget people(List<PersonLoad> list, {required bool supervisors, required int max}) {
      final c = ScheduleColors.of(context);
      final top = list.isEmpty || list.first.minutes == 0 ? 1 : list.first.minutes;
      return Column(
        children: [
          for (final p in list.take(max))
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 4),
              child: Semantics(
                container: true,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        if (supervisors) ...[Container(width: 10, height: 10, decoration: BoxDecoration(color: c.swatch(p.colorKey).$1, shape: BoxShape.circle)), const SizedBox(width: 6)],
                        Expanded(child: Text(p.name.isEmpty ? l10n.mgsSumNoSupervisor : p.name, maxLines: 1, overflow: TextOverflow.ellipsis)),
                        Text('${p.lessons}', style: theme.textTheme.labelLarge),
                        const SizedBox(width: 8),
                        Text(hours(p.minutes), style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                      ],
                    ),
                    const SizedBox(height: 3),
                    Align(
                      alignment: AlignmentDirectional.centerStart,
                      child: FractionallySizedBox(
                        widthFactor: (p.minutes / top).clamp(0.04, 1.0),
                        child: Container(height: 4, decoration: BoxDecoration(color: theme.colorScheme.primary.withValues(alpha: 0.55), borderRadius: BorderRadius.circular(2))),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      );
    }

    Widget total(String label, String value, {String? hint}) => Expanded(
      child: Tooltip(
        message: hint ?? '',
        child: Column(
          children: [
            Text(value, style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700), textAlign: TextAlign.center),
            Text(label, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant), textAlign: TextAlign.center),
          ],
        ),
      ),
    );

    String? peakText() {
      final p = sum.peak;
      if (p == null) return null;
      final clock = t.clock(p.minute + zoneShiftMinutes(widget.zone, p.date));
      final when = widget.oneDay ? clock : '${t.dayLabel(p.date, 'EEE d MMM')} $clock';
      return l10n.mgsSumPeakValue(when, t.lessonsCount(p.lessons));
    }

    final peak = peakText();
    return ListView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing6),
      children: [
        Text(l10n.mgsSumScope, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
        if (sum.lessons == 0)
          Padding(padding: const EdgeInsets.only(top: Spacing.spacing4), child: Text(l10n.mgsSumEmpty, key: const ValueKey('summary-empty')))
        else ...[
          const SizedBox(height: Spacing.spacing3),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              total(l10n.mgsSumLessons, '${sum.lessons}'),
              total(l10n.mgsSumHours, hours(sum.minutes)),
              total(l10n.mgsSumDelivered, hours(sum.deliveredMinutes), hint: l10n.mgsSumDeliveredHint),
            ],
          ),
          Padding(padding: const EdgeInsets.only(top: 4), child: Text(l10n.mgsSumDeliveredHint, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant))),
          heading(l10n.mgsSumStates),
          for (final s in sum.states)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 3),
              child: Row(children: [Expanded(child: Text(stateLabel(s.$1))), Text('${s.$2}', style: theme.textTheme.labelLarge)]),
            ),
          if (sum.makeup > 0) Text('${l10n.mgsSumMakeup}: ${sum.makeup}', style: theme.textTheme.bodySmall),
          if (sum.heldBack > 0) Text(l10n.mgsSumHeldBack('${sum.heldBack}'), style: theme.textTheme.bodySmall),
          if (sum.supervisors.isNotEmpty) ...[
            heading(l10n.mgsSumSupervisors, sub: l10n.mgsSumBusiestFirst),
            people(sum.supervisors, supervisors: true, max: sum.supervisors.length),
          ],
          heading(l10n.mgsSumTeachers, sub: l10n.mgsSumBusiestFirst),
          people(sum.teachers, supervisors: false, max: _all ? sum.teachers.length : _top),
          if (sum.teachers.length > _top)
            Align(
              alignment: AlignmentDirectional.centerStart,
              child: TextButton(onPressed: () => setState(() => _all = !_all), child: Text(_all ? l10n.mgsSumShowLess : l10n.mgsSumShowAll('${sum.teachers.length}'))),
            ),
          heading(l10n.mgsSumMore),
          if (peak != null) _Fact(l10n.mgsSumPeak, peak),
          _Fact(l10n.mgsSumWorking, l10n.mgsSumWorkingValue('${sum.working}', '${sum.workingIdle}')),
          if (sum.passed != null && sum.upcoming != null) _Fact(l10n.mgsSumPassed, l10n.mgsSumPassedValue('${sum.passed}', '${sum.upcoming}')),
        ],
      ],
    );
  }
}

class _Fact extends StatelessWidget {
  const _Fact(this.label, this.value);
  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 3),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [Expanded(child: Text(label, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant))), const SizedBox(width: 12), Flexible(child: Text(value, textAlign: TextAlign.end))],
      ),
    );
  }
}

// -- Figures ----------------------------------------------------------------------------------------------------------

/// Four figures for exactly what is shown: how much of the shift time is used (the key one), shift time nobody holds,
/// booked hours and leave. They appear with their numbers, never as an empty frame.
class FiguresBar extends StatelessWidget {
  const FiguresBar({super.key, required this.stats});
  final CalendarStats? stats;

  @override
  Widget build(BuildContext context) {
    final s = stats;
    if (s == null) return const SizedBox.shrink();
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    Widget fig(String label, String value, {bool key = false, String? hint}) => Tooltip(
      message: hint ?? '',
      child: Semantics(
        container: true,
        label: '$label $value',
        excludeSemantics: true,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          decoration: BoxDecoration(
            color: key ? theme.colorScheme.primaryContainer : theme.colorScheme.surfaceContainerHighest,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(label, style: theme.textTheme.labelSmall?.copyWith(color: key ? theme.colorScheme.onPrimaryContainer : theme.colorScheme.onSurfaceVariant)),
              Text(value, style: theme.textTheme.titleSmall?.copyWith(fontWeight: FontWeight.w700, color: key ? theme.colorScheme.onPrimaryContainer : null)),
            ],
          ),
        ),
      ),
    );

    return SingleChildScrollView(
      key: const ValueKey('figures'),
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing3),
      child: Row(
        children: [
          fig(l10n.mgsUtilization, t.percent(s.utilization), key: true, hint: s.base > 0 ? l10n.mgsUtilizationHint(t.hours(s.inShiftBookedMinutes), t.hours(s.base)) : null),
          const SizedBox(width: 6),
          fig(l10n.mgsEmptyHours, t.hoursUnit(s.emptyMinutes)),
          const SizedBox(width: 6),
          fig(l10n.mgsTeachingHours, t.hoursUnit(s.bookedMinutes), hint: l10n.mgsHeldSoFar(t.hours(s.heldMinutes))),
          if (s.inShiftLeaveMinutes > 0) ...[const SizedBox(width: 6), fig(l10n.mgsLeaveHours, t.hoursUnit(s.inShiftLeaveMinutes))],
        ],
      ),
    );
  }
}

// -- Each teacher's numbers -------------------------------------------------------------------------------------------

Future<void> showTeacherHours(BuildContext context, {required ScheduleViewState state, required int weekStart}) {
  return showScheduleSheet(context, title: L10n.of(context).mgsByTeacher, body: (_) => TeacherHoursBody(state: state, weekStart: weekStart));
}

/// Teacher hours for a day, a week or a month, booked and empty, from the same capacity as the grid: one stats read per
/// period with the calendar's own filters. Opens on the period the page is showing.
class TeacherHoursBody extends ConsumerStatefulWidget {
  const TeacherHoursBody({super.key, required this.state, required this.weekStart});
  final ScheduleViewState state;
  final int weekStart;

  @override
  ConsumerState<TeacherHoursBody> createState() => _TeacherHoursBodyState();
}

class _TeacherHoursBodyState extends ConsumerState<TeacherHoursBody> {
  late ScheduleViewMode _period = widget.state.calendarView;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final q = ScheduleQuery(widget.state.copyWith(view: _period).apiQuery(widget.weekStart));
    final stats = ref.watch(calendarStatsProvider(q));
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4),
          child: SegmentedButton<ScheduleViewMode>(
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: ScheduleViewMode.day, label: Text(l10n.mgsViewDay)),
              ButtonSegment(value: ScheduleViewMode.week, label: Text(l10n.mgsViewWeek)),
              ButtonSegment(value: ScheduleViewMode.month, label: Text(l10n.mgsViewMonth)),
            ],
            selected: {_period},
            onSelectionChanged: (v) => setState(() => _period = v.first),
          ),
        ),
        const SizedBox(height: Spacing.spacing2),
        Expanded(
          child: stats.when(
            loading: () => const JawwidLoadingView(),
            error: (e, _) => JawwidErrorView(title: L10n.of(context).ciActionFailed, retryLabel: l10n.retryAction, onRetry: () => ref.invalidate(calendarStatsProvider(q))),
            data: (s) => ByTeacherTable(stats: s),
          ),
        ),
      ],
    );
  }
}

/// Each teacher's own figures for the view: a true table, compared down the page (scrolls sideways on a small phone).
class ByTeacherTable extends StatelessWidget {
  const ByTeacherTable({super.key, required this.stats});
  final CalendarStats stats;

  static const _nameW = 150.0;
  static const _numW = 66.0;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final l10n = t.l10n;
    final theme = Theme.of(context);
    final rows = stats.teachers;
    int shift(CalendarTeacher x) => x.totals.shiftMinutes > 0 ? x.totals.shiftMinutes : x.totals.workMinutes;
    int empty(CalendarTeacher x) => x.totals.shiftMinutes > 0 ? x.totals.emptyMinutes : x.totals.freeMinutes;
    Widget cell(String text, {bool head = false, bool warn = false}) => SizedBox(
      width: _numW,
      child: Text(
        text,
        textAlign: TextAlign.end,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: (head ? theme.textTheme.labelSmall : theme.textTheme.bodySmall)?.copyWith(fontWeight: head ? FontWeight.w600 : null, color: warn ? ScheduleColors.of(context).alert : (head ? theme.colorScheme.onSurfaceVariant : null)),
      ),
    );
    Widget line(Widget name, List<Widget> cells, {Color? color}) => Container(
      color: color,
      padding: const EdgeInsetsDirectional.symmetric(horizontal: Spacing.spacing4, vertical: 6),
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [SizedBox(width: _nameW, child: name), ...cells]),
    );
    const width = _nameW + _numW * 5 + Spacing.spacing4 * 2;
    final narrow = MediaQuery.sizeOf(context).width;
    return Semantics(
      container: true,
      label: l10n.mgsByTeacher,
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: SizedBox(
          width: width < narrow ? narrow : width,
          child: Column(
            children: [
              line(Text(l10n.mgsTeacher, style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600)), [
                cell(l10n.mgsColShift, head: true),
                cell(l10n.mgsColBooked, head: true),
                cell(l10n.mgsColUsed, head: true),
                cell(l10n.mgsColRemaining, head: true),
                cell(l10n.mgsColOutside, head: true),
              ]),
              const Divider(height: 1),
              Expanded(
                child: ListView.builder(
                  itemCount: rows.length,
                  itemBuilder: (context, i) {
                    final x = rows[i];
                    final leave = x.totals.inShiftLeaveMinutes > 0 ? '${l10n.mgsColLeave} ${t.hoursUnit(x.totals.inShiftLeaveMinutes)}' : null;
                    return line(
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(x.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.bodyMedium),
                          Text(t.joinList([t.category(x.category), ?leave]), maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                        ],
                      ),
                      [
                        cell(shift(x) > 0 ? t.hoursUnit(shift(x)) : '—'),
                        cell(t.hoursUnit(x.totals.bookedMinutes)),
                        cell(t.percent(x.utilization)),
                        cell(t.hoursUnit(empty(x))),
                        cell(t.hoursUnit(x.totals.outsideMinutes), warn: x.totals.outsideMinutes > 0),
                      ],
                    );
                  },
                ),
              ),
              const Divider(height: 1),
              line(Text(l10n.mgsColTotal, style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w700)), [
                cell(t.hoursUnit(rows.fold(0, (n, x) => n + shift(x)))),
                cell(t.hoursUnit(rows.fold(0, (n, x) => n + x.totals.bookedMinutes))),
                cell(''),
                cell(t.hoursUnit(rows.fold(0, (n, x) => n + empty(x)))),
                cell(t.hoursUnit(rows.fold(0, (n, x) => n + x.totals.outsideMinutes))),
              ]),
            ],
          ),
        ),
      ),
    );
  }
}

// -- The symbols legend ------------------------------------------------------------------------------------------------

Future<void> showScheduleLegend(
  BuildContext context, {
  required List<ScheduleSupervisor> supervisors,
  required List<String> selected,
  required void Function(String id) onToggle,
}) {
  return showScheduleSheet(context, title: L10n.of(context).mgsLegend, body: (_) => LegendBody(supervisors: supervisors, selected: selected, onToggle: onToggle));
}

/// What each lane band and lesson shape means, and the supervisors' colours (choosing one shows only their students).
/// Every state is a shape as well as a colour.
class LegendBody extends StatefulWidget {
  const LegendBody({super.key, required this.supervisors, required this.selected, required this.onToggle});
  final List<ScheduleSupervisor> supervisors;
  final List<String> selected;
  final void Function(String id) onToggle;

  @override
  State<LegendBody> createState() => _LegendBodyState();
}

class _LegendBodyState extends State<LegendBody> {
  late final List<String> _selected = [...widget.selected];

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final c = ScheduleColors.of(context);
    final (skyFill, skyBorder) = c.swatch('sky');
    final (greenFill, greenBorder) = c.swatch('green');
    Widget title(String s) => Padding(padding: const EdgeInsets.only(top: Spacing.spacing4, bottom: Spacing.spacing1), child: Text(s, style: theme.textTheme.titleSmall));
    Widget item(Widget sample, String text) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(crossAxisAlignment: CrossAxisAlignment.center, children: [SizedBox(width: 34, child: Center(child: sample)), const SizedBox(width: 10), Expanded(child: Text(text, style: theme.textTheme.bodyMedium))]),
    );
    Widget band(Color color, {Color? border, bool hatch = false, bool line = false}) => Container(
      width: 28,
      height: line ? 18 : 14,
      decoration: BoxDecoration(color: line ? null : color, border: border == null ? null : Border.all(color: border), borderRadius: BorderRadius.circular(2)),
      child: line ? Center(child: Container(width: 2, color: color)) : (hatch ? CustomPaint(painter: _HatchPainter(theme.colorScheme.outline)) : null),
    );
    const icon = 12.0;
    Widget withIcon(IconData i, Color color) => Icon(i, size: icon, color: color);

    return ListView(
      padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, 0, Spacing.spacing5, Spacing.spacing6),
      children: [
        title(l10n.mgsLegendLane),
        item(band(c.free), l10n.mgsLegendFree),
        item(band(theme.colorScheme.surface, border: theme.dividerColor), l10n.mgsWorkBand),
        item(band(c.off), l10n.mgsOffHours),
        item(band(theme.colorScheme.surface, border: theme.dividerColor, hatch: true), l10n.mgsLeaveBand),
        item(band(c.nowRed, line: true), l10n.mgsNowLine),
        title(l10n.mgsLegendLessons),
        item(LessonSample(fill: skyFill, border: skyBorder), l10n.mgsLegendSupervisorFill),
        item(const LessonSample(), l10n.mgsNoColorLesson),
        item(LessonSample(fill: c.groupFill, border: c.groupBorder, group: true, child: withIcon(Icons.groups_2_outlined, ScheduleColors.onFill)), l10n.mgsLegendGroup),
        item(LessonSample(fill: skyFill, border: skyBorder, trial: true), l10n.mgsLegendTrial),
        item(LessonSample(fill: skyFill, border: skyBorder, child: withIcon(Icons.history, ScheduleColors.onFill)), l10n.mgsLegendMakeup),
        item(LessonSample(paused: true, child: withIcon(Icons.pause, c.pauseText)), l10n.mgsLegendPaused),
        item(
          LessonSample(
            fill: skyFill,
            border: skyBorder,
            child: Container(width: 13, height: 13, decoration: BoxDecoration(shape: BoxShape.circle, color: c.returning), child: const Icon(Icons.how_to_reg, size: 9, color: ScheduleColors.onFill)),
          ),
          l10n.mgsLegendReturning,
        ),
        item(const LessonSample(struck: true), l10n.mgsNotHappening),
        item(LessonSample(fill: skyFill, border: skyBorder, held: true, child: withIcon(Icons.lock_outline, ScheduleColors.onFill)), l10n.mgsPaymentHold),
        item(Opacity(opacity: 0.55, child: LessonSample(fill: skyFill, border: skyBorder)), l10n.mgsPastLesson),
        item(LessonSample(fill: skyFill, border: skyBorder, outside: true), l10n.mgsOutsideShift),
        item(
          Row(mainAxisSize: MainAxisSize.min, children: [LessonSample(fill: skyFill, border: skyBorder, size: const Size(14, 16)), const SizedBox(width: 2), LessonSample(fill: greenFill, border: greenBorder, size: const Size(14, 16))]),
          l10n.mgsLegendClash,
        ),
        item(const LessonSample(ghost: true), l10n.mgsLegendSubstitute),
        if (widget.supervisors.isNotEmpty) ...[
          title(l10n.mgsSupervisorsFilter),
          Text(l10n.mgsSupervisorsHint, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
          const SizedBox(height: Spacing.spacing2),
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              for (final s in widget.supervisors)
                FilterChip(
                  avatar: Container(width: 12, height: 12, decoration: BoxDecoration(color: c.swatch(s.colorKey).$1, shape: BoxShape.circle, border: Border.all(color: c.swatch(s.colorKey).$2))),
                  label: Text(s.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                  tooltip: isPaletteKey(s.colorKey) ? null : l10n.mgsNoColor,
                  selected: _selected.contains(s.id),
                  onSelected: (_) {
                    setState(() => _selected.contains(s.id) ? _selected.remove(s.id) : _selected.add(s.id));
                    widget.onToggle(s.id);
                  },
                ),
            ],
          ),
        ],
      ],
    );
  }
}

class _HatchPainter extends CustomPainter {
  const _HatchPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final p = Paint()..color = color.withValues(alpha: 0.7)..strokeWidth = 1;
    canvas.save();
    canvas.clipRect(Offset.zero & size);
    for (double x = -size.height; x < size.width; x += 5) {
      canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), p);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(_HatchPainter o) => o.color != color;
}
