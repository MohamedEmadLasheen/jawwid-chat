// The hiring-stage bar and the contract celebration: parsing, what the controller decides (closing, important, a failed check),
// and the screen (calm blue / gold, RTL and LTR, light and dark, beside the update bar, celebration once, reduced motion).
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/app_lock/application/app_lock_controller.dart';
import 'package:jawwid_chat/features/app_update/application/app_update_controller.dart';
import 'package:jawwid_chat/features/app_update/data/app_update_repository.dart';
import 'package:jawwid_chat/features/app_update/domain/app_update.dart';
import 'package:jawwid_chat/features/app_update/presentation/app_update_host.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/calls/application/call_controller.dart';
import 'package:jawwid_chat/features/hiring_stage/application/hiring_stage_controller.dart';
import 'package:jawwid_chat/features/hiring_stage/data/hiring_stage_repository.dart';
import 'package:jawwid_chat/features/hiring_stage/domain/hiring_stage.dart';
import 'package:jawwid_chat/features/hiring_stage/presentation/hiring_stage_host.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../calls/w7_call_fakes.dart';

const _training = HiringStageBar(
  stage: HiringBarStage.training,
  type: HiringBarType.normal,
  textAr: 'أنت الآن في فترة التدريب',
  textEn: 'You are now in your training period',
);
const _probation = HiringStageBar(
  stage: HiringBarStage.probation,
  type: HiringBarType.normal,
  textAr: 'أنت الآن في فترة الاختبار',
  textEn: 'You are now in your probation period',
);
const _celebration = HiringCelebration(
  titleAr: 'مبارك انضمامك لأسرة جَوِّد',
  titleEn: 'Congratulations on joining the Jawwid family',
);

class _Repo implements HiringStageRepository {
  HiringStageAnswer answer = HiringStageAnswer.nothing;
  Object? failure;
  int asked = 0;
  int seenCalls = 0;

  @override
  Future<HiringStageAnswer> me() async {
    asked++;
    if (failure != null) throw failure!;
    return answer;
  }

  @override
  Future<void> celebrationSeen() async => seenCalls++;
}

class _Closed implements HiringBarClosedStore {
  final map = <String, String>{};
  @override
  Future<String?> closedStage(String accountId) async => map[accountId];
  @override
  Future<void> markClosed(String accountId, String stage) async =>
      map[accountId] = stage;
}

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

class _Update implements AppUpdateRepository {
  @override
  Future<AppUpdateNotice?> notice(String platform) async =>
      const AppUpdateNotice(version: '1.0.9', type: AppUpdateType.normal);
}

class _Days implements AppUpdateDayStore {
  String? day;
  @override
  Future<String?> lastShownDay() async => day;
  @override
  Future<void> markShown(String d) async => day = d;
}

