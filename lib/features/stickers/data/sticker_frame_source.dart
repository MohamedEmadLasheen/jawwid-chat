import 'dart:typed_data';

import 'sticker_frame_source_native.dart' if (dart.library.js_interop) 'sticker_frame_source_web.dart';

/// One still frame of a video, as picture bytes (JPEG or PNG), at most [maxEdge] on its longest
/// side. The poster of a video sticker is the frame at the trim start. Null when no frame can be
/// read; the caller then tells the person to try another video. Never throws.
abstract interface class StickerFrameSource {
  Future<Uint8List?> frameAt(String videoPath, Duration at, {int maxEdge = 1024});
}

/// The real one for this platform: the phone's native thumbnail API (iOS, Android), or a canvas
/// on the page (the web portal).
StickerFrameSource platformStickerFrameSource() => createPlatformFrameSource();
