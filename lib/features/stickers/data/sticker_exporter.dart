import 'dart:io';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter_image_compress/flutter_image_compress.dart';
import 'package:path/path.dart' as p;
import 'package:path_provider/path_provider.dart';
import 'package:uuid/uuid.dart';

import '../../../core/data/repositories.dart';
import '../../../shared/models/message.dart';
import '../domain/sticker_export_policy.dart';
import '../domain/webp_bytes.dart';
import 'sticker_art.dart';
import 'sticker_images.dart';
import 'sticker_video_art.dart';
import 'webp_wasm_stub.dart' if (dart.library.js_interop) 'webp_wasm_web.dart';

/// PNG in, WebP out at a quality (1..100); null when it could not be encoded.
typedef WebpEncoder = Future<Uint8List?> Function(Uint8List png, int quality);

/// The real encoder. `flutter_image_compress` re-encodes from decoded pixels, so nothing from the
/// original file -- EXIF, GPS location, camera model -- can survive into the sticker.
///
/// In a browser the plugin asks the canvas for WebP; Chrome and Firefox answer WebP, but Safari and every iPhone
/// browser (WebKit) answer a PNG. That PNG is never sent as `image/webp` (the server refuses it): when the answer is not
/// WebP, the bundled libwebp (web/webp/) encodes it instead.
Future<Uint8List?> encodeWebpWithPlugin(Uint8List png, int quality) async {
  final bytes = await FlutterImageCompress.compressWithList(
    png,
    minWidth: kStickerEdge,
    minHeight: kStickerEdge,
    quality: quality,
    format: CompressFormat.webp,
    keepExif: false,
  );
  if (looksLikeWebp(bytes)) return bytes;
  if (!kIsWeb) return null;
  final fromWasm = await encodeWebpWithWasm(png, quality);
  return fromWasm != null && looksLikeWebp(fromWasm) ? fromWasm : null;
}

/// Makes the 512x512 transparent WebP (at most 100 KB, metadata stripped) a sticker is sent as.
class StickerExporter {
  StickerExporter({WebpEncoder? encoder, Future<Directory> Function()? tempDir})
      : _encode = encoder ?? encodeWebpWithPlugin,
        _tempDir = tempDir ?? getTemporaryDirectory;

  final WebpEncoder _encode;
  final Future<Directory> Function() _tempDir;

  /// The WebP bytes for [spec], stepping quality and artwork size down until it is within the limit.
  /// Null when nothing fits (the caller tells the person to try another picture).
  Future<Uint8List?> bytesFor(StickerSpec spec) {
    return encodeWithinLimit((quality, scale) async {
      final image = await renderStickerImage(spec.withScale(scale));
      try {
        final png = await encodePng(image);
        return await _encode(png, quality);
      } finally {
        image.dispose();
      }
    });
  }

  /// The sticker as a file ready for the ordinary photo upload; null when it could not be made small enough.
  Future<PendingAttachment?> export(StickerSpec spec) async {
    final bytes = await bytesFor(spec);
    if (bytes == null) return null;
    return _asAttachment(bytes);
  }

  /// PD-90 PR 5: the still POSTER of a video sticker -- [frame] (the frame at the trim start) centre-cropped,
  /// the words on it -- as the same 512x512 WebP of at most 100 KB. Null when nothing fits.
  Future<PendingAttachment?> exportVideoPoster(ui.Image frame, String words) async {
    final bytes = await encodeWithinLimit((quality, scale) async {
      final image = await renderVideoPoster(frame, words, scale: scale);
      try {
        return await _encode(await encodePng(image), quality);
      } finally {
        image.dispose();
      }
    });
    if (bytes == null) return null;
    return _asAttachment(bytes);
  }

  /// PD-90 PR 5: the words overlay of a video sticker as a PNG (480x480, transparent), uploaded like any image and
  /// drawn over the clip by the server. Null when [words] is empty (no overlay is sent).
  Future<PendingAttachment?> exportVideoOverlay(String words) async {
    if (words.trim().isEmpty) return null;
    final image = await renderVideoOverlay(words);
    try {
      final png = await encodePng(image);
      return await _write(png, mimeType: 'image/png', fileName: 'overlay.png');
    } finally {
      image.dispose();
    }
  }

  Future<PendingAttachment> _asAttachment(Uint8List bytes) => _write(bytes, mimeType: 'image/webp', fileName: 'sticker.webp');

  Future<PendingAttachment> _write(Uint8List bytes, {required String mimeType, required String fileName}) async {
    final String path;
    if (kIsWeb) {
      // The browser has no files: the bytes get a blob address the upload reads back.
      path = XFile.fromData(bytes, mimeType: mimeType, name: fileName).path;
    } else {
      final dir = await _tempDir();
      path = p.join(dir.path, 'sticker-${const Uuid().v4()}.${p.extension(fileName).substring(1)}');
      await File(path).writeAsBytes(bytes, flush: true);
    }
    return PendingAttachment(
      filePath: path,
      kind: MessageKind.image,
      mimeType: mimeType,
      byteSize: bytes.length,
      fileName: fileName,
    );
  }
}
