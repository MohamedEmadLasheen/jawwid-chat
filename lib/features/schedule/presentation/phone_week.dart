import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/schedule_board_model.dart';
import '../domain/schedule_issues.dart';
import '../domain/schedule_view_state.dart';
import 'frozen_grid.dart';
import 'lesson_block.dart';
import 'schedule_text.dart';

/// The week on a phone (owner, 2026-12-17): the day turned on its side and stacked. Days are rows (all seven, scrolled
/// down), half-hour times are columns across the top, and a lesson is a box that starts at its time and is as wide as it
/// is long. The day column stays put while the grid scrolls sideways and the time header stays put while it scrolls down.
/// Everything is start-based, so RTL mirrors the whole grid (day column on the right, time running right to left).
class PhoneWeek extends StatefulWidget {
  const PhoneWeek({super.key, required this.data, required this.findings, required this.today, required this.onLesson});

  final CalendarWindow data;
  final ScheduleFindings findings;
  final String today;
  final void Function(CalendarLesson) onLesson;

  static const slotPx = 48.0;
  static const lanePx = 64.0;
  static const headPx = 64.0;
  static const axisPx = 34.0;

  @override
  State<PhoneWeek> createState() => _PhoneWeekState();
}

class _PhoneWeekState extends State<PhoneWeek> {
  late _WeekModel _m = _WeekModel.of(widget.data);

  @override
  void didUpdateWidget(PhoneWeek old) {
    super.didUpdateWidget(old);
    if (!identical(old.data, widget.data)) _m = _WeekModel.of(widget.data);
  }

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final theme = Theme.of(context);
    final c = ScheduleColors.of(context);
    final lo = _m.lo;
    final slots = ((_m.hi - lo) / slotMinutes).round().clamp(1, 1000);
    double px(int minute) => (minute - lo) / slotMinutes * PhoneWeek.slotPx;

    final axis = FrozenRow(
      height: PhoneWeek.axisPx,
      head: Container(color: theme.colorScheme.surface, alignment: Alignment.center, child: Text(t.l10n.mgsWeekDays, style: theme.textTheme.labelSmall, maxLines: 1, overflow: TextOverflow.ellipsis)),
      track: Container(
        decoration: BoxDecoration(color: theme.colorScheme.surface, border: Border(bottom: BorderSide(color: theme.dividerColor))),
        child: Stack(
          children: [
            for (var i = 0; i < slots; i++)
              PositionedDirectional(
                start: i * PhoneWeek.slotPx,
                width: PhoneWeek.slotPx,
                top: 0,
                bottom: 0,
                child: Container(
                  padding: const EdgeInsetsDirectional.only(start: 3, top: 4),
                  decoration: BoxDecoration(border: BorderDirectional(start: BorderSide(color: (lo + i * slotMinutes) % 60 == 0 ? theme.colorScheme.outline : theme.dividerColor))),
                  child: Text(t.clock(lo + i * slotMinutes), maxLines: 2, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(fontSize: 10, height: 1.1, fontWeight: (lo + i * slotMinutes) % 60 == 0 ? FontWeight.w600 : FontWeight.w400)),
                ),
              ),
          ],
        ),
      ),
    );

