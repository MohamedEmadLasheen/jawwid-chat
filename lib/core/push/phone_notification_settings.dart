import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

/// Opens the PHONE's own notification settings for this app (Android: the app's notification page; iOS: the app's page in
/// Settings). The phone has the last word on whether anything reaches the person, so the app's own settings point there.
///
/// Rides the `jawwid/push_opens` channel the native side already answers (`MainActivity.kt`, `AppDelegate.swift`).
/// Resolves false when nothing could be opened (the web, a test, a phone with no settings screen): the caller then says
/// where to go in words.
abstract interface class PhoneNotificationSettings {
  Future<bool> open();
}

class PlatformPhoneNotificationSettings implements PhoneNotificationSettings {
  const PlatformPhoneNotificationSettings({MethodChannel channel = const MethodChannel('jawwid/push_opens')}) : _channel = channel;

  final MethodChannel _channel;

  @override
  Future<bool> open() async {
    try {
      return await _channel.invokeMethod<bool>('openNotificationSettings') ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }
}

final phoneNotificationSettingsProvider = Provider<PhoneNotificationSettings>((ref) => const PlatformPhoneNotificationSettings());
