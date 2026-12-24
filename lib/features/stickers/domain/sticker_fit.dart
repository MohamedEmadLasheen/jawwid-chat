import 'dart:math' as math;
import 'dart:ui' show Size;

/// How big a piece of text laid out at a font size and a width is. [Size.width] must be the
/// widest line INCLUDING a single word wider than [maxWidth] (which a text engine would break
/// mid-word), so a word that cannot fit is seen as not fitting rather than silently cut.
typedef TextMeasurer = Size Function(String text, double fontSize, double maxWidth);

class FittedText {
  const FittedText({required this.fontSize, required this.fits, required this.scale});

  /// The largest font size at which the words fit their area.
  final double fontSize;

  /// False only when even [fontSize] (the smallest allowed) overflows; [scale] then shrinks the
  /// drawing so nothing is ever cut.
  final bool fits;

  /// 1 when it [fits]; below 1 to be applied to the whole text block when it does not.
  final double scale;
}

/// The largest font size, between [minFontSize] and [maxFontSize], at which [text] wraps inside
/// [area] without overflowing it. Pure: the text engine is injected as [measure], so the rule is
/// the same on a phone, in the browser and in a test.
///
/// Never cuts: if even the smallest size overflows, [FittedText.scale] says how much to shrink
/// the block so it still shows whole.
FittedText fitText({
  required String text,
  required Size area,
  required TextMeasurer measure,
  double maxFontSize = 96,
  double minFontSize = 12,
  double step = 1,
}) {
  bool fitsAt(double size) {
    final m = measure(text, size, area.width);
    return m.width <= area.width + 0.5 && m.height <= area.height + 0.5;
  }

  if (text.trim().isEmpty) {
    return FittedText(fontSize: maxFontSize, fits: true, scale: 1);
  }
  if (fitsAt(maxFontSize)) return FittedText(fontSize: maxFontSize, fits: true, scale: 1);

  if (!fitsAt(minFontSize)) {
    final m = measure(text, minFontSize, area.width);
    final scale = math.min(
      1.0,
      math.min(
        m.width <= 0 ? 1.0 : area.width / m.width,
        m.height <= 0 ? 1.0 : area.height / m.height,
      ),
    );
    return FittedText(fontSize: minFontSize, fits: false, scale: scale);
  }

  // Binary search on whole steps: the largest size that still fits.
  var lo = 0;
  var hi = ((maxFontSize - minFontSize) / step).floor();
  while (lo < hi) {
    final mid = (lo + hi + 1) ~/ 2;
    if (fitsAt(minFontSize + mid * step)) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return FittedText(fontSize: minFontSize + lo * step, fits: true, scale: 1);
}

/// The outline colour (ARGB) that keeps words readable on a light AND a dark chat background:
/// a light outline around dark words, a dark one around light words.
int outlineColorFor(int argb) {
  final r = (argb >> 16) & 0xFF;
  final g = (argb >> 8) & 0xFF;
  final b = argb & 0xFF;
  // Relative luminance (sRGB).
  double lin(int c) {
    final v = c / 255;
    return v <= 0.03928 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble();
  }

  final luminance = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return luminance > 0.4 ? 0xFF1B1B1B : 0xFFFFFFFF;
}
