import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/display_zones.dart';
import '../domain/schedule_board_model.dart';
import '../domain/schedule_issues.dart';
import 'frozen_grid.dart';
import 'lesson_block.dart';
import 'schedule_text.dart';

/// What an attention item points at: a teacher's row and the lessons of the issue.
class ScheduleHighlight {
  const ScheduleHighlight(this.teacherId, this.lessonIds);
  final String teacherId;
  final List<String> lessonIds;
}

/// The day board (owner, 2026-12-19): one academy day, teachers as thin rows grouped full-time, part-time, hourly and
/// unset, 24 hours across in half-hour columns. Names stay at the start while the day scrolls sideways; the time header and
/// the lesson-count strip stay on top while the rows scroll down. Positions are minutes of the day, so a 5:15 start or a
/// 40-minute lesson sits exactly where it is. A display zone only relabels the clock: nothing moves.
///
/// Colours keep their meaning: a lesson is its supervisor's colour, free time inside working hours is red, outside
/// working hours is grey, leave is hatched, orange is a clash. A group's own very pale tint sits under all of them.
class DayBoard extends StatefulWidget {
  const DayBoard({
    super.key,
    required this.data,
    required this.day,
    required this.findings,
    required this.now,
    required this.isToday,
    required this.zone,
    required this.detailed,
    required this.hideEmpty,
    required this.onLesson,
    this.highlight = const {},
    this.highlightTeacher,
    this.revealTeacher,
    this.revealToken = 0,
  });

  final CalendarWindow data;
  final String day;
  final ScheduleFindings findings;
  final DateTime now;
  final bool isToday;
  final String zone;
  final bool detailed;
  final bool hideEmpty;
  final void Function(CalendarLesson) onLesson;
  final Set<String> highlight;
  final String? highlightTeacher;

  /// When [revealToken] changes the board brings this teacher's row into view.
  final String? revealTeacher;
  final int revealToken;

  static const headWidth = 96.0;
  static const rowHeight = 28.0;
  static const groupHeight = 22.0;
  static const axisHeight = 40.0;
  static const countHeight = 26.0;

  @override
  State<DayBoard> createState() => _DayBoardState();
}

class _Model {
  _Model(this.groups, this.intervals, this.lessonsBy, this.perSlot, this.rows, this.rowTop);
  final List<TeacherGroup> groups;
  final Map<String, CalendarDay> intervals;
  final Map<String, List<CalendarLesson>> lessonsBy;
  final List<List<CalendarLesson>> perSlot;

  /// `teacherGroup:<category>` or `teacher:<id>`, in order, with the row's lanes.
  final List<_RowSpec> rows;
  final Map<String, double> rowTop;
}

class _RowSpec {
  const _RowSpec.group(this.category) : teacher = null, lanes = 1, lanesOf = const {};
  const _RowSpec.teacher(this.teacher, this.lanes, this.lanesOf) : category = null;
  final ScheduleCategory? category;
  final CalendarTeacher? teacher;
  final int lanes;
  final Map<String, Lane> lanesOf;
  double get height => teacher == null ? DayBoard.groupHeight : DayBoard.rowHeight * lanes;
}

/// A row's widgets and what they were built from. While the inputs are the same the SAME widget objects are handed back, so
/// Flutter skips the whole subtree: a search keystroke, a panel folding or a sheet closing no longer rebuilds every visible
/// teacher's row (profile, 120 teachers: a do-nothing rebuild of the screen went from 11.6 ms to the figure in the report).
class _CachedRow {
  const _CachedRow(this.signature, this.row);
  final Object signature;
  final FrozenRow row;
}

class _DayBoardState extends State<DayBoard> {
  late _Model _model = _build();
  final _vertical = ScrollController();
  final Map<String, _CachedRow> _rows = {};

  FrozenRow _cached(String key, Object signature, FrozenRow Function() make) {
    final hit = _rows[key];
    if (hit != null && hit.signature == signature) return hit.row;
    final row = make();
    _rows[key] = _CachedRow(signature, row);
    return row;
  }

