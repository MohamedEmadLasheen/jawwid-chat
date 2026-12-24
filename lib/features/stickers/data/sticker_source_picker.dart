import 'dart:typed_data';

import 'package:file_selector/file_selector.dart' as selector;
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:image_picker/image_picker.dart';

import '../../../core/media/media_picker.dart' show MediaPickException, MediaPickFailure;

/// The ONLY ways a picture reaches create-your-own: the normal photo picker, the camera, or one
/// file chosen in the normal file picker. Nothing here opens a folder, asks for full-storage
/// access, or reads WhatsApp's folders.
abstract interface class StickerSourcePicker {
  /// One photo (or a PNG / WebP kept as it is) from the library. Null when the person backed out.
  Future<Uint8List?> pickPhoto();

  /// One photo from the camera. Null when the person backed out.
  Future<Uint8List?> takePhoto();

  /// ONE `.webp` or `.png` file from the system file picker (a ready sticker). Null when backed out.
  Future<Uint8List?> pickStickerFile();
}

const _maxFileBytes = 8 * 1024 * 1024;

/// Whether [bytes] begin like a PNG or a WebP. The extension is only a hint; the bytes decide.
bool looksLikePngOrWebp(Uint8List bytes) {
  if (bytes.length < 12) return false;
  final png = bytes[0] == 0x89 && bytes[1] == 0x50 && bytes[2] == 0x4E && bytes[3] == 0x47;
  final webp = bytes[0] == 0x52 && bytes[1] == 0x49 && bytes[2] == 0x46 && bytes[3] == 0x46 &&
      bytes[8] == 0x57 && bytes[9] == 0x45 && bytes[10] == 0x42 && bytes[11] == 0x50;
  return png || webp;
}

class PluginStickerSourcePicker implements StickerSourcePicker {
  PluginStickerSourcePicker({ImagePicker? images}) : _images = images ?? ImagePicker();

  final ImagePicker _images;

  @override
  Future<Uint8List?> pickPhoto() => _photo(ImageSource.gallery);

  @override
  Future<Uint8List?> takePhoto() => _photo(ImageSource.camera);

  Future<Uint8List?> _photo(ImageSource source) async {
    final XFile? picked;
    try {
      // No imageQuality: that would turn a PNG or WebP with see-through pixels into a JPEG.
      picked = await _images.pickImage(source: source, maxWidth: 2048, maxHeight: 2048);
    } on Exception catch (error) {
      throw MediaPickException(
        source == ImageSource.camera ? MediaPickFailure.unsupported : MediaPickFailure.failed,
        detail: error.toString(),
      );
    }
    if (picked == null) return null;
    return picked.readAsBytes();
  }

  @override
  Future<Uint8List?> pickStickerFile() async {
    final selector.XFile? picked;
    try {
      picked = await selector.openFile(
        acceptedTypeGroups: const [
          selector.XTypeGroup(
            label: 'stickers',
            extensions: <String>['webp', 'png'],
            mimeTypes: <String>['image/webp', 'image/png'],
            uniformTypeIdentifiers: <String>['org.webmproject.webp', 'public.png'],
          ),
        ],
      );
    } on Exception catch (error) {
      throw MediaPickException(MediaPickFailure.failed, detail: error.toString());
    }
    if (picked == null) return null;
    final length = kIsWeb ? null : await picked.length();
    if (length != null && length > _maxFileBytes) {
      throw const MediaPickException(MediaPickFailure.tooLarge);
    }
    final bytes = await picked.readAsBytes();
    if (bytes.length > _maxFileBytes) throw const MediaPickException(MediaPickFailure.tooLarge);
    if (!looksLikePngOrWebp(bytes)) {
      throw const MediaPickException(MediaPickFailure.typeNotAllowed);
    }
    return bytes;
  }
}
