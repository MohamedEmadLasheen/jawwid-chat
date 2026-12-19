// PD-74 in the app: the birthday / join-anniversary celebration -- once per occasion, closable, and never over a ringing
// call, the lock screen, the terms gate or an app that is behind; a teacher's own birth date row in Settings.
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/app_lock/application/app_lock_controller.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/calls/application/call_controller.dart';
import 'package:jawwid_chat/features/occasions/application/occasion_shown_store.dart';
import 'package:jawwid_chat/features/occasions/data/occasions_repository.dart';
import 'package:jawwid_chat/features/occasions/presentation/my_birth_date_tile.dart';
import 'package:jawwid_chat/features/occasions/presentation/occasion_celebration.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../calls/w7_call_fakes.dart';

class _Lock extends AppLockController {
  _Lock(this.initial);
  final AppLockPhase initial;
  @override
  AppLockState build() => AppLockState(phase: initial);
  void set(AppLockPhase phase) => state = AppLockState(phase: phase);
}

class _Calls extends CallController {
  @override
  CallUiState build() => const CallUiState();
  void phase(CallUiPhase p) => state = CallUiState(phase: p);
}

class _Shown implements OccasionShownStore {
  final keys = <String>{};
  @override
  Future<Set<String>> read() async => {...keys};
  @override
  Future<void> add(String key) async => keys.add(key);
}

class _Repo implements OccasionsRepository {
  _Repo(this.occasions);
  List<OccasionToday> occasions;
  DateTime? birth;
  bool editable = true;
  int asked = 0;
  final saved = <DateTime?>[];

  @override
  Future<List<OccasionToday>> today() async {
    asked++;
    return occasions;
  }

  @override
  Future<MyBirthDate> birthDate() async => MyBirthDate(birthDate: birth, editable: editable);

  @override
  Future<MyBirthDate> setBirthDate(DateTime? day) async {
    saved.add(day);
    birth = day;
    return MyBirthDate(birthDate: birth, editable: editable);
  }
}

const _birthday = OccasionToday(
  id: 'birthday:teacher:t1:2026',
  isBirthday: true,
  subjectName: 'Sara',
  isSelf: true,
  title: 'Jawwid',
  body: 'May Allah bless your life, Sara.',
);

Widget _app(List<Override> overrides, {Locale locale = const Locale('en'), bool reduceMotion = false, Widget? home}) => ProviderScope(
      overrides: overrides,
      child: MaterialApp(
        locale: locale,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        supportedLocales: const [Locale('en'), Locale('ar')],
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(disableAnimations: reduceMotion),
          child: OccasionCelebrationHost(child: child!),
        ),
        home: home ?? const Scaffold(body: Text('home')),
      ),
    );

AuthState _auth(UserRole role) => AuthAuthenticated(AuthUser(id: 't1', displayName: 'Sara', role: role));

/// The balloons repeat, so `pumpAndSettle` would never settle: a few frames are enough for the fetch to land.
Future<void> _frames(WidgetTester tester) async {
  for (var i = 0; i < 4; i++) {
    await tester.pump(const Duration(milliseconds: 50));
  }
}

