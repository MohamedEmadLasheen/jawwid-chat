import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import '../../../shared/utils/text_direction.dart';
import '../domain/sticker.dart';
import '../domain/sticker_export_policy.dart';
import '../domain/sticker_fit.dart';

/// The six bundled Arabic fonts (all SIL OFL 1.1, declared in pubspec.yaml). [sample] is the
/// test string that shows joined letters and diacritics.
class StickerFont {
  const StickerFont(this.family, this.sample);
  final String family;
  final String sample;
}

const kStickerFonts = <StickerFont>[
  StickerFont('StickerTajawal', 'جَوِّد'),
  StickerFont('StickerAmiri', 'جَوِّد'),
  StickerFont('StickerArefRuqaa', 'جَوِّد'),
  StickerFont('StickerRakkas', 'جَوِّد'),
  StickerFont('StickerKatibeh', 'جَوِّد'),
  StickerFont('StickerHarmattan', 'جَوِّد'),
];

/// A photo (or a ready sticker file) to put on the sticker.
class PhotoArt {
  const PhotoArt({
    required this.image,
    this.roundedCorners = false,
    this.zoom = 1,
    this.offset = Offset.zero,
  });

  final ui.Image image;

  /// The fallback when the background could not be removed: the whole picture with rounded corners.
  final bool roundedCorners;

  /// The person's optional pinch and drag, relative to "fit inside the sticker".
  final double zoom;
  final Offset offset;

  PhotoArt copyWith({double? zoom, Offset? offset}) => PhotoArt(
        image: image,
        roundedCorners: roundedCorners,
        zoom: zoom ?? this.zoom,
        offset: offset ?? this.offset,
      );
}

/// A ready shape with the words in it. [image] is the server's artwork once loaded; until then,
/// and for the two plain shapes, it is drawn in code.
class WordsArt {
  const WordsArt({required this.shape, this.image});
  final StickerShapeInfo shape;
  final ui.Image? image;
}

/// Everything that makes one sticker. The live preview and the export paint THIS, through the same
/// [paintSticker], so what the person sees is what is sent.
class StickerSpec {
  const StickerSpec({
    this.photo,
    this.words,
    this.text = '',
    this.fontFamily = 'StickerTajawal',
    this.artworkScale = 1,
  }) : assert((photo == null) != (words == null), 'a sticker is a photo or words');

  final PhotoArt? photo;
  final WordsArt? words;
  final String text;
  final String fontFamily;

  /// 1 normally; the exporter lowers it to make a heavy picture fit 100 KB.
  final double artworkScale;

  StickerSpec withScale(double scale) => StickerSpec(
        photo: photo,
        words: words,
        text: text,
        fontFamily: fontFamily,
        artworkScale: scale,
      );

  StickerSpec copyWith({PhotoArt? photo, String? text, String? fontFamily}) => StickerSpec(
        photo: photo ?? this.photo,
        words: words,
        text: text ?? this.text,
        fontFamily: fontFamily ?? this.fontFamily,
        artworkScale: artworkScale,
      );
}

// Sticker artwork is a picture that is sent, not app chrome: its few colours are fixed here, not themed.
const _artWhite = 0xFFFFFFFF;
const _artBlack = 0xFF000000;
const _artEdge = 0xFF2A94AD;

const _photoCaptionArea = TextArea(x: 0.05, y: 0.74, w: 0.9, h: 0.22);

/// Paints [spec] onto [canvas] in a [size] square. Transparent outside the artwork.
void paintSticker(Canvas canvas, Size size, StickerSpec spec) {
  final side = math.min(size.width, size.height);
  canvas.save();
  // Smaller artwork about the centre (the exporter's lever to meet the size limit).
  final s = spec.artworkScale;
  canvas.translate(size.width / 2, size.height / 2);
  canvas.scale(s, s);
  canvas.translate(-size.width / 2, -size.height / 2);

  final photo = spec.photo;
  if (photo != null) {
    _paintPhoto(canvas, side, photo);
    if (spec.text.trim().isNotEmpty) {
      // White words with a dark outline: a caption on a photo has no plain background.
      paintFittedText(
        canvas,
        spec.text,
        _rectOf(_photoCaptionArea, side),
        color: 0xFFFFFFFF,
        fontFamily: spec.fontFamily,
      );
    }
  } else {
    final words = spec.words!;
    _paintShape(canvas, side, words);
    paintFittedText(
      canvas,
      spec.text,
      _rectOf(words.shape.textArea, side),
      color: words.shape.textColor,
      fontFamily: spec.fontFamily,
    );
  }
  canvas.restore();
}

Rect _rectOf(TextArea a, double side) => Rect.fromLTWH(a.x * side, a.y * side, a.w * side, a.h * side);

void _paintPhoto(Canvas canvas, double side, PhotoArt photo) {
  final image = photo.image;
  final iw = image.width.toDouble();
  final ih = image.height.toDouble();
  if (iw <= 0 || ih <= 0) return;
  // Fit inside the sticker with a small margin, then apply the person's zoom and drag.
  final margin = side * 0.03;
  final fit = math.min((side - 2 * margin) / iw, (side - 2 * margin) / ih);
  final scale = fit * photo.zoom;
  final w = iw * scale;
  final h = ih * scale;
  final dest = Rect.fromCenter(center: Offset(side / 2, side / 2) + photo.offset, width: w, height: h);
  canvas.save();
  canvas.clipRect(Rect.fromLTWH(0, 0, side, side));
  if (photo.roundedCorners) {
    canvas.clipRRect(RRect.fromRectAndRadius(dest, Radius.circular(math.min(w, h) * 0.12)));
  }
  canvas.drawImageRect(
    image,
    Rect.fromLTWH(0, 0, iw, ih),
    dest,
    Paint()..filterQuality = FilterQuality.high,
  );
  canvas.restore();
}

