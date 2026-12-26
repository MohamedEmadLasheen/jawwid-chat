import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// LR-11 (explain-first): the in-app explanation that comes BEFORE the system
/// notification prompt.
///
/// The native `start` on the push channel is what makes the OS ask: Android 13+
/// requests POST_NOTIFICATIONS and iOS requests notification authorization. Called
/// cold, straight after sign-in, the person meets a system dialog with no idea why
/// Jawwid wants it. So [PushRegistrar] asks [PushExplainer.clearToStart] first, and
/// only a "Continue" on the explanation lets it call `start`.
///
/// Token registration is NOT gated: the registrar calls the native `register` (the
/// same as `start` minus the permission request) as soon as a session begins, so a
/// an unanswered explanation, or a start with no screen at all still
/// leaves this device registered. Without the permission the OS shows no banners;
/// calls on iOS still ring through PushKit and CallKit. And where `register` reports
/// that there is no prompt left to show (Android before 13, already granted, iOS
/// already answered), the explanation is skipped entirely.
///
/// ## What is remembered, and for whom
///
/// The channel exposes no permission status, so this keeps its own memory, on the
/// DEVICE (`shared_preferences`, like the language and theme choices), never on the
/// server:
///
///  * **Continue, once** -> never shown again on this device. The OS has asked by
///    then and owns the answer; a second account signing in on the same phone is not
///    shown it either, because the permission belongs to the app, not to the account.
///
/// There is ONE button, Continue; the explanation cannot be dismissed any other way, so
/// the person always reaches the system prompt. Having said Continue, the OS owns the
/// answer (allowed or refused): the explanation is never shown again, and a refusal is
/// met by the in-app push health bar (`PushHealthBanner`), which opens the phone's
/// settings.
///
/// An unreadable store means "never answered" (explain again), never "continued": the
/// point of this is that the system prompt never comes first.
///
/// ## What it does NOT change
///
/// Who receives pushes, how and when tokens are registered or retired, and every
/// server call stay exactly as they were; this only decides WHEN the notification
/// permission is first asked for.
abstract interface class PushExplainerStore {
  /// Whether anybody on this device pressed Continue.
  Future<bool> continued();

  Future<void> markContinued();

}

class SharedPreferencesPushExplainerStore implements PushExplainerStore {
  const SharedPreferencesPushExplainerStore();

  static const _continuedKey = 'jawwid.push_explainer.continued';

  @override
  Future<bool> continued() async =>
      (await SharedPreferences.getInstance()).getBool(_continuedKey) ?? false;

  @override
  Future<void> markContinued() async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_continuedKey, true);
  }
}

/// Holds the answers for a test, and can refuse to read or write.
@visibleForTesting
class FakePushExplainerStore implements PushExplainerStore {
  FakePushExplainerStore({
    this.hasContinued = false,
    this.readThrows = false,
    this.writeThrows = false,
  });

  bool hasContinued;
  bool readThrows;
  bool writeThrows;

  @override
  Future<bool> continued() async {
    if (readThrows) throw Exception('storage unavailable');
    return hasContinued;
  }

  @override
  Future<void> markContinued() async {
    if (writeThrows) throw Exception('storage unavailable');
    hasContinued = true;
  }

}

final pushExplainerStoreProvider = Provider<PushExplainerStore>(
  (ref) => const SharedPreferencesPushExplainerStore(),
);

/// Where the explanation is.
enum PushExplainerPhase {
  /// Nothing to show: never asked, or already answered.
  idle,

  /// A session is waiting for an answer; the host shows the dialog when it may.
  waiting,

  /// A host has the dialog on screen.
  onScreen,
}

/// The one question for this device, and its answer.
///
/// One question, however many sessions wait on it: if an account signs out with the
/// dialog open and another signs in, both registrars wait on the same answer, and
/// [PushRegistrar] lets only the live session act on it.
class PushExplainer extends Notifier<PushExplainerPhase> {
  Completer<bool>? _pending;

  @override
  PushExplainerPhase build() => PushExplainerPhase.idle;

  /// Resolves true when the platform may be asked now. Waits for the person's answer when one is needed.
  Future<bool> clearToStart({bool promptPossible = true}) async {
    if (!promptPossible) {
      // Nothing for the OS to ask (Android before 13, already granted or refused, iOS already answered): no explanation.
      // What the phone says about notifications is final now, so the in-app bar may speak.
      ref.read(pushPermissionSettledProvider.notifier).settle();
      return false;
    }
    final store = ref.read(pushExplainerStoreProvider);
    var continued = false;
    try {
      continued = await store.continued();
    } catch (_) {
      // Unreadable: treated as never answered. Explaining twice is harmless;
      // a cold system prompt is what this exists to prevent.
    }
    if (!ref.mounted) return false;
    if (continued) {
      ref.read(pushPermissionSettledProvider.notifier).settle();
      return true;
    }

    final pending = _pending ??= Completer<bool>();
    if (state == PushExplainerPhase.idle) state = PushExplainerPhase.waiting;
    return pending.future;
  }

  /// A host takes the screen. False when another host already has, or nothing is
  /// waiting: a second dialog is never stacked on the first.
  bool claim() {
    if (state != PushExplainerPhase.waiting) return false;
    state = PushExplainerPhase.onScreen;
    return true;
  }

  /// The dialog went away without an answer (its screen was removed under it, a
  /// sign-out). Still waiting: the next host to mount asks again.
  void release() {
    // Called a microtask after a host is disposed: the app may be gone by then.
    if (!ref.mounted) return;
    if (state == PushExplainerPhase.onScreen && _pending != null) {
      state = PushExplainerPhase.waiting;
    }
  }

  /// The person pressed Continue. Persisted, then handed to every waiting
  /// session. A second press is ignored.
  Future<void> answer() async {
    final pending = _pending;
    if (pending == null) return;
    _pending = null;
    state = PushExplainerPhase.idle;

    final store = ref.read(pushExplainerStoreProvider);
    try {
      await store.markContinued();
    } catch (_) {
      // Not remembered: the next app start explains again. This session still
      // gets what the person chose.
    }
    ref.read(pushPermissionSettledProvider.notifier).settle();
    pending.complete(true);
  }
}

/// Whether the notification permission question has been put to the person on this phone (asked, or nothing to ask). Until
/// then a phone that reads "notifications off" only means "not asked yet", so the in-app bar stays quiet.
class PushPermissionSettled extends Notifier<bool> {
  @override
  bool build() => false;

  void settle() {
    if (ref.mounted) state = true;
  }
}

final pushPermissionSettledProvider = NotifierProvider<PushPermissionSettled, bool>(PushPermissionSettled.new);

final pushExplainerProvider =
    NotifierProvider<PushExplainer, PushExplainerPhase>(PushExplainer.new);
