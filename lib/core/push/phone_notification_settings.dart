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

  /// PD-63: the CALL channel's own page (its sound and importance) on Android; the app's page where there is no channel.
  Future<bool> openCallChannel();
}

class PlatformPhoneNotificationSettings implements PhoneNotificationSettings {
  const PlatformPhoneNotificationSettings({MethodChannel channel = const MethodChannel('jawwid/push_opens')}) : _channel = channel;

  final MethodChannel _channel;

  @override
  Future<bool> open() => _invoke('openNotificationSettings');

  @override
  Future<bool> openCallChannel() => _invoke('openCallChannelSettings');

  Future<bool> _invoke(String method) async {
    try {
      return await _channel.invokeMethod<bool>(method) ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }
}

final phoneNotificationSettingsProvider = Provider<PhoneNotificationSettings>((ref) => const PlatformPhoneNotificationSettings());
