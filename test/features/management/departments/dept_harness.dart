import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/management/application/management_home_providers.dart';
import 'package:jawwid_chat/features/management/departments/application/department_providers.dart';
import 'package:jawwid_chat/features/management/departments/data/department_repository.dart';
import 'package:jawwid_chat/features/management/departments/domain/department_models.dart';
import 'package:jawwid_chat/features/management/domain/management_home.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/auth.dart';

import '../../chat_info/chat_info_kit.dart' show ScriptedAuth;
import '../home_harness.dart' show FakeHome;

/// A scripted server for the department tabs: fake people only. A list left null is refused (403).
class FakeDept implements DepartmentRepository {
  FakeDept({
    this.departments,
    this.newStudentRows,
    this.leadPage,
    this.leadDetails = const {},
    this.trialRows,
    this.teacherData,
    this.records = const TeacherRecordsAccess(attendance: false, grants: false),
    this.hiring = false,
    this.refusal,
    this.convertResult = (outcome: 'linked', familyId: 'fam-1'),
  });

  List<OrgDepartment>? departments;
  List<NewStudentRow>? newStudentRows;
  LeadPage? leadPage;
  Map<String, LeadDetailData> leadDetails;
  List<TrialRow>? trialRows;
  TeacherFilesData? teacherData;
  TeacherRecordsAccess records;
  bool hiring;

  /// Every write fails with this (the server's own words).
  AppError? refusal;
  ({String outcome, String? familyId}) convertResult;

  final calls = <String>[];
  final leadQueries = <String>[];
  static const forbidden = AppError(AppErrorKind.forbidden);

  @override
  Future<List<OrgDepartment>> structure() async => departments ?? (throw forbidden);
  @override
  Future<List<NewStudentRow>> newStudents() async => newStudentRows ?? (throw forbidden);
  @override
  Future<LeadPage> leads({String? stage, bool followUpDue = false, String? query, int offset = 0}) async {
    leadQueries.add('${stage ?? ''}|$followUpDue|${query ?? ''}');
    final p = leadPage ?? (throw forbidden);
    return LeadPage(
      leads: [for (final l in p.leads) if ((stage == null || l.stage == stage) && (!followUpDue || l.followUpDue)) l],
      total: p.total,
      counts: p.counts,
      dueCount: p.dueCount,
      truncated: p.truncated,
    );
  }

  @override
  Future<LeadDetailData> lead(String id) async => leadDetails[id] ?? (throw forbidden);
  @override
  Future<LeadDetailData> markContacted(String id) async {
    calls.add('contacted:$id');
    if (refusal != null) throw refusal!;
    return leadDetails[id]!;
  }

  @override
  Future<({String outcome, String? familyId})> convertLead(String id) async {
    calls.add('convert:$id');
    if (refusal != null) throw refusal!;
    return convertResult;
  }

  @override
  Future<List<TrialRow>> trials() async => trialRows ?? (throw forbidden);
  @override
  Future<TeacherFilesData> teacherFiles() async => teacherData ?? (throw forbidden);
  @override
  Future<TeacherRecordsAccess> teacherRecordsAccess() async => records;
  @override
  Future<bool> hiringCanView() async => hiring;
}

OrgDepartment fakeDepartment() => const OrgDepartment(
  id: 'd1',
  kind: 'operations',
  name: 'Fake Operations',
  manager: OrgPerson(id: 'm1', name: 'Fake Manager'),
  members: [
    OrgMember(person: OrgPerson(id: 's1', name: 'Fake Supervisor One'), isBackupPosition: false, studentCount: 12),
    OrgMember(person: OrgPerson(id: 's2', name: 'Fake Backup Two'), isBackupPosition: true, studentCount: 0),
  ],
  backups: [
    BackupLink(
      id: 'b1',
      primary: OrgPerson(id: 's1', name: 'Fake Supervisor One'),
      backup: OrgPerson(id: 's2', name: 'Fake Backup Two'),
      status: 'active',
    ),
  ],
);

NewStudentRow fakeNewStudent({String id = 'n1', bool assigned = false, String? group, String? phone = '+20100000000'}) => NewStudentRow(
  trialId: id,
  prospectName: 'Fake Family $id',
  recordedAt: DateTime(2027, 1, 1),
  recordedByName: 'Fake Seller',
  parentName: 'Fake Parent',
  parentPhone: phone,
  children: const [NewStudentChild(name: 'Fake Child', age: 8, course: 'Quran', teacherName: 'Fake Teacher', subjectCount: 2)],
  supervisor: assigned ? const OrgPerson(id: 's1', name: 'Fake Supervisor One') : null,
  assigned: assigned,
  groupConversationId: group,
  signupState: assigned ? 'code_waiting' : null,
);

LeadRow fakeLead(String id, {String stage = 'new_lead', bool due = false}) => LeadRow(
  id: id,
  name: 'Fake Lead $id',
  stage: stage,
  level: 'Beginner',
  ownerName: 'Fake Seller',
  followUpDue: due,
  nextFollowUpOn: due ? '2027-01-02' : null,
  lastContactedAt: null,
);

Future<void> pumpDept(
  WidgetTester tester,
  Widget home, {
  required FakeDept repo,
  AuthUser? user,
  FakeHome? home2,
  String locale = 'ar',
  Brightness brightness = Brightness.light,
  double textScale = 1,
  Future<bool> Function(Uri)? launcher,
  Size? size,
}) async {
  if (size != null) {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
  }
  await tester.pumpWidget(const SizedBox()); // a fresh tree, so a second pump in one test re-reads its overrides
  final router = GoRouter(
    routes: [GoRoute(path: '/', builder: (_, _) => home)],
    errorBuilder: (_, state) => Scaffold(body: Center(child: Text('at ${state.uri}'))),
  );
  addTearDown(router.dispose);
  await tester.pumpWidget(
    ProviderScope(
      overrides: [
        departmentRepositoryProvider.overrideWithValue(repo),
        managementHomeRepositoryProvider.overrideWithValue(home2 ?? FakeHome()),
        if (user != null) authControllerProvider.overrideWith(() => ScriptedAuth(AuthAuthenticated(user))),
        if (launcher != null) deptUrlLauncherProvider.overrideWithValue(launcher),
      ],
      child: MaterialApp.router(
        routerConfig: router,
        locale: Locale(locale),
        theme: brightness == Brightness.light ? JawwidTheme.light(isArabic: locale == 'ar') : JawwidTheme.dark(isArabic: locale == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        builder: (context, child) => MediaQuery(
          data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)),
          child: child!,
        ),
      ),
    ),
  );
  await tester.pumpAndSettle();
}

Map<String, DashTile> enrolmentTiles({int unassigned = 0, int awaiting = 0}) => {
  'new_students.unassigned': DashTile(count: unassigned),
  'trials.awaiting': DashTile(count: awaiting),
};
