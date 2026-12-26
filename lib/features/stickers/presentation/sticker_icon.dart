import 'package:flutter/widgets.dart';

import '../../../design/tokens.dart';

/// The sticker button's picture: a square with a folded corner and a small face, the same drawing as the
/// sticker icon on the web (Lucide "sticker"). It replaces the smiley, which looked like the emoji button.
/// It takes its size and colour from the surrounding [IconTheme], so it sits in an `IconButton` like any icon; with no
/// colour given anywhere it uses the primary text colour of the theme (dark ink in light mode, light ink in dark mode).
class StickerIcon extends StatelessWidget {
  const StickerIcon({super.key, this.size, this.color});

  final double? size;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final theme = IconTheme.of(context);
    final s = size ?? theme.size ?? 24;
    final c = (color ?? theme.color ?? JawwidTokens.of(context).colorTextPrimary).withValues(alpha: theme.opacity ?? 1);
    return Semantics(
      excludeSemantics: true,
      child: SizedBox(width: s, height: s, child: CustomPaint(painter: StickerIconPainter(c))),
    );
  }
}

/// Lucide's 24x24 "sticker" drawing at stroke width 2, scaled to the box it is given.
class StickerIconPainter extends CustomPainter {
  const StickerIconPainter(this.color);

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final k = size.width / 24;
    Offset p(double x, double y) => Offset(x * k, y * k);
    Radius r(double v) => Radius.circular(v * k);
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2 * k
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    // The sheet, with its top-right corner cut.
    final sheet = Path()
      ..moveTo(21 * k, 9 * k)
      ..arcToPoint(p(20.294, 7.294), radius: r(2.4), clockwise: false)
      ..lineTo(16.706 * k, 3.706 * k)
      ..arcToPoint(p(15, 3), radius: r(2.4), clockwise: false)
      ..lineTo(5 * k, 3 * k)
      ..arcToPoint(p(3, 5), radius: r(2), clockwise: false)
      ..lineTo(3 * k, 19 * k)
      ..arcToPoint(p(5, 21), radius: r(2), clockwise: false)
      ..lineTo(19 * k, 21 * k)
      ..arcToPoint(p(21, 19), radius: r(2), clockwise: false)
      ..close();
    canvas.drawPath(sheet, stroke);

    // The folded corner.
    final fold = Path()
      ..moveTo(15 * k, 3 * k)
      ..lineTo(15 * k, 8 * k)
      ..arcToPoint(p(16, 9), radius: r(1), clockwise: false)
      ..lineTo(21 * k, 9 * k);
    canvas.drawPath(fold, stroke);

    // Two eyes and a smile.
    for (final x in [8.0, 16.0]) {
      canvas.drawLine(p(x, 13), p(x + 0.01, 13), stroke);
    }
    final smile = Path()
      ..moveTo(10 * k, 16 * k)
      ..cubicTo(10 * k, 16 * k, 10.8 * k, 17 * k, 12 * k, 17 * k)
      ..cubicTo(13.3 * k, 17 * k, 14 * k, 16 * k, 14 * k, 16 * k);
    canvas.drawPath(smile, stroke);
  }

  @override
  bool shouldRepaint(StickerIconPainter old) => old.color != color;
}
