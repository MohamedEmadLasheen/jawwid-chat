import '../../../shared/models/management_kind.dart';
import '../../../shared/models/user_role.dart';

/// Where `/students` and `/students/:id` send an account, or null to let it in.
///
/// * a teacher: her own Student Profile at `/students/:id` (unchanged), never the list;
/// * a management account (the server's facts make it one: [kind] is not null) while the native page is [enabled]:
///   the student page and the list;
/// * everyone else (parents, students, a management account with the page off): their chats.
String? studentsRedirect({required String location, required UserRole? role, required ManagementKind? kind, required bool enabled, required String studentsPrefix, required String chats}) {
  final isStudents = location == studentsPrefix || location.startsWith('$studentsPrefix/');
  if (!isStudents) return null;
  if (role == UserRole.teacher) return location == studentsPrefix ? chats : null;
  if (role == UserRole.sales && kind != null && enabled) return null;
  return chats;
}
