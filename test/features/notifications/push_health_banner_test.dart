/// PD-64: the strip that tells a person their own phone settings would keep a call from ringing -- and takes them to the page that
/// fixes it. It says nothing when nothing is wrong, and goes away as soon as the person comes back having fixed it.
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/core/push/device_push_state.dart';
import 'package:jawwid_chat/core/push/phone_notification_settings.dart';
import 'package:jawwid_chat/core/push/push_permission_explainer.dart';
import 'package:jawwid_chat/core/push/push_registration.dart';
import 'package:jawwid_chat/core/push/push_tokens.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/notifications/presentation/push_health_banner.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

class _Tokens implements PushTokens {
  DevicePushState? state;
  int reads = 0;

  @override
  Future<void> start() async {}
  @override
  Future<bool> register() async => false;
  @override
  Stream<PushToken> tokens() => const Stream.empty();
  @override
  Stream<NativeRingReport> ringReports() => const Stream.empty();
  @override
  Future<DevicePushState?> deviceState() async {
    reads++;
    return state;
  }
}

class _Settings implements PhoneNotificationSettings {
  int appPage = 0;
  int channelPage = 0;

  @override
  Future<bool> open() async {
    appPage++;
    return true;
  }

  @override
  Future<bool> openCallChannel() async {
    channelPage++;
    return true;
  }
}

/// The permission question was already put to the person.
class _Settled extends PushPermissionSettled {
  @override
  bool build() => true;
}

void main() {
  late _Tokens tokens;
  late _Settings settings;

  Future<void> pump(WidgetTester tester, {Locale locale = const Locale('en'), bool settled = true}) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          pushTokensProvider.overrideWithValue(tokens),
          phoneNotificationSettingsProvider.overrideWithValue(settings),
          pushRegistrarProvider.overrideWithValue(null),
          if (settled) pushPermissionSettledProvider.overrideWith(_Settled.new),
        ],
        child: MaterialApp(
          locale: locale,
          theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: const Scaffold(body: Column(children: [PushHealthBanner(), Expanded(child: SizedBox())])),
        ),
      ),
    );
    await tester.pumpAndSettle();
  }

  setUp(() {
    tokens = _Tokens();
    settings = _Settings();
  });

  Finder banner(PushIssue issue) => find.byKey(ValueKey('push-health-banner-${issue.name}'));

  testWidgets('a healthy phone: no strip', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: true, callChannelImportance: 'high');
    await pump(tester);
    expect(find.byType(TextButton), findsNothing);
  });

  testWidgets('a phone with nothing to report (iOS, the web): no strip', (tester) async {
    tokens.state = null;
    await pump(tester);
    expect(find.byType(TextButton), findsNothing);
  });

  testWidgets('notifications off: says so and opens the APP\'s notification page', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: false, callChannelImportance: 'none');
    await pump(tester);
    final l10n = await L10n.delegate.load(const Locale('en'));

    expect(banner(PushIssue.notificationsOff), findsOneWidget);
    expect(find.text(l10n.pushIssueNotificationsOff), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('push-health-open-settings')));
    await tester.pump();
    expect((settings.appPage, settings.channelPage), (1, 0));
  });

  testWidgets('a muted call ring: says so and opens the CALL CHANNEL\'s own page', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: true, callChannelImportance: 'none');
    await pump(tester);
    final l10n = await L10n.delegate.load(const Locale('en'));

    expect(banner(PushIssue.callChannelMuted), findsOneWidget);
    expect(find.text(l10n.pushIssueCallChannelMuted), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('push-health-open-settings')));
    await tester.pump();
    expect((settings.appPage, settings.channelPage), (0, 1));
  });

  testWidgets('a lowered call ring: says so, and opens the call channel\'s page', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: true, callChannelImportance: 'low');
    await pump(tester);
    expect(banner(PushIssue.callChannelLowered), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('push-health-open-settings')));
    await tester.pump();
    expect(settings.channelPage, 1);
  });

  testWidgets('in Arabic the strip is in Arabic', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: false);
    await pump(tester, locale: const Locale('ar'));
    final l10n = await L10n.delegate.load(const Locale('ar'));
    expect(find.text(l10n.pushIssueNotificationsOff), findsOneWidget);
    expect(find.text(l10n.pushIssueOpenSettings), findsOneWidget);
  });

  testWidgets('coming back to the app re-reads the phone: the strip goes as soon as it is fixed', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: false);
    await pump(tester);
    expect(banner(PushIssue.notificationsOff), findsOneWidget);
    final readsBefore = tokens.reads;

    tokens.state = const DevicePushState(notificationsEnabled: true, callChannelImportance: 'high'); // fixed in Settings
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
    tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.resumed);
    await tester.pumpAndSettle();

    expect(tokens.reads, greaterThan(readsBefore));
    expect(find.byType(TextButton), findsNothing);
  });

  testWidgets('before the person was ever asked (or while the explanation is up) there is no strip; '
      'once asked and refused, the strip appears and the app stays usable', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: false);
    await pump(tester, settled: false);
    expect(banner(PushIssue.notificationsOff), findsNothing);

    // The answer was given at the system prompt and it was a refusal.
    ProviderScope.containerOf(tester.element(find.byType(PushHealthBanner)))
        .read(pushPermissionSettledProvider.notifier)
        .settle();
    await tester.pumpAndSettle();
    expect(banner(PushIssue.notificationsOff), findsOneWidget);

    // A strip, not a wall: the rest of the screen is still there to use.
    expect(find.byType(Expanded), findsWidgets);
  });

  testWidgets('the strip says messages AND calls from the teacher will not arrive', (tester) async {
    tokens.state = const DevicePushState(notificationsEnabled: false);
    await pump(tester);
    expect(find.textContaining('messages and calls from your teacher will not arrive'), findsOneWidget);
  });
}
