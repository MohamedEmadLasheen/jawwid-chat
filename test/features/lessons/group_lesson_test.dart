import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/presentation/child_schedule_screen.dart';
import 'package:jawwid_chat/features/lessons/presentation/group_lesson_sheet.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_ticket_sheet.dart';
import 'package:jawwid_chat/features/lessons/presentation/teacher_schedule_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/group_lesson.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/my_calendar.dart';
import 'package:jawwid_chat/shared/utils/app_clock.dart';
import 'package:timezone/timezone.dart' as tz;

/// PD-93: group lessons in the app. ONE block on the teacher's grid, ONE attendance list and report, and a parent who sees only
/// their own child. Synthetic names only; the server is a fake.
void main() {
  setUp(() => AppClock.useZone('Africa/Cairo'));
  tearDown(() => AppClock.useZone(null));

  String at(String day, String hhmm) {
    AppClock.ensureInitialized();
    final d = DateTime.parse('${day}T00:00:00Z');
    return tz.TZDateTime(tz.getLocation('Africa/Cairo'), d.year, d.month, d.day, int.parse(hhmm.substring(0, 2)), int.parse(hhmm.substring(3))).toUtc().toIso8601String();
  }

  Widget app(Widget home, List<Override> overrides, {Locale locale = const Locale('ar')}) => ProviderScope(
    overrides: overrides,
    child: MaterialApp(
      locale: locale,
      theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
      home: home,
    ),
  );

  group('parsing', () {
    test('a group lesson is tolerated whatever shape it comes in; unknown fields are ignored', () {
      final cal = MyCalendar.fromJson({
        'zone': 'Africa/Cairo',
        'from': '2026-12-26',
        'to': '2026-12-27',
        'category': 'hourly',
        'newField': 1,
        'lessons': [
          {'id': 'g1', 'startsAt': at('2026-12-26', '17:00'), 'endsAt': at('2026-12-26', '18:00'), 'kind': 'group', 'status': 'active', 'group': {'id': 'x', 'name': 'فقه', 'studentCount': 6, 'extra': true}},
          {'id': 'g2', 'startsAt': at('2026-12-26', '19:00'), 'endsAt': at('2026-12-26', '20:00'), 'kind': 'group', 'status': 'future-status', 'learner': null},
        ],
      })!;
      expect(cal.lessons[0].isGroup, isTrue);
      expect(cal.lessons[0].groupName, 'فقه');
      expect(cal.lessons[0].studentCount, 6);
      // No group object at all: still a group lesson (kind), still shown, no crash; an unknown status reads as active.
      expect(cal.lessons[1].isGroup, isTrue);
      expect(cal.lessons[1].status, CalendarLessonStatus.active);
    });
  });

  group('teacher calendar block', () {
    Map<String, Object?> body(String from, String to) => {
      'zone': 'Africa/Cairo',
      'from': from,
      'to': to,
      'category': 'full_shift',
      'days': [
        {'day': from, 'shift': [[at(from, '12:00'), at(from, '19:00')]]},
      ],
      'lessons': [
        {'id': 'g1', 'startsAt': at(from, '13:00'), 'endsAt': at(from, '14:00'), 'kind': 'group', 'status': 'active', 'learner': null, 'group': {'id': 'grp', 'name': 'فقه', 'studentCount': 6}},
        {'id': 'p1', 'startsAt': at(from, '15:00'), 'endsAt': at(from, '16:00'), 'kind': 'regular', 'status': 'active', 'learner': {'id': 'k1', 'name': 'learner_a'}},
      ],
    };

    Future<void> pumpDay(WidgetTester tester, Size size, {Locale locale = const Locale('ar')}) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(app(const TeacherScheduleScreen(), [lessonRepositoryProvider.overrideWithValue(_Repo(body))], locale: locale));
      await tester.pumpAndSettle();
      await tester.tap(find.text(locale.languageCode == 'ar' ? 'يوم' : 'Day'));
      await tester.pumpAndSettle();
    }

    for (final (name, size) in [('laptop', const Size(1200, 2400)), ('phone', const Size(390, 2400))]) {
      testWidgets('ONE block "فقه، 6 طلاب" on the true grid, different from a private lesson ($name)', (tester) async {
        await pumpDay(tester, size);
        expect(find.byKey(const ValueKey('calendar-lesson-g1')), findsOneWidget);
        expect(find.byKey(const ValueKey('calendar-group-g1')), findsOneWidget);
        expect(find.text('فقه، 6 طلاب'), findsOneWidget);
        // The private lesson keeps its own look and has no group decoration.
        expect(find.byKey(const ValueKey('calendar-lesson-p1')), findsOneWidget);
        expect(find.byKey(const ValueKey('calendar-group-p1')), findsNothing);
        // The grid is still a grid (positioned blocks), never a list of tiles.
        expect(find.byType(ListTile), findsNothing);
        // The legend names it.
        expect(find.byKey(const ValueKey('calendar-legend-group')), findsOneWidget);
        expect(find.textContaining('جروب / كورس'), findsOneWidget);
      });
    }

    test('the group colours are none of the red, orange or supervisor colours', () {
      const c = GroupLessonColors.border;
      // Hue of violet (~270 deg), far from red (0), orange (30) and the blue/green states.
      final hue = HSVColor.fromColor(c).hue;
      expect(hue, inInclusiveRange(250, 290));
    });

    testWidgets('tapping it opens the group ticket (one list of students, one report)', (tester) async {
      final repo = _Repo(body, offered: (id) => [LessonTicket(kind: LessonTicketKind.report, lessonId: id, startsAt: DateTime(2026, 12, 26, 13))]);
      tester.view.physicalSize = const Size(1200, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final group = _Group();
      await tester.pumpWidget(app(const TeacherScheduleScreen(), [lessonRepositoryProvider.overrideWithValue(repo), groupLessonRepositoryProvider.overrideWithValue(group)]));
      await tester.pumpAndSettle();
      await tester.tap(find.text('يوم'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('calendar-lesson-g1')));
      await tester.pumpAndSettle();
      // The calendar knows it is a group lesson, so the report ticket is the group's one.
      expect(find.byKey(const ValueKey('group-present-s1')), findsOneWidget);
      expect(find.byKey(const ValueKey('group-present-s3')), findsOneWidget);
      expect(group.asked, ['g1']);
    });
  });

  group('attendance and report sheet', () {
    Future<_Group> pumpSheet(WidgetTester tester) async {
      tester.view.physicalSize = const Size(600, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final group = _Group();
      await tester.pumpWidget(app(
        Scaffold(body: GroupReportForm(ticket: LessonTicket(kind: LessonTicketKind.report, lessonId: 'g1', isGroup: true, startsAt: DateTime(2026, 12, 26, 13)))),
        [groupLessonRepositoryProvider.overrideWithValue(group)],
      ));
      await tester.pumpAndSettle();
      return group;
    }

    testWidgets('everyone is present by default; nothing but the report is required; no price anywhere', (tester) async {
      final group = await pumpSheet(tester);
      for (final id in ['s1', 's2', 's3']) {
        expect(tester.widget<CheckboxListTile>(find.byKey(ValueKey('group-present-$id'))).value, isTrue);
      }
      expect(find.text('فقه، 3 طلاب'), findsOneWidget);
      expect(find.text('الكل حاضر'), findsOneWidget);
      // The submit button waits for what was covered.
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('group-report-submit'))).onPressed, isNull);
      await tester.enterText(find.byKey(const ValueKey('group-report-covered')), 'الطهارة');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('group-report-submit')));
      await tester.pumpAndSettle();
      expect(group.sent.single.$2.absentLearnerIds, isEmpty);
      expect(group.sent.single.$2.notes, isEmpty);
      expect(find.textContaining('جنيه'), findsNothing);
      expect(find.textContaining('EGP'), findsNothing);
    });

    testWidgets('unticking sends absentLearnerIds; a private note is sent only when typed; ONE report', (tester) async {
      final group = await pumpSheet(tester);
      await tester.tap(find.byKey(const ValueKey('group-present-s2')));
      await tester.pump();
      expect(find.text('غاب طالب واحد'), findsOneWidget);
      // Open s3's private note and type it; s1's note is opened but left empty.
      await tester.tap(find.byKey(const ValueKey('group-note-toggle-s3')));
      await tester.tap(find.byKey(const ValueKey('group-note-toggle-s1')));
      await tester.pump();
      expect(find.text('ملاحظة خاصة (يراها ولي أمر الطالب فقط)'), findsNWidgets(2));
      await tester.enterText(find.byKey(const ValueKey('group-note-s3')), 'ممتاز');
      await tester.enterText(find.byKey(const ValueKey('group-report-covered')), 'الطهارة');
      await tester.enterText(find.byKey(const ValueKey('group-report-homework')), 'حفظ الدرس');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('group-report-submit')));
      await tester.pumpAndSettle();
      expect(group.sent, hasLength(1));
      final (id, draft) = group.sent.single;
      expect(id, 'g1');
      expect(draft.toJson(), {
        'covered': 'الطهارة',
        'homework': 'حفظ الدرس',
        'absentLearnerIds': ['s2'],
        'notes': [
          {'learnerId': 's3', 'note': 'ممتاز'},
        ],
      });
    });

    testWidgets('a failed load says so and offers a retry', (tester) async {
      tester.view.physicalSize = const Size(600, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final group = _Group()..failLoad = true;
      await tester.pumpWidget(app(Scaffold(body: GroupReportForm(ticket: LessonTicket(kind: LessonTicketKind.report, lessonId: 'g1', isGroup: true))), [groupLessonRepositoryProvider.overrideWithValue(group)]));
      await tester.pumpAndSettle();
      expect(find.text('مقدرناش نحمّل قائمة الطلاب. حاول تاني.'), findsOneWidget);
      group.failLoad = false;
      await tester.tap(find.byKey(const ValueKey('group-report-retry')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('group-present-s1')), findsOneWidget);
    });
  });

  group('parent privacy', () {
    final lesson = ScheduledLesson(
      id: 'g1',
      learnerName: 'فقه',
      groupName: 'فقه',
      studentCount: 6,
      startsAt: DateTime(2026, 12, 30, 17),
      endsAt: DateTime(2026, 12, 30, 18),
      kind: 'regular',
      phase: 'upcoming',
    );

    testWidgets('the child\'s schedule shows the group name and count; opening it shows only this child, no price, no other student', (tester) async {
      // Even a careless server that sent every student (and money) must not reach the screen.
      final group = _Group(extraSecrets: true);
      await tester.pumpWidget(app(
        const ChildScheduleScreen(learnerId: 's1', childName: 'سارة'),
        [
          lessonRepositoryProvider.overrideWithValue(_ParentRepo([lesson])),
          groupLessonRepositoryProvider.overrideWithValue(group),
        ],
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('child-group-label-g1')), findsOneWidget);
      expect(find.text('فقه، 6 طلاب'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('child-lesson-g1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('parent-group-attendance')), findsOneWidget);
      expect(find.text('سارة: غاب عن الدرس'), findsOneWidget);
      expect(find.text('ملاحظة سارة'), findsOneWidget);
      expect(find.byKey(const ValueKey('parent-group-note')), findsOneWidget);
      // Nothing about anyone else, and no money.
      for (final leak in ['طالب_تاني', 'ملاحظة الطالب التاني', 'منحة', 'عرض', 'جنيه', 'EGP', '500']) {
        expect(find.textContaining(leak), findsNothing, reason: leak);
      }
      expect(find.byType(CheckboxListTile), findsNothing);
    });
  });

  group('the app model', () {
    test('GroupLessonView has no price field and tolerates unknown ones', () {
      final v = GroupLessonView.parse('g1', {
        'group': {'name': 'فقه', 'studentCount': 3, 'priceMinor': 50000},
        'students': [
          {'learnerId': 's1', 'name': 'a', 'present': true, 'priceMinor': 100, 'priceKind': 'grant'},
          {'learnerId': 's2', 'name': 'b', 'present': false, 'privateNote': 'x'},
        ],
      })!;
      expect(v.students.map((s) => s.present), [true, false]);
      expect(v.students[1].privateNote, 'x');
      expect(v.studentCount, 3);
    });
  });
}

class _Repo implements LessonRepository {
  _Repo(this.body, {this.offered});

  final Map<String, Object?> Function(String from, String to) body;
  final List<LessonTicket> Function(String id)? offered;

  @override
  Future<MyCalendar> myCalendar(String from, String to) async => MyCalendar.fromJson(body(from, to))!;

  @override
  Future<List<ScheduledLesson>> myLessons(DateTime from, DateTime to) async => const [];

  @override
  Future<List<LessonTicket>> lessonTickets(String lessonId) async => offered?.call(lessonId) ?? const [];

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError(invocation.memberName.toString());
}

class _ParentRepo implements LessonRepository {
  _ParentRepo(this.lessons);

  final List<ScheduledLesson> lessons;

  @override
  Future<ChildSchedule> childSchedule(String learnerId) async => const ChildSchedule(slots: []);

  @override
  Future<List<ScheduledLesson>> learnerLessons(String learnerId, DateTime from, DateTime to) async => lessons;

  @override
  dynamic noSuchMethod(Invocation invocation) => throw UnimplementedError(invocation.memberName.toString());
}

class _Group implements GroupLessonRepository {
  _Group({this.extraSecrets = false});

  final bool extraSecrets;
  bool failLoad = false;
  final asked = <String>[];
  final sent = <(String, GroupReportDraft)>[];

  @override
  Future<GroupLessonView> group(String lessonId) async {
    asked.add(lessonId);
    if (failLoad) throw StateError('offline');
    if (extraSecrets) {
      return GroupLessonView.parse(lessonId, {
        'group': {'name': 'فقه', 'studentCount': 6, 'priceMinor': 50000},
        'students': [
          {'learnerId': 's1', 'name': 'سارة', 'present': false, 'privateNote': 'ملاحظة سارة'},
          {'learnerId': 's9', 'name': 'طالب_تاني', 'present': false, 'privateNote': 'ملاحظة الطالب التاني', 'priceKind': 'grant', 'priceMinor': 500},
        ],
      })!;
    }
    return GroupLessonView(lessonId: lessonId, groupName: 'فقه', studentCount: 3, students: const [
      GroupLessonStudent(learnerId: 's1', name: 'سارة'),
      GroupLessonStudent(learnerId: 's2', name: 'يوسف'),
      GroupLessonStudent(learnerId: 's3', name: 'مريم'),
    ]);
  }

  @override
  Future<void> submitReport(String lessonId, GroupReportDraft draft) async => sent.add((lessonId, draft));
}
