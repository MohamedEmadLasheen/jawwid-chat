import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/application/schedule_providers.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';

import 'package:jawwid_chat/features/schedule/presentation/schedule_panels.dart';

import 'schedule_fixtures.dart';
import 'schedule_screen_test.dart';

Map<String, Object?> teacherWire(String id, String name, String category, {int shift = 480, int booked = 60, int empty = 420, int leave = 0, int outside = 0, double? utilization = 0.125}) => {
  'id': id,
  'name': name,
  'isActive': true,
  'category': category,
  'lessons': 1,
  'matching': 1,
  'totals': {'shiftMinutes': shift, 'bookedMinutes': booked, 'emptyMinutes': empty, 'inShiftLeaveMinutes': leave, 'outsideMinutes': outside},
  'utilization': utilization,
};

/// The repository the panels read: options (for the search box and the legend), stats, and find-free.
class PanelsRepo extends FakeScheduleRepo {
  PanelsRepo({required super.data, super.scope, super.staffId, this.findFreeAnswer});
  final FindFreeResult? findFreeAnswer;
  final statsQueries = <Map<String, String>>[];
  final findFreeQueries = <Map<String, String>>[];

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire({
    'zone': 'Africa/Cairo',
    'viewer': {'staffId': staffId, 'scope': scope},
    'teachers': [
      {'id': 't1', 'name': 'Teacher One', 'category': 'full_shift'},
      {'id': 't2', 'name': 'Teacher Two', 'category': 'hourly'},
    ],
    'supervisors': [
      {'id': 'sup1', 'name': 'Supervisor Sky', 'role': 'supervisor', 'colorKey': 'sky'},
      {'id': 'sup2', 'name': 'Supervisor Green', 'role': 'supervisor', 'colorKey': 'green'},
    ],
    'learners': [
      {'id': 'l1', 'name': 'Kid Omar', 'teacherId': 't1', 'familyName': 'Family Nile'},
      {'id': 'l2', 'name': 'Kid Layla', 'teacherId': 't2', 'familyName': 'Family Nile'},
    ],
  });

  @override
  Future<CalendarStats> stats(Map<String, String> query) async {
    statsQueries.add(query);
    return CalendarStats.fromWire({
      'lessonFilter': false,
      'teaching': {'lessons': 3, 'bookedMinutes': 90, 'heldMinutes': 30},
      'capacity': {'shiftMinutes': 960, 'inShiftBookedMinutes': 90, 'inShiftLeaveMinutes': 60, 'emptyMinutes': 870, 'utilization': 0.1},
      'teachers': [teacherWire('t1', 'Teacher One', 'full_shift', leave: 60, outside: 30), teacherWire('t2', 'Teacher Two', 'hourly', shift: 0, booked: 30, empty: 0)],
    });
  }

  @override
  Future<FindFreeResult> findFree(Map<String, String> query) async {
    findFreeQueries.add(query);
    return findFreeAnswer ?? FindFreeResult.fromWire({'start': query['start'], 'minutes': 30, 'weeks': 4, 'weekdays': [6], 'occurrences': <String, Object?>{}, 'teachers': []});
  }
}

CalendarWindow clashing() => windowOf(
  teachers: [teacher('t1', 'Teacher One', 'full_shift'), teacher('t2', 'Teacher Two', 'hourly')],
  days: [dayOf('t1'), dayOf('t2')],
  // Two lessons at once for Teacher One; Teacher Two's lesson is suspended until the family pays.
  lessons: [
    lesson('t1', '14:00', '15:00', id: 'a', colorKey: 'sky'),
    lesson('t1', '14:30', '15:30', id: 'b', colorKey: 'green'),
    lesson('t2', '16:00', '16:30', id: 'c', colorKey: 'sky', suspendedFor: 'payment'),
  ],
);

Future<void> tapKey(WidgetTester tester, String key) async {
  await tester.ensureVisible(find.byKey(ValueKey(key)));
  await tester.pump();
  await tester.tap(find.byKey(ValueKey(key)));
  await tester.pumpAndSettle();
}

