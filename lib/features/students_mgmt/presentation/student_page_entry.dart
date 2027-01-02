import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../shared/models/user_role.dart';
import '../../student_profile/presentation/student_profile_screen.dart';
import 'mgmt_student_screen.dart';

/// What `/students/:learnerId` builds: the teacher's own Student Profile for a teacher (unchanged), the management
/// student page for a management account. The router has already sent everyone else away; an account that is neither
/// (which cannot reach here) gets the teacher's screen, whose server answer is a plain refusal.
class StudentPageEntry extends ConsumerWidget {
  const StudentPageEntry({super.key, required this.learnerId, this.name});

  final String learnerId;
  final String? name;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final management = ref.watch(authControllerProvider.select((s) => s.user?.managementKind != null)) && ref.watch(currentRoleProvider) == UserRole.sales;
    return management ? MgmtStudentScreen(learnerId: learnerId, name: name) : StudentProfileScreen(learnerId: learnerId);
  }
}
