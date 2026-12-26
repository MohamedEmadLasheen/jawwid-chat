/// PD-90 PR 5: a video sticker. The still poster stays the sticker (`attachments`); the clip is
/// extra and optional, so an older app, or an older server, simply shows the still picture.
library;

/// The longest clip: 6 seconds (the server's `STICKER_VIDEO_MAX_MS`).
const kStickerClipMaxMs = 6000;

/// The poster and the words overlay of a clip are this many pixels on a side (the server draws the
/// overlay on the 480x480 clip).
const kStickerOverlayEdge = 480;

/// The clip of a sticker: what `MessageDto.stickerVideo` and `StickerItemDto.video` carry.
class StickerVideo {
  const StickerVideo({required this.url, required this.durationMs, required this.hasAudio, this.byteSize});

  /// Signed link to the converted clip (MP4, H.264 + AAC, 480x480, at most 6 s).
  final String url;
  final int durationMs;

  /// Whether the clip has a sound track. Without one the chat shows no sound mark.
  final bool hasAudio;
  final int? byteSize;

  /// A missing or unreadable value is "no clip": the still poster is shown, never an error.
  static StickerVideo? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final url = raw['url'];
    if (url is! String || url.isEmpty) return null;
    final ms = raw['durationMs'];
    return StickerVideo(
      url: url,
      durationMs: ms is num && ms > 0 ? ms.toInt().clamp(1, kStickerClipMaxMs * 2) : kStickerClipMaxMs,
      hasAudio: raw['hasAudio'] == true,
      byteSize: (raw['byteSize'] as num?)?.toInt(),
    );
  }

  @override
  bool operator ==(Object other) =>
      other is StickerVideo && other.url == url && other.durationMs == durationMs && other.hasAudio == hasAudio;

  @override
  int get hashCode => Object.hash(url, durationMs, hasAudio);
}

/// What `POST /stickers/video` returns: the converted clip, ready to be sent as the message's
/// `video` attachment.
class StickerVideoClip {
  const StickerVideoClip({
    required this.objectKey,
    required this.mimeType,
    required this.byteSize,
    required this.durationMs,
    required this.width,
    required this.height,
    required this.hasAudio,
  });

  final String objectKey;
  final String mimeType;
  final int byteSize;
  final int durationMs;
  final int width;
  final int height;
  final bool hasAudio;

  static StickerVideoClip? tryParse(Object? raw) {
    if (raw is! Map) return null;
    final key = raw['objectKey'];
    if (key is! String || key.isEmpty) return null;
    return StickerVideoClip(
      objectKey: key,
      mimeType: raw['mimeType'] is String ? raw['mimeType'] as String : 'video/mp4',
      byteSize: (raw['byteSize'] as num?)?.toInt() ?? 0,
      durationMs: (raw['durationMs'] as num?)?.toInt() ?? 0,
      width: (raw['width'] as num?)?.toInt() ?? 480,
      height: (raw['height'] as num?)?.toInt() ?? 480,
      hasAudio: raw['hasAudio'] == true,
    );
  }
}

/// The request body of `POST /stickers/video`.
Map<String, Object?> stickerVideoRequest({
  required String conversationId,
  required String objectKey,
  required int startMs,
  String? overlayObjectKey,
}) =>
    {
      'conversationId': conversationId,
      'objectKey': objectKey,
      'startMs': startMs,
      'overlayObjectKey': ?overlayObjectKey,
    };

/// Trim maths. The person only chooses where the 6-second window STARTS.
class StickerTrim {
  const StickerTrim(this.totalMs);

  /// The whole video's length.
  final int totalMs;

  /// A video longer than 6 s needs the trim control; a shorter one is used whole.
  bool get needsTrim => totalMs > kStickerClipMaxMs;

  /// The latest the window may start so that it still has 6 s (0 when no trim is needed).
  int get maxStartMs => needsTrim ? totalMs - kStickerClipMaxMs : 0;

  int clampStart(int startMs) => startMs.clamp(0, maxStartMs);

  /// How long the clip will be when it starts at [startMs].
  int lengthFrom(int startMs) {
    final left = totalMs - clampStart(startMs);
    return left < kStickerClipMaxMs ? left : kStickerClipMaxMs;
  }
}
