/// LR-11 (explain-first): the system notification prompt is never the first thing a
/// person sees. Before the native `start` (which asks Android 13+ for POST_NOTIFICATIONS
/// and iOS for notification authorization) the app explains what it notifies about, and
/// only "Continue" (the one button) lets the registrar call `start`. Tokens are never gated: the native
/// `register` (no prompt) is called at once, whatever the answer.
///
/// These drive the registrar and the explainer together, without a widget: the screen
/// half (the dialog and when it may appear) is `push_permission_explainer_host_test.dart`.
///
/// THE DEVICE-LEVEL CHOICE (documented for the second-account case). The OS permission
/// belongs to the app on this device, not to an account, so the explainer's memory does
/// too: once anybody pressed Continue on this phone, the next account to sign in is never
/// shown it; there is no "Not now": the one button is Continue.
library;

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/push/push_permission_explainer.dart';
import 'package:jawwid_chat/core/push/push_registration.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'push_registration_test.dart' as h;

void main() {
  late h.FakeTokens tokens;
  late h.RecordingApi api;
  late h.ScriptedAuth auth;
  late FakePushExplainerStore store;

  ProviderContainer build({AuthState? initial, FakePushExplainerStore? reuse}) {
    tokens = h.FakeTokens();
    api = h.RecordingApi();
    auth = h.ScriptedAuth(
      initial ??
          const AuthAuthenticated(
            AuthUser(id: 'account_1', displayName: 'a', role: UserRole.parent),
          ),
    );
    store = reuse ?? FakePushExplainerStore();
    final container = ProviderContainer(overrides: [
      authControllerProvider.overrideWith(() => auth),
      pushTokensProvider.overrideWithValue(tokens),
      pushRegistrationApiProvider.overrideWithValue(api),
      pushExplainerStoreProvider.overrideWithValue(store),
    ]);
    addTearDown(container.dispose);
    addTearDown(tokens.close);
    container.read(authControllerProvider);
    return container;
  }

  PushExplainer explainer(ProviderContainer c) => c.read(pushExplainerProvider.notifier);

  test('first sign-in: the explanation is asked for BEFORE the platform is', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);
    expect(tokens.starts, 0, reason: 'the system prompt must not come first');
  });

  test('Continue calls start exactly once, and is remembered', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();

    await explainer(c).answer();
    await h.settle();
    expect(tokens.starts, 1);
    expect(store.hasContinued, isTrue);
    expect(c.read(pushExplainerProvider), PushExplainerPhase.idle);

    // A second answer (a double tap) changes nothing.
    await explainer(c).answer();
    await h.settle();
    expect(tokens.starts, 1);
  });

  test('a token is still registered once Continue has started the platform', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    await explainer(c).answer();
    await h.settle();

    tokens.emit(h.voipToken);
    await h.settle();
    expect(api.registered, [h.voipToken]);
  });

  test('a headless start (no screen, nobody to answer) registers without waiting', () async {
    // An engine woken in the background: the explanation stays unanswered.
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);
    expect(tokens.registers, 1);
    tokens.emit(h.voipToken);
    await h.settle();
    expect(api.registered, [h.voipToken]);
    expect(tokens.starts, 0, reason: 'no prompt without an explanation');
  });

  test('Continue asks exactly once: one register at the start, one start after', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    expect(tokens.starts, 0);

    await explainer(c).answer();
    await h.settle();
    await explainer(c).answer();
    await h.settle();

    expect(tokens.registers, 1);
    expect(tokens.starts, 1);
  });

  test('nothing left for the OS to ask (Android before 13, already granted, iOS answered): '
      'no explanation and no start', () async {
    final c = build();
    tokens.promptPossible = false;
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.idle);
    expect(tokens.registers, 1);
    expect(tokens.starts, 0);
    expect(store.hasContinued, isFalse);

    tokens.emit(h.standardToken);
    await h.settle();
    expect(api.registered, [h.standardToken]);
  });

  test('a person who already pressed Continue never sees it again', () async {
    final c = build(reuse: FakePushExplainerStore(hasContinued: true));
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.idle);
    expect(tokens.starts, 1);
  });

  test('second account on the same device after Continue: not shown, start called for it',
      () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    await explainer(c).answer();
    await h.settle();
    expect(tokens.starts, 1);

    auth.endSession();
    await h.settle();
    auth.authenticate('account_2');
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.idle);
    expect(tokens.starts, 2, reason: 'each session still asks the platform for its tokens');
  });

  test('signing out with the question open: the old session never starts; the next one does',
      () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);

    auth.endSession();
    await h.settle();
    auth.authenticate('account_2');
    c.read(pushRegistrarProvider);
    await h.settle();

    // One question for the device, still open, now answered by whoever is signed in.
    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);
    await explainer(c).answer();
    await h.settle();
    expect(tokens.starts, 1, reason: 'only the live session asks the platform');
  });

  test('signed out at the answer: nothing is started', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();

    auth.endSession();
    await h.settle();
    await explainer(c).answer();
    await h.settle();

    expect(tokens.starts, 0);
  });

  test('an unreadable store still explains first rather than prompting cold', () async {
    final c = build(reuse: FakePushExplainerStore(readThrows: true));
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);
    expect(tokens.starts, 0);
  });

  test('a store that cannot write still honours Continue for this session', () async {
    final c = build(reuse: FakePushExplainerStore(writeThrows: true));
    c.read(pushRegistrarProvider);
    await h.settle();

    await explainer(c).answer();
    await h.settle();
    expect(tokens.starts, 1);
  });

  test('claim/release: one dialog at a time, and a lost dialog is asked again', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();

    expect(explainer(c).claim(), isTrue);
    expect(c.read(pushExplainerProvider), PushExplainerPhase.onScreen);
    expect(explainer(c).claim(), isFalse, reason: 'a second host must not stack a second dialog');

    explainer(c).release();
    expect(c.read(pushExplainerProvider), PushExplainerPhase.waiting);
    expect(tokens.starts, 0);
  });

  test('tokens are registered even though nobody has answered yet', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    expect(tokens.registers, 1);

    tokens.emit(h.voipToken);
    tokens.emit(h.standardToken);
    await h.settle();
    expect(api.registered, [h.voipToken, h.standardToken]);
  });

  test('the in-app bar may speak only once the question was asked or there was nothing to ask', () async {
    final c = build();
    c.read(pushRegistrarProvider);
    await h.settle();
    expect(c.read(pushPermissionSettledProvider), isFalse, reason: 'the explanation is still up');

    await explainer(c).answer();
    await h.settle();
    expect(c.read(pushPermissionSettledProvider), isTrue);

    final none = build();
    tokens.promptPossible = false;
    none.read(pushRegistrarProvider);
    await h.settle();
    expect(none.read(pushPermissionSettledProvider), isTrue, reason: 'already answered on the phone');

    final again = build(reuse: FakePushExplainerStore(hasContinued: true));
    again.read(pushRegistrarProvider);
    await h.settle();
    expect(again.read(pushPermissionSettledProvider), isTrue);
  });
}
