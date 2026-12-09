/// An incoming call must be AUDIBLE in the open app.
///
/// The defect this pins: the ring screen appeared and nothing made a sound, on
/// every platform. The system rings when it presents the call (CallKit, Android's
/// ringtone channel); when the call reaches the open app over the realtime
/// connection instead, the app rings. These tests prove WHEN the app rings (an
/// incoming ring, after the system had its chance) and WHEN IT STOPS (the instant
/// the ring is over, however it ends) -- and that it does not ring on top of
/// CallKit, for an outgoing call, or for a call this device is not ringing for.
///
/// NOT PROVEN HERE: that sound leaves a speaker. The ringtone is a seam; the real
/// one needs a device.
library;


import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/call_native/call_native_providers.dart';
import 'package:jawwid_chat/core/call_native/call_presentation.dart';
import 'package:jawwid_chat/core/call_ring/call_ringtone.dart';
import 'package:jawwid_chat/core/realtime/call_event.dart';
import 'package:jawwid_chat/features/calls/application/call_controller.dart';
import 'package:jawwid_chat/features/calls/application/call_media_providers.dart';

import 'native_call_bridge_test.dart' show FakePresentation;
import 'w7_call_fakes.dart';

class FakeRingtone implements CallRingtone {
  final log = <String>[];
  bool ringing = false;

  @override
  Future<void> start() async {
    ringing = true;
    log.add('start');
  }

  @override
  Future<void> stop() async {
    ringing = false;
    log.add('stop');
  }
}

void main() {
  androidSystemRingtoneTests();
  const grace = Duration(milliseconds: 40);
  late FakeCalls calls;
  late FakeRingtone ringtone;
  late SpySocket socket;
  late FakePresentation native;

  Future<void> settle() => Future<void>.delayed(Duration.zero);
  Future<void> pastGrace() => Future<void>.delayed(grace * 3);

  Future<ProviderContainer> ready() async {
    calls = FakeCalls();
    ringtone = FakeRingtone();
    socket = SpySocket();
    native = FakePresentation();
    final container = ProviderContainer(
      overrides: [
        authControllerProvider.overrideWith(() => ScriptedAuth(signedIn())),
        callRepositoryProvider.overrideWithValue(calls),
        realtimeSocketProvider.overrideWithValue(socket),
        realtimeTokenProvider.overrideWithValue(FixedTokens('token-A')),
        mediaRoomFactoryProvider.overrideWithValue(() => FakeRoom()),
        microphonePermissionProvider.overrideWithValue(FakeMic()),
        audioRouteProvider.overrideWithValue(FakeAudioRoute(canSwitch: true)),
        callPresentationProvider.overrideWithValue(native),
        callRingtoneProvider.overrideWithValue(ringtone),
        callRingGraceProvider.overrideWithValue(grace),
      ],
    );
    addTearDown(container.dispose);
    addTearDown(socket.close);
    addTearDown(native.close);
    container.read(authControllerProvider);
    container.read(callControllerProvider);
    await settle();
    return container;
  }

  CallUiState stateOf(ProviderContainer c) => c.read(callControllerProvider);

  Future<ProviderContainer> ringing() async {
    final c = await ready();
    socket.emit(CallEventNames.incoming, Frames.incoming());
    await settle();
    expect(stateOf(c).phase, CallUiPhase.incomingRinging);
    return c;
  }

  test('an incoming call rings in the open app once the system has had its chance', () async {
    await ringing();
    expect(ringtone.ringing, isFalse, reason: 'not before the grace: CallKit may be about to ring');
    await pastGrace();
    expect(ringtone.ringing, isTrue);
    expect(ringtone.log, ['stop', 'start']);
  });

  test('answering stops the ring', () async {
    final c = await ringing();
    await pastGrace();
    expect(ringtone.ringing, isTrue);
    await c.read(callControllerProvider.notifier).accept();
    await settle();
    expect(ringtone.ringing, isFalse);
  });

  test('declining stops the ring', () async {
    final c = await ringing();
    await pastGrace();
    await c.read(callControllerProvider.notifier).decline();
    await settle();
    expect(ringtone.ringing, isFalse);
  });

  test('the caller giving up (call.ended) stops the ring', () async {
    await ringing();
    await pastGrace();
    socket.emit(CallEventNames.ended, Frames.ended(outcome: 'missed'));
    await settle();
    expect(ringtone.ringing, isFalse);
  });

  test('another of this account\'s devices answering stops the ring', () async {
    await ringing();
    await pastGrace();
    socket.emit(CallEventNames.accepted, Frames.participant());
    await settle();
    expect(ringtone.ringing, isFalse);
  });

  test('a call that ends inside the grace never rings at all', () async {
    await ringing();
    socket.emit(CallEventNames.ended, Frames.ended(outcome: 'missed'));
    await settle();
    await pastGrace();
    expect(ringtone.log.where((e) => e == 'start'), isEmpty);
  });

  test('CallKit presenting the call keeps the app silent (no double ring)', () async {
    final c = await ringing();
    native.emit(NativeCallActionKind.incoming);
    await settle();
    await pastGrace();
    expect(ringtone.log.where((e) => e == 'start'), isEmpty);
    expect(stateOf(c).phase, CallUiPhase.incomingRinging);
  });

  test('CallKit arriving after the app had started ringing takes over from it', () async {
    await ringing();
    await pastGrace();
    expect(ringtone.ringing, isTrue);
    native.emit(NativeCallActionKind.incoming);
    await settle();
    expect(ringtone.ringing, isFalse);
  });

  test('an outgoing call does not play the incoming ringtone', () async {
    final c = await ready();
    await c.read(callControllerProvider.notifier).start(conversationId: 'conv_1', peerLabel: 'Teacher', isGroup: false);
    await settle();
    await pastGrace();
    expect(stateOf(c).phase, CallUiPhase.outgoingRinging);
    expect(ringtone.log.where((e) => e == 'start'), isEmpty);
  });

  test('disposing the session while ringing stops the ring', () async {
    final c = await ringing();
    await pastGrace();
    expect(ringtone.ringing, isTrue);
    c.dispose();
    await settle();
    expect(ringtone.ringing, isFalse);
  });
}

