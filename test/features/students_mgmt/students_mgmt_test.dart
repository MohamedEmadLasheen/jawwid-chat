import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/student_profile/presentation/student_profile_screen.dart';
import 'package:jawwid_chat/features/students_mgmt/application/students_mgmt_providers.dart';
import 'package:jawwid_chat/features/students_mgmt/application/students_route_rule.dart';
import 'package:jawwid_chat/features/students_mgmt/data/students_mgmt_repository.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/mgmt_student_screen.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/student_page_entry.dart';
import 'package:jawwid_chat/features/students_mgmt/presentation/students_list.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/management_kind.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import '../chat_info/chat_info_kit.dart' show ScriptedAuth, supervisorUser, operationsManagerUser, parentUser;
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

Widget _host(AuthUser user, FakeStudents repo, Widget home, {Locale locale = const Locale('ar'), bool dark = false, double scale = 1, GoRouter? router}) {
  final app = router != null
      ? MaterialApp.router(routerConfig: router, locale: locale, theme: dark ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar') : JawwidTheme.light(isArabic: locale.languageCode == 'ar'), supportedLocales: JawwidApp.supportedLocales, localizationsDelegates: _delegates, builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: w!))
      : MaterialApp(home: home, locale: locale, theme: dark ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar') : JawwidTheme.light(isArabic: locale.languageCode == 'ar'), supportedLocales: JawwidApp.supportedLocales, localizationsDelegates: _delegates, builder: (c, w) => MediaQuery(data: MediaQuery.of(c).copyWith(textScaler: TextScaler.linear(scale)), child: w!));
  return ProviderScope(
    overrides: [
      authControllerProvider.overrideWith(() => ScriptedAuth(AuthAuthenticated(user))),
      currentRoleProvider.overrideWithValue(user.role),
      studentsMgmtRepositoryProvider.overrideWithValue(repo),
      studentPageEnabledProvider.overrideWithValue(true),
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