void _paintShape(Canvas canvas, double side, WordsArt words) {
  final image = words.image;
  if (image != null) {
    canvas.drawImageRect(
      image,
      Rect.fromLTWH(0, 0, image.width.toDouble(), image.height.toDouble()),
      Rect.fromLTWH(0, 0, side, side),
      Paint()..filterQuality = FilterQuality.high,
    );
    return;
  }
  final fill = Paint()..color = const Color(_artWhite);
  final edge = Paint()
    ..color = const Color(_artEdge)
    ..style = PaintingStyle.stroke
    ..strokeWidth = side * 0.012;
  switch (words.shape.placeholder ?? PlaceholderShape.roundedRectangle) {
    case PlaceholderShape.roundedRectangle:
      final r = RRect.fromRectAndRadius(
        Rect.fromLTWH(side * 0.04, side * 0.16, side * 0.92, side * 0.68),
        Radius.circular(side * 0.12),
      );
      canvas.drawRRect(r, fill);
      canvas.drawRRect(r, edge);
    case PlaceholderShape.cloud:
      final path = Path()
        ..addOval(Rect.fromLTWH(side * 0.05, side * 0.30, side * 0.40, side * 0.40))
        ..addOval(Rect.fromLTWH(side * 0.55, side * 0.30, side * 0.40, side * 0.40))
        ..addOval(Rect.fromLTWH(side * 0.22, side * 0.16, side * 0.56, side * 0.50))
        ..addOval(Rect.fromLTWH(side * 0.20, side * 0.34, side * 0.60, side * 0.50))
        ..addOval(Rect.fromLTWH(side * 0.12, side * 0.38, side * 0.76, side * 0.44));
      canvas.drawPath(path, fill);
      canvas.drawPath(path, edge);
  }
}

TextStyle _style(double size, String family, {Paint? foreground, Color? color}) => TextStyle(
      fontFamily: family,
      fontSize: size,
      // The bundled files are the bold cuts; no synthetic weight on top.
      fontWeight: FontWeight.w400,
      height: 1.3,
      // Joined letters: NEVER letter spacing, never split per character.
      letterSpacing: 0,
      color: foreground == null ? color : null,
      foreground: foreground,
    );

TextPainter _painter(String text, double size, String family, TextDirection dir, {Paint? foreground, Color? color}) =>
    TextPainter(
      text: TextSpan(text: text, style: _style(size, family, foreground: foreground, color: color)),
      textDirection: dir,
      textAlign: TextAlign.center,
    );

/// The real text engine behind [fitText]: wrapped height at [maxWidth], and the width of the
/// widest single word, so a word that cannot fit is seen as overflowing.
TextMeasurer stickerTextMeasurer(String family, TextDirection dir) => (text, size, maxWidth) {
      final wrapped = _painter(text, size, family, dir, color: const Color(_artBlack))..layout(maxWidth: maxWidth);
      var widest = wrapped.width;
      for (final word in text.split(RegExp(r'\s+'))) {
        if (word.isEmpty) continue;
        final p = _painter(word, size, family, dir, color: const Color(_artBlack))..layout();
        widest = math.max(widest, p.width);
        p.dispose();
      }
      final out = Size(widest, wrapped.height);
      wrapped.dispose();
      return out;
    };

/// Words inside [area]: as large as fits, wrapped, centred, outlined so they read on a light and a
/// dark chat. Never cut -- if even the smallest size overflows the block is scaled down.
void paintFittedText(Canvas canvas, String text, Rect area, {required int color, required String fontFamily}) {
  final trimmed = text.trim();
  if (trimmed.isEmpty) return;
  // Arabic and mixed text read right to left; plain Latin keeps left to right.
  final dir = TextDirectionOf.forContent(trimmed) ?? TextDirection.rtl;
  final fitted = fitText(
    text: trimmed,
    area: area.size,
    measure: stickerTextMeasurer(fontFamily, dir),
  );
  final size = fitted.fontSize;
  final fill = Color(color);
  final outline = Color(outlineColorFor(color));

  final stroke = Paint()
    ..style = PaintingStyle.stroke
    ..strokeJoin = StrokeJoin.round
    ..strokeWidth = math.max(2, size * 0.14)
    ..color = outline;
  final fillPaint = Paint()..color = fill;

  final outer = _painter(trimmed, size, fontFamily, dir, foreground: stroke)..layout(maxWidth: area.width);
  final inner = _painter(trimmed, size, fontFamily, dir, foreground: fillPaint)..layout(maxWidth: area.width);

  canvas.save();
  canvas.translate(area.center.dx, area.center.dy);
  canvas.scale(fitted.scale, fitted.scale);
  final topLeft = Offset(-inner.width / 2, -inner.height / 2);
  // The outline first, then the words on it.
  outer.paint(canvas, topLeft);
  inner.paint(canvas, topLeft);
  canvas.restore();
  outer.dispose();
  inner.dispose();
}

/// Paints the sticker to a 512x512 transparent image.
Future<ui.Image> renderStickerImage(StickerSpec spec) {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  paintSticker(canvas, const Size(512, 512), spec);
  final picture = recorder.endRecording();
  return picture.toImage(kStickerEdge, kStickerEdge).whenComplete(picture.dispose);
}

/// What the live preview draws.
class StickerPainter extends CustomPainter {
  StickerPainter(this.spec);
  final StickerSpec spec;

  @override
  void paint(Canvas canvas, Size size) {
    final side = math.min(size.width, size.height);
    canvas.save();
    canvas.scale(side / 512);
    paintSticker(canvas, const Size(512, 512), spec);
    canvas.restore();
  }

  @override
  bool shouldRepaint(StickerPainter old) => true;
}
