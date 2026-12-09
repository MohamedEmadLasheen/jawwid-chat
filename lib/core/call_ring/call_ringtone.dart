import 'dart:async';

import 'package:audio_session/audio_session.dart' show AndroidAudioAttributes, AndroidAudioContentType, AndroidAudioUsage;
import 'package:flutter/foundation.dart' show TargetPlatform, defaultTargetPlatform, kIsWeb;
import 'package:flutter/services.dart' show MethodChannel;
import 'package:flutter/widgets.dart' show AppLifecycleState, WidgetsBinding;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:just_audio/just_audio.dart';

/// The sound an incoming call makes in the OPEN app.
///
/// WHY THIS EXISTS. Until now nothing in the app made a sound for an incoming
/// call: the ring screen appeared and stayed silent. The system rings only when
/// the system is the one presenting the call (CallKit on iOS from a VoIP push, the
/// ringtone notification channel on Android while the app is behind, locked or
/// closed). When the call reaches the open app over the realtime connection
/// instead, this is what rings.
///
/// A SEAM, so the call controller is tested with no audio device; the real one is
/// [JustAudioCallRingtone].
abstract interface class CallRingtone {
  /// Begin ringing, looping, until [stop]. Idempotent.
  Future<void> start();

  /// Stop ringing and release the audio session (so the call's own audio, which
  /// follows an answer, starts from a clean one). Idempotent.
  Future<void> stop();
}

/// [CallRingtone] over just_audio and the bundled `assets/sounds/call_ring.wav`.
///
/// It plays as a RINGTONE (Android usage `notificationRingtone`, so it follows the
/// ring volume and the ringer mode), and on iOS in the playback category, which a
/// ringing call should be heard in whatever the silent switch says: the person is
/// holding a phone that is ringing at them.
///
/// A player is created per ring and disposed at the end of it. That is deliberate:
/// a player left alive keeps the platform audio session claimed, and the media
/// room that follows an answer needs the session to itself.
class JustAudioCallRingtone implements CallRingtone {
  static const asset = 'assets/sounds/call_ring.wav';

  AudioPlayer? _player;
  bool _wanted = false;

  @override
  Future<void> start() async {
    if (_wanted) return;
    _wanted = true;
    try {
      final player = AudioPlayer();
      _player = player;
      await player.setAndroidAudioAttributes(
        const AndroidAudioAttributes(
          contentType: AndroidAudioContentType.sonification,
          usage: AndroidAudioUsage.notificationRingtone,
        ),
      );
      await player.setAsset(asset);
      await player.setLoopMode(LoopMode.one);
      // `stop()` may have run while the asset loaded: do not ring after it.
      if (!_wanted || !identical(_player, player)) return;
      unawaited(player.play());
    } on Object {
      // A ring that cannot play is not a failure of the call: the screen is up.
    }
  }

  @override
  Future<void> stop() async {
    _wanted = false;
    final player = _player;
    _player = null;
    if (player == null) return;
    try {
      await player.stop();
      await player.dispose();
    } on Object {
      // Already gone.
    }
  }
}

/// ANDROID: the app rings with the phone's OWN ringtone, on the ring volume.
///
/// The bundled tone ([JustAudioCallRingtone]) is a synthetic sound, quieter than any phone ringtone and
/// not the one the person chose. The native side (`SystemRing.kt`) plays the default ringtone with the
/// ringtone audio attributes, so the ring volume and the ringer switch decide how loud it is, and it
/// stays silent when Do Not Disturb says so.
///
/// Native answers one of three things:
///  - `playing`: done.
///  - `suppressed`: Do Not Disturb (or the person's choice) says no. Silence is correct, so there is NO
///    fallback: ringing the bundled tone here would override the person's setting.
///  - `unavailable` (or a native side that is not there): the phone gave nothing to play, so the
///    bundled tone rings instead, so that a call is never silent for want of a ringtone.
class AndroidSystemCallRingtone implements CallRingtone {
  AndroidSystemCallRingtone({
    required CallRingtone fallback,
    MethodChannel? channel,
  }) : _fallback = fallback,
       _channel = channel ?? const MethodChannel(channelName);

  /// Shared with `CallKitBridge.swift` and `MainActivity.kt`: the call-native channel.
  static const channelName = 'jawwid/call_native';

