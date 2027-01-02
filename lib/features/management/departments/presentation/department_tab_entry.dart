import 'package:flutter/material.dart';

import '../../application/admin_web_config.dart';
import '../../application/role_tabs_flag.dart';
import '../../presentation/admin_web_screen.dart';
import '../../presentation/manage_placeholder_screen.dart';
import '../domain/department_hub.dart';
import 'department_hub_screen.dart';

/// The `/manage/operations`, `/manage/sales` and `/manage/teachers` tabs. With the role tabs on it is the native
/// department hub; with them off, the flag's whole point, it is exactly what it was (Admin Web's own page for Sales and
/// Teachers, the "coming soon" page for Operations, which the tab set never offered while the flag is off).
class DepartmentTabEntry extends StatelessWidget {
  const DepartmentTabEntry({super.key, required this.tab, this.roleTabs = kRoleTabs});

  final DeptTab tab;
  final bool roleTabs;

  @override
  Widget build(BuildContext context) {
    if (roleTabs) return const DepartmentHubScreen();
    return switch (tab) {
      DeptTab.operations => const ManagePlaceholderScreen(),
      DeptTab.sales => const AdminWebScreen(area: ManageArea.sales),
      DeptTab.teachers => const AdminWebScreen(area: ManageArea.teachers),
    };
  }
}
