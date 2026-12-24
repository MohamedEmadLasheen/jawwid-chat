import 'dart:typed_data';
import 'dart:ui' as ui;

import '../../../core/media/background_remover.dart';

/// The longest edge a picked photo is worked at: plenty for a 512 sticker, and light on memory
/// and on the native cut-out.
const kWorkingEdge = 1024;

/// The FIRST frame of [bytes] (an animated WebP or GIF gives its first), at most [maxEdge] on its
/// longest side, upright (the engine applies the photo's rotation). Throws when it is not a picture.
Future<ui.Image> decodeFirstFrame(Uint8List bytes, {int maxEdge = kWorkingEdge}) async {
  // Read the size first, then decode at the target size: never the full sensor resolution.
  final probe = await ui.instantiateImageCodec(bytes);
  final first = (await probe.getNextFrame()).image;
  final w = first.width;
  final h = first.height;
  probe.dispose();
  if (w <= maxEdge && h <= maxEdge) return first;
  first.dispose();
  final codec = await ui.instantiateImageCodec(
    bytes,
    targetWidth: w >= h ? maxEdge : null,
    targetHeight: h > w ? maxEdge : null,
  );
  final frame = (await codec.getNextFrame()).image;
  codec.dispose();
  return frame;
}

/// PNG bytes of [image].
Future<Uint8List> encodePng(ui.Image image) async {
  final data = await image.toByteData(format: ui.ImageByteFormat.png);
  if (data == null) throw StateError('could not encode the picture');
  return data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
}

/// Whether [image] already has see-through pixels (a ready sticker, a cut-out): at least 0.5% of
/// its pixels are not opaque. Such a picture skips background removal.
Future<bool> hasTransparency(ui.Image image) async {
  final data = await image.toByteData(format: ui.ImageByteFormat.rawStraightRgba);
  if (data == null) return false;
  final bytes = data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes);
  final pixels = bytes.length ~/ 4;
  if (pixels == 0) return false;
  final needed = (pixels * 0.005).ceil().clamp(1, pixels);
  var seen = 0;
  for (var i = 3; i < bytes.length; i += 4) {
    if (bytes[i] < 250 && ++seen >= needed) return true;
  }
  return false;
}

/// A photo ready to be placed on a sticker.
class PreparedPhoto {
  const PreparedPhoto({required this.image, required this.cutOut, required this.alreadyTransparent});

  final ui.Image image;

  /// The background was removed on this phone.
  final bool cutOut;

  /// It came with transparency (a ready sticker): kept as it is, no removal attempted.
  final bool alreadyTransparent;

  /// Neither: the background could NOT be removed, so the picture is used with rounded corners.
  bool get roundedFallback => !cutOut && !alreadyTransparent;
}

/// Photo in, picture for the sticker out -- and never an exception, so a photo can never block the
/// person: a ready transparent picture is kept; otherwise the phone removes the background; if it
/// cannot (older iPhone, no model, nothing found, any error), the whole picture is used with
/// rounded corners.
Future<PreparedPhoto> preparePhoto(
  Uint8List bytes,
  BackgroundRemover remover, {
  int maxEdge = kWorkingEdge,
}) async {
  final decoded = await decodeFirstFrame(bytes, maxEdge: maxEdge);
  if (await hasTransparency(decoded)) {
    return PreparedPhoto(image: decoded, cutOut: false, alreadyTransparent: true);
  }
  try {
    final png = await encodePng(decoded);
    final cut = await remover.removeBackground(png);
    if (cut != null && cut.isNotEmpty) {
      final image = await decodeFirstFrame(cut, maxEdge: maxEdge);
      // A "cut-out" with nothing left (or nothing removed) is no cut-out.
      if (await hasTransparency(image)) {
        decoded.dispose();
        return PreparedPhoto(image: image, cutOut: true, alreadyTransparent: false);
      }
      image.dispose();
    }
  } on Object {
    // Any failure: fall through to the rounded crop.
  }
  return PreparedPhoto(image: decoded, cutOut: false, alreadyTransparent: false);
}
