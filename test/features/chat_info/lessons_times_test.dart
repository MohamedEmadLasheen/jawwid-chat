import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/features/chat_info/presentation/group_times_sheet.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'chat_info_kit.dart';

PanelLesson _lesson(String id, {bool length = false, bool undo = false, bool count = false, bool notCount = false, bool rewrite = false, String state = 'upcoming'}) => PanelLesson(
      id: id,
      startsAt: DateTime.now().add(const Duration(days: 2)),
      state: state,
      mayChangeLength: length,
      mayUndoLength: undo,
      mayCount: count,
      mayNotCount: notCount,
      mayRewrite: rewrite,
    );

LessonPanel _panel({bool canAct = true, PanelPause? pause, List<PanelLesson> lessons = const []}) => LessonPanel(
      canAct: canAct,
      children: [
        PanelChild(
          learnerId: 'c1',
          learnerName: 'Sara',
          lessonsIncluded: 20,
          lessonsUsed: 5,
          lessonsLeft: 15,
          endsOn: '2027-03-01',
          packageState: 'open',
          pause: pause,
          apologiesUsed: 1,
          apologyAllowance: 2,
          lessons: lessons,
        ),
      ],
    );

Future<void> _open(WidgetTester tester, FakeInfoRepo info) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(infoHarness(user: operationsManagerUser, info: info, child: const ChatInfoScreen(conversationId: 'g1')));
  await tester.pumpAndSettle();
}

