// Speed probe (1.0.5 speed session). Drives the REAL app against a local API (through a throttling proxy) and prints one
// `SPEEDPROBE {json}` line per scenario run, so a script can take medians and worsts.
//
//   flutter test integration_test/speed_probe_test.dart -d <device> \
//     --dart-define=JAWWID_API_BASE_URL=http://127.0.0.1:3092/api/v1 \
//     --dart-define=QA_EMAIL=... --dart-define=QA_PW=... --dart-define=RUNS=5 --dart-define=LABEL=slow3g-teacher
//
// Local test accounts only. Never point this at production.
import 'dart:async';
import 'dart:io';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/main.dart' as app;
import 'package:jawwid_chat/shared/models/message.dart';

const _email = String.fromEnvironment('QA_EMAIL');
const _pw = String.fromEnvironment('QA_PW');
const _runs = int.fromEnvironment('RUNS', defaultValue: 5);
// FRESH=1: sign out whoever is signed in (the iOS keychain outlives an uninstall) and sign in as QA_EMAIL. FRESH=0: use the stored session.
const _restarts = int.fromEnvironment('RESTARTS', defaultValue: 0);
// OFFLINE=1: before the restarts the proxy is told to refuse everything (the phone has no connection).
const _offline = int.fromEnvironment('OFFLINE', defaultValue: 0) == 1;
const _fresh = int.fromEnvironment('FRESH', defaultValue: 1) == 1;
const _label = String.fromEnvironment('LABEL', defaultValue: 'run');
const _longChatIndex = int.fromEnvironment('LONG_CHAT_INDEX', defaultValue: 0);

void _emit(String scenario, Map<String, Object?> data) {
  // ignore: avoid_print
  print('SPEEDPROBE ${jsonEncode({'label': _label, 'scenario': scenario, ...data})}');
}

