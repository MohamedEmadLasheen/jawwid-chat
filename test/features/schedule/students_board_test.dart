import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_issues.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/presentation/lesson_block.dart';
import 'package:jawwid_chat/features/schedule/presentation/students_board.dart';

import 'schedule_fixtures.dart';
import 'schedule_screen_test.dart';

/// Fake data only. Options carry the viewer's student list as the server sends it.
class StudentsRepo extends FakeScheduleRepo {
  StudentsRepo({required super.data, super.scope, super.staffId, this.listed = const []});
  final List<Map<String, Object?>> listed;

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire({
    'zone': 'Africa/Cairo',
    'viewer': {'staffId': staffId, 'scope': scope},
    'teachers': [],
    'supervisors': [],
    'learners': listed,
  });
}

CalendarLesson forStudent(String teacher, String from, String to, String id, String name, {bool anonymous = false, Map<String, Object?> extra = const {}}) {
  final w = lessonWire(teacher, from, to, anonymous: anonymous, extra: extra);
  if (!anonymous) w['learner'] = {'id': id, 'name': name};
  return CalendarLesson.fromWire(w)!;
}

CalendarWindow sampleStudents() => windowOf(
  teachers: [teacher('t1', 'Teacher One', 'full_shift'), teacher('t2', 'Teacher Two', 'hourly')],
  days: [dayOf('t1'), dayOf('t2')],
  lessons: [
    forStudent('t1', '14:00', '14:30', 's1', 'Amal Student'),
    forStudent('t2', '16:00', '16:30', 's2', 'Basma Student'),
    forStudent('t1', '15:00', '15:30', '', '', anonymous: true),
    CalendarLesson.fromWire(
      lessonWire(
        't1',
        '17:00',
        '18:00',
        kind: 'group',
        extra: {
          'learner': null,
          'group': {'id': 'g1', 'name': 'Circle One', 'studentCount': 5},
        },
      ),
    )!,
  ],
);

/// The board alone, at a fixed clock (13:00 in Cairo on the day), so the visible hours do not depend on the test's time.
Widget directBoard(CalendarWindow data, {required void Function(CalendarLesson) onLesson, Locale locale = const Locale('en')}) => MaterialApp(
  locale: locale,
  theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
  localizationsDelegates: const [
    L10n.delegate,
    GlobalMaterialLocalizations.delegate,
    GlobalWidgetsLocalizations.delegate,
    GlobalCupertinoLocalizations.delegate,
  ],
  supportedLocales: L10n.supportedLocales,
  home: Scaffold(
    body: StudentsBoard(
      data: data,
      day: day,
      learners: const [],
      findings: findIssues(data),
      now: DateTime.utc(2026, 11, 28, 11),
      isToday: false,
      zone: 'Africa/Cairo',
      detailed: true,
      hideEmpty: false,
      onLesson: onLesson,
    ),
  ),
);

final amalBlock = find.byWidgetPredicate((w) => w is LessonBlock && w.lesson.learnerName == 'Amal Student');

Future<void> openStudents(WidgetTester tester, String label) async {
  await tester.tap(find.text(label).first);
  await tester.pumpAndSettle();
}

