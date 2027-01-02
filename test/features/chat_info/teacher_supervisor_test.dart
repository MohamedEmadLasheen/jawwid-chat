import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/shared/models/auth.dart';

import 'chat_info_kit.dart';

const _mona = TeacherCandidate(id: 't2', name: 'Mona');
const _suspended = TeacherCandidate(id: 't3', name: 'Huda', suspendedUntil: '2027-02-01');

TeacherPreview _preview({bool busy = false, String? locked, List<({String id, String name})> teachers = const []}) => TeacherPreview(
      toTeacherName: 'Mona',
      locked: locked,
      groupTeachers: teachers,
      learners: [
        PreviewLearner(
          id: 'c1',
          name: 'Sara',
          fromTeacherName: 'Nour',
          futureLessons: 6,
          slots: [
            PreviewSlot(weekday: 1, start: '16:00', nextStartsAt: '2027-01-04T13:00:00Z', free: true, keptAs: const WeeklyTime(1, '16:00')),
            PreviewSlot(weekday: 3, start: '17:00', nextStartsAt: '2027-01-06T14:00:00Z', free: !busy),
          ],
        ),
      ],
    );

Future<void> _open(WidgetTester tester, FakeInfoRepo info, {AuthUser? user}) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  // A fresh scope each time: one test may open the screen as several accounts.
  await tester.pumpWidget(const SizedBox());
  await tester.pumpWidget(infoHarness(user: user ?? operationsManagerUser, info: info, child: const ChatInfoScreen(conversationId: 'g1')));
  await tester.pumpAndSettle();
}

Future<void> _openTeacher(WidgetTester tester, FakeInfoRepo info) async {
  await _open(tester, info);
  await tester.ensureVisible(find.byKey(const ValueKey('ci-change-teacher')));
  await tester.tap(find.byKey(const ValueKey('ci-change-teacher')));
  await tester.pumpAndSettle();
}

Future<void> _pickTeacher(WidgetTester tester, String name) async {
  await tester.tap(find.byKey(const ValueKey('ci-teacher-to')));
  await tester.pumpAndSettle();
  await tester.tap(find.text(name).last);
  await tester.pumpAndSettle();
}

