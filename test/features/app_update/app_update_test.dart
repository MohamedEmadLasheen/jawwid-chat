// "A new version is available": version comparison, the once-a-day bar, the full screen for a required update, and the
// rules that keep it harmless -- never over a call, never a sign-out, nothing at all when the check fails.
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/app_update/application/app_update_controller.dart';
import 'package:jawwid_chat/features/app_update/data/app_update_repository.dart';
import 'package:jawwid_chat/features/app_update/domain/app_update.dart';
import 'package:jawwid_chat/features/app_update/presentation/app_update_host.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/calls/application/call_controller.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../calls/w7_call_fakes.dart';

class _Repo implements AppUpdateRepository {
  AppUpdateNotice? answer;
  Object? failure;
  final asked = <String>[];

  @override
  Future<AppUpdateNotice?> notice(String platform) async {
    asked.add(platform);
    if (failure != null) throw failure!;
    return answer;
  }
}

class _Days implements AppUpdateDayStore {
  String? day;
  @override
  Future<String?> lastShownDay() async => day;
  @override
  Future<void> markShown(String d) async => day = d;
}

class _Calls extends CallController {
  @override
  CallUiState build() => const CallUiState();
  void phase(CallUiPhase p) => state = CallUiState(phase: p);
}

AppUpdateNotice _n(String v, [AppUpdateType t = AppUpdateType.normal]) =>
    AppUpdateNotice(version: v, type: t);

