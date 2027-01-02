import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/display_zones.dart';
import '../domain/schedule_board_model.dart';
import '../domain/schedule_issues.dart';
import '../domain/students_board_model.dart';
import 'frozen_grid.dart';
import 'lesson_block.dart';
import 'schedule_text.dart';

/// The students view: the day board turned around (students by time). Same 48 half-hour columns, same lesson blocks
/// (the supervisor's colour, the same marks), the same frozen head and time header, the same lesson-count strip. A student
/// is a row; a group (PD-94) is ONE row with one block; another supervisor's student is an unnamed row. Rows are built
/// lazily and all one height (overlapping lessons of a student share that height in lanes), so the academy's whole
/// student list costs only what is on screen.
class StudentsBoard extends StatefulWidget {
  const StudentsBoard({
    super.key,
    required this.data,
    required this.day,
    required this.learners,
    required this.findings,
    required this.now,
    required this.isToday,
    required this.zone,
    required this.detailed,
    required this.hideEmpty,
    required this.onLesson,
  });

  final CalendarWindow data;
  final String day;

  /// The students the server lists for this viewer (empty rows unless [hideEmpty]).
  final List<OptionLearner> learners;
  final ScheduleFindings findings;
  final DateTime now;
  final bool isToday;
  final String zone;
  final bool detailed;
  final bool hideEmpty;
  final void Function(CalendarLesson) onLesson;

  static const headWidth = 104.0;
  static const rowHeight = 28.0;
  static const axisHeight = 40.0;
  static const countHeight = 26.0;

  @override
  State<StudentsBoard> createState() => _StudentsBoardState();
}

class _StudentsBoardState extends State<StudentsBoard> {
  late List<StudentRow> _rows = _build();
  late List<List<CalendarLesson>> _perSlot = _slots();

  List<StudentRow> _build() => buildStudentRows(lessons: widget.data.lessons, day: widget.day, learners: widget.learners, hideEmpty: widget.hideEmpty);
  List<List<CalendarLesson>> _slots() => slotLessons([
    for (final l in widget.data.lessons)
      if (l.day == widget.day) l,
  ], widget.day);