  void _tapLesson(CalendarLesson l) => widget.onLesson(l);

  _Model _build() {
    final w = widget;
    final intervals = {for (final d in w.data.days) if (d.day == w.day) d.teacherId: d};
    final lessonsBy = <String, List<CalendarLesson>>{};
    for (final l in w.data.lessons) {
      if (l.day != w.day) continue;
      (lessonsBy[l.teacherId] ??= []).add(l);
    }
    final dayLessons = [for (final e in lessonsBy.values) ...e];
    final groups = groupTeachers(w.data.teachers, dayLessons, w.hideEmpty);
    final perSlot = slotLessons(dayLessons, w.day);
    final rows = <_RowSpec>[];
    final tops = <String, double>{};
    var y = 0.0;
    for (final g in groups) {
      final gr = _RowSpec.group(g.category);
      rows.add(gr);
      y += gr.height;
      for (final t in g.teachers) {
        final lanes = laneMap(lessonsBy[t.id] ?? const []);
        final n = lanes.isEmpty ? 1 : lanes.values.map((l) => l.of).reduce((a, b) => a > b ? a : b);
        final r = _RowSpec.teacher(t, n, lanes);
        tops[t.id] = y;
        rows.add(r);
        y += r.height;
      }
    }
    return _Model(groups, intervals, lessonsBy, perSlot, rows, tops);
  }

