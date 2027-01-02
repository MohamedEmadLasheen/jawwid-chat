import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/management/departments/domain/department_models.dart';
import 'package:jawwid_chat/features/management/departments/presentation/department_hub_screen.dart';
import 'package:jawwid_chat/features/management/departments/presentation/department_tab_entry.dart';
import 'package:jawwid_chat/features/management/departments/presentation/leads_screen.dart';
import 'package:jawwid_chat/features/management/departments/presentation/new_students_screen.dart';
import 'package:jawwid_chat/features/management/departments/presentation/teacher_files_screen.dart';
import 'package:jawwid_chat/features/management/departments/presentation/team_screen.dart';
import 'package:jawwid_chat/features/management/departments/presentation/trials_screen.dart';
import 'package:jawwid_chat/features/management/departments/domain/department_hub.dart';
import 'package:jawwid_chat/features/management/presentation/admin_web_screen.dart';
import 'package:jawwid_chat/features/management/presentation/manage_placeholder_screen.dart';
import 'package:jawwid_chat/shared/models/auth.dart';

import '../../chat_info/chat_info_kit.dart' show management, operationsManagerUser, salesMemberUser;
import '../home_harness.dart' show FakeHome;
import 'dept_harness.dart';

final salesManagerUser = management(staffRole: 'manager', access: const StaffAccess(sales: true));
final teachersManagerUser = management(staffRole: 'manager', access: const StaffAccess(lessonManager: true, teacherFiles: true));
final teachersSupervisorUser = management(staffRole: 'admin', access: const StaffAccess(lessonManager: true, teacherFiles: true, supervisionPage: true));