  @override
  void didUpdateWidget(StudentsBoard old) {
    super.didUpdateWidget(old);
    if (!identical(old.data, widget.data) || old.day != widget.day || old.hideEmpty != widget.hideEmpty || !identical(old.learners, widget.learners)) {
      _rows = _build();
      _perSlot = _slots();
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final c = ScheduleColors.of(context);
    final theme = Theme.of(context);
    final slot = widget.detailed ? 44.0 : 28.0;
    final trackWidth = slot * slotCount;
    final shift = zoneShiftMinutes(widget.zone, widget.day);
    final nowMin = widget.isToday ? CairoStamp.minuteOn(widget.now.toUtc().toIso8601String(), widget.day) : null;
    final ref = widget.isToday ? nowMin! : CairoStamp.of(widget.now.toUtc().toIso8601String()).minute;
    final anchor = (((ref - 60) / slotMinutes).floor() * slotMinutes).clamp(0, dayMinutes);
    final teachers = {for (final x in widget.data.teachers) x.id: x.name};
    final nowMs = widget.now.millisecondsSinceEpoch;

    if (_rows.isEmpty) {
      return Padding(
        padding: const EdgeInsets.all(20),
        child: Center(child: Text(t.l10n.mgsNoStudents, style: theme.textTheme.bodyMedium)),
      );
    }

    final axis = FrozenRow(
      height: StudentsBoard.axisHeight,
      head: _Head(text: t.l10n.mgsStudentsBoardCorner, muted: true),
      track: _Axis(slot: slot, shift: shift, detailed: widget.detailed, t: t, nowMin: nowMin, colors: c),
    );
    final counts = FrozenRow(
      height: StudentsBoard.countHeight,
      head: _Head(text: t.l10n.mgsBoardCount, muted: true),
      track: _Counts(slot: slot, perSlot: _perSlot, shift: shift, t: t, onSlot: (i) => _openSlot(context, i, t, teachers)),
    );

    final rows = [
      for (final r in _rows)
        FrozenRow(
          key: '${r.kind.name}-${r.id}',
          height: StudentsBoard.rowHeight,
          head: _RowHead(row: r, t: t, colors: c),
          track: _Track(
            row: r,
            day: widget.day,
            slot: slot,
            findings: widget.findings,
            lessonFilter: widget.data.lessonFilter,
            nowMs: nowMs,
            zone: widget.zone,
            teachers: teachers,
            t: t,
            colors: c,
            onLesson: widget.onLesson,
          ),
        ),
    ];

    return Semantics(
      container: true,
      label: t.l10n.mgsStudentsBoardLabel,
      child: FrozenGrid(
        key: ValueKey('students|${widget.day}|${widget.detailed}'),
        headWidth: StudentsBoard.headWidth,
        trackWidth: trackWidth,
        topRows: [axis, counts],
        rows: rows,
        initialOffset: (anchor / dayMinutes) * trackWidth,
        overlay: nowMin == null
            ? null
            : Stack(
                children: [
                  PositionedDirectional(
                    start: (nowMin / dayMinutes) * trackWidth - 1,
                    top: 0,
                    bottom: 0,
                    width: 2,
                    child: ColoredBox(color: c.nowRed),
                  ),
                ],
              ),
      ),
    );
  }

  void _openSlot(BuildContext context, int i, ScheduleText t, Map<String, String> teachers) {
    final lessons = _perSlot[i];
    final time = t.clock(i * slotMinutes + zoneShiftMinutes(widget.zone, widget.day));
    showModalBottomSheet<void>(
      context: context,
      useRootNavigator: true,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (sheet) => SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(sheet).height * 0.7),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 8),
                child: Text(t.l10n.mgsBoardCountTitle(time), style: Theme.of(sheet).textTheme.titleMedium),
              ),
              Flexible(
                child: ListView.builder(
                  shrinkWrap: true,
                  padding: const EdgeInsetsDirectional.fromSTEB(16, 0, 16, 16),
                  itemCount: lessons.length,
                  itemBuilder: (_, k) {
                    final l = lessons[k];
                    return Card(
                      margin: const EdgeInsets.only(bottom: 6),
                      child: ListTile(
                        title: Text(l.anonymous ? t.l10n.mgsAnonymousLesson : t.name(l), maxLines: 1, overflow: TextOverflow.ellipsis),
                        subtitle: Text('${teachers[l.teacherId] ?? ''}\n${t.lessonTime(l)}'),
                        isThreeLine: true,
                        onTap: () {
                          Navigator.of(sheet).pop();
                          widget.onLesson(l);
                        },
                      ),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Head extends StatelessWidget {
  const _Head({required this.text, this.muted = false});
  final String text;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      alignment: AlignmentDirectional.centerStart,
      padding: const EdgeInsetsDirectional.only(start: 8, end: 4),
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(bottom: BorderSide(color: theme.dividerColor)),
      ),
      child: Text(
        text,
        maxLines: 1,
        overflow: TextOverflow.ellipsis,
        style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600, color: muted ? theme.colorScheme.onSurfaceVariant : null),
      ),
    );
  }
}

/// A student's name; a group's name with its size; "another supervisor's student" for the unnamed rows.
class _RowHead extends StatelessWidget {
  const _RowHead({required this.row, required this.t, required this.colors});
  final StudentRow row;
  final ScheduleText t;
  final ScheduleColors colors;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final other = row.kind == StudentRowKind.other;
    final group = row.kind == StudentRowKind.group;
    final label = other ? t.l10n.mgsAnonymousLesson : (row.name.isEmpty ? t.l10n.mgsGroupLesson : row.name);
    final style = theme.textTheme.labelMedium?.copyWith(
      fontWeight: FontWeight.w600,
      color: other ? theme.colorScheme.onSurfaceVariant : null,
      fontStyle: other ? FontStyle.italic : null,
    );
    return Container(
      padding: const EdgeInsetsDirectional.only(start: 8, end: 4),
      decoration: BoxDecoration(
        color: group ? colors.groupFill.withValues(alpha: 0.18) : null,
        border: Border(bottom: BorderSide(color: theme.dividerColor.withValues(alpha: 0.5))),
      ),
      child: Row(
        children: [
          if (group)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: 3),
              child: Icon(Icons.groups_2_outlined, size: 13, color: colors.groupBorder),
            ),
          Expanded(
            child: Text(label, maxLines: 1, overflow: TextOverflow.ellipsis, style: style),
          ),
        ],
      ),
    );
  }
}

