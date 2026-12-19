// 2026-12-19: Settings ends with the installed version and build, "Version 1.0.0 (5)" / "الإصدار 1.0.0 (5)".
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/app_lock/data/app_lock_store.dart';
import 'package:jawwid_chat/features/settings/application/app_version.dart';
import 'package:jawwid_chat/features/settings/application/theme_mode_controller.dart';
import 'package:jawwid_chat/features/settings/presentation/settings_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../app_lock/app_lock_fakes.dart';

void main() {
  test('the label is "version (build)", just the version without a build, nothing without a version', () {
    expect(appVersionLabel('1.0.0', '5'), '1.0.0 (5)');
    expect(appVersionLabel(' 1.0.0 ', ' '), '1.0.0');
    expect(appVersionLabel('', '5'), isNull);
  });

  Future<void> pump(WidgetTester tester, Locale locale, String? label) async {
    final world = LockWorld(role: UserRole.parent, storedSession: true, authenticator: FakeAuthenticator(available: true), store: InMemoryAppLockStore());
    final container = ProviderContainer(overrides: [
      ...world.overrides(),
      themeModeStoreProvider.overrideWithValue(FakeThemeModeStore()),
      appVersionLabelProvider.overrideWith((ref) async => label),
    ]);
    addTearDown(() {
      container.dispose();
      world.dispose();
    });
    await container.read(authControllerProvider.notifier).restore();
    await tester.pumpWidget(UncontrolledProviderScope(
      container: container,
      child: MaterialApp(
        locale: locale,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        home: const SettingsScreen(),
      ),
    ));
    await tester.pumpAndSettle();
    await tester.drag(find.byType(ListView).first, const Offset(0, -3000));
    await tester.pumpAndSettle();
  }

  testWidgets('English: Version 1.0.0 (5)', (tester) async {
    await pump(tester, const Locale('en'), '1.0.0 (5)');
    expect(find.text('Version 1.0.0 (5)'), findsOneWidget);
  });

  testWidgets('Arabic: الإصدار 1.0.0 (5)', (tester) async {
    await pump(tester, const Locale('ar'), '1.0.0 (5)');
    expect(find.textContaining('1.0.0 (5)'), findsOneWidget);
    expect(find.textContaining('الإصدار'), findsOneWidget);
  });

  testWidgets('no version from the platform: no line', (tester) async {
    await pump(tester, const Locale('en'), null);
    expect(find.byKey(const ValueKey('settings-version')), findsNothing);
  });
}
