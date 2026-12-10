/// PD-63: what a phone says about itself, and what the native side says about a ring.
///
/// Three things: the issue a person should be told about (and that an unreadable phone never cries wolf), the registration body
/// the server receives, and the platform channel both travel over.
library;

import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/push/device_push_state.dart';
import 'package:jawwid_chat/core/push/push_tokens.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('the issue worth telling the person about', () {
    test('notifications off beats everything else', () {
      expect(const DevicePushState(notificationsEnabled: false, callChannelImportance: 'none').issue, PushIssue.notificationsOff);
    });

    test('a switched-off call channel', () {
      expect(const DevicePushState(notificationsEnabled: true, callChannelImportance: 'none').issue, PushIssue.callChannelMuted);
    });

    test('a lowered call channel: min, low and default all mean no ring or heads-up', () {
      for (final level in ['min', 'low', 'default']) {
        expect(DevicePushState(notificationsEnabled: true, callChannelImportance: level).issue, PushIssue.callChannelLowered, reason: level);
      }
    });

    test('a healthy phone has no issue', () {
      expect(const DevicePushState(notificationsEnabled: true, callChannelImportance: 'high', ringerMode: 'normal', dndFilter: 'all').issue, isNull);
    });

    test('a phone that cannot be read is never an issue: no crying wolf', () {
      expect(const DevicePushState().issue, isNull);
      expect(const DevicePushState(callChannelImportance: 'unknown').issue, isNull);
    });

    test('a silent ringer or Do Not Disturb is the person\'s own choice: reported to the server, never a banner', () {
      expect(const DevicePushState(notificationsEnabled: true, callChannelImportance: 'high', ringerMode: 'silent', dndFilter: 'none').issue, isNull);
    });
  });

  group('the model', () {
    test('reads the platform map, ignoring anything of the wrong type', () {
      final s = DevicePushState.fromMap({
        'appVersion': '0.1.0+1',
        'buildSha': 'c3f8eba0f',
        'notificationsEnabled': false,
        'callChannelImportance': 'none',
        'callChannelSound': true,
        'ringerMode': 'vibrate',
        'dndFilter': 'priority',
        'fullScreenOk': false,
        'surprise': 1,
      });
      expect(s.appVersion, '0.1.0+1');
      expect(s.notificationsEnabled, isFalse);
      expect(s.ringerMode, 'vibrate');
      expect(DevicePushState.fromMap({'notificationsEnabled': 'yes', 'appVersion': 3}).notificationsEnabled, isNull);
      expect(DevicePushState.fromMap({'appVersion': 3}).appVersion, isNull);
    });

    test('the registration body carries only what was reported', () {
      expect(const DevicePushState(appVersion: '0.1.0+1', notificationsEnabled: true).toJson(), {'appVersion': '0.1.0+1', 'notificationsEnabled': true});
      expect(const DevicePushState().toJson(), isEmpty);
    });

    test('equal states are equal, so an unchanged phone is not re-sent', () {
      expect(const DevicePushState(notificationsEnabled: true), const DevicePushState(notificationsEnabled: true));
      expect(const DevicePushState(notificationsEnabled: true), isNot(const DevicePushState(notificationsEnabled: false)));
    });
  });

  group('a ring report from the native side', () {
    test('a well-formed one is read, with the device clock in UTC', () {
      final r = NativeRingReport.fromMap({'callId': 'c1', 'token': 't', 'outcome': 'not_posted', 'reason': 'channel_muted', 'at': 1765368000000})!;
      expect((r.callId, r.token, r.outcome, r.reason), ('c1', 't', 'not_posted', 'channel_muted'));
      expect(r.at, DateTime.fromMillisecondsSinceEpoch(1765368000000, isUtc: true));
    });

    test('a posted ring needs no reason', () {
      expect(NativeRingReport.fromMap({'callId': 'c1', 'token': 't', 'outcome': 'posted', 'reason': null})!.reason, isNull);
    });

    test('a malformed report is dropped, not guessed at', () {
      for (final bad in <Object?>[
        null,
        'x',
        {'token': 't', 'outcome': 'posted'},
        {'callId': '', 'token': 't', 'outcome': 'posted'},
        {'callId': 'c1', 'outcome': 'posted'},
        {'callId': 'c1', 'token': 't', 'outcome': 'maybe'},
      ]) {
        expect(NativeRingReport.fromMap(bad), isNull, reason: '$bad');
      }
    });
  });

  group('over the platform channel', () {
    const channel = MethodChannel('jawwid/push_tokens');
    late PlatformPushTokens tokens;

    setUp(() {
      tokens = PlatformPushTokens(channel: channel);
      addTearDown(() async {
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, null);
        await tokens.dispose();
      });
    });

    void nativeAnswers(Future<Object?> Function(MethodCall) answer) =>
        TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.setMockMethodCallHandler(channel, answer);

    /// The native side calling Dart.
    Future<void> nativeSays(String method, Object? args) async {
      await TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger.handlePlatformMessage(
        channel.name,
        channel.codec.encodeMethodCall(MethodCall(method, args)),
        (_) {},
      );
    }

    test('deviceState asks native and reads its answer', () async {
      nativeAnswers((call) async => call.method == 'deviceState' ? {'notificationsEnabled': false, 'callChannelImportance': 'none'} : null);
      final state = await tokens.deviceState();
      expect(state?.issue, PushIssue.notificationsOff);
    });

    test('a platform with no such method (iOS, a test) is simply "nothing to report"', () async {
      nativeAnswers((call) async => throw MissingPluginException());
      expect(await tokens.deviceState(), isNull);
      nativeAnswers((call) async => throw PlatformException(code: 'x'));
      expect(await tokens.deviceState(), isNull);
    });

    test('a ring report from native reaches the stream; a malformed one is dropped', () async {
      final got = <NativeRingReport>[];
      final sub = tokens.ringReports().listen(got.add);
      addTearDown(sub.cancel);

      await nativeSays('onRingReport', {'callId': 'c1', 'token': 't', 'outcome': 'posted', 'reason': 'app_in_foreground', 'at': 1});
      await nativeSays('onRingReport', {'callId': 'c2'});
      await nativeSays('onRingReport', 'garbage');
      await pumpEventQueue();

      expect(got.map((r) => (r.callId, r.reason)), [('c1', 'app_in_foreground')]);
    });
  });
}