  @override
  void didUpdateWidget(DayBoard old) {
    super.didUpdateWidget(old);
    if (!identical(old.data, widget.data) || old.day != widget.day || old.hideEmpty != widget.hideEmpty) {
      _model = _build();
      _rows.clear();
    }
    if (widget.revealToken != old.revealToken && widget.revealTeacher != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => _reveal(widget.revealTeacher!));
    }
  }

  void _reveal(String teacherId) {
    final top = _model.rowTop[teacherId];
    if (top == null || !_vertical.hasClients) return;
    final view = _vertical.position.viewportDimension;
    final target = (top - view / 2 + DayBoard.rowHeight).clamp(0.0, _vertical.position.maxScrollExtent);
    _vertical.animateTo(target, duration: const Duration(milliseconds: 250), curve: Curves.easeOut);
  }

  @override
  void dispose() {
    _vertical.dispose();
    super.dispose();
  }

  double get _slotWidth => widget.detailed ? 44 : 28;

  @override
  Widget build(BuildContext context) {
    final t = ScheduleText.of(context);
    final c = ScheduleColors.of(context);
    final theme = Theme.of(context);
    final slot = _slotWidth;
    final trackWidth = slot * slotCount;
    final shift = zoneShiftMinutes(widget.zone, widget.day);
    final nowMin = widget.isToday ? CairoStamp.minuteOn(widget.now.toUtc().toIso8601String(), widget.day) : null;
    final anchorMinute = () {
      final ref = widget.isToday ? nowMin! : CairoStamp.of(widget.now.toUtc().toIso8601String()).minute;
      final m = ((ref - 60) / slotMinutes).floor() * slotMinutes;
      return m < 0 ? 0 : m;
    }();

    // What every row's look depends on besides its own lessons; a change of any of it rebuilds the rows, nothing else does.
    final look = (slot, widget.zone, t.locale, c.dark, identityHashCode(_model), widget.detailed);
    final nowBucket = widget.now.millisecondsSinceEpoch ~/ 60000;
    final findingsId = identityHashCode(widget.findings);
    final highlightId = identityHashCode(widget.highlight);

    final axis = _cached(
      'axis',
      (look, nowMin, shift),
      () => FrozenRow(
        height: DayBoard.axisHeight,
        head: _HeadCell(text: t.l10n.mgsBoardCorner, muted: true),
        track: _Axis(slot: slot, shift: shift, detailed: widget.detailed, t: t, nowMin: nowMin, nowText: nowMin == null ? null : t.clock(nowMin + shift), colors: c),
      ),
    );
    final counts = _cached(
      'counts',
      (look, shift),
      () => FrozenRow(
        height: DayBoard.countHeight,
        head: _HeadCell(text: t.l10n.mgsBoardCount, muted: true),
        track: _Counts(
          slot: slot,
          perSlot: _model.perSlot,
          shift: shift,
          t: t,
          onSlot: (i) => _openSlot(context, i, t),
        ),
      ),
    );

    final rows = <FrozenRow>[
      for (final r in _model.rows)
        if (r.teacher == null)
          _cached(
            'g-${r.category!.wire}',
            look,
            () => FrozenRow(
              key: 'g-${r.category!.wire}',
              height: r.height,
              head: _GroupHead(category: r.category!, count: _model.groups.firstWhere((g) => g.category == r.category).teachers.length, t: t, colors: c),
              track: ColoredBox(color: c.tintFor(r.category!.wire), child: const SizedBox.expand()),
            ),
          )
        else
          _cached(
            't-${r.teacher!.id}',
            (look, findingsId, highlightId, widget.highlightTeacher == r.teacher!.id, nowBucket),
            () => FrozenRow(
              key: 't-${r.teacher!.id}',
              height: r.height,
              head: _TeacherHead(teacher: r.teacher!, intervals: _model.intervals[r.teacher!.id], lessons: _model.lessonsBy[r.teacher!.id] ?? const [], findings: widget.findings, t: t, colors: c, lit: widget.highlightTeacher == r.teacher!.id),
              track: _TeacherTrack(
                teacher: r.teacher!,
                day: widget.day,
                slot: slot,
                intervals: _model.intervals[r.teacher!.id],
                lessons: _model.lessonsBy[r.teacher!.id] ?? const [],
                lanes: r.lanesOf,
                laneCount: r.lanes,
                lessonFilter: widget.data.lessonFilter,
                findings: widget.findings,
                highlight: widget.highlight,
                lit: widget.highlightTeacher == r.teacher!.id,
                nowMs: widget.now.millisecondsSinceEpoch,
                zone: widget.zone,
                t: t,
                colors: c,
                onLesson: _tapLesson,
              ),
            ),
          ),
    ];

    if (_model.rows.isEmpty) {
      return Padding(padding: const EdgeInsets.all(20), child: Center(child: Text(t.l10n.mgsNoTeachers, style: theme.textTheme.bodyMedium)));
    }
    return Semantics(
      container: true,
      label: t.l10n.mgsBoardLabel,
      child: FrozenGrid(
        key: ValueKey('${widget.day}|${widget.detailed}'),
        headWidth: DayBoard.headWidth,
        trackWidth: trackWidth,
        topRows: [axis, counts],
        rows: rows,
        verticalController: _vertical,
        initialOffset: (anchorMinute / dayMinutes) * trackWidth,
        overlay: nowMin == null
            ? null
            : Stack(
                children: [
                  PositionedDirectional(start: (nowMin / dayMinutes) * trackWidth - 1, top: 0, bottom: 0, width: 2, child: ColoredBox(color: c.nowRed)),
                ],
              ),
      ),
    );
  }

  void _openSlot(BuildContext context, int i, ScheduleText t) {
    final lessons = _model.perSlot[i];
    final names = {for (final x in widget.data.teachers) x.id: x.name};
    final shift = zoneShiftMinutes(widget.zone, widget.day);
    final time = t.clock(i * slotMinutes + shift);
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
              Padding(padding: const EdgeInsetsDirectional.fromSTEB(20, 0, 20, 8), child: Text(t.l10n.mgsBoardCountTitle(time), style: Theme.of(sheet).textTheme.titleMedium)),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  padding: const EdgeInsetsDirectional.fromSTEB(16, 0, 16, 16),
                  children: [
                    for (final l in lessons)
                      Card(
                        margin: const EdgeInsets.only(bottom: 6),
                        child: ListTile(
                          title: Text(t.name(l), maxLines: 1, overflow: TextOverflow.ellipsis),
                          subtitle: Text('${names[l.teacherId] ?? ''}\n${t.lessonTime(l)}'),
                          isThreeLine: true,
                          onTap: () {
                            Navigator.of(sheet).pop();
                            widget.onLesson(l);
                          },
                        ),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HeadCell extends StatelessWidget {
  const _HeadCell({required this.text, this.muted = false});
  final String text;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      alignment: AlignmentDirectional.centerStart,
      padding: const EdgeInsetsDirectional.only(start: 8, end: 4),
      decoration: BoxDecoration(color: theme.colorScheme.surface, border: Border(bottom: BorderSide(color: theme.dividerColor))),
      child: Text(text, maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w600, color: muted ? theme.colorScheme.onSurfaceVariant : null)),
    );
  }
}

