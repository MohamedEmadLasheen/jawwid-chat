import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/push/phone_notification_settings.dart';
import 'package:jawwid_chat/core/storage/secure_token_store.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/notifications/data/notifications_repository.dart';
import 'package:jawwid_chat/features/notifications/domain/inbox.dart';
import 'package:jawwid_chat/features/notifications/presentation/notification_center_screen.dart';
import 'package:jawwid_chat/features/notifications/presentation/notification_settings_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../app_lock/app_lock_fakes.dart';

/// Phase 3: the optional "Offers and promotions" consent. Shown only when the server lists `marketing`.
void main() {
  const offersKey = ValueKey('notification-settings-offers');

  NotificationSettings settingsWith(List<CategorySetting> extra) => NotificationSettings(
        quietEnabled: true,
        quietStartMinute: 1320,
        quietEndMinute: 480,
        quietIsDefault: true,
        showPreviews: false,
        categories: [
          const CategorySetting(category: 'lesson', push: true, locked: true),
          const CategorySetting(category: 'conversation', push: true, locked: false),
          ...extra,
        ],
      );

  Future<void> pump(
    WidgetTester tester,
    FakeNotificationsRepository repository, {
    String locale = 'en',
    Widget home = const NotificationSettingsScreen(),
  }) async {
    final backend = FakeBackend(role: UserRole.parent);
    final tokens = InMemoryTokenStore();
    final authRepository = FakeAuthRepository(backend: backend, tokens: tokens);
    final container = ProviderContainer(overrides: [
      tokenStoreProvider.overrideWithValue(tokens),
      authRepositoryProvider.overrideWithValue(authRepository),
      authControllerProvider.overrideWith(() => SpyAuthController(repository: authRepository, tokens: tokens)),
      notificationsRepositoryProvider.overrideWithValue(repository),
      phoneNotificationSettingsProvider.overrideWithValue(_NoPhone()),
    ]);
    addTearDown(() {
      container.dispose();
      backend.dispose();
    });
    await container.read(authControllerProvider.notifier).signIn(username: 'u', password: 'p');
    await tester.pumpWidget(
      UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          locale: Locale(locale),
          theme: JawwidTheme.light(isArabic: locale == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: home,
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  testWidgets('hidden when the server does not list marketing', (tester) async {
    final repo = FakeNotificationsRepository(settings: settingsWith(const []));
    await pump(tester, repo);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('notification-settings-os-note')), 200);
    expect(find.byKey(offersKey), findsNothing);
    expect(find.text('Offers and promotions'), findsNothing);
  });

  testWidgets('shown separately, off by default; toggling sends only {marketing: bool}', (tester) async {
    final repo = FakeNotificationsRepository(
      settings: settingsWith(const [CategorySetting(category: 'marketing', push: false, locked: false)]),
    );
    await pump(tester, repo);
    await tester.scrollUntilVisible(find.byKey(offersKey), 200);
    expect(find.text('Offers and promotions'), findsOneWidget);
    expect(tester.widget<SwitchListTile>(find.byKey(offersKey)).value, isFalse);
    // Not mixed into the service categories.
    expect(find.byKey(const ValueKey('notification-settings-category-marketing')), findsNothing);

    await tester.tap(find.byKey(offersKey));
    await tester.pumpAndSettle();
    expect(repo.categoryChanges, [
      {'marketing': true},
    ]);
    expect(tester.widget<SwitchListTile>(find.byKey(offersKey)).value, isTrue);

    await tester.tap(find.byKey(offersKey));
    await tester.pumpAndSettle();
    expect(repo.categoryChanges.last, {'marketing': false});
    expect(tester.widget<SwitchListTile>(find.byKey(offersKey)).value, isFalse);
  });

  testWidgets('Arabic copy', (tester) async {
    final repo = FakeNotificationsRepository(
      settings: settingsWith(const [CategorySetting(category: 'marketing', push: false, locked: false)]),
    );
    await pump(tester, repo, locale: 'ar');
    await tester.scrollUntilVisible(find.byKey(offersKey), 200);
    expect(find.text('العروض والتخفيضات'), findsOneWidget);
    expect(find.textContaining('اختياري'), findsOneWidget);
  });

  testWidgets('a locked marketing entry is never offered as a switch', (tester) async {
    final repo = FakeNotificationsRepository(
      settings: settingsWith(const [CategorySetting(category: 'marketing', push: true, locked: true)]),
    );
    await pump(tester, repo);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('notification-settings-os-note')), 200);
    expect(find.byKey(offersKey), findsNothing);
  });

  testWidgets('an unknown category does not crash the screen', (tester) async {
    final repo = FakeNotificationsRepository(
      settings: settingsWith(const [CategorySetting(category: 'brand_new_kind', push: true, locked: false)]),
    );
    await pump(tester, repo);
    await tester.scrollUntilVisible(find.byKey(const ValueKey('notification-settings-os-note')), 200);
    expect(tester.takeException(), isNull);
    expect(find.byKey(offersKey), findsNothing);
  });

  test('wire: an unknown or malformed category is tolerated; marketing is parsed', () {
    final s = HttpNotificationsRepository.settingsFrom({
      'showPreviews': false,
      'categories': [
        {'category': 'marketing', 'push': false, 'locked': false},
        {'category': 'from_the_future', 'push': true},
        {'category': 7},
        'junk',
        {'push': true},
      ],
    });
    expect(s.categories.map((c) => c.category), ['marketing', 'from_the_future']);
    expect(s.categories.first.push, isFalse);
  });

  testWidgets('a marketing entry in the Center renders with its own icon', (tester) async {
    final repo = FakeNotificationsRepository(entries: [
      InboxEntry(
        id: 'm1',
        category: 'marketing',
        title: 'Offer',
        body: 'Ten percent off',
        at: DateTime.now().subtract(const Duration(minutes: 1)),
        read: false,
      ),
    ]);
    await pump(tester, repo, home: const NotificationCenterScreen());
    expect(find.text('Offer'), findsOneWidget);
    expect(find.byIcon(Icons.local_offer_outlined), findsOneWidget);
    expect(tester.takeException(), isNull);
  });
}

class _NoPhone implements PhoneNotificationSettings {
  @override
  Future<bool> open() async => true;

  @override
  Future<bool> openCallChannel() async => true;
}
