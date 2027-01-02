import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../../design/widgets/state_views.dart';
import '../../../../l10n/app_localizations.dart';
import '../../application/admin_web_session.dart';
import '../domain/department_hub.dart';

/// TEMPORARY: a place of a department tab that has no native screen yet (a teacher's full file, the attendance and
/// complaints records, teacher follow-up, the trials page). It is Admin Web's own page, with the web's own permissions,
/// pushed over the shell with a Back and a banner that says so. Only a path on [DeptWeb.allowed] opens; the screen
/// that replaces one of these is built by the part named in [DeptRoutes].
class DeptWebScreen extends ConsumerWidget {
  const DeptWebScreen({super.key, required this.path, this.query = const {}});

  final String path;
  final Map<String, String> query;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final session = ref.watch(adminWebSessionProvider);
    final ok = DeptWeb.permits(path);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.deptWebTitle)),
      body: Column(
        children: [
          JawwidBanner(message: l10n.mgHomeWebBanner, icon: Icons.construction_outlined),
          Expanded(
            child: !ok || session.config == null
                ? JawwidErrorView(title: l10n.manageUnavailableTitle, body: l10n.manageUnavailableBody)
                : WebViewWidget(controller: session.controllerForPath(path, query)),
          ),
        ],
      ),
    );
  }
}