Future<void> open(WidgetTester tester, PanelsRepo repo, {Locale locale = const Locale('en'), ThemeMode mode = ThemeMode.light, double scale = 1.0, Size size = const Size(390, 844), List<Override> overrides = const []}) async {
  tester.view.physicalSize = size * 3;
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(harness(repo, locale: locale, mode: mode, scale: scale, size: size, overrides: overrides));
  await tester.pumpAndSettle();
}

void main() {
  group('the count strip reads its time and its number in the right order (screen reader)', () {
    testWidgets('english', (tester) async {
      final handle = tester.ensureSemantics();
      await open(tester, PanelsRepo(data: sample()));
      expect(find.bySemanticsLabel('Lessons at 2:00 PM: 1'), findsOneWidget);
      handle.dispose();
    });

    testWidgets('arabic', (tester) async {
      final handle = tester.ensureSemantics();
      await open(tester, PanelsRepo(data: sample()), locale: const Locale('ar'));
      expect(find.bySemanticsLabel(RegExp(r'^الحصص عند .*[:：] [1١]$')), findsWidgets);
      expect(find.bySemanticsLabel(RegExp(r'^الحصص عند [1١][:：]')), findsNothing);
      handle.dispose();
    });
  });

  group('the search box', () {
    testWidgets('typing a teacher and choosing the match narrows the calendar to that teacher', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.enterText(find.byKey(const ValueKey('schedule-search')), 'two');
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('search-hit-t-t2')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('search-hit-t-t2')));
      await tester.pumpAndSettle();
      expect(repo.queries.last['teacherIds'], 't2');
    });

    testWidgets('a family narrows the calendar to all its children', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.enterText(find.byKey(const ValueKey('schedule-search')), 'nile');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('search-hit-f-Family Nile')));
      await tester.pumpAndSettle();
      expect(repo.queries.last['learnerIds'], 'l1,l2');
    });

    testWidgets('a word nobody matches shows nothing to pick', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.enterText(find.byKey(const ValueKey('schedule-search')), 'zzz');
      await tester.pumpAndSettle();
      expect(find.byType(ListTile), findsNothing);
    });
  });

  group('the date', () {
    testWidgets('the title opens a date picker and the chosen day is read from the server', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('schedule-date')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('30'));
      await tester.tap(find.text('OK'));
      await tester.pumpAndSettle();
      expect(repo.queries.last['from'], '2026-11-30');
      expect(repo.queries.last['to'], '2026-12-01');
    });

    testWidgets('Today jumps back to the academy\'s today', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.tap(find.byTooltip('Next'));
      await tester.pumpAndSettle();
      expect(repo.queries.last['from'], '2026-11-29');
      await tester.tap(find.byKey(const ValueKey('schedule-today')));
      await tester.pumpAndSettle();
      expect(repo.queries.last['from'], isNot('2026-11-29'));
    });
  });

  group('the header folds away', () {
    testWidgets('folding keeps the date row and hides the views, search and tools; unfolding brings them back', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      expect(find.byKey(const ValueKey('schedule-search')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('schedule-header-toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('schedule-search')), findsNothing);
      expect(find.byKey(const ValueKey('schedule-summary')), findsNothing);
      expect(find.byKey(const ValueKey('schedule-date')), findsOneWidget);
      expect(find.text('Teacher One'), findsWidgets);
      await tester.tap(find.byKey(const ValueKey('schedule-header-toggle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('schedule-search')), findsOneWidget);
    });
  });

  group('today\'s summary and the figures', () {
    testWidgets('the summary counts the loaded lessons and their hours', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tapKey(tester, 'schedule-summary');
      await tester.pumpAndSettle();
      expect(find.text('Day summary'), findsWidgets);
      expect(find.text('3'), findsWidgets);
      expect(find.text('1.5 h'), findsWidgets);
    });

    testWidgets('the figures come from the server\'s stats', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      expect(find.byKey(const ValueKey('figures')), findsOneWidget);
      expect(find.text('10%'), findsOneWidget);
      expect(find.text('14.5 h'), findsOneWidget);
      expect(repo.statsQueries.last['from'], '2026-11-28');
    });

    testWidgets('an empty day says so instead of drawing zeros', (tester) async {
      final repo = PanelsRepo(data: windowOf(teachers: [teacher('t1', 'Teacher One', 'full_shift')], days: [dayOf('t1')]));
      await open(tester, repo);
      await tapKey(tester, 'schedule-summary');
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('summary-empty')), findsOneWidget);
    });
  });

  group('each teacher\'s numbers', () {
    testWidgets('a table per teacher with the total, for the day, week or month', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tapKey(tester, 'schedule-by-teacher');
      await tester.pumpAndSettle();
      expect(find.text('Figures by teacher'), findsWidgets);
      expect(find.text('All teachers'), findsOneWidget);
      expect(find.textContaining('Leave 1 h'), findsOneWidget);
      final before = repo.statsQueries.length;
      await tester.tap(find.text('Week').last);
      await tester.pumpAndSettle();
      expect(repo.statsQueries.length, greaterThan(before));
      expect(repo.statsQueries.last['to'], '2026-12-05');
    });
  });

  group('the symbols guide', () {
    testWidgets('lists each band and shape, and choosing a supervisor shows only their students', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tapKey(tester, 'schedule-legend');
      await tester.pumpAndSettle();
      expect(find.text('Free time inside working hours'), findsOneWidget);
      expect(find.text('Make-up lesson'), findsOneWidget);
      await tester.scrollUntilVisible(find.text('Supervisor Green'), 200, scrollable: find.descendant(of: find.byType(LegendBody), matching: find.byType(Scrollable)));
      await tester.ensureVisible(find.text('Supervisor Green'));
      await tester.pump();
      await tester.tap(find.text('Supervisor Green'));
      await tester.pumpAndSettle();
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();
      expect(repo.queries.last['supervisorIds'], 'sup2');
    });
  });

  group('what needs attention', () {
    testWidgets('folded under the board with its count; opening lists each sentence', (tester) async {
      final repo = PanelsRepo(data: clashing());
      await open(tester, repo);
      expect(find.byKey(const ValueKey('attention-unfold')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      expect(find.textContaining('has two lessons at'), findsOneWidget);
      expect(find.textContaining('is suspended until the family pays'), findsOneWidget);
    });

    testWidgets('choosing a sentence lights the teacher on the board and folds the block', (tester) async {
      final repo = PanelsRepo(data: clashing());
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('has two lessons at'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('attention-unfold')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('the action opens the lesson', (tester) async {
      final repo = PanelsRepo(data: clashing());
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Review the lessons'));
      await tester.pumpAndSettle();
      expect(find.text('Open student profile'), findsWidgets);
    });

    testWidgets('a day with nothing wrong says so', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      expect(find.text('Nothing needs you here'), findsOneWidget);
    });

    testWidgets('a teacher on leave with lessons offers the desk only to an account that has it', (tester) async {
      final leave = windowOf(
        teachers: [teacher('t1', 'Teacher One', 'full_shift')],
        days: [dayOf('t1', leave: [[at('13:00'), at('16:00')]])],
        lessons: [lesson('t1', '14:00', '14:30', id: 'a', colorKey: 'sky')],
      );
      await open(tester, PanelsRepo(data: leave));
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      expect(find.text('Show on the schedule'), findsWidgets);
      expect(find.text("Open Teachers' schedules"), findsNothing);

      await tester.pumpWidget(const SizedBox());
      await open(tester, PanelsRepo(data: leave), overrides: [scheduleDeskAccessProvider.overrideWithValue(true)]);
      await tester.tap(find.byKey(const ValueKey('attention-unfold')));
      await tester.pumpAndSettle();
      expect(find.text("Open Teachers' schedules"), findsOneWidget);
    });
  });

  group('find a free teacher', () {
    FindFreeResult answer() => FindFreeResult.fromWire({
      'start': '15:00',
      'minutes': 30,
      'weeks': 4,
      'weekdays': [6, 7],
      'occurrences': {'6': ['2026-12-05'], '7': ['2026-12-06']},
      'teachers': [
        {'id': 't1', 'name': 'Teacher One', 'category': 'full_shift', 'freeAll': true, 'freeCount': 2, 'total': 2, 'freeWeekdays': [6, 7], 'busyDates': [], 'leaveDates': []},
        {'id': 't2', 'name': 'Teacher Two', 'category': 'hourly', 'freeAll': false, 'freeCount': 1, 'total': 2, 'freeWeekdays': [7], 'busyDates': ['2026-12-05'], 'leaveDates': ['2026-12-12']},
      ],
    });

    testWidgets('the search needs a day; the server is asked for the chosen weekdays, start and length', (tester) async {
      final repo = PanelsRepo(data: sample(), findFreeAnswer: answer());
      await open(tester, repo);
      await tapKey(tester, 'schedule-find-free');
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('find-go'))).onPressed, isNull);
      await tester.tap(find.byKey(const ValueKey('find-day-7')));
      await tester.tap(find.byKey(const ValueKey('find-day-6')));
      await tester.pump();
      await tester.tap(find.text('45 min'));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('find-go')));
      await tester.pumpAndSettle();
      expect(repo.findFreeQueries.single, {'weekdays': '6,7', 'start': '15:00', 'minutes': '45'});
      expect(find.text('Free on all the chosen days  1'), findsOneWidget);
      expect(find.text('Free on some of the days  1'), findsOneWidget);
      expect(find.textContaining('On leave:'), findsOneWidget);
    });

    testWidgets('open calendar opens that teacher\'s week on their first free day', (tester) async {
      final repo = PanelsRepo(data: sample(), findFreeAnswer: answer());
      await open(tester, repo);
      await tapKey(tester, 'schedule-find-free');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('find-day-6')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('find-go')));
      await tester.pumpAndSettle();
      await tapKey(tester, 'find-open-t2');
      expect(repo.queries.last['teacherIds'], 't2');
      expect(repo.queries.last['from'], '2026-12-05');
    });

    testWidgets('nobody free says so', (tester) async {
      final repo = PanelsRepo(data: sample());
      await open(tester, repo);
      await tapKey(tester, 'schedule-find-free');
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('find-day-6')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('find-go')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('find-none')), findsOneWidget);
    });
  });

  group('looks right on every phone, language and theme', () {
    for (final cfg in [
      ('arabic light', const Locale('ar'), ThemeMode.light, 1.0, const Size(390, 844)),
      ('arabic dark large text', const Locale('ar'), ThemeMode.dark, 1.6, const Size(390, 844)),
      ('small iPhone english', const Locale('en'), ThemeMode.light, 1.0, const Size(320, 568)),
      ('small iPhone arabic dark large text', const Locale('ar'), ThemeMode.dark, 1.6, const Size(320, 568)),
    ]) {
      testWidgets('no overflow: ${cfg.$1}', (tester) async {
        final repo = PanelsRepo(data: clashing());
        await open(tester, repo, locale: cfg.$2, mode: cfg.$3, scale: cfg.$4, size: cfg.$5);
        expect(tester.takeException(), isNull);
        await tester.tap(find.byKey(const ValueKey('attention-unfold')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        await tester.tap(find.byKey(const ValueKey('attention-fold')));
        await tester.pumpAndSettle();
        for (final key in ['schedule-summary', 'schedule-by-teacher']) {
          await tapKey(tester, key);
          expect(tester.takeException(), isNull, reason: key);
          await tester.tapAt(const Offset(5, 5));
          await tester.pumpAndSettle();
        }
        for (final key in ['schedule-legend', 'schedule-find-free']) {
          await tapKey(tester, key);
          expect(tester.takeException(), isNull, reason: key);
          await tester.tapAt(const Offset(5, 5));
          await tester.pumpAndSettle();
        }
      });
    }
  });
}
