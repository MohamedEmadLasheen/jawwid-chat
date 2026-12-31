// Role walk (1.0.5 full test). Signs in as ONE local account, visits every bottom destination, opens a chat, tests the draft,
// and prints one `ROLEWALK {json}` line per step so a script can build the account x platform table.
// Local accounts only; never point this at production.
import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/main.dart' as app;

const _email = String.fromEnvironment('QA_EMAIL');
const _pw = String.fromEnvironment('QA_PW');

void _emit(String step, Map<String, Object?> data) {
  // ignore: avoid_print
  print('ROLEWALK ${jsonEncode({'account': _email.split('@').first, 'step': step, ...data})}');
}

Future<bool> _until(WidgetTester t, bool Function() ok, {int maxMs = 30000}) async {
  final sw = Stopwatch()..start();
  while (sw.elapsedMilliseconds < maxMs) {
    if (ok()) return true;
    await t.pump(const Duration(milliseconds: 50));
  }
  return ok();
}

List<String> _texts([int max = 45]) => find
    .byType(Text)
    .evaluate()
    .map((e) => (e.widget as Text).data ?? (e.widget as Text).textSpan?.toPlainText() ?? '')
    .where((x) => x.trim().isNotEmpty)
    .take(max)
    .toList();

List<String> _tooltips() => find
    .byType(Tooltip)
    .evaluate()
    .map((e) => (e.widget as Tooltip).message ?? '')
    .where((x) => x.isNotEmpty)
    .toSet()
    .toList();

Future<void> _dismissPrompts(WidgetTester t) async {
  for (var i = 0; i < 5; i++) {
    final cont = find.byKey(const ValueKey('push-explainer-continue'));
    if (cont.evaluate().isNotEmpty) {
      await t.tap(cont);
      await t.pump(const Duration(seconds: 2));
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
}

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  binding.framePolicy = LiveTestWidgetsFlutterBindingFramePolicy.fullyLive;

  testWidgets('role walk', (t) async {
    expect(_email, isNotEmpty);
    unawaited(app.main());
    await _until(t, () => find.byType(ConversationTile).evaluate().isNotEmpty || find.byType(TextFormField).evaluate().length >= 2 || find.byType(NavigationBar).evaluate().isNotEmpty, maxMs: 40000);
    // The keychain outlives an uninstall on iOS: sign out whoever is there.
    if (find.byType(NavigationBar).evaluate().isNotEmpty || find.byType(ConversationTile).evaluate().isNotEmpty) {
      await ProviderScope.containerOf(t.element(find.byType(Scaffold).first)).read(authControllerProvider.notifier).signOut();
      await _until(t, () => find.byType(TextFormField).evaluate().length >= 2, maxMs: 30000);
    }
    final texts = [_email, _pw];
    for (var i = 0; i < 2; i++) {
      await t.tap(find.byType(TextFormField).at(i));
      await t.pump(const Duration(milliseconds: 300));
      await t.enterText(find.byType(TextFormField).at(i), texts[i]);
      await t.pump(const Duration(milliseconds: 200));
      final ed = find.byType(EditableText).at(i).evaluate().first.widget as EditableText;
      if (ed.controller.text != texts[i]) ed.controller.text = texts[i];
    }
    final btn = find.widgetWithText(FilledButton, 'Sign in');
    await t.ensureVisible(btn.first);
    await t.pump(const Duration(milliseconds: 300));
    await t.tap(btn.first);
    final inApp = await _until(t, () => find.byType(NavigationBar).evaluate().isNotEmpty, maxMs: 90000);
    _emit('sign_in', {'ok': inApp, 'screen': _texts(12)});
    if (!inApp) return;
    await t.pump(const Duration(seconds: 3));
    await _dismissPrompts(t);
    await t.pump(const Duration(seconds: 2));

    final bar = find.byType(NavigationBar);
    final dests = find.descendant(of: bar, matching: find.byType(NavigationDestination));
    final n = dests.evaluate().length;
    final labels = dests.evaluate().map((e) => (e.widget as NavigationDestination).label).toList();
    _emit('destinations', {'labels': labels});
    final hiring = find.textContaining('اختبار');
    _emit('home_banner', {'texts': _texts(14)});
    for (var i = 0; i < n; i++) {
      await t.tap(dests.at(i), warnIfMissed: false);
      await t.pump(const Duration(seconds: 4));
      await _dismissPrompts(t);
      final ex = t.takeException();
      _emit('destination', {'label': labels[i], 'texts': _texts(40), 'tooltips': _tooltips(), 'exception': ex?.toString().split('\n').first});
    }
    // Back to chats; open the first chat; draft round trip.
    await t.tap(dests.at(0), warnIfMissed: false);
    await t.pump(const Duration(seconds: 3));
    final tile = find.byType(ConversationTile);
    if (tile.evaluate().isEmpty) {
      _emit('chat', {'opened': false, 'note': 'no chats listed'});
      return;
    }
    await t.tap(tile.first, warnIfMissed: false);
    await t.pump(const Duration(seconds: 4));
    await _dismissPrompts(t);
    final input = find.byKey(const ValueKey('composer-input'));
    final opened = input.evaluate().isNotEmpty;
    _emit('chat', {'opened': opened, 'texts': _texts(25), 'tooltips': _tooltips(), 'exception': t.takeException()?.toString().split('\n').first});
    if (opened) {
      final draft = 'draft-${DateTime.now().millisecondsSinceEpoch}';
      await t.tap(input, warnIfMissed: false);
      await t.pump(const Duration(milliseconds: 300));
      await t.enterText(input, draft);
      await t.pump(const Duration(milliseconds: 100));
      final ced = find.descendant(of: input, matching: find.byType(EditableText));
      final cw = ced.evaluate().first.widget as EditableText;
      if (cw.controller.text != draft) cw.controller.text = draft;
      await t.pump(const Duration(seconds: 2));
      Navigator.of(t.element(find.byType(Scaffold).last)).pop();
      await t.pump(const Duration(seconds: 2));
      final listShows = find.textContaining(draft).evaluate().isNotEmpty || _texts(60).any((x) => x.contains('draft-'));
      await t.tap(find.byType(ConversationTile).first, warnIfMissed: false);
      await t.pump(const Duration(seconds: 3));
      final again = find.descendant(of: find.byKey(const ValueKey('composer-input')), matching: find.byType(EditableText));
      final restored = again.evaluate().isNotEmpty && (again.evaluate().first.widget as EditableText).controller.text == draft;
      _emit('draft', {'restoredOnReopen': restored, 'shownOnList': listShows});
      // Clear it so the account is left clean.
      if (again.evaluate().isNotEmpty) (again.evaluate().first.widget as EditableText).controller.text = '';
      await t.pump(const Duration(seconds: 1));
    }
    _emit('done', {});
    hiring.evaluate();
  }, timeout: const Timeout(Duration(minutes: 8)));
}
