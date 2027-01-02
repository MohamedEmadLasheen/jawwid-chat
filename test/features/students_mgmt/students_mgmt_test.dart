import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/student_profile/presentation/student_profile_screen.dart';
import 'package:jawwid_chat/features/students_mgmt/application/students_mgmt_providers.dart';
import 'package:jawwid_chat/features/students_mgmt/application/students_route_rule.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart' show PreviewLearner, PreviewSlot, TeacherCandidate, TeacherPreview, WeeklyTime;
import 'package:jawwid_chat/features/chat_info/data/chat_info_repository.dart' show chatInfoRepositoryProvider;
import 'package:jawwid_chat/features/students_mgmt/data/students_mgmt_repository.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/mgmt_student_screen.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/subject_times_editor.dart' show clashWithOthers;
import 'package:jawwid_chat/features/students_mgmt/presentation/student_page_entry.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/students_list.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/management_kind.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import '../chat_info/chat_info_kit.dart' show FakeInfoRepo, ScriptedAuth, management, operationsManagerUser, parentUser, salesMemberUser, superAdminUser, supervisorUser;
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/shared/models/auth.dart';

/// Made-up data only.
class FakeStudents implements StudentsMgmtRepository {
  FakeStudents({this.student, this.sub, this.refuseProfile, this.refuseSub = false, this.refuseList, List<StudentRow>? rows, this.teachers = const [], this.supervisors = const []})
      : rows = rows ?? const [];

  MgmtStudent? student;
  StudentSubscription? sub;
  AppError? refuseProfile;
  bool refuseSub;
  AppError? refuseList;
  List<StudentRow> rows;
  List<NamedRef> teachers;
  List<NamedRef> supervisors;
  final queries = <StudentQuery>[];
  final profileCalls = <String>[];

  // Writes: every call is recorded; a refusal (the server's words) can be scripted. Nothing real is ever sent.
  final calls = <String>[];
  Object? lastBody;
  AppError? refuseWrite;
  TeacherPreview? preview;
  ActivePause? pause;
  bool pauseRefused = false;
  List<StudentSubjectRow>? subjectRows;
  CarriedOver? carried;

  void _w(String c, [Object? body]) {
    calls.add(c);
    lastBody = body;
    if (refuseWrite != null) throw refuseWrite!;
  }

  @override
  Future<TeacherPreview> teacherPreview(String learnerId, {required String toTeacherId}) async {
    calls.add('preview:$learnerId:$toTeacherId');
    return preview!;
  }

  @override
  Future<void> changeTeacher(String learnerId, {required String toTeacherId, required String reason, String? handoverNote, List<WeeklyTime> slots = const []}) async =>
      _w('transfer:$learnerId', {'to': toTeacherId, 'reason': reason, 'slots': slots.length});

  @override
  Future<ActivePause?> activePause(String learnerId) async {
    if (pauseRefused) throw const AppError(AppErrorKind.forbidden);
    return pause;
  }

