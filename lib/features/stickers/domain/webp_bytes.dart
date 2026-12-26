import 'dart:typed_data';

/// True when [bytes] start like a WebP file (`RIFF` .... `WEBP`).
///
/// Safari and every iPhone browser answer a PNG when a canvas is asked for WebP; a sticker is uploaded as
/// `image/webp`, so bytes that are not WebP must never leave the app under that name.
bool looksLikeWebp(Uint8List bytes) {
  if (bytes.length < 12) return false;
  const riff = [0x52, 0x49, 0x46, 0x46];
  const webp = [0x57, 0x45, 0x42, 0x50];
  for (var i = 0; i < 4; i++) {
    if (bytes[i] != riff[i] || bytes[8 + i] != webp[i]) return false;
  }
  return true;
}
