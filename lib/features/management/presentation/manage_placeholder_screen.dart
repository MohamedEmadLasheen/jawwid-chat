import 'package:flutter/material.dart';

import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';

/// TEMPORARY body of a role tab that has no Admin Web page to stand in and no native screen yet (Academy,
/// Operations, My tasks). Only reachable with the role-tabs flag on ([kRoleTabs], off by default); it is
/// replaced, tab by tab, by the native screens.
class ManagePlaceholderScreen extends StatelessWidget {
  const ManagePlaceholderScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return SafeArea(
      child: JawwidErrorView(title: l10n.manageSoonTitle, body: l10n.manageSoonBody),
    );
  }
}
