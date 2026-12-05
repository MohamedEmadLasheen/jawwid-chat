import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/push/phone_notification_settings.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();
  const channel = MethodChannel('jawwid/push_opens');
  final messenger = TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger;
  tearDown(() => messenger.setMockMethodCallHandler(channel, null));

  test('asks the native side to open the phone\'s notification settings, and reports whether it did', () async {
    final calls = <String>[];
    messenger.setMockMethodCallHandler(channel, (call) async {
      calls.add(call.method);
      return true;
    });
    expect(await const PlatformPhoneNotificationSettings().open(), isTrue);
    expect(calls, ['openNotificationSettings']);
  });

  test('a phone with no settings screen answers false, never throws', () async {
    messenger.setMockMethodCallHandler(channel, (call) async => false);
    expect(await const PlatformPhoneNotificationSettings().open(), isFalse);
    messenger.setMockMethodCallHandler(channel, (call) async => throw PlatformException(code: 'x'));
    expect(await const PlatformPhoneNotificationSettings().open(), isFalse);
  });

  test('a platform without the native side (the web, a test) answers false', () async {
    expect(await const PlatformPhoneNotificationSettings(channel: MethodChannel('jawwid/absent')).open(), isFalse);
  });
}
