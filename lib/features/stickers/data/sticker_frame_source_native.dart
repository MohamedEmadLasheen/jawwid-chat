import 'dart:typed_data';

import 'package:fc_native_video_thumbnail/fc_native_video_thumbnail.dart';
import 'package:fc_native_video_thumbnail/fc_native_video_thumbnail_platform_interface.dart' show FcVideoThumbnailTime, FcVideoThumbnailTimeUnit;

import 'sticker_frame_source.dart';

StickerFrameSource createPlatformFrameSource() => _NativeFrameSource();

/// iOS (AVAssetImageGenerator) and Android (MediaMetadataRetriever), through
/// `fc_native_video_thumbnail`: an exact frame at a time, no playback needed.
class _NativeFrameSource implements StickerFrameSource {
  final _plugin = FcNativeVideoThumbnail();

  @override
  Future<Uint8List?> frameAt(String videoPath, Duration at, {int maxEdge = 1024}) async {
    try {
      return await _plugin.saveThumbnailToBytes(
        srcFile: videoPath,
        width: maxEdge,
        height: maxEdge,
        quality: 90,
        at: FcVideoThumbnailTime(at.inMilliseconds, FcVideoThumbnailTimeUnit.milliseconds),
      );
    } on Object {
      return null;
    }
  }
}
