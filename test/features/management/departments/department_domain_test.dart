import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/shells/app_shell.dart';
import 'package:jawwid_chat/features/management/departments/domain/department_hub.dart';
import 'package:jawwid_chat/features/management/departments/domain/department_models.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/management_kind.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

List<DeptEntryId> ids(ManagementKind k, [StaffAccess a = StaffAccess.none]) => [for (final e in deptEntriesFor(k, a)) e.id];

void main() {
  group('which tab, which rows: drawn from the server facts, never from a name', () {
    test('the three department tabs and who has them', () {
      expect(deptTabOf(ManagementKind.operationsManager), DeptTab.operations);
      expect(deptTabOf(ManagementKind.salesManager), DeptTab.sales);
      expect(deptTabOf(ManagementKind.salesMember), DeptTab.sales);
      expect(deptTabOf(ManagementKind.teachersManager), DeptTab.teachers);
      expect(deptTabOf(ManagementKind.teachersSupervisor), DeptTab.teachers);
      expect(deptTabOf(ManagementKind.superAdmin), isNull);
      expect(deptTabOf(ManagementKind.supervisor), isNull);
    });

    test('Operations manager: team, new students, family payments, حصيلة, staff applicants', () {
      expect(ids(ManagementKind.operationsManager), [
        DeptEntryId.team,
        DeptEntryId.newStudents,
        DeptEntryId.familyPayments,
        DeptEntryId.supervisorMonth,
        DeptEntryId.staffApplicants,
      ]);
    });

    test('Sales manager: leads, trials, payments, حصيلة, staff applicants; a Sales member: leads and trials only', () {
      expect(ids(ManagementKind.salesManager), [DeptEntryId.leads, DeptEntryId.trials, DeptEntryId.familyPayments, DeptEntryId.supervisorMonth, DeptEntryId.staffApplicants]);
      expect(ids(ManagementKind.salesMember), [DeptEntryId.leads, DeptEntryId.trials]);
    });

    test('Teachers manager and teachers\' supervisor follow the server\'s teacher-file answers', () {
      expect(ids(ManagementKind.teachersManager), [DeptEntryId.teacherRecords, DeptEntryId.newTeachers, DeptEntryId.staffApplicants]);
      expect(ids(ManagementKind.teachersManager, const StaffAccess(teacherFiles: true)), [DeptEntryId.teacherFiles, DeptEntryId.teacherRecords, DeptEntryId.newTeachers, DeptEntryId.staffApplicants]);
      expect(
        ids(ManagementKind.teachersSupervisor, const StaffAccess(teacherFiles: true, supervisionPage: true)),
        [DeptEntryId.teacherFiles, DeptEntryId.teacherSupervision, DeptEntryId.teacherRecords, DeptEntryId.newTeachers, DeptEntryId.teachersPay],
      );
    });

    test('a teachers\' supervisor never gets the staff-applicants row and reaches the teachers\' pay only through Payroll', () {
      final e = deptEntriesFor(ManagementKind.teachersSupervisor, const StaffAccess(teacherFiles: true));
      expect(e.any((x) => x.id == DeptEntryId.staffApplicants), isFalse);
      expect(e.firstWhere((x) => x.id == DeptEntryId.teachersPay).location, DeptRoutes.payroll);
    });

    test('the super admin and the supervisor have no department tab rows', () {
      expect(ids(ManagementKind.superAdmin), isEmpty);
      expect(ids(ManagementKind.supervisor), isEmpty);
    });

    test('rows that hang on another server answer say so', () {
      final ops = deptEntriesFor(ManagementKind.operationsManager, StaffAccess.none);
      expect(ops.firstWhere((e) => e.id == DeptEntryId.staffApplicants).needsHiringAccess, isTrue);
      final t = deptEntriesFor(ManagementKind.teachersManager, StaffAccess.none);
      expect(t.firstWhere((e) => e.id == DeptEntryId.teacherRecords).needsRecordsAccess, isTrue);
    });

    test('every row has a location, and the ones another part builds are marked temporary or reuse an existing screen', () {
      for (final k in ManagementKind.values) {
        for (final e in deptEntriesFor(k, const StaffAccess(teacherFiles: true, supervisionPage: true))) {
          expect(e.location, startsWith('/'), reason: '${e.id}');
        }
      }
      final temp = deptEntriesFor(ManagementKind.operationsManager, StaffAccess.none).where((e) => e.temporary).map((e) => e.id).toSet();
      expect(temp, {DeptEntryId.supervisorMonth, DeptEntryId.staffApplicants});
    });
  });

  group('the temporary Admin Web stand-in opens only a fixed list', () {
    test('allowed pages, their children, and nothing else', () {
      expect(DeptWeb.permits('/supervisor-month'), isTrue);
      expect(DeptWeb.permits('/teachers/files/abc-123'), isTrue);
      expect(DeptWeb.permits('/trials/new-students'), isTrue);
      expect(DeptWeb.permits('/accounts'), isFalse);
      expect(DeptWeb.permits('/payroll'), isFalse);
      expect(DeptWeb.permits('/teachers/files/../../accounts'), isFalse);
      expect(DeptWeb.permits('//evil.example/trials'), isFalse);
      expect(DeptWeb.permits('https://evil.example'), isFalse);
      expect(DeptWeb.permits(null), isFalse);
    });

    test('the route carries the path in its query and the id is encoded', () {
      final loc = Uri.parse(DeptRoutes.web('/teachers/files/${Uri.encodeComponent('a b')}'));
      expect(loc.path, DeptRoutes.webStandIn);
      expect(loc.queryParameters['path'], '/teachers/files/a%20b');
    });
  });

  group('the parent and teacher apps are unchanged', () {
    test('their tab sets are exactly what they were', () {
      const parent = AuthUser(id: 'p', displayName: 'P', role: UserRole.parent);
      const teacher = AuthUser(id: 't', displayName: 'T', role: UserRole.teacher);
      expect([for (final d in Shells.forUser(parent, roleTabs: true)) d.route], ['/chats', '/calls', '/subscriptions', '/settings']);
      expect([for (final d in Shells.forUser(teacher, roleTabs: true)) d.route], ['/chats', '/schedule', '/calls', '/settings']);
    });
  });

  group('parsers: tolerant, never a made-up number', () {
    test('organization structure', () {
      final d = OrgDepartment.parseStructure({
        'departments': [
          {
            'id': 'd1', 'kind': 'operations', 'displayName': 'Fake Ops',
            'manager': {'id': 'm', 'name': 'Fake M', 'isActive': true},
            'members': [
              {'id': 's', 'name': 'Fake S', 'isActive': true, 'position': 'supervisor', 'learnerCount': 4},
              {'name': 'no id'},
            ],
            'backups': [
              {'id': 'b', 'primary': {'id': 's', 'name': 'Fake S'}, 'backup': {'id': 'x', 'name': 'Fake X'}, 'status': 'active', 'activeUntil': '2027-02-01T00:00:00Z'},
            ],
          },
          {'kind': 'x'},
        ],
      });
      expect(d, hasLength(1));
      expect(d.single.members.single.studentCount, 4);
      expect(d.single.backups.single.status, 'active');
      expect(OrgDepartment.parseStructure(null), isEmpty);
    });

    test('new students and leads and trials and teacher files', () {
      final n = NewStudentRow.parseList({
        'students': [
          {
            'trialId': 't1', 'prospectName': 'Fake F', 'recordedAt': '2027-01-01T10:00:00Z', 'recordedBy': {'id': 'u', 'name': 'Fake U'},
            'parent': {'name': 'Fake P', 'phone': '+20111'},
            'children': [{'name': 'C', 'age': 7, 'course': 'Quran', 'teacher': {'id': 'x', 'name': 'T'}, 'subjects': [{}, {}]}],
            'enrolment': {'supervisor': {'id': 's', 'name': 'S'}, 'groupConversationId': 'g1', 'parentSignup': {'state': 'signed_up'}},
          },
          {'prospectName': 'no id'},
        ],
      });
      expect(n, hasLength(1));
      expect(n.single.assigned, isTrue);
      expect(n.single.groupConversationId, 'g1');
      expect(n.single.signupState, 'signed_up');
      expect(n.single.children.single.subjectCount, 2);

      final l = LeadPage.parse({
        'leads': [{'id': 'l1', 'displayName': 'Fake L', 'stage': 'contacted', 'followUpDue': true, 'owner': {'id': 'o', 'name': 'O'}}],
        'total': 1, 'counts': {'contacted': 1, 'lost': 0}, 'dueCount': 1,
      });
      expect(l.leads.single.followUpDue, isTrue);
      expect(l.counts['contacted'], 1);
      expect(l.dueCount, 1);

      final t = TrialRow.parseList({
        'trials': [
          {'id': 'a', 'prospect': {'displayName': 'P'}, 'students': [{'name': 'S'}], 'teacher': {'name': 'T'}, 'startsAt': '2027-01-01T10:00:00Z', 'durationMinutes': 30, 'outcome': 'awaiting'},
          {'id': 'b', 'prospect': {'displayName': 'P2'}, 'students': [], 'teacher': {'name': 'T'}, 'startsAt': '2027-01-05T10:00:00Z', 'durationMinutes': 30, 'outcome': 'upcoming'},
        ],
      });
      expect(t.first.id, 'b', reason: 'newest first');

      final f = TeacherFilesData.parse({
        'access': {'canViewFinance': true},
        'teachers': [{'id': 't', 'name': 'Fake T', 'isActive': true, 'studentCount': 3, 'openComplaints': 1, 'away': {'kind': 'leave', 'until': '2027-01-09'}}],
      });
      expect(f.canViewFinance, isTrue);
      expect(f.teachers.single.awayKind, 'leave');
      expect(TeacherFilesData.parse(null).teachers, isEmpty);
    });

    test('teacher records access reads only the attendance view', () {
      final a = TeacherRecordsAccess.parse({'attendance': {'view': true}, 'grants': {'view': false}});
      expect(a.attendance, isTrue);
      expect(a.grants, isFalse);
      expect(TeacherRecordsAccess.parse({}).attendance, isFalse);
    });
  });

  test('StaffAccess reads the two extra server flags and fails closed', () {
    final a = StaffAccess.fromBody({'lessonManager': true, 'teacherFiles': true, 'supervisionPage': true});
    expect(a.teacherFiles, isTrue);
    expect(a.supervisionPage, isTrue);
    final b = StaffAccess.fromBody({'teacherFiles': 'true'});
    expect(b.teacherFiles, isFalse);
  });
}