void main() {
  group('version comparison', () {
    test('1.0.10 is newer than 1.0.9 (numbers, not text)', () {
      expect(compareVersions('1.0.10', '1.0.9'), 1);
      expect(compareVersions('1.0.9', '1.0.10'), -1);
      expect(isOlderVersion('1.0.9', '1.0.10'), isTrue);
      expect(isOlderVersion('1.0.10', '1.0.9'), isFalse);
      expect(isOlderVersion('1.9.9', '1.10.0'), isTrue);
    });
    test('equal, shorter and longer versions', () {
      expect(compareVersions('1.0', '1.0.0'), 0);
      expect(compareVersions('1.0.3', '1.0.3'), 0);
      expect(isOlderVersion('1.0.3', '1.0.3'), isFalse);
      expect(compareVersions('1.0.3.1', '1.0.3'), 1);
    });
    test('something that is not a version is never "older"', () {
      expect(isOlderVersion('abc', '1.0.0'), isFalse);
      expect(isOlderVersion('1.0.0', ''), isFalse);
      expect(isOlderVersion('1.0.0+9', '1.0.3'), isFalse);
    });
    test('the notice parser accepts a good answer and treats anything else as no notice', () {
      expect(
        AppUpdateNotice.tryParse({
          'notice': {'version': '1.0.3', 'type': 'required'},
        })!.type,
        AppUpdateType.required,
      );
      expect(AppUpdateNotice.tryParse({'notice': null}), isNull);
      expect(
        AppUpdateNotice.tryParse({
          'notice': {'version': '', 'type': 'normal'},
        }),
        isNull,
      );
      expect(
        AppUpdateNotice.tryParse({
          'notice': {'version': '1.x', 'type': 'normal'},
        }),
        isNull,
      );
      expect(
        AppUpdateNotice.tryParse({
          'notice': {'version': '1.0.3', 'type': 'urgent'},
        }),
        isNull,
      );
      expect(AppUpdateNotice.tryParse('garbage'), isNull);
    });
  });

  group('store link', () {
    test('Android opens the Play page of the package; iPhone the App Store page by its numeric id', () {
      expect(
        storeUriFor('android').toString(),
        'https://play.google.com/store/apps/details?id=com.jawwid.jawwid_chat',
      );
      expect(
        storeUriFor('ios', iosStoreId: '1234567890').toString(),
        'https://apps.apple.com/app/id1234567890',
      );
      expect(
        storeUriFor('ios', iosStoreId: 'not-digits').host,
        'apps.apple.com',
      );
    });
  });

  group('controller', () {
    late _Repo repo;
    late _Days days;
    late String today;

    ProviderContainer container({
      String platform = 'android',
      String? installed = '1.0.2',
      List<Uri>? opened,
    }) {
      final c = ProviderContainer(
        overrides: [
          appUpdateRepositoryProvider.overrideWithValue(repo),
          appUpdateDayStoreProvider.overrideWithValue(days),
          appUpdateTodayProvider.overrideWithValue(() => today),
          appUpdatePlatformProvider.overrideWithValue(platform),
          installedVersionProvider.overrideWith((ref) async => installed),
          appUpdateLauncherProvider.overrideWithValue((u) async {
            opened?.add(u);
            return true;
          }),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    setUp(() {
      repo = _Repo();
      days = _Days();
      today = '2026-12-25';
    });

    test('asks for its own platform and shows nothing when the installed version is not older', () async {
      final c = container(platform: 'ios', installed: '1.0.3');
      repo.answer = _n('1.0.3');
      await c.read(appUpdateControllerProvider.notifier).check();
      expect(repo.asked, ['ios']);
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
      repo.answer = _n('1.0.2', AppUpdateType.required);
      await c.read(appUpdateControllerProvider.notifier).check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
    });

    test('no notice set means nothing', () async {
      final c = container();
      repo.answer = null;
      await c.read(appUpdateControllerProvider.notifier).check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
    });

    test('an older version gets the bar once a day: shown today, not again today, shown again tomorrow', () async {
      final c = container();
      final ctl = c.read(appUpdateControllerProvider.notifier);
      repo.answer = _n('1.0.3');
      await ctl.check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.bar);
      expect(days.day, '2026-12-25');

      // Still there on a later check the same day (it was not closed)...
      await ctl.check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.bar);

      // ...closed, it does not come back that day, however often the app returns...
      ctl.close();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
      await ctl.check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);

      // ...and a fresh launch the same day (a new container, the same day store) shows nothing either.
      final relaunched = container();
      await relaunched.read(appUpdateControllerProvider.notifier).check();
      expect(
        relaunched.read(appUpdateControllerProvider).mode,
        AppUpdateMode.none,
      );

      // The next day it is offered again.
      today = '2026-12-26';
      final nextDay = container();
      await nextDay.read(appUpdateControllerProvider.notifier).check();
      expect(nextDay.read(appUpdateControllerProvider).mode, AppUpdateMode.bar);
    });

    test('required is the full screen every time, whatever the day store says, until the setting changes', () async {
      final c = container();
      final ctl = c.read(appUpdateControllerProvider.notifier);
      days.day = today;
      repo.answer = _n('1.0.3', AppUpdateType.required);
      await ctl.check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.required);
      ctl.close(); // there is no close on the full screen; a stray call changes nothing
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.required);
      repo.answer = _n('1.0.3'); // switched back to normal
      await ctl.check();
      expect(
        c.read(appUpdateControllerProvider).mode,
        AppUpdateMode.none,
      ); // already shown today
      repo.answer = null; // or switched off
      await ctl.check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
    });

    test('a failed check shows nothing, and does not throw', () async {
      final c = container();
      repo.failure = Exception('offline');
      await c.read(appUpdateControllerProvider.notifier).check();
      expect(c.read(appUpdateControllerProvider).mode, AppUpdateMode.none);
      expect(days.day, isNull);
    });

    test('no installed version, or no store on this platform (the browser), means no request at all', () async {
      final noVersion = container(installed: null);
      repo.answer = _n('9.9.9', AppUpdateType.required);
      await noVersion.read(appUpdateControllerProvider.notifier).check();
      final web = ProviderContainer(
        overrides: [
          appUpdateRepositoryProvider.overrideWithValue(repo),
          appUpdatePlatformProvider.overrideWithValue(null),
          installedVersionProvider.overrideWith((ref) async => '1.0.0'),
        ],
      );
      addTearDown(web.dispose);
      await web.read(appUpdateControllerProvider.notifier).check();
      expect(repo.asked, isEmpty);
    });

    test('the button opens this platform\'s store page', () async {
      final opened = <Uri>[];
      final c = container(platform: 'android', opened: opened);
      await c.read(appUpdateControllerProvider.notifier).openStore();
      expect(opened.single.host, 'play.google.com');
    });
  });

  group('screen', () {
    late _Repo repo;
    late _Days days;
    late _Calls calls;
    late List<Uri> opened;
    late ScriptedAuth auth;

    List<Override> overrides({
      String platform = 'ios',
      String installed = '1.0.2',
    }) => [
      appUpdateRepositoryProvider.overrideWithValue(repo),
      appUpdateDayStoreProvider.overrideWithValue(days),
      appUpdatePlatformProvider.overrideWithValue(platform),
      installedVersionProvider.overrideWith((ref) async => installed),
      appUpdateLauncherProvider.overrideWithValue((u) async {
        opened.add(u);
        return true;
      }),
      callControllerProvider.overrideWith(() => calls),
      authControllerProvider.overrideWith(() => auth),
    ];

    Widget app(List<Override> o, {Locale locale = const Locale('ar')}) =>
        ProviderScope(
          overrides: o,
          child: MaterialApp(
            locale: locale,
            theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
            localizationsDelegates: const [
              L10n.delegate,
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
            supportedLocales: const [Locale('ar'), Locale('en')],
            builder: (context, child) => AppUpdateHost(child: child!),
            home: const Scaffold(body: Text('home')),
          ),
        );

    setUp(() {
      repo = _Repo();
      days = _Days();
      calls = _Calls();
      opened = [];
      auth = ScriptedAuth(
        const AuthAuthenticated(
          AuthUser(id: 'u1', displayName: 'Sara', role: UserRole.parent),
        ),
      );
    });

    testWidgets(
      'normal: the Arabic bar with حدّث and a close button; update opens the store; close hides it',
      (tester) async {
        repo.answer = _n('1.0.3');
        await tester.pumpWidget(app(overrides()));
        await tester.pumpAndSettle();
        expect(find.text('نسخة جديدة من جَوِّد متاحة'), findsOneWidget);
        expect(find.text('حدّث'), findsOneWidget);
        expect(find.text('home'), findsOneWidget);
        expect(
          Directionality.of(
            tester.element(find.byKey(const ValueKey('app-update-bar'))),
          ),
          TextDirection.rtl,
        );

        await tester.tap(find.byKey(const ValueKey('app-update-action')));
        await tester.pump();
        expect(opened.single.host, 'apps.apple.com');

        await tester.tap(find.byKey(const ValueKey('app-update-close')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);
        expect(find.text('home'), findsOneWidget);
      },
    );

    testWidgets(
      'the bar leaves by itself after a few minutes, and does not come back that day',
      (tester) async {
        repo.answer = _n('1.0.3');
        await tester.pumpWidget(app(overrides()));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsOneWidget);

        await tester.pump(const Duration(minutes: 2));
        expect(find.byKey(const ValueKey('app-update-bar')), findsOneWidget);
        await tester.pump(const Duration(minutes: 1));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);

        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);
      },
    );

    testWidgets(
      'the bar is a strip above the app, never over it, and the app keeps what the person typed',
      (tester) async {
        repo.answer = null;
        final field = TextEditingController();
        addTearDown(field.dispose);
        await tester.pumpWidget(
          ProviderScope(
            overrides: overrides(),
            child: MaterialApp(
              locale: const Locale('ar'),
              theme: JawwidTheme.light(isArabic: true),
              localizationsDelegates: const [
                L10n.delegate,
                GlobalMaterialLocalizations.delegate,
                GlobalWidgetsLocalizations.delegate,
                GlobalCupertinoLocalizations.delegate,
              ],
              supportedLocales: const [Locale('ar'), Locale('en')],
              builder: (context, child) => AppUpdateHost(child: child!),
              home: Scaffold(
                appBar: AppBar(title: const Text('top')),
                body: TextField(key: const ValueKey('box'), controller: field),
              ),
            ),
          ),
        );
        await tester.pumpAndSettle();
        await tester.enterText(
          find.byKey(const ValueKey('box')),
          'السلام عليكم',
        );
        final topBefore = tester.getTopLeft(find.text('top')).dy;

        repo.answer = _n('1.0.3');
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        final bar = tester.getRect(
          find.byKey(const ValueKey('app-update-bar')),
        );
        // Nothing of the app is under the bar: the top bar starts where the strip ends.
        expect(
          tester.getRect(find.byType(AppBar)).top,
          greaterThanOrEqualTo(bar.bottom - 0.5),
        );
        expect(tester.getTopLeft(find.text('top')).dy, greaterThan(topBefore));
        // Small: one line of text, not a banner.
        expect(bar.height, lessThanOrEqualTo(48));
        // The close button is a thumb-sized target.
        final x = tester.getSize(
          find.byKey(const ValueKey('app-update-close')),
        );
        expect(x.width, greaterThanOrEqualTo(48));
        expect(x.height, greaterThanOrEqualTo(44));
        // The message box was not rebuilt when the bar came: what was typed is still there.
        expect(field.text, 'السلام عليكم');

        await tester.tap(find.byKey(const ValueKey('app-update-close')));
        await tester.pumpAndSettle();
        expect(field.text, 'السلام عليكم');
        expect(tester.getTopLeft(find.text('top')).dy, topBefore);
      },
    );

    testWidgets(
      'while the keyboard is up (someone is writing) the bar folds away, and comes back after',
      (tester) async {
        repo.answer = _n('1.0.3');
        await tester.pumpWidget(app(overrides()));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsOneWidget);

        tester.view.viewInsets = const FakeViewPadding(bottom: 300);
        addTearDown(tester.view.resetViewInsets);
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);

        tester.view.resetViewInsets();
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-bar')), findsOneWidget);
      },
    );

    testWidgets(
      'required: a full screen the app cannot be reached past; the person stays signed in',
      (tester) async {
        repo.answer = _n('1.0.3', AppUpdateType.required);
        await tester.pumpWidget(app(overrides(platform: 'android')));
        await tester.pumpAndSettle();
        expect(find.text('لازم تحدّث التطبيق عشان تكمل'), findsOneWidget);
        expect(find.byKey(const ValueKey('app-update-close')), findsNothing);
        // The app beneath is out of reach of a screen reader and a keyboard.
        expect(
          tester
              .widget<ExcludeSemantics>(
                find
                    .ancestor(
                      of: find.text('home'),
                      matching: find.byType(ExcludeSemantics),
                    )
                    .first,
              )
              .excluding,
          isTrue,
        );
        await tester.tap(
          find.byKey(const ValueKey('app-update-required-action')),
        );
        await tester.pump();
        expect(opened.single.host, 'play.google.com');
        expect(auth.state, isA<AuthAuthenticated>());
      },
    );

    testWidgets(
      'a required update never covers a call, and is there when the call ends',
      (tester) async {
        repo.answer = _n('1.0.3', AppUpdateType.required);
        await tester.pumpWidget(app(overrides()));
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('app-update-required')),
          findsOneWidget,
        );

        calls.phase(CallUiPhase.incomingRinging);
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('app-update-required')), findsNothing);
        expect(find.text('home'), findsOneWidget);

        calls.phase(CallUiPhase.idle);
        await tester.pumpAndSettle();
        expect(
          find.byKey(const ValueKey('app-update-required')),
          findsOneWidget,
        );
      },
    );

    testWidgets('the bar is not laid over a call either', (tester) async {
      repo.answer = _n('1.0.3');
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('app-update-bar')), findsOneWidget);
      calls.phase(CallUiPhase.live);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);
    });

    testWidgets('a failed check shows nothing and the app works as usual', (
      tester,
    ) async {
      repo.failure = Exception('offline');
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('app-update-bar')), findsNothing);
      expect(find.byKey(const ValueKey('app-update-required')), findsNothing);
      expect(find.text('home'), findsOneWidget);
    });

    testWidgets(
      'coming back to the foreground asks again, and a newly required update appears',
      (tester) async {
        repo.answer = null;
        await tester.pumpWidget(app(overrides()));
        await tester.pumpAndSettle();
        expect(repo.asked, hasLength(1));
        repo.answer = _n('1.0.3', AppUpdateType.required);
        tester.binding.handleAppLifecycleStateChanged(AppLifecycleState.paused);
        tester.binding.handleAppLifecycleStateChanged(
          AppLifecycleState.resumed,
        );
        await tester.pumpAndSettle();
        expect(repo.asked, hasLength(2));
        expect(
          find.byKey(const ValueKey('app-update-required')),
          findsOneWidget,
        );
      },
    );

    testWidgets('signed out: nothing is asked', (tester) async {
      auth = ScriptedAuth(const AuthSignedOut());
      repo.answer = _n('1.0.3', AppUpdateType.required);
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(repo.asked, isEmpty);
      expect(find.byKey(const ValueKey('app-update-required')), findsNothing);
    });
  });
}