class _GroupHead extends StatelessWidget {
  const _GroupHead({required this.category, required this.count, required this.t, required this.colors});
  final ScheduleCategory category;
  final int count;
  final ScheduleText t;
  final ScheduleColors colors;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Container(
      color: colors.tintFor(category.wire),
      padding: const EdgeInsetsDirectional.symmetric(horizontal: 8),
      child: Row(
        children: [
          Expanded(child: Text(t.group(category), maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.labelSmall?.copyWith(fontWeight: FontWeight.w700))),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 6),
            decoration: BoxDecoration(color: theme.colorScheme.surface, borderRadius: BorderRadius.circular(8)),
            child: Text('$count', style: theme.textTheme.labelSmall?.copyWith(color: theme.colorScheme.onSurfaceVariant)),
          ),
        ],
      ),
    );
  }
}

class _TeacherHead extends StatelessWidget {
  const _TeacherHead({required this.teacher, required this.intervals, required this.lessons, required this.findings, required this.t, required this.colors, required this.lit});
  final CalendarTeacher teacher;
  final CalendarDay? intervals;
  final List<CalendarLesson> lessons;
  final ScheduleFindings findings;
  final ScheduleText t;
  final ScheduleColors colors;
  final bool lit;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final uncovered = lessons.where((l) => findings.uncovered.contains(l.id)).length;
    return Container(
      padding: const EdgeInsetsDirectional.only(start: 8, end: 4),
      decoration: BoxDecoration(
        color: colors.tintFor(teacher.category.wire),
        border: BorderDirectional(bottom: BorderSide(color: theme.dividerColor.withValues(alpha: 0.5)), start: lit ? BorderSide(color: theme.colorScheme.primary, width: 3) : BorderSide.none),
      ),
      child: Row(
        children: [
          Expanded(child: Text(teacher.name, maxLines: 1, overflow: TextOverflow.ellipsis, style: theme.textTheme.labelMedium?.copyWith(fontWeight: FontWeight.w600))),
          if (teacher.category == ScheduleCategory.unset)
            Semantics(label: t.l10n.mgsNoHoursWarn, child: Icon(Icons.warning_amber_rounded, size: 13, color: colors.alert)),
          if (uncovered > 0)
            Semantics(
              label: t.l10n.mgsWithoutTeacher('$uncovered'),
              child: Container(
                margin: const EdgeInsetsDirectional.only(start: 3),
                padding: const EdgeInsets.symmetric(horizontal: 5),
                decoration: BoxDecoration(color: colors.alert, borderRadius: BorderRadius.circular(8)),
                child: Text('$uncovered', style: theme.textTheme.labelSmall?.copyWith(color: ScheduleColors.onFill, fontWeight: FontWeight.w700)),
              ),
            ),
        ],
      ),
    );
  }
}