void main() {
  group('3.6 change the teacher (PD-31)', () {
    testWidgets('offered to the super admin, Operations and the Teachers department; not to Sales members', (tester) async {
      await _open(tester, FakeInfoRepo(), user: salesMemberUser);
      expect(find.byKey(const ValueKey('ci-change-teacher')), findsNothing);
    });

    testWidgets('offered by the server facts: lessonManager (Teachers department) and the super admin', (tester) async {
      await _open(tester, FakeInfoRepo(), user: management(staffRole: 'admin', access: const StaffAccess(lessonManager: true)));
      expect(find.byKey(const ValueKey('ci-change-teacher')), findsOneWidget);
      await _open(tester, FakeInfoRepo(), user: superAdminUser);
      expect(find.byKey(const ValueKey('ci-change-teacher')), findsOneWidget);
    });

    testWidgets('all times free: confirm sends the new teacher, the reason and no slots', (tester) async {
      final info = FakeInfoRepo(candidates: const [_mona, _suspended], preview: _preview());
      await _openTeacher(tester, info);
      await _pickTeacher(tester, 'Mona');
      expect(find.byKey(const ValueKey('ci-teacher-child-c1')), findsOneWidget);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect(info.calls, ['teacher:g1']);
      final body = info.lastBody! as Map;
      expect(body['to'], 't2');
      expect(body['reason'], 'family_request');
      expect(body['slots'], isEmpty);
    });

    testWidgets('a busy time must be replaced before confirm; the whole new weekly set is then sent', (tester) async {
      final info = FakeInfoRepo(
        candidates: const [_mona],
        preview: _preview(busy: true),
        options: const [
          ScheduleOption(weekday: 4, start: '17:00', nextStartsAt: '2027-01-07T14:00:00Z'),
          ScheduleOption(weekday: 1, start: '16:00', nextStartsAt: '2027-01-04T13:00:00Z'),
        ],
      );
      await _openTeacher(tester, info);
      await _pickTeacher(tester, 'Mona');
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty, reason: 'a busy time has no replacement yet');

      await tester.tap(find.descendant(of: find.byKey(const ValueKey('ci-teacher-slot-c1-1')), matching: find.byType(TextButton)));
      await tester.pumpAndSettle();
      // The kept Monday 16:00 is not offered again as a replacement.
      expect(find.byType(ListTile), findsWidgets);
      await tester.tap(find.byType(ListTile).last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect(info.calls, ['teacher:g1']);
      expect(((info.lastBody! as Map)['slots'] as Map)['c1'], ['1 16:00', '4 17:00']);
    });

    testWidgets('a suspended teacher cannot be chosen; locked children say so and cannot be moved', (tester) async {
      final info = FakeInfoRepo(candidates: const [_mona, _suspended], preview: _preview(locked: 'balance'));
      await _openTeacher(tester, info);
      await tester.tap(find.byKey(const ValueKey('ci-teacher-to')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Huda').last);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ci-teacher-child-c1')), findsNothing, reason: 'no preview for a teacher who cannot be chosen');
      await tester.tap(find.text('Mona').last);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ci-teacher-child-c1')), findsNothing, reason: 'locked: no preview rows');
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);
    });

    testWidgets('a group with two teachers asks which one is replaced, then previews with that one', (tester) async {
      final info = FakeInfoRepo(
        candidates: const [_mona],
        preview: _preview(teachers: const [(id: 'tA', name: 'Nour'), (id: 'tB', name: 'Rana')]),
      );
      await _openTeacher(tester, info);
      await _pickTeacher(tester, 'Mona');
      expect(find.byKey(const ValueKey('ci-teacher-from')), findsOneWidget);
      expect(find.byKey(const ValueKey('ci-teacher-child-c1')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('ci-teacher-from')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Rana').last);
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect((info.lastBody! as Map)['from'], 'tB');
    });

    testWidgets('the server\'s refusal is shown as it words it', (tester) async {
      final info = FakeInfoRepo(
        candidates: const [_mona],
        preview: _preview(),
        refuseWith: const AppError(AppErrorKind.forbidden, serverMessage: 'Outside your scope.'),
      );
      await _openTeacher(tester, info);
      await _pickTeacher(tester, 'Mona');
      await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Outside your scope.'), findsOneWidget);
    });
  });

  group('3.6 change the supervisor (PD-24)', () {
    const convo = InfoConversation(id: 'g1', type: 'student_group', supervisorId: 'sup1', supervisorName: 'Layla');
    const others = [SupervisorOption(id: 'sup1', name: 'Layla', learnerCount: 12), SupervisorOption(id: 'sup2', name: 'Huda', learnerCount: 8)];

    testWidgets('offered to the super admin and the Operations manager only', (tester) async {
      await _open(tester, FakeInfoRepo(convo: convo), user: supervisorUser);
      expect(find.byKey(const ValueKey('ci-change-supervisor')), findsNothing);
      await _open(tester, FakeInfoRepo(convo: convo), user: management(staffRole: 'manager', access: const StaffAccess(sales: true)));
      expect(find.byKey(const ValueKey('ci-change-supervisor')), findsNothing);
      await _open(tester, FakeInfoRepo(convo: convo), user: superAdminUser);
      expect(find.byKey(const ValueKey('ci-change-supervisor')), findsOneWidget);
      await _open(tester, FakeInfoRepo(convo: convo));
      expect(find.byKey(const ValueKey('ci-change-supervisor')), findsOneWidget);
      expect(find.byKey(const ValueKey('ci-supervisor-name')), findsOneWidget);
    });

    testWidgets('a new supervisor and a reason are both required; the current one is not offered', (tester) async {
      final info = FakeInfoRepo(convo: convo, supervisorOptions: others);
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-change-supervisor')));
      await tester.tap(find.byKey(const ValueKey('ci-change-supervisor')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-supervisor-save')));
      await tester.pumpAndSettle();
      expect(info.calls, isEmpty);
      await tester.tap(find.byKey(const ValueKey('ci-supervisor-to')));
      await tester.pumpAndSettle();
      expect(find.text('Layla').hitTestable(), findsNothing);
      await tester.tap(find.text('Huda').last);
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ci-supervisor-reason')), 'Workload');
      await tester.tap(find.byKey(const ValueKey('ci-supervisor-save')));
      await tester.pumpAndSettle();
      expect(info.calls, ['supervisor:g1']);
      expect(info.lastBody, {'to': 'sup2', 'reason': 'Workload'});
    });

    testWidgets('the server\'s refusal is shown as it words it', (tester) async {
      final info = FakeInfoRepo(
        convo: convo,
        supervisorOptions: others,
        refuseWith: const AppError(AppErrorKind.forbidden, serverMessage: 'Only the Operations manager.'),
      );
      await _open(tester, info);
      await tester.ensureVisible(find.byKey(const ValueKey('ci-change-supervisor')));
      await tester.tap(find.byKey(const ValueKey('ci-change-supervisor')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ci-supervisor-to')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Huda').last);
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('ci-supervisor-reason')), 'x');
      await tester.tap(find.byKey(const ValueKey('ci-supervisor-save')));
      await tester.pumpAndSettle();
      expect(find.text('Only the Operations manager.'), findsOneWidget);
    });
  });
}
