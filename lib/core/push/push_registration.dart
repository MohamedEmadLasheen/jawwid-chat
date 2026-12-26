import 'dart:async';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart';

import '../../app/providers.dart';
import '../logging/redacting_logger.dart';
import '../network/api_client.dart';
import 'device_push_state.dart';
import 'push_permission_explainer.dart';
import 'push_tokens.dart';

/// Registering this device's push tokens with the server (W8-W1).
///
/// ONE RESPONSIBILITY: keep `chat.device_token` telling the truth about this
/// device while a session lasts, and stop claiming it afterwards. It does not
/// receive pushes, present a call, or take any part in the call lifecycle —
/// those remain the server's and W7's.
abstract interface class PushRegistrationApi {
  /// [state] is what the phone says about itself (PD-64); older servers ignore it.
  Future<void> register(PushToken token, {DevicePushState? state});
  Future<void> unregister(PushToken token);

  /// The phone's word about one call's ring (PD-64): posted, or not and why.
  Future<void> reportRing(NativeRingReport report, {DevicePushState? state});
}

/// `POST /notifications/devices` and `DELETE /notifications/devices/:token`.
///
/// Uses the application's single [ApiClient], so registration travels on the
/// same authenticated stack as everything else — one interceptor chain, one
/// TokenProvider, one refresh lifecycle. The server binds the token to the
/// **authenticated** actor; this never names one.
class HttpPushRegistration implements PushRegistrationApi {
  HttpPushRegistration({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<void> register(PushToken token, {DevicePushState? state}) async {
    final reported = state?.toJson();
    await _client.post<Map<String, Object?>>(
      '/notifications/devices',
      data: {
        'token': token.value,
        'platform': token.platform,
        'isVoip': token.isVoip,
        if (reported != null && reported.isNotEmpty) 'state': reported,
      },
    );
  }

  @override
  Future<void> reportRing(NativeRingReport report, {DevicePushState? state}) async {
    await _client.post<Map<String, Object?>>(
      '/notifications/call-ring-reports',
      data: {
        'callId': report.callId,
        'token': report.token,
        'outcome': report.outcome,
        'reason': ?report.reason,
        if (report.at != null) 'deviceAt': report.at!.toUtc().toIso8601String(),
        'appVersion': ?state?.appVersion,
        'buildSha': ?state?.buildSha,
      },
    );
  }

  @override
  Future<void> unregister(PushToken token) async {
    await _client.delete<Map<String, Object?>>(
      '/notifications/devices/${Uri.encodeComponent(token.value)}',
    );
  }
}

/// Keeps this device's registration in step with the session.
///
/// ## What it does, and when
///
/// * a session begins  -> ask the platform for tokens (no prompt), register each
///                        one. The notification PERMISSION is asked for only
///                        once the LR-11 explanation is cleared
///                        (`push_permission_explainer.dart`); tokens never wait
/// * a token rotates   -> register the new one (the server upserts by token)
/// * a session ends    -> retire what this device registered
///
/// ## Why sign-out is best effort, and why that is safe
///
/// `DELETE /notifications/devices/:token` is authenticated, so it must happen
/// while the session still exists. By the time an auth state has already become
/// signed-out the bearer is gone and the request would be refused — so this
/// retires tokens on the way out and does not treat a failure as an error.
///
/// A token that survives is not a leak. On the server (LR-46, #537) a token is
/// bound to the session that registered it: when that session is revoked the
/// token is deactivated, and the next person to sign in on this phone takes it
/// over only once the previous session has ended (until then the server
/// answers 409 `COMM.DEVICE_TOKEN_IN_USE`, which this registrar ignores like
/// any registration failure). A sign-out made offline leaves the previous
/// session live until it expires; retrying that sign-out when back online is a
/// recorded follow-up.
///
/// ## Failure is never fatal
///
/// If registration fails the app works exactly as it does today: calls and
/// messages arrive over the realtime connection while the app is open. Push is
/// what makes a closed app ring; losing it must not take the session with it.
class PushRegistrar {
  PushRegistrar({
    required PushTokens tokens,
    required PushRegistrationApi api,
    RedactingLogger logger = const RedactingLogger(),
    Future<bool> Function({required bool promptPossible})? clearToStart,
  })  : _tokens = tokens,
        _api = api,
        _log = logger,
        _clearToStart = clearToStart;

  final PushTokens _tokens;
  final PushRegistrationApi _api;
  final RedactingLogger _log;

  /// LR-11 explain-first: asked before the platform's `start`, which is what makes
  /// the OS show its notification prompt. False means "not this session". Token
  /// registration (`PushTokens.register`) never waits for it. Null (a test of the
  /// registration alone) calls `start` straight away.
  final Future<bool> Function({required bool promptPossible})? _clearToStart;

  StreamSubscription<PushToken>? _sub;
  StreamSubscription<NativeRingReport>? _ringSub;

  /// What this device has registered during this session, so sign-out can
  /// retire exactly those and nothing else.
  final _registered = <PushToken>{};

  /// Tokens being registered right now (between the first look and the server's answer).
  final _inFlight = <PushToken>{};

  bool _started = false;

  /// Bumped by every start and stop, so an answer that arrives after this session
  /// ended (or restarted) does not ask the platform on its behalf.
  int _generation = 0;

  /// Begin registering for the current session. Idempotent.
  Future<void> start() async {
    if (_started) return;
    _started = true;
    final generation = ++_generation;

    // Listening first, exactly as before: a token that arrives is registered
    // whatever the explanation's answer.
    _sub = _tokens.tokens().listen(_onToken);
    // Listening BEFORE `start`: the native side hands over the ring reports that waited for the app (a push while it was
    // closed) the moment it hears `start`.
    _ringSub = _tokens.ringReports().listen(_onRingReport);

    // LR-11: tokens are requested NOW, with no prompt, whether or not anyone ever
    // answers the explanation -- a headless start (an engine woken by a push, no
    // screen to explain on) and a "Not now" both still register this device.
    // Only the notification PERMISSION waits for the explanation.
    bool promptPossible;
    try {
      promptPossible = await _tokens.register();
    } catch (_) {
      promptPossible = true;
    }
    if (!_started || generation != _generation) return;

    final gate = _clearToStart;
    if (gate != null) {
      bool clear;
      try {
        // False when there is no prompt left to show (Android before 13, already granted or refused, iOS already
        // answered): no explanation, and no `start`, because `register` did the rest.
        clear = await gate(promptPossible: promptPossible);
      } catch (_) {
        // The explainer itself failed: push is not withheld over it. This is the
        // behaviour before LR-11, and the OS still asks only once.
        clear = promptPossible;
      }
      if (!_started || generation != _generation) return;
      if (!clear) {
        _log.info('push: notifications not now; the permission is not asked this session');
        return;
      }
    }
    // Register again AND ask for the notification permission: the system prompt.
    await _tokens.start();
  }

  /// What this phone says about itself, or null when it has nothing to say. Never throws: telemetry must not stop a
  /// registration.
  Future<DevicePushState?> _state() async {
    try {
      return await _tokens.deviceState();
    } catch (_) {
      return null;
    }
  }

  /// PD-64: the native side drew (or could not draw) a call's ring. Reported to the server, best effort: a failure here
  /// never touches the call and is not retried, because a late report about a finished call helps nobody.
  Future<void> _onRingReport(NativeRingReport report) async {
    try {
      await _api.reportRing(report, state: await _state());
    } catch (_) {
      _log.warn('push: a ring report could not be sent');
    }
  }

  /// Send the phone's CURRENT state again for every token registered this session (the person changed a setting, or came
  /// back to the app). The server upserts by token, so this only refreshes what it knows.
  Future<void> refreshState() async {
    final state = await _state();
    if (state == null) return;
    for (final token in List<PushToken>.of(_registered)) {
      try {
        await _api.register(token, state: state);
      } catch (_) {
        _log.warn('push: the device state could not be refreshed');
      }
    }
  }

  Future<void> _onToken(PushToken token) async {
    // A rotation re-registers: the server upserts by token, so sending the same
    // one twice is a no-op and sending a new one adds a device rather than
    // replacing this phone's other channel.
    // `_inFlight` closes the window the state read opens: a token announced three times in a row is registered once.
    if (_registered.contains(token) || !_inFlight.add(token)) return;
    try {
      await _api.register(token, state: await _state());
      _registered.add(token);
      // The KIND and the platform, never the value: a token in a log is a
      // device address somebody else can address.
      _log.info('push: registered a ${token.platform}/${token.kind.name} token');
    } catch (_) {
      // Left out of `_registered`, so a later rotation or a new session tries
      // again. Push being unavailable must not break the session.
      _log.warn('push: a token could not be registered');
    } finally {
      _inFlight.remove(token);
    }
  }

  /// Retire this device's tokens. Call while the session is still valid.
  Future<void> stop() async {
    // Marked stopped BEFORE the first await, so an explanation answered while
    // this is still tearing down cannot start the platform for a dead session.
    final sub = _sub;
    final ringSub = _ringSub;
    _sub = null;
    _ringSub = null;
    _started = false;
    _generation++;
    await ringSub?.cancel();
    await sub?.cancel();

    final retiring = List<PushToken>.of(_registered);
    _registered.clear();
    for (final token in retiring) {
      try {
        await _api.unregister(token);
      } catch (_) {
        // Best effort — see the class comment. The next sign-in on this device
        // re-binds the token to whoever that is.
        _log.warn('push: a token could not be retired');
      }
    }
  }
}

/// The registration API for this build. Overridden in `bootstrap.dart` with the
/// implementation holding the application's shared [ApiClient].
final pushRegistrationApiProvider = Provider<PushRegistrationApi>((ref) {
  throw UnimplementedError('pushRegistrationApiProvider must be overridden');
});

/// The platform token source. Overridable so tests never touch a channel.
final pushTokensProvider = Provider<PushTokens>((ref) {
  final tokens = PlatformPushTokens();
  ref.onDispose(tokens.dispose);
  return tokens;
});

/// THE SESSION-SCOPED REGISTRAR.
///
/// Watches the signed-in account id and nothing else, exactly as W3 does for the
/// realtime client and W7 for the call controller. Riverpod disposes and
/// rebuilds a provider when what it watches changes, so:
///
///   * signed out            -> no registrar, and this device claims nothing
///   * a user signs in       -> one registrar, registering this device
///   * the session ends      -> disposed, and the dispose retires the tokens
///   * a different user      -> the id CHANGED, so the previous registrar was
///                              disposed before this one existed
///
/// A build with no registration API registered — a fake build, a test — yields
/// null rather than throwing: push is not available there and nothing else
/// should notice.
final pushRegistrarProvider = Provider<PushRegistrar?>((ref) {
  final accountId = ref.watch(
    authControllerProvider.select((state) => state.user?.id),
  );
  if (accountId == null) return null;

  final PushRegistrationApi api;
  try {
    api = ref.watch(pushRegistrationApiProvider);
  } catch (error) {
    final cause = error is ProviderException ? error.exception : error;
    if (cause is UnimplementedError) return null;
    rethrow;
  }

  final registrar = PushRegistrar(
    tokens: ref.watch(pushTokensProvider),
    api: api,
    logger: ref.watch(loggerProvider),
    // LR-11: explain first. READ, not watched: the explanation opening and closing
    // must never rebuild (and so retire) this session's registration.
    clearToStart: ref.read(pushExplainerProvider.notifier).clearToStart,
  );

  // Registered BEFORE start, so a failure while starting still leaves something
  // that will be torn down.
  ref.onDispose(() => unawaited(registrar.stop()));
  unawaited(registrar.start());

  return registrar;
});

/// Starts push registration for the life of the app. Called once, from `main`.
///
/// LISTENED, not read. `main` starts this while the stored session is still being restored,
/// so the first build sees no account and yields null. A provider that is only READ is not
/// rebuilt when what it watches changes -- Riverpod pauses a provider nobody listens to and
/// recomputes it on the next read, and nothing ever reads this one again. Reading it once is
/// how no device registered for push after a restore or a sign-in (W8-W1 reopen,
/// 2026-10-19). A listener keeps it live, so every session change rebuilds it: a session
/// that arrives registers, one that ends retires its tokens.
///
/// The subscription is deliberately never closed: registration lasts as long as the app.
ProviderSubscription<PushRegistrar?> startPushRegistration(ProviderContainer container) =>
    container.listen<PushRegistrar?>(pushRegistrarProvider, (_, _) {});