class _Axis extends StatelessWidget {
  const _Axis({required this.slot, required this.shift, required this.detailed, required this.t, required this.nowMin, required this.colors});
  final double slot;
  final int shift;
  final bool detailed;
  final ScheduleText t;
  final int? nowMin;
  final ScheduleColors colors;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = theme.textTheme.labelSmall?.copyWith(fontSize: 11, height: 1);
    return Container(
      decoration: BoxDecoration(
        color: theme.colorScheme.surface,
        border: Border(bottom: BorderSide(color: theme.dividerColor)),
      ),
      child: Stack(
        clipBehavior: Clip.none,
        children: [
          for (var i = 0; i < slotCount; i++)
            PositionedDirectional(
              start: i * slot,
              top: 0,
              bottom: 0,
              width: slot,
              child: Builder(
                builder: (_) {
                  final dm = displayMinute(i * slotMinutes, shift);
                  final hour = dm % 60 == 0;
                  final label = hour ? t.hourLabel(dm ~/ 60) : (detailed ? t.clockBare(dm) : null);
                  return Container(
                    padding: const EdgeInsetsDirectional.only(start: 3, top: 5),
                    decoration: BoxDecoration(
                      border: BorderDirectional(
                        start: BorderSide(
                          color: dm == 0 && i > 0 ? theme.colorScheme.onSurface : (hour ? theme.colorScheme.outline : theme.dividerColor),
                          width: dm == 0 && i > 0 ? 2 : 1,
                        ),
                      ),
                    ),
                    child: label == null
                        ? null
                        : Align(
                            alignment: AlignmentDirectional.topStart,
                            child: Text(
                              label,
                              maxLines: 1,
                              softWrap: false,
                              overflow: TextOverflow.visible,
                              style: style?.copyWith(
                                fontWeight: hour ? FontWeight.w600 : FontWeight.w400,
                                color: hour ? theme.colorScheme.onSurface : theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                  );
                },
              ),
            ),
          if (nowMin != null)
            PositionedDirectional(
              start: (nowMin! / dayMinutes) * slot * slotCount,
              bottom: 0,
              child: FractionalTranslation(
                translation: Offset(Directionality.of(context) == TextDirection.rtl ? 0.5 : -0.5, 0),
                child: Container(
                  padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  decoration: BoxDecoration(
                    color: colors.nowRed,
                    borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                  ),
                  child: Semantics(
                    label: '${t.l10n.mgsNowLine} ${t.clock(nowMin! + shift)}',
                    child: Text(
                      t.clock(nowMin! + shift),
                      style: theme.textTheme.labelSmall?.copyWith(color: ScheduleColors.onFill, fontWeight: FontWeight.w700, fontSize: 11),
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _Counts extends StatelessWidget {
  const _Counts({required this.slot, required this.perSlot, required this.shift, required this.t, required this.onSlot});
  final double slot;
  final List<List<CalendarLesson>> perSlot;
  final int shift;
  final ScheduleText t;
  final void Function(int) onSlot;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final base = theme.colorScheme.surface;
    final heat = theme.colorScheme.primary;
    return Container(
      decoration: BoxDecoration(
        border: Border(bottom: BorderSide(color: theme.dividerColor)),
      ),
      child: Stack(
        children: [
          for (var i = 0; i < slotCount; i++)
            PositionedDirectional(
              start: i * slot,
              top: 0,
              bottom: 0,
              width: slot,
              child: Builder(
                builder: (_) {
                  final n = perSlot[i].length;
                  final time = t.clock(i * slotMinutes + shift);
                  return Semantics(
                    button: n > 0,
                    label: n == 0 ? t.l10n.mgsBoardCountNone(time) : t.l10n.mgsBoardCountAt(time, '$n'),
                    excludeSemantics: true,
                    child: GestureDetector(
                      behavior: HitTestBehavior.opaque,
                      onTap: n == 0 ? null : () => onSlot(i),
                      child: Container(
                        alignment: Alignment.center,
                        color: Color.alphaBlend(heat.withValues(alpha: 0.45 * (n / 8).clamp(0.0, 1.0)), base),
                        child: n == 0 ? null : Text('$n', style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600)),
                      ),
                    ),
                  );
                },
              ),
            ),
        ],
      ),
    );
  }
}

/// One student's day: the half-hour and hour lines, then the lessons on top (the same blocks as the teachers' board).
class _Track extends StatelessWidget {
  const _Track({
    required this.row,
    required this.day,
    required this.slot,
    required this.findings,
    required this.lessonFilter,
    required this.nowMs,
    required this.zone,
    required this.teachers,
    required this.t,
    required this.colors,
    required this.onLesson,
  });

  final StudentRow row;
  final String day;
  final double slot;
  final ScheduleFindings findings;
  final bool lessonFilter;
  final int nowMs;
  final String zone;
  final Map<String, String> teachers;
  final ScheduleText t;
  final ScheduleColors colors;
  final void Function(CalendarLesson) onLesson;

  @override
  Widget build(BuildContext context) {
    final width = slot * slotCount;
    final height = StudentsBoard.rowHeight;
    final theme = Theme.of(context);
    final shift = zoneShiftMinutes(zone, day);
    return Semantics(
      container: true,
      label: row.kind == StudentRowKind.other ? t.l10n.mgsAnonymousLesson : row.name,
      child: CustomPaint(
        painter: _LinesPainter(
          tint: row.kind == StudentRowKind.group ? colors.groupFill.withValues(alpha: 0.10) : null,
          line: theme.dividerColor,
          lineStrong: theme.colorScheme.outline,
          slot: slot,
          rtl: Directionality.of(context) == TextDirection.rtl,
        ),
        child: SizedBox(
          width: width,
          height: height,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              for (final l in row.lessons)
                Builder(
                  builder: (context) {
                    final (a, b) = lessonSpan(l, day);
                    if (b <= a) return const SizedBox.shrink();
                    final lane = row.lanes[l.id] ?? const Lane(0, 1);
                    final miss = lessonFilter && !l.matches;
                    final clash = findings.clashing.contains(l.id);
                    final unc = findings.uncovered.contains(l.id);
                    final look = LessonLook(miss: miss, past: l.endMs <= nowMs, clash: clash, uncovered: unc);
                    final teacher = teachers[l.teacherId] ?? '';
                    var label = t.lessonLabel(l, miss: miss, clash: clash, uncovered: unc);
                    if (!l.anonymous && !l.isGroup && teacher.isNotEmpty) label = t.l10n.mgsStudentLessonWith(label, teacher);
                    if (zone != 'Africa/Cairo') label = '$label، ${t.clock(a + shift)} – ${t.clock(b + shift)} ${t.zoneName(zone)}';
                    final laneH = height / lane.of;
                    return PositionedDirectional(
                      start: a / dayMinutes * width,
                      width: (b - a) / dayMinutes * width,
                      top: lane.lane * laneH + (lane.of > 1 ? 1 : 2),
                      height: lane.of > 1 ? laneH - 2 : laneH - 4,
                      child: LessonBlock(
                        lesson: l,
                        look: look,
                        label: label,
                        onTap: () => onLesson(l),
                        child: (context, text, c) => Row(
                          children: [
                            ...lessonMarks(l, c, text, 11).map((w) => Padding(padding: const EdgeInsetsDirectional.only(end: 2), child: w)),
                            // The student is named by the row's head; the block says who teaches (the group's block, its size).
                            if (!l.anonymous)
                              Expanded(
                                child: Text(
                                  l.isGroup ? t.groupLabel(l) : teacher,
                                  maxLines: 1,
                                  softWrap: false,
                                  overflow: TextOverflow.clip,
                                  style: theme.textTheme.labelSmall?.copyWith(color: text, fontSize: 12, height: 1.2),
                                ),
                              ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
            ],
          ),
        ),
      ),
    );
  }
}

class _LinesPainter extends CustomPainter {
  _LinesPainter({required this.tint, required this.line, required this.lineStrong, required this.slot, required this.rtl});
  final Color? tint;
  final Color line;
  final Color lineStrong;
  final double slot;
  final bool rtl;

  @override
  void paint(Canvas canvas, Size size) {
    if (tint != null) canvas.drawRect(Offset.zero & size, Paint()..color = tint!);
    final half = Paint()
      ..color = line.withValues(alpha: 0.6)
      ..strokeWidth = 1;
    final hour = Paint()
      ..color = lineStrong
      ..strokeWidth = 1;
    for (var i = 0; i < slotCount; i++) {
      final x = rtl ? size.width - i * slot : i * slot;
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), i.isEven ? hour : half);
    }
  }

  @override
  bool shouldRepaint(_LinesPainter o) => o.tint != tint || o.line != line || o.lineStrong != lineStrong || o.slot != slot || o.rtl != rtl;
}
