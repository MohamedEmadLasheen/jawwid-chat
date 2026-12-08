import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/http/http_teacher_hours_repository.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/domain/working_hours.dart';
import 'package:jawwid_chat/features/lessons/presentation/my_hours_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

/// A teacher enters their own working hours: without them no lesson or trial can be booked.
class _Hours implements TeacherHoursRepository {
  _Hours(this.current);

  WorkingHours current;
  final saved = <List<HoursWindow>>[];
  AppError? failWith;

  @override
  Future<WorkingHours> mine() async => current;

  @override
  Future<WorkingHours> save({required String timezone, required List<HoursWindow> windows}) async {
    if (failWith != null) throw failWith!;
    saved.add(windows);
    current = WorkingHours(timezone: timezone, windows: windows);
    return current;
  }
}

void main() {
  /// All seven days and the button on screen at once (the list builds lazily).
  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(900, 3600);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }

  Widget app(TeacherHoursRepository repo, {Locale locale = const Locale('en')}) => ProviderScope(
        overrides: [teacherHoursRepositoryProvider.overrideWithValue(repo)],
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
          home: const MyHoursScreen(),
        ),
      );

  const tuesday = HoursWindow(weekday: 2, start: '16:00', end: '20:00');

  group('the rules (checked on the phone, and again by the server)', () {
    test('an end at or before the start is refused', () {
      expect(problemWith(const [HoursWindow(weekday: 1, start: '10:00', end: '10:00')]), HoursProblem.endBeforeStart);
    });
    test('two windows overlapping on the same day are refused; the same hours on different days are fine', () {
      expect(
        problemWith(const [HoursWindow(weekday: 1, start: '10:00', end: '12:00'), HoursWindow(weekday: 1, start: '11:00', end: '13:00')]),
        HoursProblem.overlap,
      );
      expect(
        problemWith(const [HoursWindow(weekday: 1, start: '10:00', end: '12:00'), HoursWindow(weekday: 2, start: '10:00', end: '12:00')]),
        isNull,
      );
      expect(problemWith(const [HoursWindow(weekday: 1, start: '10:00', end: '12:00'), HoursWindow(weekday: 1, start: '12:00', end: '24:00')]), isNull);
    });
  });

  testWidgets('a teacher with no hours is told plainly that nothing can be booked with them', (tester) async {
    tall(tester);
    await tester.pumpWidget(app(_Hours(const WorkingHours(timezone: null, windows: []))));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('my-hours-empty')), findsOneWidget);
    expect(find.textContaining('no lesson or trial can be booked with you'), findsOneWidget);
  });

  testWidgets('saved hours are shown on their day, in the teacher\'s zone, with no empty-state warning', (tester) async {
    tall(tester);
    await tester.pumpWidget(app(_Hours(const WorkingHours(timezone: 'Africa/Cairo', windows: [tuesday]))));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('my-hours-empty')), findsNothing);
    expect(find.text('16:00 – 20:00'), findsOneWidget);
    expect(find.text('Times are in Africa/Cairo.'), findsOneWidget);
  });

  testWidgets('removing a window and saving sends the whole remaining set, and says it is saved', (tester) async {
    tall(tester);
    final repo = _Hours(const WorkingHours(
      timezone: 'Africa/Cairo',
      windows: [tuesday, HoursWindow(weekday: 5, start: '09:00', end: '11:00')],
    ));
    await tester.pumpWidget(app(repo));
    await tester.pumpAndSettle();

    await tester.tap(find.descendant(of: find.byKey(const ValueKey('my-hours-day-2')), matching: find.byIcon(Icons.delete_outline)));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('my-hours-save')));
    await tester.pumpAndSettle();

    expect(repo.saved, hasLength(1));
    expect(repo.saved.single, const [HoursWindow(weekday: 5, start: '09:00', end: '11:00')]);
    expect(repo.saved.single.first.toJson(), {'weekday': 5, 'start': '09:00', 'end': '11:00'});
    expect(find.byKey(const ValueKey('my-hours-saved')), findsOneWidget);
  });

  testWidgets('overlapping hours are explained and cannot be saved', (tester) async {
    tall(tester);
    final repo = _Hours(const WorkingHours(
      timezone: 'Africa/Cairo',
      windows: [HoursWindow(weekday: 1, start: '10:00', end: '12:00'), HoursWindow(weekday: 1, start: '11:00', end: '13:00')],
    ));
    await tester.pumpWidget(app(repo));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('my-hours-problem')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('my-hours-save')), warnIfMissed: false);
    await tester.pump();
    expect(repo.saved, isEmpty);
  });

  testWidgets('a refusal from the server is shown, not swallowed', (tester) async {
    tall(tester);
    final repo = _Hours(const WorkingHours(timezone: 'Africa/Cairo', windows: [tuesday]))..failWith = const AppError(AppErrorKind.network);
    await tester.pumpWidget(app(repo));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('my-hours-save')));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('my-hours-saved')), findsNothing);
    expect(find.byKey(const ValueKey('my-hours-error')), findsOneWidget);
  });

  testWidgets('the screen reads right-to-left in Arabic', (tester) async {
    tall(tester);
    await tester.pumpWidget(app(_Hours(const WorkingHours(timezone: null, windows: [])), locale: const Locale('ar')));
    await tester.pumpAndSettle();
    expect(find.text('ساعات عملي'), findsOneWidget);
  });

  group('over HTTP', () {
    test('reads the teacher\'s own hours and replaces them as a whole, naming no teacher', () async {
      final calls = <String>[];
      final client = _StubClient(calls);
      final repo = HttpTeacherHoursRepository(client: client);

      final read = await repo.mine();
      expect(read.timezone, 'Africa/Cairo');
      expect(read.windows, const [tuesday]);

      await repo.save(timezone: 'Africa/Cairo', windows: const [tuesday]);
      expect(calls, ['GET /teachers/me/availability', 'POST /teachers/me/availability']);
    });
  });
}

class _StubClient extends Fake implements ApiClient {
  _StubClient(this.calls);
  final List<String> calls;

  Response<T> _ok<T>(String path) => Response<T>(
        requestOptions: RequestOptions(path: path),
        data: {
          'teacherId': 't1',
          'timezone': 'Africa/Cairo',
          'windows': [
            {'weekday': 2, 'start': '16:00', 'end': '20:00'},
          ],
        } as T,
      );

  @override
  Future<Response<T>> get<T>(String path, {Map<String, Object?>? query}) async {
    calls.add('GET $path');
    return _ok<T>(path);
  }

  @override
  Future<Response<T>> post<T>(String path, {Object? data, Options? options}) async {
    calls.add('POST $path');
    return _ok<T>(path);
  }
}