  final CallRingtone _fallback;
  final MethodChannel _channel;
  bool _wanted = false;
  bool _usingFallback = false;

  @override
  Future<void> start() async {
    if (_wanted) return;
    _wanted = true;
    String? outcome;
    try {
      outcome = await _channel.invokeMethod<String>('ringStart');
    } on Object {
      outcome = null; // no native side (missing plugin): treated as unavailable
    }
    // `stop()` may have run while native started: do not ring after it.
    if (!_wanted) {
      unawaited(_stopNative());
      return;
    }
    if (outcome == 'playing' || outcome == 'suppressed') return;
    _usingFallback = true;
    await _fallback.start();
  }

  @override
  Future<void> stop() async {
    _wanted = false;
    await _stopNative();
    if (_usingFallback) {
      _usingFallback = false;
      await _fallback.stop();
    }
  }

  Future<void> _stopNative() async {
    try {
      await _channel.invokeMethod<void>('ringStop');
    } on Object {
      // Nothing native to stop.
    }
  }
}

/// The ringtone for this build. Overridable, so no test touches audio.
///
/// Android rings with the phone's ringtone ([AndroidSystemCallRingtone]); iOS (where the system rings
/// through CallKit and this is only the backstop) and the web keep the bundled tone, unchanged.
final callRingtoneProvider = Provider<CallRingtone>((ref) {
  final bundled = JustAudioCallRingtone();
  final CallRingtone ringtone =
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android
      ? AndroidSystemCallRingtone(fallback: bundled)
      : bundled;
  ref.onDispose(() => unawaited(ringtone.stop()));
  return ringtone;
});

/// How long a ringing call waits for the SYSTEM to take over before the app rings
/// itself. On iOS the realtime `call.incoming` usually beats the VoIP push by a
/// moment, and CallKit rings on its own: this is that moment, so the two do not
/// ring on top of each other. After it the app rings, so a call whose push never
/// came is not silent. Overridable so a test need not wait for it.
final callRingGraceProvider = Provider<Duration>((ref) => const Duration(milliseconds: 1500));

/// WHEN the app rings, and when it stops. Owned by the call controller, which only
/// tells it the phase; it never reads or decides anything about the call.
///
/// STARTS only for an INCOMING ring, and only after the grace if the system has not
/// taken the call over (CallKit rings itself; Android rings through its ringtone
/// channel whenever the app is not in front). STOPS the instant the ring is over:
/// answered, declined, ended by the server, answered on another device, or the
/// session disposed.
class CallRingDriver {
  CallRingDriver({required CallRingtone ringtone, required Duration grace})
      : _ringtone = ringtone,
        _grace = grace;

  final CallRingtone _ringtone;
  final Duration _grace;
  Timer? _timer;
  String? _callId;

  /// Calls the system reported presenting: they ring themselves.
  final _systemPresented = <String>{};

  /// A phase change. [wasRinging] is true when the PREVIOUS state was this same
  /// call's incoming ring (so nothing restarts).
  void onPhase({required bool ringing, required bool wasRinging, required String? callId}) {
    if (!ringing) {
      if (_timer != null || _callId != null) _silence();
      return;
    }
    if (wasRinging) return;
    _silence();
    _callId = callId;
    _timer = Timer(_grace, _ringIfUnpresented);
  }

  /// The system (CallKit) is presenting [callId]: it owns the ring.
  void systemPresents(String callId) {
    _systemPresented.add(callId);
    if (_callId == callId) _silence();
  }

  void dispose() => _silence();

  void _silence() {
    _timer?.cancel();
    _timer = null;
    _callId = null;
    unawaited(_ringtone.stop());
  }

  void _ringIfUnpresented() {
    _timer = null;
    final callId = _callId;
    if (callId != null && _systemPresented.contains(callId)) return;
    // Behind the app the SYSTEM rings (Android's ringtone channel is loud whenever
    // the app is not in front): a second, in-app sound would be a double ring.
    AppLifecycleState? lifecycle;
    try {
      lifecycle = WidgetsBinding.instance.lifecycleState;
    } on Object {
      lifecycle = null; // no binding (a plain Dart test): nothing says the app is away
    }
    if (lifecycle != null && lifecycle != AppLifecycleState.resumed) return;
    unawaited(_ringtone.start());
  }
}
