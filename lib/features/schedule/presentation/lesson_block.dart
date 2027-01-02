import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../domain/calendar_models.dart';
import '../domain/lesson_style.dart';

/// How a lesson block is drawn, from its state. A lesson says its state by shape, never by hue alone (the hue is the
/// supervisor's, PD-38):
///   booked        a solid fill with an edge at its start
///   trial         a dashed white edge inside the fill
///   make-up       a small mark after the name
///   paused        grey, with a pause mark
///   moved away / called off   muted, its time struck through
///   payment hold  an orange edge at its start and a lock
///   over          faded
///   outside working hours   a dark dot
///   clash         an orange ring with "!"
///   needs a substitute (teacher on leave)   a ghost: dashed orange outline
///   group (PD-94) a leaf shape, a double gold edge and a people mark
@immutable
class LessonLook {
  const LessonLook({required this.miss, required this.past, required this.clash, required this.uncovered});
  final bool miss;
  final bool past;
  final bool clash;
  final bool uncovered;

  @override
  bool operator ==(Object other) => other is LessonLook && other.miss == miss && other.past == past && other.clash == clash && other.uncovered == uncovered;

  @override
  int get hashCode => Object.hash(miss, past, clash, uncovered);
}

class _Paint {
  _Paint(this.fill, this.border, this.text, this.muted);
  final Color fill;
  final Color border;
  final Color text;
  final bool muted;
}

_Paint _paintFor(CalendarLesson l, LessonLook look, ScheduleColors c) {
  if (look.uncovered) return _Paint(c.alertFill, c.alert, c.alertText, false);
  if (l.status == CalendarStatus.paused) return _Paint(c.pauseFill, c.pauseBorder, c.pauseText, false);
  if (l.status == CalendarStatus.moved || notTaught(l)) {
    return _Paint(c.pauseFill.withValues(alpha: 0.7), Colors.transparent, c.pauseText.withValues(alpha: 0.75), true);
  }
  if (look.miss) return _Paint(c.noneFill, c.noneBorder, ScheduleColors.onFill, false);
  if (l.isGroup) return _Paint(c.groupFill, c.groupBorder, ScheduleColors.onFill, false);
  final (fill, border) = c.swatch(l.anonymous ? l.colorKey : l.colorKey);
  return _Paint(fill, border, ScheduleColors.onFill, false);
}

/// The marks on a lesson, as icons: group (people), paused (pause), make-up (history), payment hold (lock) and the blue
/// "returning" badge. Status is never colour alone: each is a shape.
List<Widget> lessonMarks(CalendarLesson l, ScheduleColors c, Color onColor, double size) {
  return [
    if (l.isGroup) Icon(Icons.groups_2_outlined, size: size, color: c.dark ? c.groupBorder : c.groupBorder),
    if (l.status == CalendarStatus.paused) Icon(Icons.pause, size: size, color: onColor),
    if (l.kind == LessonKind.makeup) Icon(Icons.history, size: size, color: onColor),
    if (!l.anonymous && l.suspendedForPayment) Icon(Icons.lock_outline, size: size, color: c.alert),
    if (!l.anonymous && l.returning)
      Container(
        width: size + 3,
        height: size + 3,
        decoration: BoxDecoration(shape: BoxShape.circle, color: c.returning, boxShadow: const [BoxShadow(color: ScheduleColors.onFill, spreadRadius: 1.2)]),
        child: Icon(Icons.how_to_reg, size: size - 2, color: ScheduleColors.onFill),
      ),
  ];
}

/// One lesson block, the same on the day board and the phone week. Tappable: the parent gives [onTap].
class LessonBlock extends StatelessWidget {
  const LessonBlock({
    super.key,
    required this.lesson,
    required this.look,
    required this.label,
    required this.onTap,
    required this.child,
    this.dim = false,
    this.lit = false,
    this.padding = const EdgeInsetsDirectional.only(start: 4, end: 2),
  });

  final CalendarLesson lesson;
  final LessonLook look;
  final String label;
  final VoidCallback onTap;

  /// The block's content (name, time, marks), drawn by the host with the block's text colour from [LessonBlock.textColor].
  final Widget Function(BuildContext context, Color text, ScheduleColors colors) child;
  final bool dim;
  final bool lit;
  final EdgeInsetsGeometry padding;