Future<bool> _until(WidgetTester t, bool Function() ok, {int maxMs = 60000}) async {
  final sw = Stopwatch()..start();
  while (sw.elapsedMilliseconds < maxMs) {
    if (ok()) return true;
    await t.pump(const Duration(milliseconds: 16));
  }
  return ok();
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  // Frame pacing: the gap between consecutive frames that were actually drawn. A gap over 100 ms is a freeze the person feels.
  final frames = <double>[]; // ms between frames
  Duration? lastFrame;
  SchedulerBinding.instance.addPersistentFrameCallback((stamp) {
    final last = lastFrame;
    lastFrame = stamp;
    if (last != null) frames.add((stamp - last).inMicroseconds / 1000);
  });

  Map<String, Object?> frameStats() {
    // A gap while nothing was animating is idleness, not a freeze: only gaps up to 1 s count (a longer one is the harness waiting).
    final busy = frames.where((v) => v < 1000).toList()..sort();
    final longest = busy.isEmpty ? 0.0 : busy.last;
    final jank = busy.where((v) => v > 33).length;
    final freeze = busy.where((v) => v > 100).length;
    final n = busy.length;
    frames.clear();
    return {'frames': n, 'slowFrames': jank, 'freezesOver100ms': freeze, 'worstFrameGapMs': longest};
  }

  testWidgets('speed probe', (t) async {
    expect(_email, isNotEmpty, reason: 'QA_EMAIL');
    final launch = Stopwatch()..start();
    unawaited(app.main());

    // Signed out on first run: sign in once (not timed as a scenario run).
    final signedIn = await _until(t, () => find.byType(ConversationTile).evaluate().isNotEmpty || find.byType(TextFormField).evaluate().length >= 2, maxMs: 30000);
    expect(signedIn, isTrue, reason: 'app reached sign-in or the list');
    final restored = find.byType(ConversationTile).evaluate().isNotEmpty;
    if (restored) {
      _emit('cold_start_to_list', {'ms': launch.elapsedMilliseconds, 'ok': true, 'fresh': _fresh});
    }
    if (restored && _fresh) {
      await t.pump(const Duration(seconds: 1));
      await ProviderScope.containerOf(t.element(find.byType(ConversationTile).first)).read(authControllerProvider.notifier).signOut();
      await _until(t, () => find.byType(TextFormField).evaluate().length >= 2, maxMs: 30000);
    }
    if (find.byType(ConversationTile).evaluate().isEmpty && find.byType(TextFormField).evaluate().length >= 2) {
      // Android: the field must be focused before testTextInput accepts text; fall back to the controller.
      final texts = [_email, _pw];
      for (var i = 0; i < 2; i++) {
        await t.tap(find.byType(TextFormField).at(i));
        await t.pump(const Duration(milliseconds: 300));
        await t.enterText(find.byType(TextFormField).at(i), texts[i]);
        await t.pump(const Duration(milliseconds: 200));
        final ed = find.byType(EditableText).at(i).evaluate().first.widget as EditableText;
        if (ed.controller.text != texts[i]) ed.controller.text = texts[i];
      }
      final sw = Stopwatch()..start();
      final btn = find.widgetWithText(FilledButton, 'Sign in');
      await t.ensureVisible(btn.first);
      await t.pump(const Duration(milliseconds: 300));
      await t.tap(btn.first);
      final ok = await _until(t, () => find.byType(ConversationTile).evaluate().isNotEmpty, maxMs: 120000);
      _emit('signin_to_list', {'ms': sw.elapsedMilliseconds, 'ok': ok});
    }
    await t.pump(const Duration(seconds: 2));
    await _dismissPrompts(t);

    for (var run = 0; run < _runs; run++) {
      // --- open a chat (list -> latest messages visible) ---
      await _dismissPrompts(t);
      final tile = find.byType(ConversationTile).at(_longChatIndex);
      frames.clear();
      final open = Stopwatch()..start();
      await t.tap(tile, warnIfMissed: false);
      // A first-run sheet or dialog can sit over the list and swallow the tap: close it and tap again (up to 4 times).
      for (var attempt = 0; attempt < 4 && !await _until(t, () => find.byType(ChatScreen).evaluate().isNotEmpty, maxMs: 4000); attempt++) {
        await _dismissPrompts(t);
        final ctx = t.element(find.byType(Scaffold).first);
        await Navigator.of(ctx).maybePop();
        await t.pump(const Duration(milliseconds: 400));
        await t.tap(find.byType(ConversationTile).first, warnIfMissed: false);
      }
      final first = await _until(t, () => find.byType(MessageBubble).evaluate().isNotEmpty, maxMs: 90000);
      final tOpen = open.elapsedMilliseconds;
      final spinnerSeen = find.byType(CircularProgressIndicator).evaluate().isNotEmpty;
      await t.pump(const Duration(milliseconds: 500));
      _emit('open_chat_to_messages', {'run': run, 'ms': tOpen, 'ok': first, 'spinnerStillShown': spinnerSeen, ...frameStats()});

      // --- scroll up until an older page arrives (time to older messages) ---
      final list = find.byType(Scrollable).first;
      final chatId = (find.byType(ChatScreen).evaluate().first.widget as ChatScreen).conversationId;
      final pc = ProviderScope.containerOf(t.element(find.byType(ChatScreen)));
      final len0 = pc.read(messagesControllerProvider(chatId)).log.length;
      frames.clear();
      final sc = Stopwatch()..start();
      var flings = 0;
      while (pc.read(messagesControllerProvider(chatId)).log.length <= len0 && sc.elapsedMilliseconds < 90000) {
        await t.fling(list, const Offset(0, 700), 3000);
        await t.pump(const Duration(milliseconds: 200));
        flings++;
      }
      final older = pc.read(messagesControllerProvider(chatId)).log.length > len0;
      if (!older) {
        final ms = pc.read(messagesControllerProvider(chatId));
        // ignore: avoid_print
        print('SPEEDPROBE-DBG scrollFail len0=$len0 len=${ms.log.length} loadingOlder=${ms.isLoadingOlder} olderErr=${ms.olderError?.kind} hasMore=${ms.log.hasMoreOlder} cursor=${ms.log.oldestCursor} offline=${ms.isOffline} initErr=${ms.initialError?.kind} loadingInit=${ms.isLoadingInitial}');
      }
      _emit('scroll_to_older_page', {'run': run, 'ms': sc.elapsedMilliseconds, 'flings': flings, 'ok': older, ...frameStats()});
      // back to the newest message
      final sstate = t.state<ScrollableState>(list);
      sstate.position.jumpTo(sstate.position.minScrollExtent);
      await t.pump(const Duration(milliseconds: 300));

      // --- send a message: echo on screen, then delivered ---
      final input = find.byKey(const ValueKey('composer-input'));
      if (input.evaluate().isNotEmpty) {
        final text = 'speedprobe $_label $run ${DateTime.now().microsecondsSinceEpoch}';
        await t.tap(input, warnIfMissed: false);
        await t.pump(const Duration(milliseconds: 300));
        await t.enterText(input, text);
        await t.pump(const Duration(milliseconds: 100));
        final ced = find.descendant(of: input, matching: find.byType(EditableText));
        final cw = (ced.evaluate().isNotEmpty ? ced : find.byType(EditableText).last).evaluate().first.widget as EditableText;
        if (cw.controller.text != text) cw.controller.text = text;
        await t.pump(const Duration(milliseconds: 50));
        final sw = Stopwatch()..start();
        await t.tap(find.byIcon(Icons.send).first);
        final shown = await _until(t, () => find.textContaining(text).evaluate().isNotEmpty, maxMs: 10000);
        final tEcho = sw.elapsedMilliseconds;
        final delivered = await _until(t, () => _deliveredOrSent(t, text), maxMs: 120000);
        _emit('send_echo_then_delivered', {'run': run, 'echoMs': tEcho, 'echoShown': shown, 'deliveredMs': sw.elapsedMilliseconds, 'delivered': delivered});
      }

      // back to the list
      Navigator.of(t.element(find.byType(Scaffold).last)).pop();
      await t.pump(const Duration(milliseconds: 300));
      await _until(t, () => find.byType(ConversationTile).evaluate().isNotEmpty, maxMs: 30000);
      await t.pump(const Duration(milliseconds: 400));
    }

    // --- restart inside the running engine: the app's own startup path (stored session, stored list) with a warm Dart VM.
    // (A real process start also pays engine start-up, which no code in this repo changes.) ---
    Future<void> proxy(String path) async {
      final c = HttpClient();
      try {
        final base = Uri.parse(const String.fromEnvironment('JAWWID_API_BASE_URL'));
        final r = await (await c.getUrl(base.replace(path: path))).close();
        await r.drain<void>();
      } finally {
        c.close(force: true);
      }
    }

    if (_offline && _restarts > 0) await proxy('/__proxy/down');
    for (var i = 0; i < _restarts; i++) {
      await t.pumpWidget(const SizedBox());
      await t.pump(const Duration(milliseconds: 300));
      final sw = Stopwatch()..start();
      unawaited(app.main());
      final ok = await _until(t, () => find.byType(ConversationTile).evaluate().isNotEmpty, maxMs: 60000);
      _emit(_offline ? 'restart_offline_to_list' : 'restart_to_list', {'run': i, 'ms': sw.elapsedMilliseconds, 'ok': ok});
      await t.pump(const Duration(seconds: 2));
    }
    if (_offline && _restarts > 0) await proxy('/__proxy/auto');
  }, timeout: const Timeout(Duration(minutes: 40)));
}