class _Axis extends StatelessWidget {
  const _Axis({required this.slot, required this.shift, required this.detailed, required this.t, required this.nowMin, required this.nowText, required this.colors});
  final double slot;
  final int shift;
  final bool detailed;
  final ScheduleText t;
  final int? nowMin;
  final String? nowText;
  final ScheduleColors colors;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final style = theme.textTheme.labelSmall?.copyWith(fontSize: 11, height: 1);
    return Container(
      decoration: BoxDecoration(color: theme.colorScheme.surface, border: Border(bottom: BorderSide(color: theme.dividerColor))),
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
                    decoration: BoxDecoration(border: BorderDirectional(start: BorderSide(color: dm == 0 && i > 0 ? theme.colorScheme.onSurface : (hour ? theme.colorScheme.outline : theme.dividerColor), width: dm == 0 && i > 0 ? 2 : 1))),
                    child: label == null
                        ? null
                        : Align(
                            alignment: AlignmentDirectional.topStart,
                            child: Text(label, maxLines: 1, softWrap: false, overflow: TextOverflow.visible, style: style?.copyWith(fontWeight: hour ? FontWeight.w600 : FontWeight.w400, color: hour ? theme.colorScheme.onSurface : theme.colorScheme.onSurfaceVariant)),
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
                  decoration: BoxDecoration(color: colors.nowRed, borderRadius: const BorderRadius.vertical(top: Radius.circular(4))),
                  child: Semantics(label: '${t.l10n.mgsNowLine} $nowText', child: Text(nowText!, style: theme.textTheme.labelSmall?.copyWith(color: ScheduleColors.onFill, fontWeight: FontWeight.w700, fontSize: 11))),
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
      decoration: BoxDecoration(border: Border(bottom: BorderSide(color: theme.dividerColor))),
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

/// One teacher's day: grey outside working hours, hatched leave, red free time, then the lessons on top.
class _TeacherTrack extends StatelessWidget {
  const _TeacherTrack({
    required this.teacher,
    required this.day,
    required this.slot,
    required this.intervals,
    required this.lessons,
    required this.lanes,
    required this.laneCount,
    required this.lessonFilter,
    required this.findings,
    required this.highlight,
    required this.lit,
    required this.nowMs,
    required this.zone,
    required this.t,
    required this.colors,
    required this.onLesson,
  });

  final CalendarTeacher teacher;
  final String day;
  final double slot;
  final CalendarDay? intervals;
  final List<CalendarLesson> lessons;
  final Map<String, Lane> lanes;
  final int laneCount;
  final bool lessonFilter;
  final ScheduleFindings findings;
  final Set<String> highlight;
  final bool lit;
  final int nowMs;
  final String zone;
  final ScheduleText t;
  final ScheduleColors colors;
  final void Function(CalendarLesson) onLesson;

  @override
  Widget build(BuildContext context) {
    final width = slot * slotCount;
    final height = DayBoard.rowHeight * laneCount;
    final category = teacher.category;
    final grey = outsideSpans(category, intervals, day);
    final leave = spansOf(intervals?.leave, day);
    final free = freeSpans(category, intervals, lessons, day);
    final theme = Theme.of(context);
    final hl = highlight.isNotEmpty;
    final shift = zoneShiftMinutes(zone, day);
    return Semantics(
      container: true,
      label: teacher.name,
      child: CustomPaint(
        painter: _TrackPainter(
          tint: colors.tintFor(category.wire),
          off: colors.off,
          free: colors.free,
          line: theme.dividerColor,
          lineStrong: theme.colorScheme.outline,
          hatch: theme.colorScheme.outline,
          grey: grey,
          leave: leave,
          freeSpans: free,
          slot: slot,
          rtl: Directionality.of(context) == TextDirection.rtl,
          lit: lit ? theme.colorScheme.primary : null,
        ),
        child: SizedBox(
          width: width,
          height: height,
          child: Stack(
            clipBehavior: Clip.none,
            children: [
              for (final l in lessons)
                Builder(
                  builder: (context) {
                    final (a, b) = lessonSpan(l, day);
                    if (b <= a) return const SizedBox.shrink();
                    final lane = lanes[l.id] ?? const Lane(0, 1);
                    final miss = lessonFilter && !l.matches;
                    final clash = findings.clashing.contains(l.id);
                    final unc = findings.uncovered.contains(l.id);
                    final look = LessonLook(miss: miss, past: l.endMs <= nowMs, clash: clash, uncovered: unc);
                    var label = t.lessonLabel(l, miss: miss, clash: clash, uncovered: unc);
                    if (zone != 'Africa/Cairo') label = '$label، ${t.clock(a + shift)} – ${t.clock(b + shift)} ${t.zoneName(zone)}';
                    final laneH = height / lane.of;
                    return PositionedDirectional(
                      start: a / dayMinutes * width,
                      width: (b - a) / dayMinutes * width,
                      top: lane.lane * laneH + 2,
                      height: laneH - 4,
                      child: LessonBlock(
                        lesson: l,
                        look: look,
                        label: label,
                        dim: hl && !highlight.contains(l.id),
                        onTap: () => onLesson(l),
                        child: (context, text, c) => Row(
                          children: [
                            ...lessonMarks(l, c, text, 11).map((w) => Padding(padding: const EdgeInsetsDirectional.only(end: 2), child: w)),
                            if (!l.anonymous)
                              Expanded(
                                child: Text(t.name(l), maxLines: 1, softWrap: false, overflow: TextOverflow.clip, style: theme.textTheme.labelSmall?.copyWith(color: text, fontSize: 12, height: 1.2)),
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

class _TrackPainter extends CustomPainter {
  _TrackPainter({
    required this.tint,
    required this.off,
    required this.free,
    required this.line,
    required this.lineStrong,
    required this.hatch,
    required this.grey,
    required this.leave,
    required this.freeSpans,
    required this.slot,
    required this.rtl,
    required this.lit,
  });

  final Color tint;
  final Color off;
  final Color free;
  final Color line;
  final Color lineStrong;
  final Color hatch;
  final List<Span> grey;
  final List<Span> leave;
  final List<Span> freeSpans;
  final double slot;
  final bool rtl;
  final Color? lit;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    double x(double px) => rtl ? w - px : px;
    Rect box(Span s) {
      final a = s.$1 / dayMinutes * w;
      final b = s.$2 / dayMinutes * w;
      return rtl ? Rect.fromLTRB(w - b, 0, w - a, size.height) : Rect.fromLTRB(a, 0, b, size.height);
    }

    canvas.drawRect(Offset.zero & size, Paint()..color = tint);
    final offP = Paint()..color = off;
    for (final s in grey) {
      canvas.drawRect(box(s), offP);
    }
    // Leave: diagonal hatching on the surface.
    final hatchP = Paint()..color = hatch.withValues(alpha: 0.7)..strokeWidth = 1;
    for (final s in leave) {
      final r = box(s);
      canvas.save();
      canvas.clipRect(r);
      for (double hx = r.left - size.height; hx < r.right; hx += 6) {
        canvas.drawLine(Offset(hx, size.height), Offset(hx + size.height, 0), hatchP);
      }
      canvas.restore();
    }
    final freeP = Paint()..color = free;
    final freeEdge = Paint()..color = ScheduleColors.freeEdge..style = PaintingStyle.stroke;
    for (final s in freeSpans) {
      final r = box(s);
      canvas.drawRect(r, freeP);
      canvas.drawRect(r.deflate(0.5), freeEdge);
    }
    // Half-hour lines, hour lines stronger, drawn over the bands and under the lessons.
    final half = Paint()..color = line.withValues(alpha: 0.6)..strokeWidth = 1;
    final hour = Paint()..color = lineStrong..strokeWidth = 1;
    for (var i = 0; i < slotCount; i++) {
      canvas.drawLine(Offset(x(i * slot), 0), Offset(x(i * slot), size.height), i.isEven ? hour : half);
    }
    if (lit != null) {
      canvas.drawRect(Offset.zero & size, Paint()..color = lit!..style = PaintingStyle.stroke..strokeWidth = 2);
    }
  }

  @override
  bool shouldRepaint(_TrackPainter o) =>
      o.tint != tint || o.off != off || o.free != free || o.slot != slot || o.rtl != rtl || o.lit != lit || !identical(o.grey, grey) && !_eq(o.grey, grey) || !_eq(o.leave, leave) || !_eq(o.freeSpans, freeSpans);

  static bool _eq(List<Span> a, List<Span> b) {
    if (a.length != b.length) return false;
    for (var i = 0; i < a.length; i++) {
      if (a[i] != b[i]) return false;
    }
    return true;
  }
}