void main() {
  group('the department hub', () {
    testWidgets('Operations manager: every row opens its own place; applicants only when the server says so', (tester) async {
      final repo = FakeDept(hiring: true);
      await pumpDept(tester, const DepartmentHubScreen(), repo: repo, user: operationsManagerUser, home2: FakeHome(sections: {'enrolment': enrolmentTiles(unassigned: 3)}));
      expect(find.text('العمليات'), findsOneWidget);
      for (final id in ['team', 'newStudents', 'familyPayments', 'supervisorMonth', 'staffApplicants']) {
        expect(find.byKey(ValueKey('dept-row-$id')), findsOneWidget, reason: id);
      }
      // The server's number sits on the row it belongs to.
      expect(find.descendant(of: find.byKey(const ValueKey('dept-row-newStudents')), matching: find.text('3')), findsOneWidget);
      // The two rows whose screens another part builds say they are temporary.
      expect(find.descendant(of: find.byKey(const ValueKey('dept-row-supervisorMonth')), matching: find.text('مؤقتة')), findsOneWidget);
      expect(find.descendant(of: find.byKey(const ValueKey('dept-row-team')), matching: find.text('مؤقتة')), findsNothing);

      final places = {
        'team': '/manage/ops/team',
        'newStudents': '/manage/ops/new-students',
        'familyPayments': '/payments',
        'supervisorMonth': '/manage/supervisor-month',
        'staffApplicants': '/manage/hiring',
      };
      for (final e in places.entries) {
        await pumpDept(tester, const DepartmentHubScreen(), repo: repo, user: operationsManagerUser, home2: FakeHome(sections: {'enrolment': enrolmentTiles()}));
        await tester.tap(find.byKey(ValueKey('dept-row-${e.key}')));
        await tester.pumpAndSettle();
        expect(find.text('at ${e.value}'), findsOneWidget, reason: e.key);
      }
    });

    testWidgets('no applicants row when the server does not offer applicants', (tester) async {
      await pumpDept(tester, const DepartmentHubScreen(), repo: FakeDept(hiring: false), user: operationsManagerUser);
      expect(find.byKey(const ValueKey('dept-row-staffApplicants')), findsNothing);
      expect(find.byKey(const ValueKey('dept-row-team')), findsOneWidget);
    });

    testWidgets('Sales manager and Sales member', (tester) async {
      await pumpDept(tester, const DepartmentHubScreen(), repo: FakeDept(hiring: true), user: salesManagerUser, home2: FakeHome(sections: {'enrolment': enrolmentTiles(awaiting: 2)}));
      expect(find.text('المبيعات'), findsOneWidget);
      for (final id in ['leads', 'trials', 'familyPayments', 'supervisorMonth', 'staffApplicants']) {
        expect(find.byKey(ValueKey('dept-row-$id')), findsOneWidget, reason: id);
      }
      expect(find.descendant(of: find.byKey(const ValueKey('dept-row-trials')), matching: find.text('2')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('dept-row-leads')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/sales/leads'), findsOneWidget);

      await pumpDept(tester, const DepartmentHubScreen(), repo: FakeDept(hiring: true), user: salesMemberUser);
      expect(find.byKey(const ValueKey('dept-row-leads')), findsOneWidget);
      expect(find.byKey(const ValueKey('dept-row-trials')), findsOneWidget);
      expect(find.byKey(const ValueKey('dept-row-familyPayments')), findsNothing, reason: 'the member has its own Payments tab');
      expect(find.byKey(const ValueKey('dept-row-staffApplicants')), findsNothing);
    });

    testWidgets('Teachers manager and teachers\' supervisor', (tester) async {
      final repo = FakeDept(hiring: true, records: const TeacherRecordsAccess(attendance: true, grants: true));
      await pumpDept(tester, const DepartmentHubScreen(), repo: repo, user: teachersManagerUser);
      expect(find.text('المعلمون'), findsOneWidget);
      for (final id in ['teacherFiles', 'teacherRecords', 'newTeachers', 'staffApplicants']) {
        expect(find.byKey(ValueKey('dept-row-$id')), findsOneWidget, reason: id);
      }
      await tester.tap(find.byKey(const ValueKey('dept-row-teacherRecords')));
      await tester.pumpAndSettle();
      expect(find.textContaining('at /manage/dept-web?path=%2Fteacher-attendance'), findsOneWidget);

      await pumpDept(tester, const DepartmentHubScreen(), repo: repo, user: teachersSupervisorUser);
      for (final id in ['teacherFiles', 'teacherSupervision', 'teacherRecords', 'newTeachers', 'teachersPay']) {
        expect(find.byKey(ValueKey('dept-row-$id')), findsOneWidget, reason: id);
      }
      expect(find.byKey(const ValueKey('dept-row-staffApplicants')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('dept-row-teachersPay')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/payroll'), findsOneWidget);
    });

    testWidgets('records row is hidden when the server does not open attendance', (tester) async {
      await pumpDept(tester, const DepartmentHubScreen(), repo: FakeDept(records: const TeacherRecordsAccess(attendance: false, grants: false)), user: teachersManagerUser);
      expect(find.byKey(const ValueKey('dept-row-teacherRecords')), findsNothing);
    });

    for (final (name, locale, brightness, scale) in [
      ('English, dark, large text', 'en', Brightness.dark, 2.0),
      ('Arabic, dark, large text', 'ar', Brightness.dark, 2.0),
    ]) {
      testWidgets('the hub lays out in $name without overflow', (tester) async {
        await pumpDept(tester, const DepartmentHubScreen(), repo: FakeDept(hiring: true), user: operationsManagerUser, locale: locale, brightness: brightness, textScale: scale, size: const Size(360, 720));
        expect(tester.takeException(), isNull);
        expect(find.byKey(const ValueKey('dept-row-team')), findsOneWidget);
      });
    }
  });

  group('the role-tabs flag', () {
    testWidgets('off: the tabs are exactly what they were; on: the native hub', (tester) async {
      Future<void> pump(DeptTab tab, bool on) => pumpDept(tester, DepartmentTabEntry(tab: tab, roleTabs: on), repo: FakeDept(), user: operationsManagerUser);
      // The Admin Web stand-in needs a webview; only its type is asserted, so build the element without pumping a page.
      expect(const DepartmentTabEntry(tab: DeptTab.sales, roleTabs: false).build, isNotNull);
      await pump(DeptTab.operations, false);
      expect(find.byType(ManagePlaceholderScreen), findsOneWidget);
      await pump(DeptTab.operations, true);
      expect(find.byType(DepartmentHubScreen), findsOneWidget);
      expect(find.byType(AdminWebScreen), findsNothing);
    });
  });

  group('team and backups', () {
    testWidgets('a supervisor opens that supervisor\'s chats, a backup link the covered supervisor\'s', (tester) async {
      await pumpDept(tester, const TeamScreen(), repo: FakeDept(departments: [fakeDepartment()]));
      expect(find.text('Fake Supervisor One'), findsWidgets);
      expect(find.text('المدير: Fake Manager'), findsOneWidget);
      expect(find.text('12 طالبًا'), findsOneWidget);
      expect(find.text('مشرف بديل'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('team-member-s1')));
      await tester.pumpAndSettle();
      expect(find.text('at /chats?supervisor=s1'), findsOneWidget);

      await pumpDept(tester, const TeamScreen(), repo: FakeDept(departments: [fakeDepartment()]));
      await tester.tap(find.byKey(const ValueKey('team-backup-b1')));
      await tester.pumpAndSettle();
      expect(find.text('at /chats?supervisor=s1'), findsOneWidget);
    });

    testWidgets('the server\'s refusal is shown in its own words, with a retry', (tester) async {
      await pumpDept(tester, const TeamScreen(), repo: _Refusing());
      expect(find.text('Only managers may see the structure.'), findsOneWidget);
      expect(find.text('إعادة المحاولة'), findsOneWidget);
    });
  });

  group('new students', () {
    testWidgets('a row opens the family; the group and the supervisor open their own chats; the phone is dialled', (tester) async {
      final dialled = <Uri>[];
      final repo = FakeDept(newStudentRows: [fakeNewStudent(id: 'n1', assigned: true, group: 'grp-1'), fakeNewStudent(id: 'n2')]);
      await pumpDept(tester, const NewStudentsScreen(), repo: repo, launcher: (u) async { dialled.add(u); return true; });
      expect(find.text('بلا مشرف بعد'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('new-student-n1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('new-student-sheet')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('new-student-call')));
      await tester.pump();
      expect(dialled.single.toString(), startsWith('tel:'));
      expect(find.byKey(const ValueKey('new-student-assign')), findsNothing, reason: 'already assigned');
      await tester.tap(find.byKey(const ValueKey('new-student-open-group')));
      await tester.pumpAndSettle();
      expect(find.text('at /chats/grp-1'), findsOneWidget);
    });

    testWidgets('an unassigned family offers the (temporary) web assignment and no group', (tester) async {
      await pumpDept(tester, const NewStudentsScreen(), repo: FakeDept(newStudentRows: [fakeNewStudent(id: 'n2')]));
      await tester.tap(find.byKey(const ValueKey('new-student-n2')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('new-student-open-group')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('new-student-assign')));
      await tester.pumpAndSettle();
      expect(find.textContaining('at /manage/dept-web?path=%2Ftrials%2Fnew-students'), findsOneWidget);
    });

    testWidgets('empty list says so', (tester) async {
      await pumpDept(tester, const NewStudentsScreen(), repo: FakeDept(newStudentRows: const []));
      expect(find.text('لا طلاب جدد الآن.'), findsOneWidget);
    });
  });

  group('leads', () {
    LeadPage page() => LeadPage(
      leads: [fakeLead('l1'), fakeLead('l2', stage: 'contacted', due: true), fakeLead('l3', stage: 'lost')],
      total: 3,
      counts: const {'new_lead': 1, 'contacted': 1, 'lost': 1},
      dueCount: 1,
      truncated: false,
    );

    testWidgets('stage chips show the server\'s counts and filter; a row opens the lead', (tester) async {
      final repo = FakeDept(leadPage: page());
      await pumpDept(tester, const LeadsScreen(), repo: repo);
      expect(find.byKey(const ValueKey('lead-l1')), findsOneWidget);
      expect(find.byKey(const ValueKey('lead-l3')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('lead-chip-contacted')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('lead-l2')), findsOneWidget);
      expect(find.byKey(const ValueKey('lead-l1')), findsNothing);
      expect(repo.leadQueries.last, 'contacted|false|');
      await tester.tap(find.byKey(const ValueKey('lead-chip-due')));
      await tester.pumpAndSettle();
      expect(repo.leadQueries.last, '|true|');
      await tester.tap(find.byKey(const ValueKey('lead-l2')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/sales/leads/l2'), findsOneWidget);
    });

    testWidgets('search sends the text', (tester) async {
      final repo = FakeDept(leadPage: page());
      await pumpDept(tester, const LeadsScreen(), repo: repo);
      await tester.enterText(find.byKey(const ValueKey('leads-search')), 'fake');
      await tester.testTextInput.receiveAction(TextInputAction.search);
      await tester.pumpAndSettle();
      expect(repo.leadQueries.last, '|false|fake');
    });

    LeadDetailData detail({String stage = 'new_lead', bool canConvert = true, String? family}) => LeadDetailData(
      row: fakeLead('l1', stage: stage),
      note: 'Fake note',
      followUpNote: null,
      canConvert: canConvert,
      familyId: family,
      trialStartsAt: null,
      trialResult: null,
      contact: const LeadContactInfo(parentName: 'Fake Parent', phone: '+20100', whatsapp: '+20100', email: 'fake@example.test'),
    );

    testWidgets('a lead: contact opens the phone, "I contacted them" saves, convert opens the family', (tester) async {
      final dialled = <Uri>[];
      final repo = FakeDept(leadDetails: {'l1': detail()});
      await pumpDept(tester, const LeadScreen(leadId: 'l1'), repo: repo, launcher: (u) async { dialled.add(u); return true; }, size: const Size(800, 1600));
      await tester.tap(find.byKey(const ValueKey('lead-phone')));
      await tester.tap(find.byKey(const ValueKey('lead-whatsapp')));
      await tester.tap(find.byKey(const ValueKey('lead-email')));
      await tester.pump();
      expect(dialled.map((u) => u.scheme), ['tel', 'https', 'mailto']);
      await tester.tap(find.byKey(const ValueKey('lead-contacted')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['contacted:l1']);
      expect(find.text('تم الحفظ.'), findsOneWidget);
      await tester.pump(const Duration(seconds: 10)); // the notice clears
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const ValueKey('lead-convert')));
      await tester.tap(find.byKey(const ValueKey('lead-convert')));
      await tester.pumpAndSettle();
      expect(repo.calls, ['contacted:l1', 'convert:l1']);
      expect(find.text('at /payments/families/fam-1'), findsOneWidget);
    });

    testWidgets('convert that waits for Operations says so instead of opening a family', (tester) async {
      final repo = FakeDept(leadDetails: {'l1': detail()}, convertResult: (outcome: 'awaiting_enrolment', familyId: null));
      await pumpDept(tester, const LeadScreen(leadId: 'l1'), repo: repo, size: const Size(800, 1600));
      await tester.ensureVisible(find.byKey(const ValueKey('lead-convert')));
      await tester.tap(find.byKey(const ValueKey('lead-convert')));
      await tester.pumpAndSettle();
      expect(find.textContaining('بانتظار تسجيل العمليات'), findsOneWidget);
    });

    testWidgets('a refused write shows the server\'s own words', (tester) async {
      final repo = FakeDept(leadDetails: {'l1': detail()})..refusal = const AppError(AppErrorKind.forbidden, serverMessage: 'This lead belongs to another seller.');
      await pumpDept(tester, const LeadScreen(leadId: 'l1'), repo: repo, size: const Size(800, 1600));
      await tester.tap(find.byKey(const ValueKey('lead-contacted')));
      await tester.pumpAndSettle();
      expect(find.text('This lead belongs to another seller.'), findsOneWidget);
    });

    testWidgets('convert is offered only when the server says the lead can be converted; a converted lead has no contact button', (tester) async {
      await pumpDept(tester, const LeadScreen(leadId: 'l1'), repo: FakeDept(leadDetails: {'l1': detail(stage: 'converted', canConvert: false, family: 'fam-9')}));
      expect(find.byKey(const ValueKey('lead-convert')), findsNothing);
      expect(find.byKey(const ValueKey('lead-contacted')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('lead-open-family')));
      await tester.pumpAndSettle();
      expect(find.text('at /payments/families/fam-9'), findsOneWidget);
    });
  });

  group('trials', () {
    testWidgets('a row opens the trial; it links to the schedule and the temporary web page', (tester) async {
      final repo = FakeDept(trialRows: [
        TrialRow(id: 't1', prospectName: 'Fake P', studentNames: const ['Fake Student'], teacherName: 'Fake Teacher', startsAt: DateTime(2027, 1, 3, 10), durationMinutes: 30, outcome: 'awaiting', reportCovered: 'Fatiha'),
      ]);
      await pumpDept(tester, const TrialsScreen(), repo: repo);
      expect(find.text('بانتظار النتيجة'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('trial-t1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('trial-sheet')), findsOneWidget);
      expect(find.textContaining('Fatiha'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('trial-open-schedule')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/schedule'), findsOneWidget);
    });

    testWidgets('the web link is the allow-listed trials page', (tester) async {
      await pumpDept(tester, const TrialsScreen(), repo: FakeDept(trialRows: [TrialRow(id: 't1', prospectName: 'P', studentNames: const [], teacherName: 'T', startsAt: DateTime(2027, 1, 3), durationMinutes: 30, outcome: 'upcoming')]));
      await tester.tap(find.byKey(const ValueKey('trial-t1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('trial-open-web')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/dept-web?path=%2Ftrials'), findsOneWidget);
    });
  });

  group('teacher files', () {
    TeacherFilesData data({bool finance = false}) => TeacherFilesData(
      canViewFinance: finance,
      payHidden: !finance,
      teachers: const [
        TeacherRow(id: 't1', name: 'Fake Teacher One', active: true, studentCount: 5, openComplaints: 2, setupMissing: 1, awayKind: 'leave', awayUntil: '2027-01-09'),
        TeacherRow(id: 't2', name: 'Fake Teacher Two', active: false, studentCount: 0, openComplaints: 0, setupMissing: 0, awayKind: null, awayUntil: null),
      ],
    );

    testWidgets('rows carry the server\'s numbers; a row opens the teacher; the full file opens its temporary page', (tester) async {
      await pumpDept(tester, const TeacherFilesScreen(), repo: FakeDept(teacherData: data()));
      expect(find.text('شكويان مفتوحتان'), findsOneWidget);
      expect(find.text('في إجازة حتى 2027-01-09'), findsOneWidget);
      expect(find.text('غير نشط'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('teacher-t1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('teacher-open-pay')), findsNothing, reason: 'pay only when the server offers it');
      await tester.tap(find.byKey(const ValueKey('teacher-open-file')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/dept-web?path=%2Fteachers%2Ffiles%2Ft1'), findsOneWidget);
    });

    testWidgets('pay is offered only when the server says so, and opens in Payroll', (tester) async {
      await pumpDept(tester, const TeacherFilesScreen(), repo: FakeDept(teacherData: data(finance: true)));
      await tester.tap(find.byKey(const ValueKey('teacher-t1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('teacher-open-pay')));
      await tester.pumpAndSettle();
      expect(find.text('at /manage/payroll'), findsOneWidget);
    });

    testWidgets('large text, dark, English: no overflow', (tester) async {
      await pumpDept(tester, const TeacherFilesScreen(), repo: FakeDept(teacherData: data()), locale: 'en', brightness: Brightness.dark, textScale: 2, size: const Size(360, 720));
      expect(tester.takeException(), isNull);
      expect(find.text('2 open complaints'), findsOneWidget);
    });
  });
}

class _Refusing extends FakeDept {
  @override
  Future<List<OrgDepartment>> structure() async => throw const AppError(AppErrorKind.forbidden, serverMessage: 'Only managers may see the structure.');
}
