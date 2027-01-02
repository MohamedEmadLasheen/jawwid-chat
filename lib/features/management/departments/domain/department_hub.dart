import '../../../../shared/models/auth.dart';
import '../../../../shared/models/management_kind.dart';

/// Every place a department tab opens. Owned by this part: the `own` group. The `other` group belongs to another
/// part of the management app; it is only NAMED here (a constant and, where that part has not landed, a clearly
/// marked temporary target) so the row opens a real place today and that part replaces the target, not the row.
abstract final class DeptRoutes {
  // ---- own: native screens of this part ----
  static const opsTeam = '/manage/ops/team';
  static const newStudents = '/manage/ops/new-students';
  static const leads = '/manage/sales/leads';
  static String lead(String id) => '$leads/${Uri.encodeComponent(id)}';
  static const trials = '/manage/sales/trials';
  static const teacherFiles = '/manage/teachers/files';

  /// A chat list of one supervisor's chats (an existing native place).
  static String supervisorChats(String supervisorId) => Uri(path: '/chats', queryParameters: {'supervisor': supervisorId}).toString();

  // ---- own: the TEMPORARY Admin Web stand-in, for a place with no native screen yet ----
  static const webStandIn = '/manage/dept-web';

  /// [path] must be on [DeptWeb.allowed]; anything else is not a page.
  static String web(String path, {Map<String, String> query = const {}}) =>
      Uri(path: webStandIn, queryParameters: {'path': path, ...query}).toString();

  // ---- other parts (constants; do not build them here) ----
  /// Family payments: the native payments screen that exists today. Part: payments and receipts (feat/mgmt-payments).
  static const familyPayments = '/payments';

  /// حصيلة المشرفات. Part: Academy (feat/mgmt-academy). TEMPORARY target: Admin Web's own page.
  static const supervisorMonth = '/manage/supervisor-month';

  /// Staff applicants of a department. Part: new staff (feat/mgmt-applicants). Today: the existing Admin Web tab.
  static const staffApplicants = '/manage/hiring';

  /// New teachers (applicants). Part: new teachers (feat/mgmt-applicants). Today: the existing Admin Web tab.
  static const newTeachers = '/manage/applicants';

  /// طلابي: a supervisor's own students. Part: the students page (PR #924). Not in this base.
  static const supervisedStudents = '/manage/students';

  /// المرتبات: the only place a teachers' supervisor sees the teachers' pay. Part: payroll.
  static const payroll = '/manage/payroll';
}

/// The Admin Web pages the temporary stand-in may show. A route parameter never becomes an arbitrary path.
abstract final class DeptWeb {
  static const allowed = <String>[
    '/supervisor-month',
    '/teachers/files',
    '/teachers/supervision',
    '/teacher-attendance',
    '/trials',
    '/trials/new-students',
  ];

  static bool permits(String? path) {
    if (path == null || !path.startsWith('/') || path.contains('..') || path.contains('//')) return false;
    return allowed.any((a) => path == a || path.startsWith('$a/'));
  }
}

/// The department tabs of the role tab set.
enum DeptTab { operations, sales, teachers }

/// One row of a department hub. [id] names the words and the icon; [location] is where a tap goes.
enum DeptEntryId {
  team,
  newStudents,
  familyPayments,
  supervisorMonth,
  staffApplicants,
  leads,
  trials,
  teacherFiles,
  teacherRecords,
  teacherSupervision,
  newTeachers,
  teachersPay,
}

class DeptEntry {
  const DeptEntry(this.id, this.location, {this.group = DeptGroup.work, this.temporary = false, this.needsHiringAccess = false, this.needsRecordsAccess = false});
  final DeptEntryId id;
  final String location;
  final DeptGroup group;

  /// The target is a stand-in for a screen that another part builds (drawn with a "temporary" mark).
  final bool temporary;

  /// Drawn only when `GET /hiring-applications/access` says the account may view applicants.
  final bool needsHiringAccess;

  /// Drawn only when `GET /teacher-records/access` opens the attendance page.
  final bool needsRecordsAccess;
}

