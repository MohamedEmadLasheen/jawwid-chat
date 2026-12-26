import 'dart:js_interop';
import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:web/web.dart' as web;

extension type _Bridge._(JSObject _) implements JSObject {
  external JSPromise<JSUint8Array> encodeWebp(JSUint8Array rgba, int width, int height, int quality);
}

Future<_Bridge>? _bridge;

/// The bundled libwebp (web/webp/), loaded the first time a browser cannot encode WebP itself.
Future<_Bridge> _load() {
  return _bridge ??= () async {
    try {
      final url = Uri.parse(web.document.baseURI).resolve('webp/webp_bridge.js').toString();
      return _Bridge._(await importModule(url.toJS).toDart);
    } on Object {
      _bridge = null; // a dropped connection is retried on the next try
      rethrow;
    }
  }();
}

/// PNG in, WebP out through the bundled WebAssembly encoder; the WebP is made from decoded pixels, so no metadata.
Future<Uint8List?> encodeWebpWithWasm(Uint8List png, int quality) async {
  final bridge = await _load();
  final codec = await ui.instantiateImageCodec(png);
  final frame = await codec.getNextFrame();
  final image = frame.image;
  try {
    final pixels = await image.toByteData(format: ui.ImageByteFormat.rawRgba);
    if (pixels == null) return null;
    final rgba = pixels.buffer.asUint8List(pixels.offsetInBytes, pixels.lengthInBytes);
    final out = await bridge.encodeWebp(rgba.toJS, image.width, image.height, quality).toDart;
    return out.toDart;
  } finally {
    image.dispose();
    codec.dispose();
  }
}