  static Color textColor(CalendarLesson l, LessonLook look, ScheduleColors c) => _paintFor(l, look, c).text;

  @override
  Widget build(BuildContext context) {
    final c = ScheduleColors.of(context);
    final p = _paintFor(lesson, look, c);
    final group = lesson.isGroup;
    final struck = p.muted;
    final radius = group ? const BorderRadiusDirectional.only(topStart: Radius.circular(3), topEnd: Radius.circular(14), bottomStart: Radius.circular(14), bottomEnd: Radius.circular(3)) : BorderRadiusDirectional.circular(4);
    final held = !lesson.anonymous && lesson.suspendedForPayment && lesson.status != CalendarStatus.moved;
    final trial = lesson.status == CalendarStatus.trial || lesson.kind == LessonKind.trial;
    Widget body = CustomPaint(
      painter: _BlockPainter(
        fill: p.fill,
        border: p.border,
        borderWidth: look.uncovered ? 2 : (lesson.status == CalendarStatus.paused ? 1.5 : 1),
        heldEdge: held ? c.alert : null,
        startEdge: struck ? 0 : 4,
        dashed: look.uncovered,
        trialDash: trial && !look.uncovered && lesson.status != CalendarStatus.paused && !struck,
        group: group && !struck && lesson.status != CalendarStatus.paused,
        groupEdge: c.groupBorder,
        clash: look.clash,
        ring: c.alert,
        outside: lesson.outsideShift,
        outsideDot: ScheduleColors.dotInk,
        radius: radius,
        rtl: Directionality.of(context) == TextDirection.rtl,
        shadow: !struck,
      ),
      child: Padding(padding: padding, child: child(context, p.text, c)),
    );
    final opacity = look.past ? 0.6 : 1.0;
    final dimmed = dim ? 0.35 : 1.0;
    if (opacity * dimmed != 1) body = Opacity(opacity: opacity * dimmed, child: body);
    return Semantics(
      button: true,
      label: label,
      excludeSemantics: true,
      onTap: onTap,
      child: Tooltip(
        message: label,
        triggerMode: TooltipTriggerMode.longPress,
        child: GestureDetector(behavior: HitTestBehavior.opaque, onTap: onTap, child: body),
      ),
    );
  }
}

class _BlockPainter extends CustomPainter {
  _BlockPainter({
    required this.fill,
    required this.border,
    required this.borderWidth,
    required this.heldEdge,
    required this.startEdge,
    required this.dashed,
    required this.trialDash,
    required this.group,
    required this.groupEdge,
    required this.clash,
    required this.ring,
    required this.outside,
    required this.outsideDot,
    required this.radius,
    required this.rtl,
    required this.shadow,
  });

  final Color fill;
  final Color border;
  final double borderWidth;
  final Color? heldEdge;
  final double startEdge;
  final bool dashed;
  final bool trialDash;
  final bool group;
  final Color groupEdge;
  final bool clash;
  final Color ring;
  final bool outside;
  final Color outsideDot;
  final BorderRadiusDirectional radius;
  final bool rtl;
  final bool shadow;