enum DeptGroup { work, money, people }

/// The tab a kind sees, or null when the kind has none of the three.
DeptTab? deptTabOf(ManagementKind kind) => switch (kind) {
  ManagementKind.operationsManager => DeptTab.operations,
  ManagementKind.salesManager || ManagementKind.salesMember => DeptTab.sales,
  ManagementKind.teachersManager || ManagementKind.teachersSupervisor => DeptTab.teachers,
  ManagementKind.superAdmin || ManagementKind.supervisor => null,
};

/// The rows of one account's department tab. Server facts only ([kind] itself comes from `GET /me` and
/// `GET /lessons/access`); the few rows that hang on another server answer say so and are decided by the screen.
List<DeptEntry> deptEntriesFor(ManagementKind kind, StaffAccess access) => switch (kind) {
  ManagementKind.operationsManager => [
    const DeptEntry(DeptEntryId.team, DeptRoutes.opsTeam, group: DeptGroup.people),
    const DeptEntry(DeptEntryId.newStudents, DeptRoutes.newStudents, group: DeptGroup.people),
    const DeptEntry(DeptEntryId.familyPayments, DeptRoutes.familyPayments, group: DeptGroup.money),
    const DeptEntry(DeptEntryId.supervisorMonth, DeptRoutes.supervisorMonth, group: DeptGroup.money, temporary: true),
    const DeptEntry(DeptEntryId.staffApplicants, DeptRoutes.staffApplicants, group: DeptGroup.people, temporary: true, needsHiringAccess: true),
  ],
  ManagementKind.salesManager => [
    const DeptEntry(DeptEntryId.leads, DeptRoutes.leads),
    const DeptEntry(DeptEntryId.trials, DeptRoutes.trials),
    const DeptEntry(DeptEntryId.familyPayments, DeptRoutes.familyPayments, group: DeptGroup.money),
    const DeptEntry(DeptEntryId.supervisorMonth, DeptRoutes.supervisorMonth, group: DeptGroup.money, temporary: true),
    const DeptEntry(DeptEntryId.staffApplicants, DeptRoutes.staffApplicants, group: DeptGroup.people, temporary: true, needsHiringAccess: true),
  ],
  // The Sales member's Payments is a tab of its own; this tab holds the pipeline.
  ManagementKind.salesMember => [
    const DeptEntry(DeptEntryId.leads, DeptRoutes.leads),
    const DeptEntry(DeptEntryId.trials, DeptRoutes.trials),
  ],
  ManagementKind.teachersManager => [
    if (access.teacherFiles) const DeptEntry(DeptEntryId.teacherFiles, DeptRoutes.teacherFiles, group: DeptGroup.people),
    DeptEntry(DeptEntryId.teacherRecords, DeptRoutes.web('/teacher-attendance'), group: DeptGroup.people, temporary: true, needsRecordsAccess: true),
    const DeptEntry(DeptEntryId.newTeachers, DeptRoutes.newTeachers, group: DeptGroup.people, temporary: true),
    const DeptEntry(DeptEntryId.staffApplicants, DeptRoutes.staffApplicants, group: DeptGroup.people, temporary: true, needsHiringAccess: true),
  ],
  ManagementKind.teachersSupervisor => [
    if (access.teacherFiles) const DeptEntry(DeptEntryId.teacherFiles, DeptRoutes.teacherFiles, group: DeptGroup.people),
    if (access.supervisionPage) DeptEntry(DeptEntryId.teacherSupervision, DeptRoutes.web('/teachers/supervision'), group: DeptGroup.people, temporary: true),
    DeptEntry(DeptEntryId.teacherRecords, DeptRoutes.web('/teacher-attendance'), group: DeptGroup.people, temporary: true, needsRecordsAccess: true),
    const DeptEntry(DeptEntryId.newTeachers, DeptRoutes.newTeachers, group: DeptGroup.people, temporary: true),
    const DeptEntry(DeptEntryId.teachersPay, DeptRoutes.payroll, group: DeptGroup.money),
  ],
  ManagementKind.superAdmin || ManagementKind.supervisor => const [],
};