  @override
  Future<void> setDates(String learnerId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async =>
      _w('dates:$learnerId', {'setBirth': setBirth, 'birth': birth, 'setJoined': setJoined, 'joined': joinedOn});
  @override
  Future<void> addSubscription(String learnerId, {required int lessons, required String reason, int? planMonths, String? startsOn}) async =>
      _w('addSub:$learnerId', {'lessons': lessons, 'reason': reason, 'plan': planMonths, 'startsOn': startsOn});
  @override
  Future<void> voidSubscription(String subscriptionId, String reason) async => _w('voidSub:$subscriptionId', reason);
  @override
  Future<void> grantException(String learnerId, {required String kind, required String reason, required String validUntil}) async =>
      _w('grant:$learnerId', {'kind': kind, 'reason': reason, 'until': validUntil});
  @override
  Future<void> revokeException(String exceptionId, String reason) async => _w('revoke:$exceptionId', reason);
  @override
  Future<void> extraLessons(String learnerId, {required int lessons, required String reason}) async => _w('extra:$learnerId', {'lessons': lessons, 'reason': reason});

  @override
  Future<List<StudentSubjectRow>> subjects(String learnerId) async {
    if (subjectRows == null) throw const AppError(AppErrorKind.forbidden);
    return subjectRows!;
  }

  @override
  Future<void> updateSubject(String subjectId, {String? teacherId, bool setSupervisor = false, String? supervisorId}) async =>
      _w('subject:$subjectId', {'teacher': teacherId, 'setSupervisor': setSupervisor, 'supervisor': supervisorId});
  @override
  Future<void> addSubjectPackage(String subjectId, {required int lessons, int? planMonths, String? startsOn, String? note, List<WeeklyTime>? times, int? durationMinutes}) async =>
      _w('subjectPackage:$subjectId', {'lessons': lessons, 'times': [for (final t in times ?? const <WeeklyTime>[]) '${t.weekday} ${t.time}'], 'minutes': durationMinutes});
  @override
  Future<void> addSubject(String learnerId, NewSubject subject) async => _w('addSubject:$learnerId', {
        'course': subject.courseId,
        'teacher': subject.teacherId,
        'supervisor': subject.supervisorId,
        'sameChat': subject.sameChat,
        'lessons': subject.lessons,
        'times': [for (final t in subject.times) '${t.weekday} ${t.time}'],
        'minutes': subject.durationMinutes,
      });
  @override
  Future<List<NamedRef>> courses() async => const [NamedRef(id: 'c-ar', name: 'Arabic course'), NamedRef(id: 'c-math', name: 'Math course')];
  @override
  Future<void> subjectExtraLessons(String subjectId, {required int lessons, required String reason}) async => _w('subjectExtra:$subjectId', {'lessons': lessons, 'reason': reason});

  @override
  Future<CarriedOver?> carriedOver(String learnerId) async {
    if (carried == null) throw const AppError(AppErrorKind.forbidden);
    return carried;
  }

  @override
  Future<void> carryOver(String learnerId, {required int total, required int completed, int? planMonths, bool confirmOver = false}) async =>
      _w('carry:$learnerId', {'total': total, 'completed': completed, 'plan': planMonths, 'over': confirmOver});
  @override
  Future<void> voidCarryOver(String learnerId, String reason) async => _w('voidCarry:$learnerId', reason);

  @override
  Future<MgmtStudent> profile(String learnerId) async {
    profileCalls.add(learnerId);
    if (refuseProfile != null) throw refuseProfile!;
    return student!;
  }

  @override
  Future<StudentSubscription?> subscription(String learnerId) async {
    if (refuseSub) throw const AppError(AppErrorKind.forbidden);
    return sub;
  }

  @override
  Future<StudentList> list(StudentQuery query) async {
    queries.add(query);
    if (refuseList != null) throw refuseList!;
    var r = rows;
    if (query.q.isNotEmpty) r = [for (final x in r) if (x.name.contains(query.q)) x];
    if (query.status != null) r = [for (final x in r) if (x.status == query.status) x];
    const size = 2; // a small page so "show more" is exercised
    final from = (query.page - 1) * size;
    final page = from >= r.length ? <StudentRow>[] : r.sublist(from, (from + size).clamp(0, r.length));
    return StudentList(page: query.page, limit: size, total: r.length, students: page, teachers: teachers, supervisors: supervisors);
  }
}

final _nextStart = DateTime.utc(2027, 1, 5, 14, 30);

MgmtStudent _student({String? teacher = 'Teacher One', bool schedule = true, List<StudentParent> parents = const [StudentParent(id: 'c1', name: 'Parent One')], String? birth}) => MgmtStudent(
      id: 'k1',
      name: 'Sara Test',
      age: 9,
      birthDate: birth,
      courseName: 'Tajweed',
      teacherId: teacher == null ? null : 't1',
      teacherName: teacher,
      familyName: 'Test Family',
      parents: parents,
      schedule: schedule ? [StudentSlot(weekday: 1, start: '16:30', durationMinutes: 30, timezone: 'Africa/Cairo', nextStartsAt: _nextStart, subjectName: 'Quran')] : const [],
    );

const _locked = StudentSubscription(
  state: 'locked',
  lessonsIncluded: 12,
  lessonsUsed: 12,
  lessonsLeft: 0,
  lockReasons: ['balance', 'overdue'],
  overdueLabel: 'Month 2',
  overdueDueDate: '2027-01-01',
  subscriptions: [LedgerLine(id: 's1', lessonsIncluded: 12, startsOn: '2026-10-01', voided: false)],
  exceptions: [ExceptionLine(id: 'x1', kind: 'both', reason: 'Awaiting transfer', validUntil: '2027-01-10', active: true)],
);

Widget _host(AuthUser user, FakeStudents repo, Widget home, {Locale locale = const Locale('ar'), bool dark = false, double scale = 1, GoRouter? router, FakeInfoRepo? info}) {
  final app = router != null
      ? MaterialApp.router(routerConfig: router, locale: locale, theme: dark ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar') : JawwidTheme.light(isArabic: locale.languageCode == 'ar'), supportedLocales: JawwidApp.supportedLocales, localizationsDelegates: _delegates, builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: w!))
      : MaterialApp(home: home, locale: locale, theme: dark ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar') : JawwidTheme.light(isArabic: locale.languageCode == 'ar'), supportedLocales: JawwidApp.supportedLocales, localizationsDelegates: _delegates, builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: w!));
  return ProviderScope(
    overrides: [
      authControllerProvider.overrideWith(() => ScriptedAuth(AuthAuthenticated(user))),
      currentRoleProvider.overrideWithValue(user.role),
      studentsMgmtRepositoryProvider.overrideWithValue(repo),
      studentPageEnabledProvider.overrideWithValue(true),
      if (info != null) chatInfoRepositoryProvider.overrideWithValue(info),
    ],
    child: app,
  );
}

const _delegates = [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate];

GoRouter _router(Widget first) => GoRouter(routes: [
      GoRoute(path: '/', builder: (_, _) => first),
      GoRoute(path: '/payments/parents/:id', builder: (_, s) => Scaffold(body: Text('file:${s.pathParameters['id']}'))),
      GoRoute(path: '/students/:id', builder: (_, s) => Scaffold(body: Text('student:${s.pathParameters['id']}'))),
    ]);

void main() {
  group('the student page', () {
    testWidgets('draws the masthead and overview from the server answers', (tester) async {
      final repo = FakeStudents(student: _student(birth: '2017-03-04'), sub: const StudentSubscription(state: 'open', lessonsIncluded: 12, lessonsUsed: 4, lessonsLeft: 8));
      await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k1')));
      await tester.pumpAndSettle();

      expect(find.text('Sara Test'), findsWidgets);
      expect(find.byKey(const ValueKey('sm-line')), findsOneWidget);
      expect(find.textContaining('Test Family'), findsOneWidget);
      expect(find.textContaining('Teacher One'), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-hl-left')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('sm-hl-left')), matching: find.text('8')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-hl-bought')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-hl-next')), findsOneWidget);
      // Nothing waits: the calm line, and the birth date the server sent.
      expect(find.byKey(const ValueKey('sm-calm')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-birth')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-joined')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-tab-subscription')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-tab-family')), findsOneWidget);
    });

    testWidgets('a tab exists only where the server answered: no subscription, no parents', (tester) async {
      final repo = FakeStudents(student: _student(parents: const []), refuseSub: true);
      await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-tab-overview')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-tab-schedule')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-tab-subscription')), findsNothing);
      expect(find.byKey(const ValueKey('sm-tab-family')), findsNothing);
      expect(find.byKey(const ValueKey('sm-hl-left')), findsNothing);
      // The birth date the server did not send is not drawn.
      expect(find.byKey(const ValueKey('sm-birth')), findsNothing);
    });

    testWidgets('a locked subscription, no teacher and no times are what needs attention, and each opens its tab', (tester) async {
      final repo = FakeStudents(student: _student(teacher: null, schedule: false), sub: _locked);
      await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-attn-sub')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-attn-teacher')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-attn-schedule')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-calm')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('sm-attn-sub')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-sub-state')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-reason-balance')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-reason-overdue')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-ledger-s1')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-exception-x1')), findsOneWidget);
    });

    testWidgets('the weekly times tab lists each slot', (tester) async {
      final repo = FakeStudents(student: _student());
      await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('sm-tab-schedule')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-slot-s0')), findsOneWidget);
      expect(find.text('16:30'), findsOneWidget);
    });

    testWidgets('a parent is drawn by name and opens the family file; no contact data', (tester) async {
      final repo = FakeStudents(student: _student());
      await tester.pumpWidget(_host(supervisorUser, repo, const SizedBox(), router: _router(const MgmtStudentScreen(learnerId: 'k1'))));
      await tester.pumpAndSettle();
      expect(find.text('Parent One'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('sm-open-file-c1')));
      await tester.pumpAndSettle();
      expect(find.text('file:c1'), findsOneWidget);
    });

    testWidgets("a refusal is shown in the server's own words", (tester) async {
      final repo = FakeStudents(refuseProfile: const AppError(AppErrorKind.forbidden, serverMessage: 'Not your student'));
      await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k9')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-refused')), findsOneWidget);
      expect(find.text('Not your student'), findsOneWidget);
    });

    for (final (name, locale, dark, scale) in [('English dark, large text', const Locale('en'), true, 2.0), ('Arabic light, large text', const Locale('ar'), false, 2.0), ('Arabic dark', const Locale('ar'), true, 1.0)]) {
      testWidgets('lays out without overflow: $name', (tester) async {
        tester.view.physicalSize = const Size(390, 2600);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final repo = FakeStudents(student: _student(teacher: null, schedule: false, birth: '2017-03-04'), sub: _locked);
        await tester.pumpWidget(_host(supervisorUser, repo, const MgmtStudentScreen(learnerId: 'k1'), locale: locale, dark: dark, scale: scale));
        await tester.pumpAndSettle();
        for (final t in ['subscription', 'schedule', 'family', 'overview']) {
          await tester.tap(find.byKey(ValueKey('sm-tab-$t')));
          await tester.pumpAndSettle();
        }
        expect(tester.takeException(), isNull);
      });
    }
  });

  group('the actions the web offers, each on the server\'s answer', () {
    Future<void> open(WidgetTester tester, AuthUser user, FakeStudents repo, {FakeInfoRepo? info, GoRouter? router, bool tall = true}) async {
      if (tall) {
        tester.view.physicalSize = const Size(390, 3000);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
      }
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(_host(user, repo, const MgmtStudentScreen(learnerId: 'k1'), info: info ?? FakeInfoRepo(), router: router));
      await tester.pumpAndSettle();
    }

    Future<void> tapKey(WidgetTester tester, String key) async {
      await tester.ensureVisible(find.byKey(ValueKey(key)));
      await tester.tap(find.byKey(ValueKey(key)));
      await tester.pumpAndSettle();
    }

    TeacherPreview freePreview() => const TeacherPreview(toTeacherName: 'Mona', locked: null, learners: [
          PreviewLearner(id: 'k1', name: 'Sara Test', slots: [PreviewSlot(weekday: 1, start: '16:00', nextStartsAt: '2027-01-04T13:00:00Z', free: true, keptAs: WeeklyTime(1, '16:00'))]),
        ]);

    group('change teacher (PD-31)', () {
      testWidgets('offered on the server facts (operations, Teachers department, super admin), not to a Sales member', (tester) async {
        await open(tester, salesMemberUser, FakeStudents(student: _student()));
        expect(find.byKey(const ValueKey('sm-change-teacher')), findsNothing);
        await open(tester, management(staffRole: 'admin', access: const StaffAccess(lessonManager: true)), FakeStudents(student: _student()));
        expect(find.byKey(const ValueKey('sm-change-teacher')), findsOneWidget);
        await open(tester, superAdminUser, FakeStudents(student: _student()));
        expect(find.byKey(const ValueKey('sm-change-teacher')), findsOneWidget);
      });

      testWidgets('not offered for a student with no teacher (nothing to change)', (tester) async {
        await open(tester, operationsManagerUser, FakeStudents(student: _student(teacher: null)));
        expect(find.byKey(const ValueKey('sm-change-teacher')), findsNothing);
      });

      testWidgets("reads the student's own preview and sends the student's own transfer, with the reason", (tester) async {
        final repo = FakeStudents(student: _student())..preview = freePreview();
        final info = FakeInfoRepo(candidates: const [TeacherCandidate(id: 't2', name: 'Mona')]);
        await open(tester, operationsManagerUser, repo, info: info);
        await tapKey(tester, 'sm-change-teacher');
        await tester.tap(find.byKey(const ValueKey('ci-teacher-to')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Mona').last);
        await tester.pumpAndSettle();
        expect(repo.calls, contains('preview:k1:t2'));
        await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
        await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
        await tester.pumpAndSettle();
        expect(repo.calls, contains('transfer:k1'));
        expect((repo.lastBody! as Map)['to'], 't2');
        expect((repo.lastBody! as Map)['reason'], 'family_request');
        // The group's own call is never made from the student page.
        expect(info.calls, isEmpty);
      });

      testWidgets("a refusal is shown in the server's own words and the sheet stays open", (tester) async {
        final repo = FakeStudents(student: _student())
          ..preview = freePreview()
          ..refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'Not in your scope');
        await open(tester, operationsManagerUser, repo, info: FakeInfoRepo(candidates: const [TeacherCandidate(id: 't2', name: 'Mona')]));
        await tapKey(tester, 'sm-change-teacher');
        await tester.tap(find.byKey(const ValueKey('ci-teacher-to')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Mona').last);
        await tester.pumpAndSettle();
        await tester.ensureVisible(find.byKey(const ValueKey('ci-teacher-confirm')));
        await tester.tap(find.byKey(const ValueKey('ci-teacher-confirm')));
        await tester.pumpAndSettle();
        expect(find.text('Not in your scope'), findsOneWidget);
      });
    });

    group('pause and return now', () {
      testWidgets('pause is offered only when the pause list answered and the student is not paused; the pause goes through the chat-info repository', (tester) async {
        final info = FakeInfoRepo();
        await open(tester, supervisorUser, FakeStudents(student: _student()), info: info);
        expect(find.byKey(const ValueKey('sm-pause')), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-return-now')), findsNothing);
        await tapKey(tester, 'sm-pause');
        await tester.tap(find.byKey(const ValueKey('ci-pause-until')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('OK').evaluate().isNotEmpty ? find.text('OK') : find.byType(TextButton).last);
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('ci-pause-save')));
        await tester.pumpAndSettle();
        expect(info.calls.single, 'pause:k1');
      });

      testWidgets('a viewer the pause list refuses sees neither button', (tester) async {
        await open(tester, supervisorUser, FakeStudents(student: _student())..pauseRefused = true);
        expect(find.byKey(const ValueKey('sm-pause')), findsNothing);
        expect(find.byKey(const ValueKey('sm-return-now')), findsNothing);
      });

      testWidgets('a paused student shows the return day and "return now" ends that pause', (tester) async {
        final info = FakeInfoRepo();
        await open(tester, supervisorUser, FakeStudents(student: _student())..pause = const ActivePause(id: 'p1', returnOn: '2027-02-01'), info: info);
        expect(find.byKey(const ValueKey('sm-paused-now')), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-pause')), findsNothing);
        await tapKey(tester, 'sm-return-now');
        await tapKey(tester, 'sm-return-save');
        expect(info.calls.single, 'endPause:p1');
      });
    });

    group('edit dates', () {
      testWidgets('offered only on canEditDates, and sends only what changed', (tester) async {
        await open(tester, supervisorUser, FakeStudents(student: _student(birth: '2017-03-04')));
        expect(find.byKey(const ValueKey('sm-edit-dates')), findsNothing);
        final repo = FakeStudents(student: MgmtStudent(id: 'k1', name: 'Sara Test', birthDate: '2017-03-04', joinedOn: null, canEditDates: true, teacherName: 'T', schedule: _student().schedule, parents: const []));
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-edit-dates');
        await tapKey(tester, 'sm-dates-birth-clear');
        await tapKey(tester, 'sm-dates-save');
        expect(repo.calls.single, 'dates:k1');
        expect(repo.lastBody, {'setBirth': true, 'birth': null, 'setJoined': false, 'joined': null});
      });

      testWidgets('nothing changed sends nothing', (tester) async {
        final repo = FakeStudents(student: MgmtStudent(id: 'k1', name: 'Sara Test', birthDate: '2017-03-04', canEditDates: true, teacherName: 'T', schedule: _student().schedule));
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-edit-dates');
        await tapKey(tester, 'sm-dates-save');
        expect(repo.calls, isEmpty);
      });
    });

    group('subscription writes (PD-30), on the server flags', () {
      const base = StudentSubscription(
        state: 'open',
        lessonsIncluded: 12,
        lessonsUsed: 2,
        lessonsLeft: 10,
        subscriptions: [LedgerLine(id: 's1', lessonsIncluded: 12, startsOn: '2026-10-01'), LedgerLine(id: 's2', lessonsIncluded: 4, startsOn: '2026-08-01', voided: true)],
        exceptions: [ExceptionLine(id: 'x1', kind: 'both', reason: 'Awaiting transfer', validUntil: '2027-01-10', active: true)],
      );
      const all = StudentSubscription(
        state: 'open',
        lessonsIncluded: 12,
        lessonsUsed: 2,
        lessonsLeft: 10,
        canRecord: true,
        canAddSubscription: true,
        canGrantException: true,
        canGrantExtraLessons: true,
        subscriptions: [LedgerLine(id: 's1', lessonsIncluded: 12, startsOn: '2026-10-01'), LedgerLine(id: 's2', lessonsIncluded: 4, startsOn: '2026-08-01', voided: true)],
        exceptions: [ExceptionLine(id: 'x1', kind: 'both', reason: 'Awaiting transfer', validUntil: '2027-01-10', active: true)],
      );

      Future<FakeStudents> subTab(WidgetTester tester, StudentSubscription sub) async {
        final repo = FakeStudents(student: _student(), sub: sub);
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        return repo;
      }

      testWidgets('with no flags there is no write button at all', (tester) async {
        await subTab(tester, base);
        for (final k in ['sm-add-subscription', 'sm-void-s1', 'sm-grant-exception', 'sm-extra-lessons', 'sm-revoke-x1']) {
          expect(find.byKey(ValueKey(k)), findsNothing, reason: k);
        }
      });

      testWidgets('each flag offers exactly its buttons (void only on a live row)', (tester) async {
        await subTab(tester, all);
        for (final k in ['sm-add-subscription', 'sm-void-s1', 'sm-grant-exception', 'sm-extra-lessons', 'sm-revoke-x1']) {
          expect(find.byKey(ValueKey(k)), findsOneWidget, reason: k);
        }
        expect(find.byKey(const ValueKey('sm-void-s2')), findsNothing);
      });

      testWidgets('add subscription sends lessons and reason; an empty reason is not sent', (tester) async {
        final repo = await subTab(tester, all);
        await tapKey(tester, 'sm-add-subscription');
        await tester.enterText(find.byKey(const ValueKey('sm-add-sub-lessons')), '8');
        await tapKey(tester, 'sm-add-sub-save');
        expect(repo.calls, isEmpty);
        await tester.enterText(find.byKey(const ValueKey('sm-add-sub-reason')), 'Free lessons');
        await tapKey(tester, 'sm-add-sub-save');
        expect(repo.calls.single, 'addSub:k1');
        expect((repo.lastBody! as Map)['lessons'], 8);
      });

      testWidgets("a refusal on a write is the server's own words and the sheet stays", (tester) async {
        final repo = await subTab(tester, all);
        repo.refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'Only the super admin may void');
        await tapKey(tester, 'sm-void-s1');
        await tester.enterText(find.byKey(const ValueKey('sm-reason-field')), 'Entered twice');
        await tapKey(tester, 'sm-reason-save');
        expect(find.text('Only the super admin may void'), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-reason-save')), findsOneWidget);
      });

      testWidgets('void and revoke need a reason and send it', (tester) async {
        final repo = await subTab(tester, all);
        await tapKey(tester, 'sm-void-s1');
        await tapKey(tester, 'sm-reason-save');
        expect(repo.calls, isEmpty);
        await tester.enterText(find.byKey(const ValueKey('sm-reason-field')), 'Entered twice');
        await tapKey(tester, 'sm-reason-save');
        expect(repo.calls.single, 'voidSub:s1');
        expect(repo.lastBody, 'Entered twice');
        repo.calls.clear();
        await tapKey(tester, 'sm-revoke-x1');
        await tester.enterText(find.byKey(const ValueKey('sm-reason-field')), 'Paid');
        await tapKey(tester, 'sm-reason-save');
        expect(repo.calls.single, 'revoke:x1');
      });

      testWidgets('exceptional lessons: 1 to 100 and a reason', (tester) async {
        final repo = await subTab(tester, all);
        await tapKey(tester, 'sm-extra-lessons');
        await tester.enterText(find.byKey(const ValueKey('sm-extra-lessons')), '101');
        await tester.enterText(find.byKey(const ValueKey('sm-extra-reason')), 'Exam week');
        await tapKey(tester, 'sm-extra-save');
        expect(repo.calls, isEmpty);
        await tester.enterText(find.byKey(const ValueKey('sm-extra-lessons')), '3');
        await tapKey(tester, 'sm-extra-save');
        expect(repo.calls.single, 'extra:k1');
        expect(repo.lastBody, {'lessons': 3, 'reason': 'Exam week'});
      });
    });

    group('subjects (PD-97) and the carried-over package (PD-42)', () {
      const sub = StudentSubscription(state: 'open', lessonsIncluded: 12, canAddSubscription: true, canGrantExtraLessons: true);
      final subjects = [
        const StudentSubjectRow(id: 'p', isPrimary: true, courseName: 'Quran', teacherName: 'Teacher One', included: 12, used: 2, left: 10, packageState: 'open', times: [WeeklyTime(1, '16:00')]),
        const StudentSubjectRow(id: 'a', isPrimary: false, courseName: 'Arabic', teacherId: 't3', teacherName: 'Teacher Three', packageState: 'none', extrasLeft: 2, times: [WeeklyTime(3, '17:00')]),
        const StudentSubjectRow(id: 'b', isPrimary: false, courseName: 'Math', teacherName: 'Teacher Four'),
      ];

      testWidgets('subjects are listed main first; actions only on added subjects, on the flags; no times: "set the times"', (tester) async {
        final repo = FakeStudents(student: _student(), sub: sub)..subjectRows = subjects;
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-subject-p')), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-subject-package-p')), findsNothing);
        expect(find.byKey(const ValueKey('sm-subject-package-a')), findsOneWidget);
        // A subject with no weekly times gets the button too: "Set the times" (a package is saved with its times).
        expect(find.byKey(const ValueKey('sm-subject-package-b')), findsOneWidget);
        expect(find.descendant(of: find.byKey(const ValueKey('sm-subject-package-b')), matching: find.text('تحديد المواعيد')), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-subject-extra-a')), findsOneWidget);
        await tapKey(tester, 'sm-subject-extra-a');
        await tester.enterText(find.byKey(const ValueKey('sm-extra-reason')), 'Exam week');
        await tapKey(tester, 'sm-extra-save');
        expect(repo.calls.single, 'subjectExtra:a');
      });

      testWidgets('a package saves with the subject\'s weekly times (PD-102), prefilled', (tester) async {
        final repo = FakeStudents(student: _student(), sub: sub)..subjectRows = subjects;
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        await tapKey(tester, 'sm-subject-package-a');
        await tester.enterText(find.byKey(const ValueKey('sm-subj-pkg-lessons')), '8');
        await tapKey(tester, 'sm-subj-pkg-save');
        expect(repo.calls.single, 'subjectPackage:a');
        expect(repo.lastBody, {'lessons': 8, 'times': ['3 17:00'], 'minutes': 30});
      });

      testWidgets('a time that overlaps another subject is refused before Save, in the web\'s words; nothing is sent', (tester) async {
        final repo = FakeStudents(student: _student(), sub: sub)..subjectRows = subjects;
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        // Subject b has no times; its new Monday 16:15 overlaps the main subject's Monday 16:00 (30 minutes).
        await tapKey(tester, 'sm-subject-package-b');
        await tester.enterText(find.byKey(const ValueKey('sm-subj-pkg-lessons')), '8');
        await tapKey(tester, 'sm-times-day-0');
        await tester.tap(find.text('الاثنين').last);
        await tester.pumpAndSettle();
        await tapKey(tester, 'sm-times-time-0');
        await tester.tap(find.byType(TextButton).last); // OK on the picker's 4:00 PM
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('sm-times-clash')), findsOneWidget);
        await tapKey(tester, 'sm-subj-pkg-save');
        expect(repo.calls, isEmpty);
        // A clear slot saves.
        await tester.enterText(find.byKey(const ValueKey('sm-times-duration')), '20');
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('sm-times-clash')), findsOneWidget); // 16:00-16:20 still overlaps 16:00-16:30
      });

      testWidgets('add a subject: course, teacher, package and times are required; it sends them together', (tester) async {
        final info = FakeInfoRepo(candidates: const [TeacherCandidate(id: 't9', name: 'Mona')]);
        final repo = FakeStudents(student: _student(), sub: sub)..subjectRows = [subjects.first];
        await open(tester, supervisorUser, repo, info: info);
        await tapKey(tester, 'sm-tab-subscription');
        await tapKey(tester, 'sm-add-subject');
        await tapKey(tester, 'sm-add-subject-save');
        expect(repo.calls, isEmpty); // nothing chosen yet
        await tapKey(tester, 'sm-add-subject-course');
        await tester.tap(find.text('Math course').last);
        await tester.pumpAndSettle();
        await tapKey(tester, 'sm-add-subject-teacher');
        await tester.tap(find.text('Mona').last);
        await tester.pumpAndSettle();
        await tester.enterText(find.byKey(const ValueKey('sm-add-subject-lessons')), '12');
        await tapKey(tester, 'sm-times-day-0');
        await tester.tap(find.text('الأربعاء').last);
        await tester.pumpAndSettle();
        await tapKey(tester, 'sm-times-time-0');
        await tester.tap(find.byType(TextButton).last);
        await tester.pumpAndSettle();
        await tapKey(tester, 'sm-add-subject-save');
        expect(repo.calls.single, 'addSubject:k1');
        expect(repo.lastBody, {'course': 'c-math', 'teacher': 't9', 'supervisor': null, 'sameChat': false, 'lessons': 12, 'times': ['3 16:00'], 'minutes': 30});
      });

      testWidgets('no "add subject" without the server\'s package flag', (tester) async {
        final repo = FakeStudents(student: _student(), sub: const StudentSubscription(state: 'open', lessonsIncluded: 12))..subjectRows = subjects;
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-add-subject')), findsNothing);
      });

      test('clashWithOthers: the web\'s rule (own times skipped, missing length reads 30, touching is no clash)', () {
        const main = StudentSubjectRow(id: 'p', isPrimary: true, times: [WeeklyTime(1, '16:00')], durationMinutes: 30);
        const added = StudentSubjectRow(id: 'a', isPrimary: false, times: [WeeklyTime(3, '17:00')]);
        expect(clashWithOthers(const [WeeklyTime(1, '16:29')], 30, [main, added], null), isNotNull);
        expect(clashWithOthers(const [WeeklyTime(1, '16:30')], 30, [main, added], null), isNull);
        expect(clashWithOthers(const [WeeklyTime(3, '17:10')], 30, [main, added], 'a'), isNull);
        expect(clashWithOthers(const [WeeklyTime(3, '17:10')], 30, [main, added], null)?.other.id, 'a');
        expect(clashWithOthers(const [WeeklyTime(2, '16:00')], 30, [main, added], null), isNull);
      });

      testWidgets('no flags, no subject buttons; a refused subjects list draws no section', (tester) async {
        final repo = FakeStudents(student: _student(), sub: const StudentSubscription(state: 'open', lessonsIncluded: 12))..subjectRows = subjects;
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-subject-a')), findsOneWidget);
        expect(find.byKey(const ValueKey('sm-subject-extra-a')), findsNothing);
        expect(find.byKey(const ValueKey('sm-subject-change-a')), findsNothing);
        final refused = FakeStudents(student: _student(), sub: sub);
        await open(tester, supervisorUser, refused);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-subject-a')), findsNothing);
      });

      testWidgets('the carried-over package: shown as entered, corrected with a reason only on `can.correct`', (tester) async {
        final repo = FakeStudents(student: _student(), sub: sub)..carried = const CarriedOver(total: 20, completed: 8, remaining: 12, planMonths: 3, enteredBy: 'Staff One', canCorrect: true);
        await open(tester, supervisorUser, repo);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-carried-total')), findsOneWidget);
        await tapKey(tester, 'sm-carried-correct');
        await tester.enterText(find.byKey(const ValueKey('sm-reason-field')), 'Wrong count');
        await tapKey(tester, 'sm-reason-save');
        expect(repo.calls.single, 'voidCarry:k1');
        final noRights = FakeStudents(student: _student(), sub: sub)..carried = const CarriedOver(total: 20, completed: 8, remaining: 12);
        await open(tester, supervisorUser, noRights);
        await tapKey(tester, 'sm-tab-subscription');
        expect(find.byKey(const ValueKey('sm-carried-correct')), findsNothing);
      });

      testWidgets('enter the package: offered only on can.carryOver; above the total needs the tick', (tester) async {
        final repo = FakeStudents(student: _student(), sub: null)..carried = const CarriedOver(canCarryOver: true);
        await open(tester, supervisorUser, repo);
        // The tab exists because the package may be entered, even with no subscription answer.
        await tapKey(tester, 'sm-tab-subscription');
        await tapKey(tester, 'sm-carried-enter');
        await tester.enterText(find.byKey(const ValueKey('sm-carry-total')), '10');
        await tester.enterText(find.byKey(const ValueKey('sm-carry-done')), '12');
        await tester.pumpAndSettle();
        await tapKey(tester, 'sm-carry-save');
        expect(repo.calls, isEmpty);
        await tapKey(tester, 'sm-carry-over');
        await tapKey(tester, 'sm-carry-save');
        expect(repo.calls.single, 'carry:k1');
        expect((repo.lastBody! as Map)['over'], true);
      });
    });

    for (final (name, locale, dark) in [('Arabic dark', const Locale('ar'), true), ('English light', const Locale('en'), false)]) {
      testWidgets('every action and the whole subscription tab lay out at 200% text: $name', (tester) async {
        tester.view.physicalSize = const Size(390, 5200);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final repo = FakeStudents(
          student: MgmtStudent(id: 'k1', name: 'Sara Test', birthDate: '2017-03-04', canEditDates: true, teacherName: 'Teacher One', familyName: 'Test Family', schedule: _student().schedule, parents: const [StudentParent(id: 'c1', name: 'Parent One')]),
          sub: const StudentSubscription(
            state: 'locked',
            lessonsIncluded: 12,
            lessonsUsed: 12,
            lessonsLeft: 0,
            lockReasons: ['balance', 'overdue'],
            overdueLabel: 'Month 2',
            overdueDueDate: '2027-01-01',
            canRecord: true,
            canAddSubscription: true,
            canGrantException: true,
            canGrantExtraLessons: true,
            subscriptions: [LedgerLine(id: 's1', lessonsIncluded: 12, startsOn: '2026-10-01', planMonths: 3, createdBy: 'Staff One', note: 'A long note about why this package was added by hand')],
            exceptions: [ExceptionLine(id: 'x1', kind: 'both', reason: 'Awaiting a transfer from the family', validUntil: '2027-01-10', active: true, grantedBy: 'Staff One')],
          ),
        )
          ..subjectRows = const [
            StudentSubjectRow(id: 'a', isPrimary: false, courseName: 'Arabic language and grammar', teacherId: 't3', teacherName: 'Teacher Three', packageState: 'open', included: 8, used: 1, left: 7, extrasLeft: 2, times: [WeeklyTime(3, '17:00')]),
          ]
          ..carried = const CarriedOver(total: 20, completed: 8, remaining: 12, planMonths: 3, enteredBy: 'Staff One', canCorrect: true);
        await tester.pumpWidget(_host(operationsManagerUser, repo, const MgmtStudentScreen(learnerId: 'k1'), locale: locale, dark: dark, scale: 2, info: FakeInfoRepo()));
        await tester.pumpAndSettle();
        await tester.tap(find.byKey(const ValueKey('sm-tab-subscription')));
        await tester.pumpAndSettle();
        for (final k in ['sm-add-subject', 'sm-add-subscription', 'sm-grant-exception', 'sm-extra-lessons', 'sm-carried-correct', 'sm-subject-package-a', 'sm-void-s1', 'sm-revoke-x1']) {
          expect(find.byKey(ValueKey(k)), findsOneWidget, reason: k);
        }
        // Open each sheet at the large size too.
        for (final k in ['sm-add-subject', 'sm-subject-package-a', 'sm-add-subscription', 'sm-grant-exception']) {
          await tester.ensureVisible(find.byKey(ValueKey(k)));
          await tester.tap(find.byKey(ValueKey(k)));
          await tester.pumpAndSettle();
          await tester.tapAt(const Offset(5, 5));
          await tester.pumpAndSettle();
        }
        expect(tester.takeException(), isNull);
      });
    }

    group('walk the list', () {
      testWidgets('previous and next follow the order the list showed; one student alone has no arrows', (tester) async {
        final router = GoRouter(initialLocation: '/', routes: [
          GoRoute(path: '/', builder: (_, _) => const MgmtStudentScreen(learnerId: 'k2')),
          GoRoute(path: '/students/:id', builder: (_, s) => Scaffold(body: Text('student:${s.pathParameters['id']}'))),
        ]);
        final repo = FakeStudents(student: _student());
        tester.view.physicalSize = const Size(390, 3000);
        tester.view.devicePixelRatio = 1;
        addTearDown(tester.view.reset);
        final host = _host(supervisorUser, repo, const SizedBox(), router: router, info: FakeInfoRepo());
        await tester.pumpWidget(host);
        // No walk yet: no arrows.
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('sm-walk')), findsNothing);
        final container = ProviderScope.containerOf(tester.element(find.byType(MgmtStudentScreen)));
        container.read(studentWalkProvider).rows = const [(id: 'k0', name: 'A'), (id: 'k1', name: 'B'), (id: 'k3', name: 'C')];
        container.invalidate(mgmtStudentProvider('k2'));
        expect(repo.student!.id, 'k1', reason: 'the fake answers k1 whatever is asked');
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('sm-walk')), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('sm-walk-next')));
        await tester.pumpAndSettle();
        expect(router.routerDelegate.currentConfiguration.uri.path, '/students/k3');
      });
    });
  });

  group('the students list', () {
    final rows = [
      const StudentRow(id: 'k1', name: 'Amal', familyName: 'Fam A', teacherId: 't1', teacherName: 'Teacher One', supervisorName: 'Sup One', weeklySlots: 2),
      const StudentRow(id: 'k2', name: 'Bilal', familyName: 'Fam B', status: StudentStatus.paused, returnOn: '2027-02-01'),
      const StudentRow(id: 'k3', name: 'Carim', familyName: 'Fam C', teacherId: 't1', teacherName: 'Teacher One', status: StudentStatus.stopped),
    ];

    Future<FakeStudents> pump(WidgetTester tester, {AppError? refuse, List<StudentRow>? data, void Function(StudentRow)? onOpen}) async {
      final repo = FakeStudents(rows: data ?? rows, refuseList: refuse, teachers: const [NamedRef(id: 't1', name: 'Teacher One')], supervisors: const [NamedRef(id: 's1', name: 'Sup One')]);
      await tester.pumpWidget(_host(supervisorUser, repo, Scaffold(body: MgmtStudentsList(onOpen: onOpen ?? (_) {}))));
      await tester.pumpAndSettle();
      return repo;
    }

    testWidgets('sets rows out under their teacher, those without one first, with status and the total', (tester) async {
      tester.view.physicalSize = const Size(390, 2600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pump(tester);
      expect(find.byKey(const ValueKey('sm-group-none')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-row-k1')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-row-k2')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-status-of-k2')), findsOneWidget);
      // Page size 2 of 3: the third waits behind "show more".
      expect(find.byKey(const ValueKey('sm-row-k3')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('sm-more')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('sm-row-k3')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-more')), findsNothing);
    });

    testWidgets('search and status ask the server (the list is not filtered on the phone)', (tester) async {
      final repo = await pump(tester);
      await tester.enterText(find.byKey(const ValueKey('sm-search')), 'Bil');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();
      expect(repo.queries.last.q, 'Bil');
      expect(find.byKey(const ValueKey('sm-row-k2')), findsOneWidget);
      expect(find.byKey(const ValueKey('sm-row-k1')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('sm-status-stopped')));
      await tester.pumpAndSettle();
      expect(repo.queries.last.status, StudentStatus.stopped);
    });

    testWidgets('the teacher filter is a searchable picker and is sent to the server', (tester) async {
      final repo = await pump(tester);
      await tester.tap(find.byKey(const ValueKey('sm-teacher-filter')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Teacher One').last);
      await tester.pumpAndSettle();
      expect(repo.queries.last.teacher, 't1');
    });

    testWidgets('a row opens its student through onOpen', (tester) async {
      StudentRow? opened;
      await pump(tester, onOpen: (s) => opened = s);
      await tester.tap(find.byKey(const ValueKey('sm-row-k1')));
      expect(opened?.id, 'k1');
    });

    testWidgets('an empty answer says so', (tester) async {
      await pump(tester, data: const []);
      expect(find.byKey(const ValueKey('sm-list-empty')), findsOneWidget);
    });

    testWidgets("a refusal is the server's own words", (tester) async {
      await pump(tester, refuse: const AppError(AppErrorKind.forbidden, serverMessage: 'The student list is for the administration'));
      expect(find.text('The student list is for the administration'), findsOneWidget);
    });

    testWidgets('large text, Arabic, dark: no overflow', (tester) async {
      tester.view.physicalSize = const Size(390, 2600);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final repo = FakeStudents(rows: rows, teachers: const [NamedRef(id: 't1', name: 'Teacher One')]);
      await tester.pumpWidget(_host(supervisorUser, repo, Scaffold(body: MgmtStudentsList(onOpen: (_) {})), dark: true, scale: 2));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
    });
  });

  group('the route picks by kind; a teacher is unchanged', () {
    testWidgets('a management account gets the management page', (tester) async {
      final repo = FakeStudents(student: _student());
      await tester.pumpWidget(_host(operationsManagerUser, repo, const StudentPageEntry(learnerId: 'k1')));
      await tester.pumpAndSettle();
      expect(find.byType(MgmtStudentScreen), findsOneWidget);
      expect(find.byType(StudentProfileScreen), findsNothing);
    });

    testWidgets('a teacher gets the teacher\'s own Student Profile and never asks the management repository', (tester) async {
      final repo = FakeStudents(student: _student());
      const teacher = AuthUser(id: 't1', displayName: 'T', role: UserRole.teacher);
      await tester.pumpWidget(_host(teacher, repo, const StudentPageEntry(learnerId: 'k1')));
      await tester.pump();
      expect(find.byType(StudentProfileScreen), findsOneWidget);
      expect(find.byType(MgmtStudentScreen), findsNothing);
      expect(repo.profileCalls, isEmpty);
    });

    testWidgets('a parent account is never given the management page', (tester) async {
      final repo = FakeStudents(student: _student());
      await tester.pumpWidget(_host(parentUser, repo, const StudentPageEntry(learnerId: 'k1')));
      await tester.pump();
      expect(find.byType(MgmtStudentScreen), findsNothing);
      expect(repo.profileCalls, isEmpty);
    });

    test('the redirect rule', () {
      String? go(String loc, UserRole? role, ManagementKind? kind, {bool enabled = true}) =>
          studentsRedirect(location: loc, role: role, kind: kind, enabled: enabled, studentsPrefix: '/students', chats: '/chats');
      // Teacher: her own profile, not the list.
      expect(go('/students/k1', UserRole.teacher, null), isNull);
      expect(go('/students/k1', UserRole.teacher, null, enabled: false), isNull);
      expect(go('/students', UserRole.teacher, null), '/chats');
      // Management, page on: both.
      for (final k in ManagementKind.values) {
        expect(go('/students/k1', UserRole.sales, k), isNull, reason: k.name);
        expect(go('/students', UserRole.sales, k), isNull, reason: k.name);
      }
      // Management, page off: dark.
      expect(go('/students/k1', UserRole.sales, ManagementKind.supervisor, enabled: false), '/chats');
      // Sales-role account the server facts do not identify as management, parents, nobody.
      expect(go('/students/k1', UserRole.sales, null), '/chats');
      expect(go('/students/k1', UserRole.parent, null), '/chats');
      expect(go('/students', null, null), '/chats');
      // Other places are not its business.
      expect(go('/chats', UserRole.parent, null), isNull);
      expect(go('/studentsX', UserRole.parent, null), isNull);
    });
  });

  test('the repository defaults to "no server" and the page is off without the role-tabs flag', () {
    final c = ProviderContainer();
    addTearDown(c.dispose);
    expect(c.read(studentsMgmtRepositoryProvider), isA<NoStudentsMgmtRepository>());
    expect(c.read(studentPageEnabledProvider), isFalse);
  });

  test('G-07: the management student folder models no contact or money and names no admin-only path', () {
    final files = Directory('lib/features/students_mgmt').listSync(recursive: true).whereType<File>().where((f) => f.path.endsWith('.dart')).toList();
    expect(files.length, greaterThan(4));
    final contact = RegExp(r'\b(phone|email|msisdn|mobile|whatsapp|address|payment|invoice|instalment|installment|price|amountMinor)\w*\s*[,;=):]', caseSensitive: false);
    final paths = RegExp(r"/parent-profiles|/instalments|/families/|/payments|/invoices");
    final hits = <String>[];
    for (final f in files) {
      for (final (i, line) in f.readAsLinesSync().indexed) {
        final code = line.trimLeft();
        if (code.startsWith('//')) continue;
        if (contact.hasMatch(code) || paths.hasMatch(code)) hits.add('${f.path}:${i + 1}  $code');
      }
    }
    expect(hits, isEmpty, reason: hits.join('\n'));
  });
}
