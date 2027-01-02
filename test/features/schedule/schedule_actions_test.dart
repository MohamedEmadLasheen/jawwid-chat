import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/chat_info/data/chat_info_repository.dart';
import 'package:jawwid_chat/features/schedule/application/schedule_actions_providers.dart';
import 'package:jawwid_chat/features/schedule/data/schedule_actions_repository.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/presentation/lesson_action_sheets.dart';
import 'package:jawwid_chat/features/schedule/presentation/lesson_details_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';

// Synthetic data only. A lesson in 2099 is always in the future; one in 2020 is always over.
String _iso(int y, String hhmm) {
  final p = hhmm.split(':');
  return DateTime.utc(y, 6, 15, int.parse(p[0]) - 2, int.parse(p[1])).toIso8601String();
}

CalendarLesson _lesson({
  int year = 2099,
  String kind = 'regular',
  bool? canEdit,
  bool anonymous = false,
  bool group = false,
  String? outcome,
  Map<String, Object?>? pause,
  String status = 'active',
}) => CalendarLesson.fromWire({
  'id': 'les1',
  'teacherId': 't1',
  'startsAt': _iso(year, '16:00'),
  'endsAt': _iso(year, '16:30'),
  'kind': group ? 'group' : kind,
  'status': status,
  'matches': true,
  'outsideShift': false,
  'canEdit': ?canEdit,
  if (anonymous) 'anonymous': true,
  if (!anonymous && !group) 'learner': {'id': 'k1', 'name': 'Child One'},
  if (!anonymous) 'outcome': outcome,
  if (group) 'group': true,
  if (group) 'groupId': 'g1',
  if (group) 'groupName': 'Group A',
  if (group) 'studentCount': 2,
  'pause': ?pause,
})!;

class FakeActions implements ScheduleActionsRepository {
  final calls = <String>[];
  MoveSlotsOffer? offer;
  Object? moveError;
  Object? cancelError;
  GroupLessonInfo group0 = const GroupLessonInfo(name: 'Group A', students: [(name: 'Kid A', present: true), (name: 'Kid B', present: null)], canManage: true, suggestedSubstituteId: 't9');
  var days = <TeacherDayOff>[const TeacherDayOff(date: '2099-06-20', reason: 'travel')];

  @override
  Future<MoveSlotsOffer> moveSlots(String lessonId) async => offer!;
  @override
  Future<void> move(String lessonId, DateTime startsAt) async {
    calls.add('move:$lessonId');
    if (moveError != null) throw moveError!;
  }

  @override
  Future<void> cancel(String lessonId, String reason) async {
    calls.add('cancel:$lessonId:$reason');
    if (cancelError != null) throw cancelError!;
  }

  @override
  Future<void> teacherNoShow(String lessonId, String note) async => calls.add('noshow:$lessonId:$note');
  @override
  Future<List<TeacherDayOff>> daysOff(String teacherId) async => days;
  @override
  Future<void> addDayOff(String teacherId, String date, String? reason) async => calls.add('addoff:$date');
  @override
  Future<void> removeDayOff(String teacherId, String date) async {
    calls.add('rmoff:$date');
    days = [for (final d in days) if (d.date != date) d];
  }

  @override
  Future<GroupLessonInfo> group(String lessonId) async => group0;
  @override
  Future<void> postpone(String lessonId) async => calls.add('postpone:$lessonId');
  @override
  Future<void> substitute(String lessonId, String teacherId) async => calls.add('sub:$lessonId:$teacherId');
  @override
  Future<List<PickTeacher>> substituteTeachers() async => const [PickTeacher(id: 't1', name: 'Own Teacher'), PickTeacher(id: 't9', name: 'Backup Teacher')];
  @override
  Future<TrialBrief> trial(String trialId) async => TrialBrief(id: trialId, name: 'Prospect', teacherId: 't1', teacherName: 'Own Teacher', startsAt: DateTime(2099, 6, 15, 16), durationMinutes: 30);
  @override
  Future<List<PickTeacher>> trialTeachers() async => const [PickTeacher(id: 't1', name: 'Own Teacher')];
  @override
  Future<List<DateTime>> trialSlots(String teacherId, int minutes, {String? from}) async => [DateTime(2099, 6, 16, 10), DateTime(2099, 6, 16, 11)];
  @override
  Future<void> bookTrial({required List<TrialStudentDraft> students, required String teacherId, required DateTime startsAt, required int minutes}) async =>
      calls.add('book:${students.map((s) => s.name).join(',')}:$teacherId:$minutes');
  @override
  Future<void> rescheduleTrial(String trialId, {required String teacherId, required DateTime startsAt, required int minutes}) async => calls.add('retrial:$trialId');
  @override
  Future<void> cancelTrial(String trialId, String reason) async => calls.add('canceltrial:$trialId:$reason');
}