void main() {
  group('3.6 each child\'s package, lessons and apologies', () {
    testWidgets('shows the package, what is left, the end day and the apologies', (tester) async {
      await _open(tester, FakeInfoRepo(panel: _panel()));
      expect(find.byKey(const ValueKey('ci-package-c1')), findsOneWidget);
      expect(find.byKey(const ValueKey('ci-apologies-c1')), findsOneWidget);
      expect(find.textContaining('15'), findsWidgets);
    });

    testWidgets('no pause button when the server says the viewer may not act (canAct false)', (tester) async {
      await _open(tester, FakeInfoRepo(panel: _panel(canAct: false)));
      expect(find.byKey(const ValueKey('ci-pause-open-c1')), findsNothing);
    });

    testWidgets('pause: the dates are checked, then the server gets one request with the reason and dates', (tester) async {
      final info = FakeInfoRepo(panel: _panel());
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-pause-open-c1')));
      await tester.tap(find.byKey(const ValueKey('ci-pause-open-c1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-pause-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty, reason: 'no return date, nothing is sent');
      await tester.tap(find.byKey(const ValueKey('ci-pause-until')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(DatePickerDialog), matching: find.byType(TextButton)).last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-pause-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['pause:c1']);
      final body = info.lastBody! as Map;
      expect(body['reason'], 'exams');
      expect(body['returnOn'], isNot(body['startsOn']));
    });

    testWidgets('a paused package offers to end the pause, and says the server\'s refusal', (tester) async {
      final info = FakeInfoRepo(
        panel: _panel(pause: const PanelPause(id: 'p9', startsOn: '2027-01-01', returnOn: '2027-01-20', active: true)),
        refuseWith: const AppError(AppErrorKind.forbidden, serverMessage: 'Only the supervisor may end it.'),
      );
      await _open(tester, info);
      expect(find.byKey(const ValueKey('ci-pause-c1')), findsOneWidget);
      expect(find.byKey(const ValueKey('ci-pause-open-c1')), findsNothing);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-pause-end-c1')));
      await tester.tap(find.byKey(const ValueKey('ci-pause-end-c1')));
      await tester.pumpAndSettle();
      expect(info.calls, ['endPause:p9']);
      expect(find.text('Only the supervisor may end it.'), findsOneWidget);
    });

    testWidgets('change the length: the server says merge is not possible and why; extend sends minutes and scope', (tester) async {
      final info = FakeInfoRepo(
        panel: _panel(lessons: [_lesson('L1', length: true)]),
        lengthOpts: const LengthOptions(
          minutes: 30,
          minMinutes: 15,
          maxMinutes: 120,
          mergeAvailable: false,
          mergeRefusal: 'The next lesson is outside this package.',
          extendAvailable: true,
        ),
      );
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-lesson-actions-L1')));
      await tester.tap(find.byKey(const ValueKey('ci-lesson-actions-L1')));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('مدة الحصة').last);
      await tester.pumpAndSettle();
      expect(find.text('The next lesson is outside this package.'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('ci-length-minutes')), '30');
      await tester.tap(find.byKey(const ValueKey('ci-length-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty, reason: 'the same length is not a change');
      await tester.enterText(find.byKey(const ValueKey('ci-length-minutes')), '60');
      await tester.tap(find.byKey(const ValueKey('ci-length-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['length:L1']);
      expect((info.lastBody! as Map)['mode'], 'extend');
      expect((info.lastBody! as Map)['minutes'], 60);
      expect((info.lastBody! as Map)['scope'], 'this');
    });

    testWidgets('change how a lesson counts: a reason is required, then the ruling is sent', (tester) async {
      final info = FakeInfoRepo(
        panel: _panel(lessons: [_lesson('L2', notCount: true, state: 'counted')]),
        reasons: const [CountingReason(code: 'teacher_fault', labelAr: 'خطأ المعلم', labelEn: 'Teacher fault')],
      );
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-lesson-actions-L2')));
      await tester.tap(find.byKey(const ValueKey('ci-lesson-actions-L2')));
      await tester.pumpAndSettle();
      await tester.tap(find.textContaining('عدم احتساب').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-count-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);
      await tester.tap(find.byKey(const ValueKey('ci-count-reason')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('خطأ المعلم').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-count-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['decide:L2']);
      expect((info.lastBody! as Map)['action'], 'not_count');
      expect((info.lastBody! as Map)['reasonCode'], 'teacher_fault');
    });
  });

  group('3.6 change lesson times from inside the group (PD-102)', () {
    const sara = TimesUnit(learnerId: 'c1', learnerName: 'Sara', subjectName: 'Quran', times: [WeeklyTime(1, '16:00')], durationMinutes: 30);
    const saraMath = TimesUnit(learnerId: 'c1', learnerName: 'Sara', subjectId: 's2', subjectName: 'Math', times: [WeeklyTime(1, '16:15')], durationMinutes: 30);
    const omar = TimesUnit(learnerId: 'c2', learnerName: 'Omar', subjectName: 'Quran', times: [WeeklyTime(3, '17:00')], durationMinutes: 45);

    test('clash: two subjects of one child that overlap are found; different children never clash', () {
      final clash = findClash([
        (unit: sara, times: sara.times, duration: 30),
        (unit: saraMath, times: saraMath.times, duration: 30),
      ]);
      expect(clash, isNotNull);
      expect(clash!.subjectA, 'Quran');
      expect(findClash([(unit: sara, times: sara.times, duration: 30), (unit: omar, times: const [WeeklyTime(1, '16:00')], duration: 30)]), isNull);
      expect(findClash([(unit: sara, times: sara.times, duration: 15), (unit: saraMath, times: saraMath.times, duration: 30)]), isNull, reason: '16:00 + 15 minutes ends before 16:15');
    });

    Future<FakeInfoRepo> openTimes(WidgetTester tester, {List<TimesUnit> units = const [sara, omar], AppError? refuse}) async {
      final info = FakeInfoRepo(units: units, refuseWith: refuse);
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-change-times')));
      await tester.tap(find.byKey(const ValueKey('ci-change-times')));
      await tester.pumpAndSettle();
      return info;
    }

    testWidgets('nothing ticked: nothing is sent; tick one child and a subject saves with the chosen start day', (tester) async {
      final info = await openTimes(tester);
      await tester.tap(find.byKey(const ValueKey('ci-times-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);

      await tester.tap(find.byKey(const ValueKey('ci-times-tick-c2:')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ci-times-duration-c2:')), '60');
      await tester.ensureVisible(find.byKey(const ValueKey('ci-times-from')));
      await tester.tap(find.byKey(const ValueKey('ci-times-from')));
      await tester.pumpAndSettle();
      await tester.tap(find.descendant(of: find.byType(DatePickerDialog), matching: find.byType(TextButton)).last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('ci-times-save')));
      await tester.tap(find.byKey(const ValueKey('ci-times-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['times']);
      final items = info.lastBody! as List;
      expect(items, hasLength(1), reason: 'only what was ticked is sent');
      expect((items.single as Map)['learnerId'], 'c2');
      expect((items.single as Map)['times'], ['3 17:00']);
      expect((items.single as Map)['duration'], 60);
      expect((items.single as Map)['from'], isNotNull);
    });

    testWidgets('a clash between two subjects of one child blocks saving and names them', (tester) async {
      final info = await openTimes(tester, units: const [sara, saraMath]);
      await tester.tap(find.byKey(const ValueKey('ci-times-tick-c1:')));
      await tester.pumpAndSettle();
      expect(find.textContaining('يتعارض'), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-times-save')));
      await tester.tap(find.byKey(const ValueKey('ci-times-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);
    });

    testWidgets('a single child and subject needs no ticking; a row without a time is refused', (tester) async {
      final info = await openTimes(tester, units: const [sara]);
      expect(find.byKey(const ValueKey('ci-times-tick-c1:')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('ci-times-add-c1:')));
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('ci-times-save')));
      await tester.tap(find.byKey(const ValueKey('ci-times-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);
      expect(find.byKey(const ValueKey('ci-times-row-c1:-1')), findsOneWidget);
    });

    testWidgets('the server\'s refusal is shown as it words it', (tester) async {
      final info = await openTimes(tester, units: const [sara], refuse: const AppError(AppErrorKind.forbidden, serverMessage: 'Not your learner.'));
      await tester.ensureVisible(find.byKey(const ValueKey('ci-times-save')));
      await tester.tap(find.byKey(const ValueKey('ci-times-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['times']);
      expect(find.text('Not your learner.'), findsOneWidget);
    });

    testWidgets('an account the server does not identify as management is offered no times button', (tester) async {
      tester.view.physicalSize = const Size(390 * 3, 844 * 3);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(infoHarness(
        user: const AuthUser(id: 'x', displayName: 'X', role: UserRole.sales),
        info: FakeInfoRepo(units: const [sara]),
        child: const ChatInfoScreen(conversationId: 'g1'),
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ci-change-times')), findsNothing);
    });
  });
}
