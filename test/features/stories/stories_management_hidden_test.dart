import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/stories/application/stories_controller.dart';
import 'package:jawwid_chat/features/stories/presentation/stories_rail.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_story_repository.dart';

/// Super admin, managers and supervisors (the app's `sales` role) see no stories row; parents and teachers keep it.
void main() {
  Widget harness(UserRole role, FakeStoryRepository fake) => ProviderScope(
    overrides: [
      storyRepositoryProvider.overrideWithValue(fake),
      currentRoleProvider.overrideWithValue(role),
    ],
    child: MaterialApp(
      locale: const Locale('ar'),
      theme: JawwidTheme.light(isArabic: true),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: const Scaffold(body: StoriesRail()),
    ),
  );

  testWidgets('a management account: no rail, not even the empty strip, and nothing is fetched', (tester) async {
    final fake = FakeStoryRepository(stories: [story()]);
    await tester.pumpWidget(harness(UserRole.sales, fake));
    await tester.pumpAndSettle();
    expect(tester.getSize(find.byType(StoriesRail)).height, 0);
    final container = ProviderScope.containerOf(tester.element(find.byType(StoriesRail)));
    expect(container.read(storyRailDisplayProvider), StoryRailDisplay.hidden);
    expect(fake.feedCalls, 0, reason: 'nothing is fetched for a management account');
  });

  for (final role in [UserRole.parent, UserRole.teacher]) {
    testWidgets('${role.name}: the rail is unchanged', (tester) async {
      await tester.pumpWidget(harness(role, FakeStoryRepository(stories: [story()])));
      await tester.pumpAndSettle();
      expect(tester.getSize(find.byType(StoriesRail)).height, StoriesRail.railHeight);
    });
  }
}
