import 'dart:typed_data';

/// Phones and desktops encode WebP natively; only the browser needs the bundled encoder.
Future<Uint8List?> encodeWebpWithWasm(Uint8List png, int quality) async => null;
