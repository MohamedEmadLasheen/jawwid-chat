import 'dart:ui' as ui;

import '../../../core/data/repositories.dart';
import '../../../shared/models/message.dart' show MessageKind;
import '../data/sticker_exporter.dart';
import '../data/sticker_frame_source.dart';
import '../data/sticker_images.dart';
import '../data/sticker_repository.dart';
import '../domain/sticker_video.dart';

/// Why a video sticker could not be made, before the server was even asked.
enum StickerVideoFailure { noFrame, posterTooBig }

class StickerVideoException implements Exception {
  const StickerVideoException(this.reason);
  final StickerVideoFailure reason;

  @override
  String toString() => 'StickerVideoException($reason)';
}

/// A video sticker ready to send: the still poster (WebP, the frame at the trim start with the words
/// on it), the converted clip (already in storage) and the typed words.
class MadeVideoSticker {
  const MadeVideoSticker({required this.poster, required this.clip, required this.words, required this.info});

  final PendingAttachment poster;
  final UploadedAttachment clip;
  final String words;
  final StickerVideoClip info;
}

/// Makes a video sticker: poster and overlay on this device, then the original goes up through the
/// ordinary attachment upload, then the server converts it (`POST /stickers/video`, a few seconds).
/// Every step that can fail cheaply (the frame, the poster size) runs BEFORE the upload.
class StickerVideoMaker {
  StickerVideoMaker({
    required MessageRepository messages,
    required StickerRepository stickers,
    required StickerExporter exporter,
    required StickerFrameSource frames,
  })  : _messages = messages,
        _stickers = stickers,
        _exporter = exporter,
        _frames = frames;

  final MessageRepository _messages;
  final StickerRepository _stickers;
  final StickerExporter _exporter;
  final StickerFrameSource _frames;

  Future<MadeVideoSticker> make({
    required String conversationId,
    required PendingAttachment video,
    required int startMs,
    String words = '',
    void Function(int sent, int total)? onProgress,
  }) async {
    final text = words.trim();

    final frameBytes = await _frames.frameAt(video.filePath, Duration(milliseconds: startMs));
    if (frameBytes == null || frameBytes.isEmpty) throw const StickerVideoException(StickerVideoFailure.noFrame);
    final ui.Image frame;
    try {
      frame = await decodeFirstFrame(frameBytes);
    } on Object {
      throw const StickerVideoException(StickerVideoFailure.noFrame);
    }
    final PendingAttachment? poster;
    final PendingAttachment? overlay;
    try {
      poster = await _exporter.exportVideoPoster(frame, text);
      overlay = await _exporter.exportVideoOverlay(text);
    } finally {
      frame.dispose();
    }
    if (poster == null) throw const StickerVideoException(StickerVideoFailure.posterTooBig);

    final original = await _messages.uploadAttachment(
      conversationId: conversationId,
      attachment: video,
      onProgress: onProgress,
    );
    final UploadedAttachment? words480 = overlay == null
        ? null
        : await _messages.uploadAttachment(conversationId: conversationId, attachment: overlay);

    final info = await _stickers.makeVideo(
      conversationId: conversationId,
      objectKey: original.objectKey,
      startMs: startMs,
      overlayObjectKey: words480?.objectKey,
    );
    return MadeVideoSticker(
      poster: poster,
      words: text,
      info: info,
      clip: UploadedAttachment(
        kind: MessageKind.video,
        objectKey: info.objectKey,
        mimeType: info.mimeType,
        byteSize: info.byteSize,
        durationMs: info.durationMs,
      ),
    );
  }
}
