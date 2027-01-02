import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:webview_flutter/webview_flutter.dart';

import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../application/admin_web_session.dart';
import '../domain/management_home.dart';

/// TEMPORARY: the real Admin Web page a home row opens while its native screen belongs to a later part. Clearly marked,
/// pushed over the shell with a Back, and one of a fixed list ([ManageWebPage]); the web's own permissions apply.
class ManageWebPageScreen extends ConsumerWidget {
  const ManageWebPageScreen({super.key, required this.page});

  final ManageWebPage page;

  String _title(L10n l10n) => switch (page) {
    ManageWebPage.hiring => l10n.mgHomeHiring,
    ManageWebPage.needsAction => l10n.mgHomeTileNoResult,
    ManageWebPage.instalments => l10n.mgHomeTileOverdue,
    ManageWebPage.receipts => l10n.mgHomeTileReceipts,
    ManageWebPage.unsupervised => l10n.mgHomeTileUnsupervised,
  };

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final session = ref.watch(adminWebSessionProvider);
    return Scaffold(
      appBar: AppBar(title: Text(_title(l10n))),
      body: Column(
        children: [
          JawwidBanner(
            message: l10n.mgHomeWebBanner,
            icon: Icons.construction_outlined,
          ),
          Expanded(
            child: session.config == null
                ? JawwidErrorView(
                    title: l10n.manageUnavailableTitle,
                    body: l10n.manageUnavailableBody,
                  )
                : WebViewWidget(controller: session.controllerForPage(page)),
          ),
        ],
      ),
    );
  }
}