void main() {
  group('parsing', () {
    test('a good answer', () {
      final a = HiringStageAnswer.tryParse({
        'bar': {
          'stage': 'probation',
          'type': 'important',
          'textAr': 'ا',
          'textEn': 'a',
        },
        'celebration': null,
      });
      expect(a.bar!.stage, HiringBarStage.probation);
      expect(a.bar!.type, HiringBarType.important);
      expect(a.celebration, isNull);
    });
    test('an unknown type is the closable one, never an unremovable bar by accident', () {
      final a = HiringStageAnswer.tryParse({
        'bar': {'stage': 'training', 'type': '???', 'textAr': 'ا', 'textEn': 'a'},
      });
      expect(a.bar!.type, HiringBarType.normal);
    });
    test('anything malformed is nothing', () {
      for (final raw in <Object?>[
        null,
        'x',
        {'bar': 5},
        {'bar': {'stage': 'contract', 'textAr': 'ا', 'textEn': 'a'}},
        {'bar': {'stage': 'training', 'textAr': '  ', 'textEn': 'a'}},
        {'celebration': {'titleAr': 'ا'}},
      ]) {
        final a = HiringStageAnswer.tryParse(raw);
        expect(a.bar, isNull, reason: '$raw');
        expect(a.celebration, isNull, reason: '$raw');
      }
    });
  });

  group('controller', () {
    late _Repo repo;
    late _Closed closed;
    ProviderContainer container() {
      final c = ProviderContainer(
        overrides: [
          hiringStageRepositoryProvider.overrideWithValue(repo),
          hiringBarClosedStoreProvider.overrideWithValue(closed),
        ],
      );
      addTearDown(c.dispose);
      return c;
    }

    setUp(() {
      repo = _Repo();
      closed = _Closed();
    });

    test('shows the bar the server names', () async {
      repo.answer = const HiringStageAnswer(bar: _training);
      final c = container();
      await c.read(hiringStageControllerProvider.notifier).check('a1');
      expect(c.read(hiringStageControllerProvider).bar, _training);
    });

    test('normal: closing it keeps it closed until the stage changes; then the new stage shows', () async {
      repo.answer = const HiringStageAnswer(bar: _training);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      await ctl.close();
      expect(c.read(hiringStageControllerProvider).bar, isNull);
      await ctl.check('a1'); // asked again: still closed
      expect(c.read(hiringStageControllerProvider).bar, isNull);
      // A new launch (a new container, the same store): still closed.
      final relaunched = container();
      await relaunched.read(hiringStageControllerProvider.notifier).check('a1');
      expect(relaunched.read(hiringStageControllerProvider).bar, isNull);
      // Staff move the stage: the new bar shows.
      repo.answer = const HiringStageAnswer(bar: _probation);
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).bar, _probation);
      // Another account on the same phone is not affected by the first one's close.
      repo.answer = const HiringStageAnswer(bar: _training);
      final other = container();
      await other.read(hiringStageControllerProvider.notifier).check('a2');
      expect(other.read(hiringStageControllerProvider).bar, _training);
    });

    test('important: no close, and an earlier close does not hide it', () async {
      const important = HiringStageBar(
        stage: HiringBarStage.training,
        type: HiringBarType.important,
        textAr: 'ا',
        textEn: 'a',
      );
      closed.map['a1'] = 'training';
      repo.answer = const HiringStageAnswer(bar: important);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).bar, important);
      await ctl.close();
      expect(c.read(hiringStageControllerProvider).bar, important);
    });

    test('a bar switched off on the server disappears on the next check', () async {
      repo.answer = const HiringStageAnswer(bar: _training);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      repo.answer = HiringStageAnswer.nothing;
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).isEmpty, isTrue);
    });

    test('a failed check shows no bar, and a later good one brings it back', () async {
      repo.answer = const HiringStageAnswer(bar: _training);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      repo.failure = StateError('offline');
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).isEmpty, isTrue);
      repo.failure = null;
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).bar, _training);
    });

    test('the celebration is cleared by its button, which tells the server once', () async {
      repo.answer = const HiringStageAnswer(celebration: _celebration);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      expect(c.read(hiringStageControllerProvider).celebration, _celebration);
      await ctl.continueFromCelebration();
      expect(c.read(hiringStageControllerProvider).celebration, isNull);
      expect(repo.seenCalls, 1);
      await ctl.continueFromCelebration(); // nothing left to press
      expect(repo.seenCalls, 1);
    });

    test('signing out clears everything', () async {
      repo.answer = const HiringStageAnswer(bar: _training, celebration: _celebration);
      final c = container();
      final ctl = c.read(hiringStageControllerProvider.notifier);
      await ctl.check('a1');
      ctl.reset();
      expect(c.read(hiringStageControllerProvider).isEmpty, isTrue);
    });
  });

  group('screen', () {
    late _Repo repo;
    late _Calls calls;
    late ScriptedAuth auth;

    List<Override> overrides({bool withUpdate = false}) => [
      hiringStageRepositoryProvider.overrideWithValue(repo),
      hiringBarClosedStoreProvider.overrideWithValue(_Closed()),
      callControllerProvider.overrideWith(() => calls),
      appLockControllerProvider.overrideWith(() => _Lock(AppLockPhase.unlocked)),
      authControllerProvider.overrideWith(() => auth),
      if (withUpdate) ...[
        appUpdateRepositoryProvider.overrideWithValue(_Update()),
        appUpdateDayStoreProvider.overrideWithValue(_Days()),
        appUpdatePlatformProvider.overrideWithValue('ios'),
        installedVersionProvider.overrideWith((ref) async => '1.0.5'),
      ],
    ];

    Widget app(
      List<Override> o, {
      Locale locale = const Locale('ar'),
      bool dark = false,
      bool withUpdate = false,
      bool reduceMotion = false,
    }) => ProviderScope(
      overrides: o,
      child: MaterialApp(
        locale: locale,
        theme: dark
            ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar')
            : JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        supportedLocales: const [Locale('ar'), Locale('en')],
        builder: (context, child) {
          final inner = HiringStageHost(child: child!);
          final host = withUpdate ? AppUpdateHost(child: inner) : inner;
          return MediaQuery(
            data: MediaQuery.of(context).copyWith(
              disableAnimations: reduceMotion,
              padding: const EdgeInsets.only(top: 47),
            ),
            child: host,
          );
        },
        home: const Scaffold(
          appBar: null,
          body: Align(alignment: Alignment.topCenter, child: Text('header')),
        ),
      ),
    );

    setUp(() {
      repo = _Repo();
      calls = _Calls();
      auth = ScriptedAuth(
        const AuthAuthenticated(
          AuthUser(id: 't1', displayName: 'Sara', role: UserRole.teacher),
        ),
      );
    });

    testWidgets('training: the calm-blue Arabic bar, RTL; the app stays below it', (tester) async {
      repo.answer = const HiringStageAnswer(bar: _training);
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      final bar = find.byKey(const ValueKey('hiring-stage-bar-training'));
      expect(bar, findsOneWidget);
      expect(find.text('أنت الآن في فترة التدريب'), findsOneWidget);
      expect(Directionality.of(tester.element(bar)), TextDirection.rtl);
      final color = (tester.widget<Material>(bar)).color!;
      expect(color.b, greaterThan(color.r), reason: 'blue, not red');
      // The bar sits above the app, never over it.
      expect(
        tester.getBottomLeft(bar).dy,
        lessThanOrEqualTo(tester.getTopLeft(find.text('header')).dy),
      );
    });

    testWidgets('probation: the gold English bar, LTR, dark mode', (tester) async {
      repo.answer = const HiringStageAnswer(bar: _probation);
      await tester.pumpWidget(app(overrides(), locale: const Locale('en'), dark: true));
      await tester.pumpAndSettle();
      final bar = find.byKey(const ValueKey('hiring-stage-bar-probation'));
      expect(find.text('You are now in your probation period'), findsOneWidget);
      expect(Directionality.of(tester.element(bar)), TextDirection.ltr);
      final color = (tester.widget<Material>(bar)).color!;
      expect(color.r, greaterThan(color.b), reason: 'warm gold, never blue');
    });

    testWidgets('normal has an X that closes it', (tester) async {
      repo.answer = const HiringStageAnswer(bar: _training);
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('hiring-stage-bar-close')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('hiring-stage-bar-training')), findsNothing);
    });

    testWidgets('important has no X', (tester) async {
      repo.answer = const HiringStageAnswer(
        bar: HiringStageBar(
          stage: HiringBarStage.probation,
          type: HiringBarType.important,
          textAr: 'ثابت',
          textEn: 'fixed',
        ),
      );
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(find.text('ثابت'), findsOneWidget);
      expect(find.byKey(const ValueKey('hiring-stage-bar-close')), findsNothing);
    });

    testWidgets('beside the update bar: both readable, one under the other, and the app below both', (tester) async {
      repo.answer = const HiringStageAnswer(bar: _training);
      await tester.pumpWidget(app(overrides(withUpdate: true), withUpdate: true));
      await tester.pumpAndSettle();
      final update = find.byKey(const ValueKey('app-update-bar'));
      final stage = find.byKey(const ValueKey('hiring-stage-bar-training'));
      expect(update, findsOneWidget);
      expect(stage, findsOneWidget);
      expect(find.text('نسخة جديدة من جَوِّد متاحة'), findsOneWidget);
      expect(find.text('أنت الآن في فترة التدريب'), findsOneWidget);
      expect(tester.getBottomLeft(update).dy, lessThanOrEqualTo(tester.getTopLeft(stage).dy));
      expect(tester.getBottomLeft(stage).dy, lessThanOrEqualTo(tester.getTopLeft(find.text('header')).dy));
    });

    testWidgets('the bar folds away during a call', (tester) async {
      repo.answer = const HiringStageAnswer(bar: _training);
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('hiring-stage-bar-training')), findsOneWidget);
      calls.phase(CallUiPhase.live);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('hiring-stage-bar-training')), findsNothing);
    });

    testWidgets('a parent account is never asked', (tester) async {
      auth = ScriptedAuth(
        const AuthAuthenticated(
          AuthUser(id: 'p1', displayName: 'Mona', role: UserRole.parent),
        ),
      );
      repo.answer = const HiringStageAnswer(bar: _training);
      await tester.pumpWidget(app(overrides()));
      await tester.pumpAndSettle();
      expect(repo.asked, 0);
      expect(find.byKey(const ValueKey('hiring-stage-bar-training')), findsNothing);
    });

    testWidgets('celebration: the Arabic title and one button; the button clears it and tells the server', (tester) async {
      repo.answer = const HiringStageAnswer(celebration: _celebration);
      await tester.pumpWidget(app(overrides()));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 600));
      expect(find.text('مبارك انضمامك لأسرة جَوِّد'), findsOneWidget);
      expect(find.byType(FilledButton), findsOneWidget);
      expect(find.text('متابعة'), findsOneWidget);
      expect(find.byKey(const ValueKey('hiring-stage-bar-training')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('hiring-celebration-continue')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('hiring-celebration')), findsNothing);
      expect(repo.seenCalls, 1);
    });

    testWidgets('celebration in English with reduced motion: still, and nothing animates', (tester) async {
      repo.answer = const HiringStageAnswer(celebration: _celebration);
      await tester.pumpWidget(app(overrides(), locale: const Locale('en'), reduceMotion: true));
      await tester.pump();
      await tester.pump(const Duration(milliseconds: 50));
      expect(find.text('Congratulations on joining the Jawwid family'), findsOneWidget);
      expect(find.text('Continue'), findsOneWidget);
      // No running animation: the frame queue is empty, so pumpAndSettle returns at once.
      await tester.pumpAndSettle(const Duration(milliseconds: 10), EnginePhase.sendSemanticsUpdate, const Duration(milliseconds: 100));
    });

    testWidgets('the celebration does not play over a call', (tester) async {
      repo.answer = const HiringStageAnswer(celebration: _celebration);
      await tester.pumpWidget(app(overrides()));
      await tester.pump();
      calls.phase(CallUiPhase.live);
      await tester.pump(const Duration(milliseconds: 100));
      expect(find.byKey(const ValueKey('hiring-celebration')), findsNothing);
    });
  });
}
