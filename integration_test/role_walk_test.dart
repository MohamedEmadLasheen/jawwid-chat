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
const _shots = int.fromEnvironment('SHOTS', defaultValue: 0) == 1;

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
      if (_shots) {
        // The operating system's own permission dialog is not in the widget tree: a script answers it when it sees this line.
        // ignore: avoid_print
        print('ALLOWNOW');
        await Future<void>.delayed(const Duration(seconds: 6));
        await t.pump(const Duration(seconds: 1));
      }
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

bool _typed = false;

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
    if (_shots) {
      // ignore: avoid_print
      print('SHOT ${_email.split('@').first}-start');
      await Future<void>.delayed(const Duration(seconds: 3));
    }
    // The celebration, if the server has one, comes with the first answer: look for it before anything else touches the screen.
    final earlyParty = find.byKey(const ValueKey('hiring-celebration'));
    final sawEarly = await _until(t, () => earlyParty.evaluate().isNotEmpty, maxMs: 15000);
    _emit('hiring_celebration_early', {'shown': sawEarly});
    if (sawEarly) {
      // ignore: avoid_print
      print('SHOT ${_email.split('@').first}-party');
      await Future<void>.delayed(const Duration(seconds: 4));
      await t.tap(find.byKey(const ValueKey('hiring-celebration-continue')), warnIfMissed: false);
      await t.pump(const Duration(seconds: 2));
      _emit('hiring_celebration_closed', {'gone': find.byKey(const ValueKey('hiring-celebration')).evaluate().isEmpty});
    }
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
    final bandText = find.byKey(const ValueKey('hiring-stage-bar-text'));
    final party = find.byKey(const ValueKey('hiring-celebration'));
    await _until(t, () => party.evaluate().isNotEmpty, maxMs: 12000);
    if (party.evaluate().isNotEmpty) {
      _emit('hiring_celebration', {'shown': true, 'title': _texts(6)});
      // ignore: avoid_print
      print('SHOT ${_email.split('@').first}-party');
      await Future<void>.delayed(const Duration(seconds: 5));
      await t.tap(find.byKey(const ValueKey('hiring-celebration-continue')), warnIfMissed: false);
      await t.pump(const Duration(seconds: 2));
      _emit('hiring_celebration_closed', {'gone': find.byKey(const ValueKey('hiring-celebration')).evaluate().isEmpty});
    } else {
      _emit('hiring_celebration', {'shown': false});
    }
    if (bandText.evaluate().isNotEmpty) {
      _emit('hiring_bar', {'shown': true, 'text': (bandText.evaluate().first.widget as Text).data});
      if (_shots) {
        // ignore: avoid_print
        print('SHOT ${_email.split('@').first}-bar');
        await Future<void>.delayed(const Duration(seconds: 5));
      }
      await t.tap(find.byKey(const ValueKey('hiring-stage-bar-close')), warnIfMissed: false);
      await t.pump(const Duration(seconds: 1));
      _emit('hiring_bar_closed', {'goneAfterX': find.byKey(const ValueKey('hiring-stage-bar-text')).evaluate().isEmpty});
    } else {
      _emit('hiring_bar', {'shown': false});
    }
    for (var i = 0; i < n; i++) {
      await t.tap(dests.at(i), warnIfMissed: false);
      await t.pump(const Duration(seconds: 4));
      await _dismissPrompts(t);
      if (_shots) {
        // The admin pages are a WebView: the widget tree cannot read them. A script takes a screenshot when it sees this line.
        await t.pump(const Duration(seconds: 6));
        if (!_typed && (labels[i] == 'الإدارة' || labels[i] == 'الجدول') && labels.contains('الإدارة')) {
          _typed = true;
          // The page signs in on its own the first time (by design): a script types the account into it.
          // ignore: avoid_print
          print('TYPE');
          await Future<void>.delayed(const Duration(seconds: 30));
          await t.pump(const Duration(milliseconds: 100));
        }
        // ignore: avoid_print
        print('SHOT ${_email.split('@').first}-${i}');
        await Future<void>.delayed(const Duration(seconds: 7));
        await t.pump(const Duration(milliseconds: 100));
      }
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
