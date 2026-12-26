import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:image_picker/image_picker.dart';
import 'package:path/path.dart' as p;

import '../../../core/data/repositories.dart';
import '../../../core/media/media_picker.dart';
import '../../../shared/models/message.dart';
import '../domain/sticker_video.dart';

/// The ONLY ways a video reaches a video sticker: the phone's camera (stops itself at 6 s), or one
/// video chosen in the normal library picker. Nothing here opens a folder or reads other apps' files.
abstract interface class StickerVideoPicker {
  /// Whether the device can record from this screen (a phone can; the web portal picks a file).
  bool get canRecord;

  /// Record now, at most 6 seconds. Null when the person backed out.
  Future<PendingAttachment?> record();

  /// One video from the device. Null when the person backed out. Over the upload limit or not
  /// an mp4 / mov / webm: a [MediaPickException].
  Future<PendingAttachment?> pick();
}

class PluginStickerVideoPicker implements StickerVideoPicker {
  PluginStickerVideoPicker({ImagePicker? images, MediaPicker? media})
      : _images = images ?? ImagePicker(),
        _media = media ?? PluginMediaPicker();

  final ImagePicker _images;
  final MediaPicker _media;

  @override
  bool get canRecord => !kIsWeb;

  @override
  Future<PendingAttachment?> pick() => _media.pickVideo();

  @override
  Future<PendingAttachment?> record() async {
    final XFile? shot;
    try {
      shot = await _images.pickVideo(
        source: ImageSource.camera,
        maxDuration: const Duration(milliseconds: kStickerClipMaxMs),
      );
    } on Exception catch (error) {
      final text = error.toString().toLowerCase();
      throw MediaPickException(
        text.contains('denied')
            ? MediaPickFailure.permissionDenied
            : text.contains('no_available_camera') || text.contains('unsupported')
                ? MediaPickFailure.unsupported
                : MediaPickFailure.failed,
        detail: error.toString(),
      );
    }
    if (shot == null) return null;
    final size = await shot.length();
    if (size <= 0) throw const MediaPickException(MediaPickFailure.failed, detail: 'empty recording');
    final mime = switch (p.extension(shot.path.isEmpty ? shot.name : shot.path).toLowerCase()) {
      '.mov' || '.qt' => 'video/quicktime',
      '.webm' => 'video/webm',
      _ => 'video/mp4',
    };
    return PendingAttachment(
      filePath: shot.path,
      kind: MessageKind.video,
      mimeType: mime,
      byteSize: size,
      fileName: shot.name,
    );
  }
}
