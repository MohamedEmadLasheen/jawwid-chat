import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/data/message_marks_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

class _Marks extends NoMessageMarksRepository {
  const _Marks();

  @override
  bool get isAvailable => true;
}

/// Multi-select per platform: iPhone = menu "Select", circles, bar at the bottom;
/// Android = long press selects, bar on top, the full menu behind "more".
void main() {
  late FakeBackend backend;
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;

  setUp(() {
    backend = FakeBackend(role: UserRole.parent);
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
  });

  tearDown(() {
    recorder.dispose();
    player.dispose();
    backend.dispose();
  });

  Widget harness(String lang) => ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.parent),
          voiceRecorderProvider.overrideWithValue(recorder),
          voicePlayerProvider.overrideWithValue(player),
          messageMarksRepositoryProvider.overrideWithValue(const _Marks()),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        ],
        child: MaterialApp(
          locale: Locale(lang),
          theme: JawwidTheme.light(isArabic: lang == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: ChatScreen(conversationId: backend.listConversations().first.id, title: 'Jawwid'),
        ),
      );

  void platformTest(String name, TargetPlatform platform, Future<void> Function(WidgetTester) body) {
    testWidgets(name, (tester) async {
      debugDefaultTargetPlatformOverride = platform;
      try {
        await body(tester);
      } finally {
        debugDefaultTargetPlatformOverride = null;
      }
    });
  }

  final bubble = find.byType(MessageBubble);
  final topBar = find.byKey(const ValueKey('selection-top-bar'));
  final bottomBar = find.byKey(const ValueKey('selection-bottom-bar'));
  final circle = find.byWidgetPredicate(
      (w) => w.key == const ValueKey('select-circle-off') || w.key == const ValueKey('select-circle-on'));

  platformTest('Android: long press selects directly; bar on top; no circles; more opens the menu', TargetPlatform.android, (tester) async {
    await tester.pumpWidget(harness('en'));
    await tester.pumpAndSettle();

    await tester.longPress(bubble.first);
    await tester.pumpAndSettle();
    expect(find.text('Reply'), findsNothing, reason: 'no menu first');
    expect(topBar, findsOneWidget);
    expect(bottomBar, findsNothing);
    expect(circle, findsNothing);
    expect(find.text('1 selected'), findsOneWidget);
    expect(find.byIcon(Icons.forward), findsOneWidget, reason: 'actions are on the top bar');
    expect(find.byKey(const ValueKey('selection-more')), findsOneWidget);

    // Tapping the same message again deselects and ends select mode.
    await tester.tap(bubble.first);
    await tester.pumpAndSettle();
    expect(topBar, findsNothing);

    // The full menu is still reachable through "more" with exactly one selected.
    await tester.longPress(bubble.first);
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('selection-more')));
    await tester.pumpAndSettle();
    expect(find.text('Reply'), findsOneWidget);
    expect(find.text('Copy'), findsOneWidget);
  });

  platformTest('iPhone: long press opens the menu with Select; circles; bar at the bottom', TargetPlatform.iOS, (tester) async {
    await tester.pumpWidget(harness('en'));
    await tester.pumpAndSettle();

    await tester.longPress(bubble.first);
    await tester.pumpAndSettle();
    expect(find.text('Reply'), findsOneWidget, reason: 'the menu comes first');
    await tester.tap(find.text('Select'));
    await tester.pumpAndSettle();

    expect(bottomBar, findsOneWidget);
    expect(find.byKey(const ValueKey('selection-more')), findsNothing);
    expect(find.descendant(of: topBar, matching: find.byIcon(Icons.forward)), findsNothing);
    expect(find.descendant(of: bottomBar, matching: find.byIcon(Icons.forward)), findsOneWidget);
    expect(find.descendant(of: bottomBar, matching: find.byIcon(Icons.delete_outline)), findsOneWidget);
    expect(find.byKey(const ValueKey('select-circle-on')), findsOneWidget);
    expect(circle, findsWidgets);
    // The bar is below the list, not above it.
    expect(tester.getTopLeft(bottomBar).dy, greaterThan(tester.getBottomLeft(topBar).dy));

    // Tapping the selected message turns its circle off and leaves select mode.
    await tester.tap(bubble.first);
    await tester.pumpAndSettle();
    expect(bottomBar, findsNothing);
    expect(circle, findsNothing);
  });

  platformTest('iPhone, Arabic: the circle is on the right (leading) side', TargetPlatform.iOS, (tester) async {
    await tester.pumpWidget(harness('ar'));
    await tester.pumpAndSettle();

    await tester.longPress(bubble.first);
    await tester.pumpAndSettle();
    await tester.tap(find.text('تحديد'));
    await tester.pumpAndSettle();

    final width = tester.view.physicalSize.width / tester.view.devicePixelRatio;
    expect(tester.getCenter(find.byKey(const ValueKey('select-circle-on'))).dx, greaterThan(width / 2));
  });
}