class _Info implements ChatInfoRepository {
  final calls = <String>[];
  @override
  Future<void> endPause(String pauseId) async => calls.add('endpause:$pauseId');
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError();
}

class _Lessons implements LessonRepository {
  @override
  Future<MakeupOffer> makeupSlots(String lessonId) async =>
      throw const AppError(AppErrorKind.validation, code: 'COMM.LESSON_STATE', serverMessage: 'Nothing is owed for this lesson.');
  @override
  dynamic noSuchMethod(Invocation i) => throw UnimplementedError();
}

const _desk = ScheduleActionAccess(desk: true, trialDesk: true);

/// Opens [open] from a button, so sheets sit on a real navigator.
Widget _host(FakeActions repo, {ScheduleActionAccess access = ScheduleActionAccess.none, Locale locale = const Locale('en'), double scale = 1, ThemeMode mode = ThemeMode.light, required Future<Object?> Function(BuildContext, WidgetRef) open, _Info? info, List<Override> extra = const []}) {
  return ProviderScope(
    overrides: [
      scheduleActionsRepositoryProvider.overrideWithValue(repo),
      scheduleActionAccessProvider.overrideWithValue(access),
      chatInfoRepositoryProvider.overrideWithValue(info ?? _Info()),
      lessonRepositoryProvider.overrideWithValue(_Lessons()),
      ...extra,
    ],
    child: MediaQuery(
      data: MediaQueryData(size: const Size(390, 844), textScaler: TextScaler.linear(scale)),
      child: MaterialApp(
        locale: locale,
        themeMode: mode,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        darkTheme: JawwidTheme.dark(isArabic: locale.languageCode == 'ar'),
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        supportedLocales: L10n.supportedLocales,
        home: Consumer(builder: (context, ref, _) => Scaffold(body: Center(child: TextButton(key: const ValueKey('open'), onPressed: () => open(context, ref), child: const Text('open'))))),
      ),
    ),
  );
}

Future<void> _pump(WidgetTester tester, Widget w) async {
  tester.view.physicalSize = const Size(390, 844) * 3;
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(w);
  await tester.tap(find.byKey(const ValueKey('open')));
  await tester.pumpAndSettle();
}

Widget _details(FakeActions repo, CalendarLesson l, {ScheduleActionAccess access = ScheduleActionAccess.none, Locale locale = const Locale('en'), double scale = 1, ThemeMode mode = ThemeMode.light}) =>
    _host(repo, access: access, locale: locale, scale: scale, mode: mode, open: (c, _) => showScheduleLessonDetails(c, l, teacherName: 'Own Teacher'));

bool _has(String key) => find.byKey(ValueKey(key)).evaluate().isNotEmpty;

