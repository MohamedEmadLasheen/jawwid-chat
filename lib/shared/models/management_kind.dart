import 'auth.dart';

/// The seven kinds of management account (all of them [UserRole.sales] in code), told apart from what the
/// SERVER says about the account and never from a name:
///
/// | Kind | `/me` staffRole | `GET /lessons/access` |
/// |---|---|---|
/// | [superAdmin] | `super_admin` | (anything) |
/// | [operationsManager] | `manager` | `operations` |
/// | [salesManager] | `manager` | `sales` |
/// | [teachersManager] | `manager` | `lessonManager` |
/// | [supervisor] (primary or backup) | `admin` or `coverage` | `operations` |
/// | [teachersSupervisor] | `admin` or `coverage` | `lessonManager` |
/// | [salesMember] | `admin` or `coverage` | `sales` |
///
/// Why this works: a department's `manager_id` holder has staff role `manager` and a department member
/// (supervisor or backup supervisor) has `admin` or `coverage` (database check on `chat.department_member`),
/// while `lessonManager`, `sales` and `operations` say which department, for a manager or a member.
/// Backup and primary supervisors both sit in the Operations department, so they are one kind here; their
/// chat tabs come from `GET /me/supervisor-tabs`, not from the bottom bar.
///
/// Precedence when one account holds several department flags (a manager of two departments, which the
/// server allows): operations, then sales, then teachers. No flag at all gives null and the caller keeps
/// the account's current tabs.
enum ManagementKind {
  superAdmin,
  operationsManager,
  salesManager,
  teachersManager,
  supervisor,
  teachersSupervisor,
  salesMember,
}

ManagementKind? managementKindOf({required String? staffRole, required StaffAccess access}) {
  switch (staffRole) {
    case 'super_admin':
      return ManagementKind.superAdmin;
    case 'manager':
      if (access.operations) return ManagementKind.operationsManager;
      if (access.sales) return ManagementKind.salesManager;
      if (access.lessonManager) return ManagementKind.teachersManager;
      return null;
    case 'admin':
    case 'coverage':
      if (access.operations) return ManagementKind.supervisor;
      if (access.sales) return ManagementKind.salesMember;
      if (access.lessonManager) return ManagementKind.teachersSupervisor;
      return null;
    default:
      return null;
  }
}
