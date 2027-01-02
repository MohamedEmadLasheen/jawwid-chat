import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/router.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/schedule/application/schedule_providers.dart';
import 'package:jawwid_chat/features/schedule/data/schedule_repository.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/presentation/schedule_screen.dart';
import 'package:jawwid_chat/features/schedule_views/data/schedule_views_repository.dart';
import 'package:jawwid_chat/features/schedule_views/domain/saved_schedule_view.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

import 'schedule_fixtures.dart';

class FakeScheduleRepo implements ScheduleRepository {
  FakeScheduleRepo({required this.data, this.scope = 'academy', this.staffId = 'sup1'});
  final CalendarWindow data;
  final String scope;
  final String staffId;
  final queries = <Map<String, String>>[];

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire({
    'zone': 'Africa/Cairo',
    'viewer': {'staffId': staffId, 'scope': scope},
    'teachers': [],
    'supervisors': [],
    'learners': [],
  });

  @override
  Future<CalendarWindow> window(Map<String, String> query) async {
    queries.add(query);
    return data;
  }

  @override
  Future<CalendarSummary> summary(Map<String, String> query) => throw UnimplementedError();
  @override
  Future<CalendarStats> stats(Map<String, String> query) => throw UnimplementedError();
  @override
  Future<FindFreeResult> findFree(Map<String, String> query) => throw UnimplementedError();
}

class _NoViews implements ScheduleViewsRepository {
  @override
  Future<List<SavedScheduleView>> list() async => const [];
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError();
}

CalendarWindow sample() => windowOf(
  teachers: [teacher('t1', 'Teacher One', 'full_shift'), teacher('t2', 'Teacher Two', 'hourly')],
  days: [dayOf('t1'), dayOf('t2')],
  lessons: [lesson('t1', '14:00', '14:30'), lesson('t1', '15:00', '15:30', anonymous: true), lesson('t2', '16:00', '16:30')],
);

Widget harness(FakeScheduleRepo repo, {Locale locale = const Locale('en'), ThemeMode mode = ThemeMode.light, double scale = 1.0, Size size = const Size(390, 844), List<Override> overrides = const []}) {
  return ProviderScope(
    overrides: [scheduleRepositoryProvider.overrideWithValue(repo), scheduleViewsRepositoryProvider.overrideWithValue(_NoViews()), ...overrides],
    child: MediaQuery(
      data: MediaQueryData(size: size, textScaler: TextScaler.linear(scale)),
      child: MaterialApp(
        locale: locale,
        themeMode: mode,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        darkTheme: JawwidTheme.dark(isArabic: locale.languageCode == 'ar'),
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        supportedLocales: L10n.supportedLocales,
        home: const ScheduleScreen(initialDate: day),
      ),
    ),
  );
}

void main() {
  testWidgets('a true grid: a head per teacher and the day board draws, in English', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final repo = FakeScheduleRepo(data: sample());
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    expect(find.text('Teacher One'), findsWidgets);
    expect(find.text('Teacher Two'), findsWidgets);
    expect(tester.takeException(), isNull);
  });

  for (final cfg in [
    ('arabic light', const Locale('ar'), ThemeMode.light, 1.0, const Size(390, 844)),
    ('arabic dark large text', const Locale('ar'), ThemeMode.dark, 1.6, const Size(390, 844)),
    ('small iPhone', const Locale('en'), ThemeMode.light, 1.0, const Size(320, 568)),
  ]) {
    testWidgets('no overflow: ${cfg.$1}', (tester) async {
      tester.view.physicalSize = cfg.$5 * 3;
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(harness(FakeScheduleRepo(data: sample()), locale: cfg.$2, mode: cfg.$3, scale: cfg.$4, size: cfg.$5));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.byType(ScheduleScreen), findsOneWidget);
    });
  }

  testWidgets('a supervisor opens on his own students (filter from the server scope, not a role name)', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final repo = FakeScheduleRepo(data: sample(), scope: 'supervisor', staffId: 'sup1');
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    expect(repo.queries, isNotEmpty);
    expect(repo.queries.last['supervisorIds'], 'sup1');
  });

  testWidgets('everyone else opens without a supervisor filter', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final repo = FakeScheduleRepo(data: sample());
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    expect(repo.queries.last.containsKey('supervisorIds'), isFalse);
  });

  test('the role tabs flag off keeps the embedded Admin Web route; on opens the native screen', () {
    expect(managementScheduleScreen(roleTabs: true), isA<ScheduleScreen>());
    expect(managementScheduleScreen(roleTabs: false), isNot(isA<ScheduleScreen>()));
  });
}