void main() {
  group('buttons come from the server answers, never a role', () {
    testWidgets('an own student the server lets me edit: move and pause, and nothing of the desk', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(canEdit: true)));
      expect(_has('mga-move'), isTrue);
      expect(_has('mga-pause'), isTrue);
      for (final k in ['mga-cancel', 'mga-teacher-absent', 'mga-days-off', 'mga-trial-move', 'mga-return', 'mga-makeup']) {
        expect(_has(k), isFalse, reason: k);
      }
    });

    testWidgets('the desk (the server said lessonManager) also gets cancel and the teacher leave', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(canEdit: true), access: _desk));
      expect(_has('mga-cancel'), isTrue);
      expect(_has('mga-days-off'), isTrue);
      // A future lesson has not started: no "teacher absent" yet.
      expect(_has('mga-teacher-absent'), isFalse);
    });

    testWidgets('canEdit false offers nothing, even to the desk', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(canEdit: false), access: _desk));
      for (final k in ['mga-move', 'mga-pause', 'mga-cancel', 'mga-days-off']) {
        expect(_has(k), isFalse, reason: k);
      }
    });

    testWidgets('a student at another supervisor offers nothing', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(anonymous: true), access: _desk));
      for (final k in ['mga-move', 'mga-pause', 'mga-cancel', 'mga-days-off', 'mga-postpone']) {
        expect(_has(k), isFalse, reason: k);
      }
    });

    testWidgets('a lesson that is over cannot be moved, paused or cancelled', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(year: 2020, canEdit: true), access: _desk));
      for (final k in ['mga-move', 'mga-pause', 'mga-cancel']) {
        expect(_has(k), isFalse, reason: k);
      }
    });

    testWidgets('a trial: move and cancel the trial only (Sales), never a paid lesson move', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(kind: 'trial', canEdit: true)));
      expect(_has('mga-trial-move'), isTrue);
      expect(_has('mga-trial-cancel'), isTrue);
      expect(_has('mga-move'), isFalse);
      expect(_has('mga-pause'), isFalse);
    });

    testWidgets('an active pause offers return now, not another pause', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(canEdit: true, pause: {'id': 'p1', 'active': true, 'returnOn': '2099-07-01'})));
      expect(_has('mga-return'), isTrue);
      expect(_has('mga-pause'), isFalse);
    });

    testWidgets('a lesson that owes a make-up offers it; the server refusal is said as sent', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(year: 2020, canEdit: true, outcome: 'student_apology')));
      await tester.tap(find.byKey(const ValueKey('mga-makeup')));
      await tester.pumpAndSettle();
      expect(find.text('Nothing is owed for this lesson.'), findsOneWidget);
    });
  });

  group('move one lesson', () {
    final at = DateTime(2099, 6, 16, 10);
    MoveSlotsOffer offer({String? refusal}) => MoveSlotsOffer(startsAt: DateTime(2099, 6, 15, 16), durationMinutes: 30, slots: [at, DateTime(2099, 6, 16, 11)], refusal: refusal);

    testWidgets('picks a time, shows the summary, saves', (tester) async {
      final repo = FakeActions()..offer = offer();
      await _pump(tester, _details(repo, _lesson(canEdit: true)));
      await tester.tap(find.byKey(const ValueKey('mga-move')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('move-time-${at.toUtc().toIso8601String()}')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('mga-summary')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['move:les1']);
      expect(find.byKey(const ValueKey('mga-move')), findsNothing, reason: 'the details closed after the change');
    });

    testWidgets("the server's own refusal is shown and the form stays open", (tester) async {
      final repo = FakeActions()
        ..offer = offer()
        ..moveError = const AppError(AppErrorKind.validation, code: 'COMM.LESSON_STATE', serverMessage: 'The family has already moved this lesson once.');
      await _pump(tester, _details(repo, _lesson(canEdit: true)));
      await tester.tap(find.byKey(const ValueKey('mga-move')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('move-time-${at.toUtc().toIso8601String()}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(find.text('The family has already moved this lesson once.'), findsOneWidget);
      expect(find.byKey(const ValueKey('mga-submit')), findsOneWidget, reason: 'still open');
    });

    testWidgets('a lesson the server will not move says why', (tester) async {
      final repo = FakeActions()..offer = offer(refusal: 'family_monthly_limit');
      await _pump(tester, _details(repo, _lesson(canEdit: true)));
      await tester.tap(find.byKey(const ValueKey('mga-move')));
      await tester.pumpAndSettle();
      expect(find.text("The family has used this month's moves."), findsOneWidget);
      expect(find.byKey(const ValueKey('mga-submit')), findsNothing);
    });
  });

  group('cancel and the teacher absence', () {
    testWidgets('the reason is required; a refusal keeps the text; success sends it', (tester) async {
      final repo = FakeActions()..cancelError = const AppError(AppErrorKind.forbidden, code: 'COMM.LESSON_DENIED', serverMessage: 'supervisor may not record cancel on a lesson');
      await _pump(tester, _host(repo, open: (c, _) => showCancelLessonSheet(c, lessonId: 'les1', name: 'Child One')));
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Write the reason.'), findsOneWidget);
      expect(repo.calls, isEmpty);
      await tester.enterText(find.byKey(const ValueKey('mga-reason')), 'Teacher is ill');
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(find.text('supervisor may not record cancel on a lesson'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'Teacher is ill'), findsOneWidget, reason: 'the form stays open with its text');
      repo.cancelError = null;
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls.last, 'cancel:les1:Teacher is ill');
    });

    testWidgets('teacher absence needs its note', (tester) async {
      final repo = FakeActions();
      await _pump(tester, _host(repo, open: (c, _) => showTeacherAbsentSheet(c, lessonId: 'les1', name: 'Child One')));
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(find.text('Write a note.'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('mga-reason')), 'Did not join');
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['noshow:les1:Did not join']);
    });
  });

  testWidgets('return now ends the pause through the pause endpoint', (tester) async {
    final info = _Info();
    await _pump(tester, _host(FakeActions(), info: info, open: (c, _) => showReturnNowSheet(c, pauseId: 'p1', name: 'Child One')));
    await tester.tap(find.byKey(const ValueKey('mga-submit')));
    await tester.pumpAndSettle();
    expect(info.calls, ['endpause:p1']);
  });

  testWidgets('a teacher leave: listed, a day off ends with "return", and one is added', (tester) async {
    final repo = FakeActions();
    await _pump(tester, _host(repo, open: (c, _) => showDaysOffSheet(c, teacherId: 't1', teacherName: 'Own Teacher')));
    expect(find.text('travel'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('mga-dayoff-return-2099-06-20')));
    await tester.pumpAndSettle();
    expect(repo.calls, ['rmoff:2099-06-20']);
    expect(find.text('No days off are recorded.'), findsOneWidget);
  });

  testWidgets('a teacher leave: a new day off is sent for the chosen day', (tester) async {
    final repo = FakeActions();
    await _pump(tester, _host(repo, open: (c, _) => showDaysOffSheet(c, teacherId: 't1', teacherName: 'Own Teacher')));
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('mga-dayoff-add'))).onPressed, isNull, reason: 'a day is needed first');
    await tester.tap(find.byKey(const ValueKey('mga-dayoff-pick')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('mga-dayoff-add')));
    await tester.pumpAndSettle();
    expect(repo.calls.single, startsWith('addoff:'));
  });

  group('a group lesson (PD-94)', () {
    testWidgets('postpone and substitute only when the server says canManage; students are listed', (tester) async {
      final repo = FakeActions();
      await _pump(tester, _details(repo, _lesson(group: true, canEdit: true)));
      expect(find.text('Kid A'), findsOneWidget);
      expect(_has('mga-postpone'), isTrue);
      expect(_has('mga-move'), isFalse);
      expect(_has('mga-pause'), isFalse);
      await tester.tap(find.byKey(const ValueKey('mga-substitute')));
      await tester.pumpAndSettle();
      expect(find.text('Backup Teacher'), findsOneWidget, reason: 'the suggested substitute is preselected');
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['sub:les1:t9']);
    });

    testWidgets('no buttons when the server does not allow the viewer', (tester) async {
      final repo = FakeActions()..group0 = const GroupLessonInfo(name: 'Group A', students: [(name: 'Kid A', present: null)], canManage: false);
      await _pump(tester, _details(repo, _lesson(group: true, canEdit: true)));
      expect(find.text('Kid A'), findsOneWidget);
      expect(_has('mga-postpone'), isFalse);
      expect(_has('mga-substitute'), isFalse);
    });

    testWidgets('postpone is one tap', (tester) async {
      final repo = FakeActions();
      await _pump(tester, _details(repo, _lesson(group: true, canEdit: true)));
      await tester.tap(find.byKey(const ValueKey('mga-postpone')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['postpone:les1']);
    });
  });

  group('trials', () {
    testWidgets('book: the names are required, then one trial is booked', (tester) async {
      final repo = FakeActions();
      await _pump(tester, _host(repo, access: _desk, open: (c, _) => showBookTrialSheet(c)));
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(find.text("Write the student's name."), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('mga-student-name-0')), 'Prospect One');
      await tester.tap(find.byKey(const ValueKey('mga-trial-teacher')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Own Teacher').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(ValueKey('trial-time-${DateTime(2099, 6, 16, 10).toUtc().toIso8601String()}')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['book:Prospect One:t1:30']);
    });

    testWidgets('cancel the trial asks for a reason', (tester) async {
      final repo = FakeActions();
      await _pump(tester, _host(repo, open: (c, _) => showCancelTrialSheet(c, trialId: 'tr1', name: 'Prospect')));
      await tester.enterText(find.byKey(const ValueKey('mga-reason')), 'Family asked');
      await tester.tap(find.byKey(const ValueKey('mga-submit')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['canceltrial:tr1:Family asked']);
    });
  });

  for (final cfg in [('arabic light', const Locale('ar'), ThemeMode.light, 1.0), ('arabic dark large text', const Locale('ar'), ThemeMode.dark, 1.6), ('english large text', const Locale('en'), ThemeMode.light, 1.6)]) {
    testWidgets('no overflow with every action drawn: ${cfg.$1}', (tester) async {
      await _pump(tester, _details(FakeActions(), _lesson(canEdit: true), access: _desk, locale: cfg.$2, mode: cfg.$3, scale: cfg.$4));
      expect(tester.takeException(), isNull);
      expect(_has('mga-move'), isTrue);
      await tester.scrollUntilVisible(find.byKey(const ValueKey('mga-days-off')), 100, scrollable: find.byType(Scrollable).last);
      expect(tester.takeException(), isNull);
    });
  }
}
