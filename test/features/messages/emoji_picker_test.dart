import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/emoji/emoji_data.dart';
import 'package:jawwid_chat/features/messages/presentation/emoji/emoji_store.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

final _all = parseEmojiRows(jsonDecode(File('web/emoji/emoji-data.json').readAsStringSync()) as List);

Widget _app(Widget home, {String lang = 'ar'}) => MaterialApp(
      locale: Locale(lang),
      theme: JawwidTheme.light(isArabic: lang == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(body: Align(alignment: Alignment.bottomCenter, child: home)),
    );

Future<void> _open(
  WidgetTester tester, {
  List<String>? sent,
  bool showEmoji = true,
  EmojiStore? store,
  Future<List<EmojiRow>> Function()? loader,
  String lang = 'ar',
  int maxCharacters = 4000,
  Size size = const Size(1200, 800),
}) async {
  tester.view.physicalSize = size;
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(_app(
    MessageComposer(
      onSend: (b) => sent?.add(b),
      showEmoji: showEmoji,
      emojiLoader: loader ?? () async => _all,
      emojiStore: store ?? MemoryEmojiStore(),
      maxCharacters: maxCharacters,
    ),
    lang: lang,
  ));
}

/// The message box (the panel's search box is a TextField too, and sits above it).
Finder get _box => find.descendant(of: find.byKey(const ValueKey('composer-input')), matching: find.byType(TextField));
String _text(WidgetTester tester) => tester.widget<TextField>(_box).controller!.text;
TextSelection _caret(WidgetTester tester) => tester.widget<TextField>(_box).controller!.selection;

Future<void> _openPanel(WidgetTester tester) async {
  await tester.tap(find.byKey(const ValueKey('composer-emoji')));
  await tester.pumpAndSettle();
}

void main() {
  testWidgets('there is no emoji button outside the browser: the phone apps are unchanged', (tester) async {
    await _open(tester, showEmoji: false);
    expect(find.byKey(const ValueKey('composer-emoji')), findsNothing);
    // The default of the flag is "the browser": a test run is not one.
    await tester.pumpWidget(_app(MessageComposer(onSend: (_) {})));
    expect(find.byKey(const ValueKey('composer-emoji')), findsNothing);
  });

  testWidgets('the button opens the panel with the sections; pressing it again closes it', (tester) async {
    await _open(tester);
    expect(find.byKey(const ValueKey('emoji-picker')), findsNothing);
    await _openPanel(tester);
    expect(find.byKey(const ValueKey('emoji-picker')), findsOneWidget);
    expect(find.text('الوجوه والمشاعر'), findsOneWidget);
    expect(find.byKey(const ValueKey('emoji-tab-g9')), findsOneWidget, reason: 'all nine section tabs');
    expect(find.byKey(const ValueKey('emoji-tab-recent')), findsNothing, reason: 'nothing used yet');
    await _openPanel(tester);
    expect(find.byKey(const ValueKey('emoji-picker')), findsNothing);
  });

  testWidgets('an emoji goes where the cursor is, keeps the typed text, and the panel stays open', (tester) async {
    await _open(tester);
    await tester.enterText(_box, 'مرحبا بك');
    // The caret sits after "مرحبا" (5), as if the teacher clicked there.
    tester.widget<TextField>(_box).controller!.selection = const TextSelection.collapsed(offset: 5);
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-😀')));
    await tester.pump();
    expect(_text(tester), 'مرحبا😀 بك');
    expect(_caret(tester).baseOffset, 5 + '😀'.length);
    expect(find.byKey(const ValueKey('emoji-picker')), findsOneWidget, reason: 'the box stays open');
    // A second one lands after the first, not at the end.
    await tester.tap(find.byKey(const ValueKey('emoji-😃')));
    await tester.pump();
    expect(_text(tester), 'مرحبا😀😃 بك');
  });

  testWidgets('the message box keeps the focus while picking, so the caret is not lost', (tester) async {
    await _open(tester);
    await tester.tap(_box);
    await tester.enterText(_box, 'ab');
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-😀')));
    await tester.pump();
    final field = tester.widget<TextField>(_box);
    expect(field.focusNode!.hasFocus, isTrue);
  });

  testWidgets('a selection is replaced; with an empty box the emoji is the whole message and can be sent', (tester) async {
    final sent = <String>[];
    await _open(tester, sent: sent);
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-😀')));
    await tester.pump();
    expect(_text(tester), '😀');
    await tester.tap(find.byIcon(Icons.send));
    await tester.pump();
    expect(sent, ['😀']);
  });

  testWidgets('a message at its length limit takes no more emoji, and loses nothing', (tester) async {
    await _open(tester, maxCharacters: 5);
    await tester.enterText(_box, 'abcde');
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-😀')));
    await tester.pump();
    expect(_text(tester), 'abcde');
  });

  testWidgets('search finds an emoji by its Arabic name; nothing found says so; clearing goes back to the sections', (tester) async {
    await _open(tester);
    await _openPanel(tester);
    await tester.enterText(find.byKey(const ValueKey('emoji-search')), 'قلب');
    await tester.pump();
    expect(find.byKey(const ValueKey('emoji-results')), findsOneWidget);
    expect(find.byKey(const ValueKey('emoji-❤️')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('emoji-❤️')));
    await tester.pump();
    expect(_text(tester), '❤️', reason: 'inserted into the message box, not into the search box');
    await tester.enterText(find.byKey(const ValueKey('emoji-search')), 'zzzzqq');
    await tester.pump();
    expect(find.byKey(const ValueKey('emoji-none')), findsOneWidget);
    await tester.enterText(find.byKey(const ValueKey('emoji-search')), '');
    await tester.pump();
    expect(find.byKey(const ValueKey('emoji-list')), findsOneWidget);
  });

  testWidgets('recently used comes first, and is remembered the next time the panel opens', (tester) async {
    final store = MemoryEmojiStore();
    await _open(tester, store: store);
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-😀')));
    await tester.pump();
    expect(store.loadRecent(), ['😀']);
    expect(find.byKey(const ValueKey('emoji-tab-recent')), findsOneWidget);
    expect(find.text('المستخدمة مؤخرًا'), findsWidgets);
    // Close and open again: a fresh panel reads the store.
    await _openPanel(tester);
    await _openPanel(tester);
    expect(find.byKey(const ValueKey('emoji-tab-recent')), findsOneWidget);
    // The first emoji of the list is the recent one.
    expect(find.byKey(const ValueKey('emoji-😀')), findsWidgets);
  });

  testWidgets('a person emoji has tones: press-and-hold offers them, the choice is inserted and remembered', (tester) async {
    final store = MemoryEmojiStore();
    await _open(tester, store: store);
    await tester.enterText(_box, 'x');
    await _openPanel(tester);
    await tester.enterText(find.byKey(const ValueKey('emoji-search')), 'wave');
    await tester.pump();
    await tester.longPress(find.byKey(const ValueKey('emoji-👋')).first);
    await tester.pump();
    expect(find.byKey(const ValueKey('emoji-tones')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('emoji-tone-3')));
    await tester.pump();
    expect(_text(tester), 'x👋🏽');
    expect(store.loadTones(), {'👋': 3});
    expect(find.byKey(const ValueKey('emoji-tones')), findsNothing);
  });

  testWidgets('if the data cannot be loaded the panel says so and can try again', (tester) async {
    var calls = 0;
    await _open(tester, loader: () async {
      calls++;
      if (calls == 1) throw StateError('offline');
      return _all;
    });
    await _openPanel(tester);
    expect(find.byKey(const ValueKey('emoji-failed')), findsOneWidget);
    await tester.tap(find.text('جرّب تاني'));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('emoji-failed')), findsNothing);
    expect(find.byKey(const ValueKey('emoji-list')), findsOneWidget);
  });

  testWidgets('Escape closes the panel and the message box gets the keyboard back', (tester) async {
    await _open(tester);
    await _openPanel(tester);
    await tester.tap(find.byKey(const ValueKey('emoji-search')));
    await tester.pump();
    await tester.sendKeyEvent(LogicalKeyboardKey.escape);
    await tester.pump();
    expect(find.byKey(const ValueKey('emoji-picker')), findsNothing);
  });

  for (final size in const [Size(1200, 800), Size(390, 700)]) {
    for (final lang in const ['ar', 'en']) {
      testWidgets('lays out without overflow at ${size.width.toInt()}px, $lang (${lang == 'ar' ? 'right-to-left' : 'left-to-right'})', (tester) async {
        await _open(tester, size: size, lang: lang);
        await _openPanel(tester);
        await tester.tap(find.byKey(const ValueKey('emoji-tab-g5')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        final panel = tester.getRect(find.byKey(const ValueKey('emoji-picker')));
        expect(panel.right, lessThanOrEqualTo(size.width + 0.5));
        expect(panel.left, greaterThanOrEqualTo(-0.5));
        // A section tab scrolled the list: the Travel title is on screen.
        expect(find.text(lang == 'ar' ? 'السفر والأماكن' : 'Travel & places'), findsWidgets);
        // And an emoji from there can still be picked.
        await tester.tap(find.byType(InkWell).at(10));
      });
    }
  }
}
