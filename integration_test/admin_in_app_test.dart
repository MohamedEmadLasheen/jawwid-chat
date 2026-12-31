// In-app Management pages (1.0.5 full test): signs in, opens the Management tab (a real WebView), signs the page in with JavaScript,
// opens each admin page and prints its text. Role walk (1.0.5 full test). Signs in as ONE local account, visits every bottom destination, opens a chat, tests the draft,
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
import 'package:jawwid_chat/features/app_lock/application/app_lock_controller.dart';
import 'package:jawwid_chat/features/management/application/admin_web_config.dart';
import 'package:jawwid_chat/features/management/application/admin_web_session.dart';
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

  testWidgets('admin in app', (t) async {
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

    // Staff accounts have the app lock on by default (the operating system's passcode screen covers the app, and a WebView behind it
    // does not draw). A simulator has no passcode to enter, so the probe turns the lock off for its own run.
    try {
      final ok = await ProviderScope.containerOf(t.element(find.byType(Scaffold).first)).read(appLockControllerProvider.notifier).setEnabled(false, reason: 'probe');
      _emit('app_lock_off', {'ok': ok});
    } catch (e) {
      _emit('app_lock_off', {'error': e.toString().split('\n').first});
    }
    await t.pump(const Duration(seconds: 2));
    final bar = find.byType(NavigationBar);
    final dests = find.descendant(of: bar, matching: find.byType(NavigationDestination));
    final labels = dests.evaluate().map((e) => (e.widget as NavigationDestination).label).toList();
    final idx = labels.indexOf('الإدارة');
    if (idx < 0) {
      _emit('admin_tab', {'present': false, 'labels': labels});
      return;
    }
    await t.tap(dests.at(idx), warnIfMissed: false);
    await t.pump(const Duration(seconds: 6));
    final session = ProviderScope.containerOf(t.element(find.byType(Scaffold).first)).read(adminWebSessionProvider);
    final c = session.controllerFor(ManageArea.home);
    Future<String> text() async {
      final r = await c.runJavaScriptReturningResult("document.body.innerText.replace(/\\s+/g,' ').slice(0,300)");
      return r.toString();
    }
    await Future<void>.delayed(const Duration(seconds: 4));
    _emit('admin_first_screen', {'text': await text()});
    final js = """
(async()=>{const set=(el,v)=>{const d=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;d.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}));};
const i=document.querySelectorAll('input');if(i.length>=2){set(i[0],'$_email');set(i[1],'$_pw');const cb=document.querySelector('input[type=checkbox]');if(cb&&!cb.checked)cb.click();
const b=[...document.querySelectorAll('button')].find(x=>/تسجيل الدخول|Sign in/.test(x.innerText));if(b)b.click();}})();""";
    await c.runJavaScript(js);
    await Future<void>.delayed(const Duration(seconds: 8));
    _emit('admin_after_login', {'text': await text()});
    for (final path in ['/today', '/schedule', '/payroll', '/teachers/applicants', '/hiring', '/students']) {
      await c.runJavaScript("window.location.assign('$path')");
      await Future<void>.delayed(const Duration(seconds: 13));
      final u = (await c.runJavaScriptReturningResult('location.pathname')).toString();
      // ignore: avoid_print
      print('SHOT adm-${_email.split('@').first}-${path.replaceAll('/', '_')}');
      await Future<void>.delayed(const Duration(seconds: 2));
      _emit('admin_page', {'asked': path, 'landed': u, 'text': await text()});
    }
    await Future<void>.delayed(const Duration(seconds: 2));
  }, timeout: const Timeout(Duration(minutes: 8)));
}