/// ANDROID: the phone's own ringtone, with a fallback only when the phone has none.
void androidSystemRingtoneTests() {
  group('Android system ringtone', () {
    TestWidgetsFlutterBinding.ensureInitialized();
    late List<String> calls;
    late MethodChannel channel;
    late FakeRingtone fallback;
    String? answer;

    setUp(() {
      calls = [];
      fallback = FakeRingtone();
      channel = const MethodChannel('jawwid/test_call_native');
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, (call) async {
            calls.add(call.method);
            if (call.method == 'ringStart') {
              if (answer == 'throw') throw PlatformException(code: 'x');
              return answer;
            }
            return null;
          });
    });

    tearDown(() {
      TestDefaultBinaryMessengerBinding.instance.defaultBinaryMessenger
          .setMockMethodCallHandler(channel, null);
    });

    test(
      'rings through the phone and never touches the bundled tone',
      () async {
        answer = 'playing';
        final ringtone = AndroidSystemCallRingtone(
          fallback: fallback,
          channel: channel,
        );
        await ringtone.start();
        await ringtone.start(); // idempotent
        expect(calls, ['ringStart']);
        expect(fallback.log, isEmpty);
        await ringtone.stop();
        expect(calls, ['ringStart', 'ringStop']);
        expect(fallback.log, isEmpty);
      },
    );

    test('Do Not Disturb: silent, and NO bundled-tone fallback', () async {
      answer = 'suppressed';
      final ringtone = AndroidSystemCallRingtone(
        fallback: fallback,
        channel: channel,
      );
      await ringtone.start();
      expect(fallback.log, isEmpty);
      await ringtone.stop();
      expect(fallback.log, isEmpty);
    });

    test(
      'a phone with no ringtone: the bundled tone rings, and stops with it',
      () async {
        answer = 'unavailable';
        final ringtone = AndroidSystemCallRingtone(
          fallback: fallback,
          channel: channel,
        );
        await ringtone.start();
        expect(fallback.log, ['start']);
        await ringtone.stop();
        expect(fallback.log, ['start', 'stop']);
      },
    );

    test(
      'a native side that fails counts as unavailable, not silent',
      () async {
        answer = 'throw';
        final ringtone = AndroidSystemCallRingtone(
          fallback: fallback,
          channel: channel,
        );
        await ringtone.start();
        expect(fallback.log, ['start']);
      },
    );
  });
}
