import 'dart:async';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:video_player/video_player.dart';

/// Where one sticker clip has got to. A plain value, so widgets never name a platform type.
@immutable
class StickerClipValue {
  const StickerClipValue({
    this.initialized = false,
    this.failed = false,
    this.playing = false,
    this.position = Duration.zero,
    this.duration = Duration.zero,
    this.volume = 0,
    this.aspectRatio = 1,
  });

  final bool initialized;
  final bool failed;
  final bool playing;
  final Duration position;
  final Duration duration;
  final double volume;
  final double aspectRatio;

  StickerClipValue copyWith({
    bool? initialized,
    bool? failed,
    bool? playing,
    Duration? position,
    Duration? duration,
    double? volume,
    double? aspectRatio,
  }) =>
      StickerClipValue(
        initialized: initialized ?? this.initialized,
        failed: failed ?? this.failed,
        playing: playing ?? this.playing,
        position: position ?? this.position,
        duration: duration ?? this.duration,
        volume: volume ?? this.volume,
        aspectRatio: aspectRatio ?? this.aspectRatio,
      );
}

/// The sticker-clip playback seam: ONE clip, started muted and looping. Faked in tests, so no
/// widget test opens a platform player. [open] never throws: a clip that cannot be played ends
/// as `failed`, and the widget shows the still poster.
abstract interface class StickerClipPlayer {
  ValueListenable<StickerClipValue> get value;

  /// [source] is a link, or (with [isFile]) a local path / browser blob address.
  Future<void> open(String source, {bool isFile = false, bool loop = true});

  /// The frames, or null before the clip is ready.
  Widget? get surface;

  Future<void> play();
  Future<void> pause();
  Future<void> setVolume(double volume);
  Future<void> seekTo(Duration position);
  Future<void> dispose();
}

typedef StickerClipPlayerFactory = StickerClipPlayer Function();

/// [StickerClipPlayer] over `video_player`. One controller per clip, disposed with the widget.
class VideoPlayerStickerClipPlayer implements StickerClipPlayer {
  VideoPlayerController? _controller;
  final _value = ValueNotifier<StickerClipValue>(const StickerClipValue());
  bool _disposed = false;

  @override
  ValueListenable<StickerClipValue> get value => _value;

  @override
  Widget? get surface {
    final c = _controller;
    if (_disposed || c == null || !c.value.isInitialized) return null;
    return VideoPlayer(c);
  }

  void _sync() {
    final c = _controller;
    if (c == null || _disposed) return;
    final v = c.value;
    _value.value = StickerClipValue(
      initialized: v.isInitialized,
      failed: v.hasError,
      playing: v.isPlaying,
      position: v.position,
      duration: v.duration,
      volume: v.volume,
      aspectRatio: v.isInitialized && v.aspectRatio > 0 ? v.aspectRatio : 1,
    );
  }

  @override
  Future<void> open(String source, {bool isFile = false, bool loop = true}) async {
    if (_disposed) return;
    final uri = Uri.tryParse(source);
    if (uri == null) {
      _value.value = _value.value.copyWith(failed: true);
      return;
    }
    // On the web a picked file is a blob address: it is played like a link.
    final controller = isFile && !kIsWeb
        ? VideoPlayerController.file(File(source))
        : VideoPlayerController.networkUrl(uri, videoPlayerOptions: VideoPlayerOptions(mixWithOthers: true));
    _controller = controller;
    controller.addListener(_sync);
    try {
      await controller.initialize();
      if (_disposed) return;
      await controller.setLooping(loop);
      await controller.setVolume(0);
      _sync();
    } on Object {
      // A lapsed link, a codec this device cannot decode, no network: the poster stays.
      if (!_disposed) _value.value = _value.value.copyWith(failed: true);
    }
  }

  Future<void> _safe(Future<void> Function(VideoPlayerController c) action) async {
    final c = _controller;
    if (_disposed || c == null || !c.value.isInitialized) return;
    try {
      await action(c);
    } on Object {
      if (!_disposed) _value.value = _value.value.copyWith(failed: true);
    }
  }

  @override
  Future<void> play() => _safe((c) => c.play());

  @override
  Future<void> pause() => _safe((c) => c.pause());

  @override
  Future<void> setVolume(double volume) => _safe((c) => c.setVolume(volume.clamp(0.0, 1.0)));

  @override
  Future<void> seekTo(Duration position) => _safe((c) => c.seekTo(position));

  @override
  Future<void> dispose() async {
    if (_disposed) return;
    _disposed = true;
    final c = _controller;
    _controller = null;
    if (c != null) {
      c.removeListener(_sync);
      try {
        await c.dispose();
      } on Object {
        // Already gone.
      }
    }
    _value.dispose();
  }
}

/// The clip's frames filling a box like `BoxFit.cover`, at real pixel size with no scale transform.
///
/// A browser's video element is a platform view. Scaling it (FittedBox) or letting it overflow a
/// right-to-left page leaves a blank band: the page is `dir="rtl"`, so the browser anchors the
/// view's slot to the right edge of its parent (parent width minus slot width) before Flutter's own
/// offset is added. On the web that extra shift is taken back here; elsewhere it is zero.
class StickerSurfaceCover extends StatelessWidget {
  const StickerSurfaceCover({super.key, required this.surface, required this.aspectRatio, this.surfaceKey});

  final Widget surface;
  final double aspectRatio;
  final Key? surfaceKey;

  @override
  Widget build(BuildContext context) {
    final pageWidth = MediaQuery.sizeOf(context).width;
    return LayoutBuilder(
      builder: (context, box) {
        final side = box.biggest.shortestSide;
        final ratio = aspectRatio <= 0 ? 1.0 : aspectRatio;
        final w = ratio >= 1 ? side * ratio : side;
        final h = ratio >= 1 ? side : side / ratio;
        return ClipRect(
          child: Stack(
            clipBehavior: Clip.hardEdge,
            children: [
              // Centred, so start and left are the same number in either direction.
              PositionedDirectional(
                start: (box.maxWidth - w) / 2,
                top: (box.maxHeight - h) / 2,
                width: w,
                height: h,
                child: Transform.translate(
                  offset: Offset(kIsWeb ? w - pageWidth : 0, 0),
                  child: SizedBox(key: surfaceKey, width: w, height: h, child: surface),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}
