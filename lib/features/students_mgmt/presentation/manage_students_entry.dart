import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../l10n/app_localizations.dart';
import '../../management/application/admin_web_config.dart';
import '../../management/application/role_tabs_flag.dart';
import '../../management/presentation/admin_web_screen.dart';
import 'students_list.dart';

/// The `/manage/students` tab (طلابي for a supervisor). With the role tabs on it is the native students list; with them
/// off, the flag's whole point, it is Admin Web's page exactly as it was.
class ManageStudentsEntry extends StatelessWidget {
  const ManageStudentsEntry({super.key, this.roleTabs = kRoleTabs});

  final bool roleTabs;

  @override
  Widget build(BuildContext context) {
    if (!roleTabs) return const AdminWebScreen(key: ValueKey('manage-students'), area: ManageArea.students);
    return Scaffold(
      appBar: AppBar(title: Text(L10n.of(context).smStudentsTitle)),
      body: MgmtStudentsList(onOpen: (s) => context.push(Routes.studentProfile(s.id), extra: s.name)),
    );
  }
}
