import 'dart:typed_data';

/// The server's limit for one sticker (`STICKER_MAX_BYTES`).
const kStickerMaxBytes = 100 * 1024;

/// The edge of the exported picture: 512x512.
const kStickerEdge = 512;

/// The most characters of words on one sticker (`STICKER_MAX_TEXT`).
const kStickerMaxText = 120;

class EncodeStep {
  const EncodeStep({required this.quality, required this.scale});

  /// WebP quality, 1..100.
  final int quality;

  /// How large the artwork is drawn inside the 512x512 canvas (1 = full). Smaller artwork on a
  /// transparent canvas compresses much smaller.
  final double scale;
}

/// From best to smallest: first lower the quality, then shrink the artwork.
const kEncodeSteps = <EncodeStep>[
  EncodeStep(quality: 90, scale: 1),
  EncodeStep(quality: 80, scale: 1),
  EncodeStep(quality: 70, scale: 1),
  EncodeStep(quality: 60, scale: 1),
  EncodeStep(quality: 50, scale: 1),
  EncodeStep(quality: 40, scale: 1),
  EncodeStep(quality: 30, scale: 1),
  EncodeStep(quality: 50, scale: 0.9),
  EncodeStep(quality: 40, scale: 0.9),
  EncodeStep(quality: 30, scale: 0.9),
  EncodeStep(quality: 40, scale: 0.8),
  EncodeStep(quality: 30, scale: 0.8),
  EncodeStep(quality: 25, scale: 0.7),
  EncodeStep(quality: 20, scale: 0.6),
];

/// Encodes the picture at a quality and artwork scale; null when the encoder produced nothing.
typedef StickerEncoder = Future<Uint8List?> Function(int quality, double scale);

/// The first encoding, going down [steps], that is at most [maxBytes]; null when none fits.
/// Pure around the injected [encode], so the stepping is tested without a WebP encoder.
Future<Uint8List?> encodeWithinLimit(
  StickerEncoder encode, {
  int maxBytes = kStickerMaxBytes,
  List<EncodeStep> steps = kEncodeSteps,
}) async {
  for (final step in steps) {
    final bytes = await encode(step.quality, step.scale);
    if (bytes != null && bytes.isNotEmpty && bytes.length <= maxBytes) return bytes;
  }
  return null;
}