  @override
  void paint(Canvas canvas, Size size) {
    final rect = Offset.zero & size;
    final rr = radius.resolve(rtl ? TextDirection.rtl : TextDirection.ltr).toRRect(rect);
    if (clash) {
      canvas.drawRRect(rr.inflate(2), Paint()..color = ring..style = PaintingStyle.stroke..strokeWidth = 3);
    }
    canvas.drawRRect(rr, Paint()..color = fill);
    if (group) {
      // Diagonal hatching, as the web's repeating gradient.
      canvas.save();
      canvas.clipRRect(rr);
      final hatch = Paint()..color = ScheduleColors.hatch..strokeWidth = 2;
      for (double x = -size.height; x < size.width; x += 9) {
        canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), hatch);
      }
      canvas.restore();
    }
    if (borderWidth > 0 && border.a > 0) {
      final stroke = Paint()..color = border..style = PaintingStyle.stroke..strokeWidth = borderWidth;
      if (dashed) {
        _dashedRRect(canvas, rr.deflate(borderWidth / 2), stroke, 5, 3);
      } else {
        canvas.drawRRect(rr.deflate(borderWidth / 2), stroke);
      }
      if (group) {
        canvas.drawRRect(rr.deflate(borderWidth / 2 + 3), Paint()..color = groupEdge..style = PaintingStyle.stroke..strokeWidth = 1);
      }
    }
    // The edge at the start of a booked lesson: 4px, in the edge colour (the payment hold's is orange).
    final edge = heldEdge ?? border;
    if (startEdge > 0 && edge.a > 0 && size.width > startEdge * 2) {
      canvas.save();
      canvas.clipRRect(rr);
      final x = rtl ? size.width - startEdge : 0.0;
      canvas.drawRect(Rect.fromLTWH(x, 0, startEdge, size.height), Paint()..color = edge);
      canvas.restore();
    }
    if (trialDash) {
      final inner = rr.deflate(5);
      _dashedRRect(canvas, inner, Paint()..color = ScheduleColors.trialEdge..style = PaintingStyle.stroke..strokeWidth = 1.6, 5, 3);
    }
    if (outside) {
      final cx = rtl ? 7.0 : size.width - 7;
      canvas.drawCircle(Offset(cx, 7), 4, Paint()..color = ScheduleColors.onFill);
      canvas.drawCircle(Offset(cx, 7), 2.4, Paint()..color = outsideDot);
    }
    if (clash) {
      final cx = rtl ? 2 + 7.5 : size.width - 2 - 7.5;
      canvas.drawCircle(Offset(cx, -1 + 7.5), 7.5, Paint()..color = ring);
      final tp = TextPainter(text: const TextSpan(text: '!', style: TextStyle(color: ScheduleColors.onFill, fontSize: 11, fontWeight: FontWeight.w800, height: 1)), textDirection: TextDirection.ltr)..layout();
      tp.paint(canvas, Offset(cx - tp.width / 2, -1 + 7.5 - tp.height / 2));
    }
  }

  void _dashedRRect(Canvas canvas, RRect rr, Paint paint, double dash, double gap) {
    final path = Path()..addRRect(rr);
    for (final m in path.computeMetrics()) {
      var d = 0.0;
      while (d < m.length) {
        canvas.drawPath(m.extractPath(d, math.min(d + dash, m.length)), paint);
        d += dash + gap;
      }
    }
  }

  @override
  bool shouldRepaint(_BlockPainter o) =>
      o.fill != fill || o.border != border || o.clash != clash || o.outside != outside || o.dashed != dashed || o.trialDash != trialDash || o.group != group || o.rtl != rtl || o.heldEdge != heldEdge || o.startEdge != startEdge || o.borderWidth != borderWidth;
}

/// The small sample of a lesson's shape for the legend.
class LessonSample extends StatelessWidget {
  const LessonSample({super.key, this.fill, this.border, this.child, this.look, this.size = const Size(26, 16), this.group = false, this.trial = false, this.held = false, this.outside = false, this.ghost = false, this.struck = false, this.paused = false});

  final Color? fill;
  final Color? border;
  final Widget? child;
  final LessonLook? look;
  final Size size;
  final bool group;
  final bool trial;
  final bool held;
  final bool outside;
  final bool ghost;
  final bool struck;
  final bool paused;

  @override
  Widget build(BuildContext context) {
    final c = ScheduleColors.of(context);
    final fillC = ghost ? c.alertFill : paused ? c.pauseFill : struck ? c.pauseFill.withValues(alpha: 0.7) : (fill ?? c.noneFill);
    final borderC = ghost ? c.alert : paused ? c.pauseBorder : (border ?? c.noneBorder);
    return SizedBox(
      width: size.width,
      height: size.height,
      child: CustomPaint(
        painter: _BlockPainter(
          fill: fillC,
          border: struck ? Colors.transparent : borderC,
          borderWidth: ghost ? 2 : 1,
          heldEdge: held ? c.alert : null,
          startEdge: struck || ghost ? 0 : 4,
          dashed: ghost,
          trialDash: trial,
          group: group,
          groupEdge: c.groupBorder,
          clash: false,
          ring: c.alert,
          outside: outside,
          outsideDot: ScheduleColors.dotInk,
          radius: group ? const BorderRadiusDirectional.only(topStart: Radius.circular(2), topEnd: Radius.circular(7), bottomStart: Radius.circular(7), bottomEnd: Radius.circular(2)) : BorderRadiusDirectional.circular(3),
          rtl: Directionality.of(context) == TextDirection.rtl,
          shadow: false,
        ),
        child: child == null ? null : Center(child: child),
      ),
    );
  }
}
