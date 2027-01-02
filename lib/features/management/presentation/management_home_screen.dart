import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../l10n/app_localizations.dart';
import '../../notifications/presentation/notification_center_screen.dart';
import '../application/management_home_providers.dart';
import 'home_cards.dart';
import 'home_widgets.dart';

/// الرئيسية: what waits for this viewer's decision, the families waiting for a reply, and today's numbers. The server
/// decides what each part holds and whether the viewer gets it at all; a part it refuses is not drawn.
class ManagementHomeScreen extends ConsumerWidget {
  const ManagementHomeScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.tabHome),
        titleTextStyle: Theme.of(context).textTheme.titleLarge
            ?.copyWith(fontWeight: FontWeight.w700),
        actions: const [NotificationBell()],
      ),
      body: RefreshIndicator(
        onRefresh: () async => refreshManagementHome(ref),
        child: ListView(
          key: const ValueKey('management-home'),
          physics: const AlwaysScrollableScrollPhysics(),
          children: const [
            DecisionsCard(withApprovals: true),
            WaitingFamiliesCard(),
            TodayTiles(),
            SizedBox(height: 24),
          ],
        ),
      ),
    );
  }
}
