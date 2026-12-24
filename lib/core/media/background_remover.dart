import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';

/// Cuts the subject out of a photo, ON THE PHONE ONLY (PD-90). Never an outside service: the
/// photo does not leave the device for this.
///
/// iPhone: Apple Vision's foreground-instance mask (iOS 17 and later). Android: Google ML Kit's
/// subject segmentation (its model is delivered by Google Play services, and runs on the phone).
/// Anything else, or any failure, answers null and the caller falls back -- it never blocks the
/// person.
abstract interface class BackgroundRemover {
  /// [png] is the photo as an upright PNG. Returns a PNG with a transparent background, or null
  /// when it cannot be done here (an older iPhone, no model on the phone, nothing found, any error).
  Future<Uint8List?> removeBackground(Uint8List png);
}

/// The real one: a method channel to `ios/Runner/StickerCutout.swift` and
/// `android/.../StickerCutout.kt`. The native sides cannot run in a unit test.
class PlatformBackgroundRemover implements BackgroundRemover {
  PlatformBackgroundRemover({MethodChannel? channel})
      : _channel = channel ?? const MethodChannel(channelName);

  static const channelName = 'jawwid/background_remover';

  final MethodChannel _channel;

  @override
  Future<Uint8List?> removeBackground(Uint8List png) async {
    if (kIsWeb) return null;
    try {
      final out = await _channel
          .invokeMethod<Uint8List>('remove', {'bytes': png})
          .timeout(const Duration(seconds: 25));
      return out == null || out.isEmpty ? null : out;
    } on Object {
      // MissingPluginException (a platform without it), PlatformException, a timeout: all the same.
      return null;
    }
  }
}

/// No removal: used on the web and wherever the platform has none.
class NoBackgroundRemover implements BackgroundRemover {
  const NoBackgroundRemover();

  @override
  Future<Uint8List?> removeBackground(Uint8List png) async => null;
}