    final rows = <FrozenRow>[
      for (final d in daysOf(widget.data.from, widget.data.to))
        () {
          final list = _m.byDay[d] ?? const <CalendarLesson>[];
          final lanes = layLanes(list);
          final laneCount = list.isEmpty ? 1 : lanes.values.reduce((a, b) => a > b ? a : b) + 1;
          final isToday = d == widget.today;
          final heading = t.dayLabel(d, 'EEEE d MMMM');
          return FrozenRow(
            key: d,
            height: laneCount * PhoneWeek.lanePx,
            head: Semantics(
              label: isToday ? '$heading، ${t.l10n.mgsTodayMark}' : heading,
              excludeSemantics: true,
              child: Container(
                decoration: BoxDecoration(
                  color: theme.colorScheme.surface,
                  border: Border(bottom: BorderSide(color: theme.dividerColor), top: isToday ? BorderSide(color: theme.colorScheme.tertiary, width: 2) : BorderSide.none),
                ),
                alignment: Alignment.center,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(t.weekdayShort(isoWeekday(d)), style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
                    Text('${int.parse(d.substring(8))}', style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700, color: isToday ? theme.colorScheme.tertiary : null)),
                  ],
                ),
              ),
            ),
            track: Container(
              decoration: BoxDecoration(border: Border(bottom: BorderSide(color: theme.dividerColor))),
              child: Stack(
                clipBehavior: Clip.none,
                children: [
                  for (final (a, b) in _m.freeByDay[d] ?? const <Span>[])
                    if (b > lo && a < _m.hi)
                      PositionedDirectional(
                        start: px(a < lo ? lo : a),
                        width: px(b > _m.hi ? _m.hi : b) - px(a < lo ? lo : a),
                        top: 0,
                        bottom: 0,
                        child: ColoredBox(color: c.free),
                      ),
                  if (list.isEmpty)
                    PositionedDirectional(start: 8, top: 0, bottom: 0, child: Center(child: Text(t.l10n.mgsNoLessonsDay, style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.onSurface)))),
                  for (final l in list)
                    Builder(
                      builder: (context) {
                        final a = CairoStamp.minuteOn(l.startsAt, d) < lo ? lo : CairoStamp.minuteOn(l.startsAt, d);
                        final bRaw = CairoStamp.minuteOn(l.endsAt, d);
                        final b = bRaw > _m.hi ? _m.hi : bRaw;
                        if (b <= a) return const SizedBox.shrink();
                        final clash = widget.findings.clashing.contains(l.id);
                        final unc = widget.findings.uncovered.contains(l.id);
                        final look = LessonLook(miss: false, past: false, clash: clash, uncovered: unc);
                        final teacher = _m.teacherOf[l.teacherId];
                        final label = t.joinList([t.lessonLabel(l, clash: clash, uncovered: unc), ?teacher]);
                        final w = px(b) - px(a);
                        final narrow = w < 90;
                        return PositionedDirectional(
                          start: px(a),
                          width: w,
                          top: (lanes[l.id] ?? 0) * PhoneWeek.lanePx + 4,
                          height: PhoneWeek.lanePx - 8,
                          child: LessonBlock(
                            lesson: l,
                            look: look,
                            label: label,
                            onTap: () => widget.onLesson(l),
                            padding: const EdgeInsetsDirectional.fromSTEB(6, 2, 3, 2),
                            child: (context, text, colors) {
                              final name = t.name(l);
                              final back = t.backLabel(l);
                              return Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  // Another supervisor's child: time and colour only, never a name.
                                  if (!l.anonymous)
                                    Text(narrow ? (l.isGroup ? '${ScheduleText.shortName(l.groupName ?? '')} ${l.studentCount ?? 0}' : ScheduleText.shortName(name)) : name, maxLines: 1, softWrap: false, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(color: text, fontWeight: FontWeight.w700, height: 1.15)),
                                  Row(
                                    children: [
                                      ...lessonMarks(l, colors, text, 12).map((w) => Padding(padding: const EdgeInsetsDirectional.only(end: 2), child: w)),
                                      Flexible(child: Text(t.clockBare(l.start.minute), maxLines: 1, softWrap: false, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(color: text, height: 1.15))),
                                      if (back != null && !narrow) Flexible(child: Text(' $back', maxLines: 1, softWrap: false, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(color: text, height: 1.15))),
                                    ],
                                  ),
                                  if (teacher != null)
                                    Text(narrow ? ScheduleText.shortName(teacher) : teacher, maxLines: 1, softWrap: false, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(color: text.withValues(alpha: 0.9), fontSize: 10.5, height: 1.15)),
                                ],
                              );
                            },
                          ),
                        );
                      },
                    ),
                ],
              ),
            ),
          );
        }(),
    ];

    return Semantics(
      container: true,
      label: t.l10n.mgsWeekDays,
      child: FrozenGrid(
        key: ValueKey(widget.data.from),
        headWidth: PhoneWeek.headPx,
        trackWidth: slots * PhoneWeek.slotPx,
        topRows: [axis],
        rows: rows,
      ),
    );
  }
}

class _WeekModel {
  _WeekModel(this.lo, this.hi, this.byDay, this.freeByDay, this.teacherOf);
  final int lo;
  final int hi;
  final Map<String, List<CalendarLesson>> byDay;
  final Map<String, List<Span>> freeByDay;
  final Map<String, String> teacherOf;

  static _WeekModel of(CalendarWindow data) {
    final range = hourRange(data.days, data.lessons);
    final byDay = <String, List<CalendarLesson>>{};
    for (final l in data.lessons) {
      // With a student or family filter, the teacher's other bookings are not this week's story.
      if (data.lessonFilter && !l.matches) continue;
      (byDay[l.day] ??= []).add(l);
    }
    for (final list in byDay.values) {
      list.sort((a, b) => a.startsAt != b.startsAt ? a.startsAt.compareTo(b.startsAt) : a.endsAt.compareTo(b.endsAt));
    }
    // The server's empty stretches, as one set of bands per day.
    final freeRaw = <String, List<Span>>{};
    for (final d in data.days) {
      for (final i in [...d.empty, ...d.free]) {
        (freeRaw[d.day] ??= []).add((CairoStamp.minuteOn(i.from, d.day), CairoStamp.minuteOn(i.to, d.day)));
      }
    }
    return _WeekModel(range.lo, range.hi, byDay, {for (final e in freeRaw.entries) e.key: mergeSpans(e.value)}, {for (final t in data.teachers) t.id: t.name});
  }
}
