import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/rendering.dart';

import '../domain/sticker.dart';
import '../domain/sticker_export_policy.dart';
import '../domain/sticker_video.dart';
import 'sticker_art.dart';

/// Where the words sit on a video sticker: the BOTTOM of the picture. The sound mark is at the top
/// corner, so the two never meet.
const _captionArea = TextArea(x: 0.05, y: 0.74, w: 0.9, h: 0.22);

const _captionColor = 0xFFFFFFFF;

/// The words on a video sticker, in a [side] square. The SAME fitted, outlined text the photo
/// sticker uses (same fonts, same Arabic shaping): the preview, the poster and the overlay all call this.
void paintVideoWords(Canvas canvas, double side, String text, {String fontFamily = 'StickerTajawal'}) {
  if (text.trim().isEmpty) return;
  paintFittedText(
    canvas,
    text,
    Rect.fromLTWH(_captionArea.x * side, _captionArea.y * side, _captionArea.w * side, _captionArea.h * side),
    color: _captionColor,
    fontFamily: fontFamily,
  );
}

/// [frame] centre-cropped to fill a [size] square (a video sticker is square), then the words.
/// [scale] below 1 is the exporter's last resort to meet the 100 KB limit.
void paintVideoPoster(Canvas canvas, Size size, ui.Image frame, String text, {double scale = 1, String fontFamily = 'StickerTajawal'}) {
  final side = math.min(size.width, size.height);
  canvas.save();
  canvas.translate(size.width / 2, size.height / 2);
  canvas.scale(scale, scale);
  canvas.translate(-size.width / 2, -size.height / 2);
  canvas.clipRect(Rect.fromLTWH(0, 0, side, side));
  final iw = frame.width.toDouble();
  final ih = frame.height.toDouble();
  final crop = math.min(iw, ih);
  canvas.drawImageRect(
    frame,
    Rect.fromLTWH((iw - crop) / 2, (ih - crop) / 2, crop, crop),
    Rect.fromLTWH(0, 0, side, side),
    Paint()..filterQuality = FilterQuality.high,
  );
  paintVideoWords(canvas, side, text, fontFamily: fontFamily);
  canvas.restore();
}

/// The 512x512 still frame of a video sticker, words on it.
Future<ui.Image> renderVideoPoster(ui.Image frame, String text, {double scale = 1}) {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  paintVideoPoster(canvas, const Size(512, 512), frame, text, scale: scale);
  final picture = recorder.endRecording();
  return picture.toImage(kStickerEdge, kStickerEdge).whenComplete(picture.dispose);
}

/// The words alone on a transparent 480x480 picture: the overlay the server draws over the clip.
Future<ui.Image> renderVideoOverlay(String text) {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.scale(kStickerOverlayEdge / 512);
  paintVideoWords(canvas, 512, text);
  final picture = recorder.endRecording();
  return picture.toImage(kStickerOverlayEdge, kStickerOverlayEdge).whenComplete(picture.dispose);
}

/// The live preview's words, drawn over the playing clip (same code as the poster and the overlay).
class VideoWordsPainter extends CustomPainter {
  VideoWordsPainter(this.text);
  final String text;

  @override
  void paint(Canvas canvas, Size size) {
    final side = math.min(size.width, size.height);
    canvas.save();
    canvas.scale(side / 512);
    paintVideoWords(canvas, 512, text);
    canvas.restore();
  }

  @override
  bool shouldRepaint(VideoWordsPainter old) => old.text != text;
}