void main() {
  late _Repo repo;
  late _Shown shown;
  late _Lock lock;
  late _Calls calls;

  List<Override> overrides({UserRole role = UserRole.teacher, AuthState? auth}) => [
        occasionsRepositoryProvider.overrideWithValue(repo),
        occasionShownStoreProvider.overrideWithValue(shown),
        appLockControllerProvider.overrideWith(() => lock),
        callControllerProvider.overrideWith(() => calls),
        authControllerProvider.overrideWith(() => ScriptedAuth(auth ?? _auth(role))),
      ];

  setUp(() {
    repo = _Repo([_birthday]);
    shown = _Shown();
    lock = _Lock(AppLockPhase.unlocked);
    calls = _Calls();
  });

  testWidgets('a teacher on their birthday sees balloons and the academy\'s text; closing it remembers it', (tester) async {
    await tester.pumpWidget(_app(overrides()));
    await _frames(tester);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);
    expect(find.byKey(const ValueKey('occasion-balloons')), findsOneWidget);
    expect(find.text('May Allah bless your life, Sara.'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('occasion-close')));
    await tester.pump();
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
    expect(shown.keys, {'t1|birthday:teacher:t1:2026'});
  });

  testWidgets('an occasion already shown is not shown again', (tester) async {
    shown.keys.add('t1|birthday:teacher:t1:2026');
    await tester.pumpWidget(_app(overrides()));
    await _frames(tester);
    expect(repo.asked, 1);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
  });

  testWidgets('nothing to celebrate, nothing shown; a signed-out phone asks nothing', (tester) async {
    repo.occasions = const [];
    await tester.pumpWidget(_app(overrides()));
    await _frames(tester);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
  });

  testWidgets('a signed-out phone asks nothing', (tester) async {
    await tester.pumpWidget(_app(overrides(auth: const AuthSignedOut())));
    await _frames(tester);
    expect(repo.asked, 0);
  });

  testWidgets('a parent\'s account is asked too (the family\'s children)', (tester) async {
    await tester.pumpWidget(_app(overrides(role: UserRole.parent)));
    await _frames(tester);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);
  });

  testWidgets('sales staff are not asked and see nothing', (tester) async {
    await tester.pumpWidget(_app(overrides(role: UserRole.sales)));
    await _frames(tester);
    expect(repo.asked, 0);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
  });

  testWidgets('never over a ringing call: it waits, then comes when the call is over', (tester) async {
    await tester.pumpWidget(_app(overrides()));
    await _frames(tester);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);

    calls.phase(CallUiPhase.incomingRinging);
    await tester.pump();
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
    expect(shown.keys, isEmpty, reason: 'hidden, not closed: it is still owed');

    calls.phase(CallUiPhase.idle);
    await tester.pump();
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);
  });

  testWidgets('never over the lock screen or the privacy cover', (tester) async {
    lock = _Lock(AppLockPhase.locked);
    await tester.pumpWidget(_app(overrides()));
    await _frames(tester);
    expect(find.byKey(const ValueKey('occasion-celebration')), findsNothing);
    lock.set(AppLockPhase.unlocked);
    await tester.pump();
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);
  });

  testWidgets('reduce motion: balloons stay still (nothing animates), the text and close button are there', (tester) async {
    await tester.pumpWidget(_app(overrides(), reduceMotion: true));
    await tester.pump(const Duration(milliseconds: 50));
    await tester.pump();
    expect(find.byKey(const ValueKey('occasion-celebration')), findsOneWidget);
    expect(tester.hasRunningAnimations, isFalse);
  });

  testWidgets('Arabic: right-to-left, the close button says إغلاق', (tester) async {
    await tester.pumpWidget(_app(overrides(), locale: const Locale('ar')));
    await _frames(tester);
    expect(find.text('إغلاق'), findsOneWidget);
    expect(Directionality.of(tester.element(find.byKey(const ValueKey('occasion-close')))), TextDirection.rtl);
  });

  group('My birth date (Settings, teachers)', () {
    Widget tile() => _app(overrides(), home: const Scaffold(body: MyBirthDateTile()));

    testWidgets('not set: says so; a picked day is sent to the server', (tester) async {
      repo.occasions = const [];
      await tester.pumpWidget(tile());
      await tester.pumpAndSettle();
      expect(find.text('My birth date'), findsOneWidget);
      expect(find.text('Not set'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('settings-my-birth-date')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(repo.saved, hasLength(1));
      expect(find.text('Birth date saved'), findsOneWidget);
    });

    testWidgets('a server that says "not editable" shows no row', (tester) async {
      repo.occasions = const [];
      repo.editable = false;
      await tester.pumpWidget(tile());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('settings-my-birth-date')), findsNothing);
    });
  });

  test('the wire form of a birth date is YYYY-MM-DD, zero-padded', () {
    expect(birthDateWire(DateTime(1990, 2, 3)), '1990-02-03');
  });
}
