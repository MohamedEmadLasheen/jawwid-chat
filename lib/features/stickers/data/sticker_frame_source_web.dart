import 'dart:async';
import 'dart:js_interop';
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:web/web.dart' as web;

import 'sticker_frame_source.dart';

StickerFrameSource createPlatformFrameSource() => _WebFrameSource();

/// The web portal: the picked file is a `blob:` address. A hidden, muted `<video>` seeks to the
/// time and the frame is drawn on a canvas. No upload and no plugin; the bytes stay in the page.
class _WebFrameSource implements StickerFrameSource {
  @override
  Future<Uint8List?> frameAt(String videoPath, Duration at, {int maxEdge = 1024}) async {
    final video = web.HTMLVideoElement()
      ..muted = true
      ..preload = 'auto'
      ..src = videoPath;
    // Safari needs this to decode a frame without showing a full-screen player.
    video.setAttribute('playsinline', '');
    try {
      await _once(web.EventStreamProviders.loadedMetadataEvent.forTarget(video));
      final seconds = at.inMilliseconds / 1000;
      if (seconds > 0) {
        final seeked = _once(web.EventStreamProviders.seekedEvent.forTarget(video));
        video.currentTime = seconds;
        await seeked;
      } else {
        await _once(web.EventStreamProviders.loadedDataEvent.forTarget(video), skipIf: video.readyState >= 2);
      }
      final w = video.videoWidth;
      final h = video.videoHeight;
      if (w <= 0 || h <= 0) return null;
      final k = math.min(1.0, maxEdge / math.max(w, h));
      final canvas = web.HTMLCanvasElement()
        ..width = (w * k).round()
        ..height = (h * k).round();
      final context = canvas.getContext('2d') as web.CanvasRenderingContext2D;
      context.drawImage(video, 0, 0, canvas.width.toDouble(), canvas.height.toDouble());
      final data = UriData.parse(canvas.toDataURL('image/jpeg', 0.9.toJS)).contentAsBytes();
      return Uint8List.fromList(data);
    } on Object {
      return null;
    } finally {
      video
        ..removeAttribute('src')
        ..load();
    }
  }

  Future<void> _once(Stream<web.Event> stream, {bool skipIf = false}) {
    if (skipIf) return Future.value();
    return stream.first.timeout(const Duration(seconds: 10));
  }
}