void phone(WidgetTester tester, [Size size = const Size(390, 844)]) {
  tester.view.physicalSize = size * 3;
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('the students view is a grid by student: a head per student, the teacher on the block, no teacher heads', (tester) async {
    phone(tester);
    await tester.pumpWidget(harness(StudentsRepo(data: sampleStudents())));
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    expect(find.byType(StudentsBoard), findsOneWidget);
    expect(find.text('Amal Student'), findsOneWidget);
    expect(find.text('Basma Student'), findsOneWidget);
    expect(find.text('Student'), findsOneWidget); // the corner
    expect(find.text('Circle One'), findsOneWidget);
    expect(tester.takeException(), isNull);
  });

  testWidgets('another supervisor\'s student shows only as such, in both languages', (tester) async {
    phone(tester);
    await tester.pumpWidget(harness(StudentsRepo(data: sampleStudents())));
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    expect(find.text('Another supervisor\'s student'), findsOneWidget);

    await tester.pumpWidget(harness(StudentsRepo(data: sampleStudents()), locale: const Locale('ar')));
    await tester.pumpAndSettle();
    await openStudents(tester, 'الطلاب');
    expect(find.text('طالب لدى مشرف آخر'), findsOneWidget);
    expect(find.text('الطالب'), findsOneWidget);
  });

  testWidgets('a student the server lists with no lesson keeps an empty row; hide-empty drops it', (tester) async {
    phone(tester);
    final repo = StudentsRepo(
      data: sampleStudents(),
      listed: [
        {'id': 's1', 'name': 'Amal Student'},
        {'id': 's9', 'name': 'Quiet Student'},
      ],
    );
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    expect(find.text('Quiet Student'), findsOneWidget);
    await tester.ensureVisible(find.text('Hide empty'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('Hide empty'));
    await tester.pumpAndSettle();
    expect(find.text('Quiet Student'), findsNothing);
    expect(find.text('Amal Student'), findsOneWidget);
  });

  testWidgets('tapping a student\'s lesson gives that lesson to the host (which opens the lesson details sheet)', (tester) async {
    phone(tester);
    final handle = tester.ensureSemantics();
    final opened = <CalendarLesson>[];
    await tester.pumpWidget(directBoard(sampleStudents(), onLesson: opened.add));
    await tester.pumpAndSettle();
    final block = amalBlock;
    expect(block, findsOneWidget);
    await tester.tap(block);
    expect(opened.single.learnerName, 'Amal Student');
    expect(find.bySemanticsLabel(RegExp('Amal Student.* with Teacher One', dotAll: true)), findsOneWidget);
    handle.dispose();
  });

  testWidgets('through the screen: a student\'s block opens the existing lesson details sheet', (tester) async {
    phone(tester);
    await tester.pumpWidget(harness(StudentsRepo(data: sampleStudents())));
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    await tester.ensureVisible(amalBlock);
    await tester.pumpAndSettle();
    await tester.tap(amalBlock);
    await tester.pumpAndSettle();
    expect(find.byIcon(Icons.school_outlined), findsOneWidget); // the details sheet's teacher line
    expect(find.text('Teacher One'), findsWidgets);
  });

  testWidgets('tapping a half hour\'s count lists that half hour\'s lessons; a lesson there goes to the host', (tester) async {
    phone(tester);
    final handle = tester.ensureSemantics();
    final opened = <CalendarLesson>[];
    await tester.pumpWidget(directBoard(sampleStudents(), onLesson: opened.add));
    await tester.pumpAndSettle();
    await tester.tap(find.bySemanticsLabel('Lessons at 2:00 PM: 1'));
    await tester.pumpAndSettle();
    expect(find.byType(ListTile), findsOneWidget);
    expect(find.text('Amal Student'), findsWidgets);
    await tester.tap(find.byType(ListTile));
    await tester.pumpAndSettle();
    expect(opened.single.learnerName, 'Amal Student');
    handle.dispose();
  });

  testWidgets('nothing listed and no lesson: the empty state says so', (tester) async {
    phone(tester);
    await tester.pumpWidget(
      harness(
        StudentsRepo(
          data: windowOf(teachers: [teacher('t1', 'Teacher One', 'full_shift')], days: [dayOf('t1')]),
        ),
      ),
    );
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    expect(find.text('No student matches these filters.'), findsOneWidget);
  });

  for (final cfg in [
    ('arabic light', const Locale('ar'), ThemeMode.light, 1.0, const Size(390, 844)),
    ('arabic dark large text', const Locale('ar'), ThemeMode.dark, 1.6, const Size(390, 844)),
    ('english dark', const Locale('en'), ThemeMode.dark, 1.0, const Size(390, 844)),
    ('small iPhone large text', const Locale('en'), ThemeMode.light, 1.6, const Size(320, 568)),
  ]) {
    testWidgets('students view: no overflow, ${cfg.$1}', (tester) async {
      phone(tester, cfg.$5);
      await tester.pumpWidget(
        harness(
          StudentsRepo(data: sampleStudents()),
          locale: cfg.$2,
          mode: cfg.$3,
          scale: cfg.$4,
          size: cfg.$5,
        ),
      );
      await tester.pumpAndSettle();
      await openStudents(tester, cfg.$2.languageCode == 'ar' ? 'الطلاب' : 'Students');
      expect(find.byType(StudentsBoard), findsOneWidget);
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('a supervisor\'s students view is filtered by the server scope, never by a role name', (tester) async {
    phone(tester);
    final repo = StudentsRepo(data: sampleStudents(), scope: 'supervisor', staffId: 'sup1');
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    await openStudents(tester, 'Students');
    expect(repo.queries.last['supervisorIds'], 'sup1');
    expect(repo.queries.last['view'] ?? 'day', isNot('students'));
  });
}