bool _deliveredOrSent(WidgetTester t, String text) {
  final bubbles = find.byType(MessageBubble).evaluate();
  for (final e in bubbles) {
    final w = e.widget as MessageBubble;
    if (w.message.body == text) {
      final s = w.message.deliveryState;
      return s == DeliveryState.sent || s == DeliveryState.delivered || s == DeliveryState.read;
    }
  }
  return false;
}

/// First-run prompts (push explainer, app lock, etc.) sit over the list and swallow taps.
Future<void> _dismissPrompts(WidgetTester t) async {
  for (var i = 0; i < 4; i++) {
    final cont = find.byKey(const ValueKey('push-explainer-continue'));
    if (cont.evaluate().isNotEmpty) {
      await t.tap(cont);
      await t.pump(const Duration(seconds: 3));
      continue;
    }
    final later = find.text('لاحقًا');
    if (later.evaluate().isNotEmpty) {
      await t.tap(later.first);
      await t.pump(const Duration(seconds: 1));
      continue;
    }
    break;
  }
  final texts = find.byType(Text).evaluate().map((e) => (e.widget as Text).data ?? '').where((x) => x.isNotEmpty).take(25).toList();
  // ignore: avoid_print
  print('SPEEDPROBE-SCREEN ${jsonEncode(texts)}');
}
