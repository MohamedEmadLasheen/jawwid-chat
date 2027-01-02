import 'package:flutter/material.dart';

import '../application/admin_web_config.dart';
import '../application/role_tabs_flag.dart';
import 'admin_web_screen.dart';
import 'management_home_screen.dart';

/// The `/manage/home` tab. With the role tabs on it is the native home (الرئيسية); with them off, the flag's whole point,
/// it is exactly what it was: Admin Web's own Today page.
class ManageHomeEntry extends StatelessWidget {
  const ManageHomeEntry({super.key, this.roleTabs = kRoleTabs});

  final bool roleTabs;

  @override
  Widget build(BuildContext context) => roleTabs
      ? const ManagementHomeScreen()
      : const AdminWebScreen(area: ManageArea.home);
}
