import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../application/admin_web_config.dart';
import '../application/admin_web_session.dart';

/// A Management tab: the real Admin Web page, in the app. Same pages, same API, same permissions as the web;
/// the server answers every request, and this screen only offers the page.
class AdminWebScreen extends ConsumerWidget {
  const AdminWebScreen({super.key, required this.area});

  final ManageArea area;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final session = ref.watch(adminWebSessionProvider);
    if (session.config == null) {
      return SafeArea(
        child: JawwidErrorView(
          title: l10n.manageUnavailableTitle,
          body: l10n.manageUnavailableBody,
        ),
      );
    }
    return SafeArea(
      child: WebViewWidget(controller: session.controllerFor(area)),
    );
  }
}
