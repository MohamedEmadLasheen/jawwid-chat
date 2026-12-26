import 'dart:io';
import 'dart:typed_data';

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
    final String path;
    if (kIsWeb) {
      // The browser has no files: the bytes get a blob address the upload reads back.
      path = XFile.fromData(bytes, mimeType: 'image/webp', name: 'sticker.webp').path;
    } else {
      final dir = await _tempDir();
      path = p.join(dir.path, 'sticker-${const Uuid().v4()}.webp');
      await File(path).writeAsBytes(bytes, flush: true);
    }
    return PendingAttachment(
      filePath: path,
      kind: MessageKind.image,
      mimeType: 'image/webp',
      byteSize: bytes.length,
      fileName: 'sticker.webp',
    );
  }
}
