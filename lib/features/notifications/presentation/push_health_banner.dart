import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/push/device_push_state.dart';
import '../../../core/push/phone_notification_settings.dart';
import '../../../core/push/push_permission_explainer.dart';
import '../../../core/push/push_registration.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../application/push_health.dart';

/// A strip at the top of the signed-in app when the PHONE's own settings would keep a call from ringing (PD-64): notifications
/// are off for the app, or the call channel was switched off or turned down. It has one button, which opens the page that fixes
/// it: the call channel's own page for a muted or lowered ring, the app's notification page when notifications are off.
///
/// It says nothing when nothing is wrong, and nothing on a phone it cannot read. It re-reads the phone every time the app
/// comes back to the front, so the strip goes away as soon as the person has fixed it -- and the server is told the new state
/// at the same moment, so what support sees is what the phone is.
class PushHealthBanner extends ConsumerStatefulWidget {
  const PushHealthBanner({super.key});

  @override
  ConsumerState<PushHealthBanner> createState() => _PushHealthBannerState();
}

class _PushHealthBannerState extends ConsumerState<PushHealthBanner> with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    ref.invalidate(devicePushStateProvider);
    // The server learns the new state too (best effort; registering is idempotent).
    ref.read(pushRegistrarProvider)?.refreshState();
  }

  @override
  Widget build(BuildContext context) {
    // The question was just answered: read the phone again (the prompt's answer is not announced).
    ref.listen(pushPermissionSettledProvider, (_, settled) {
      if (settled) ref.invalidate(devicePushStateProvider);
    });
    final issue = ref.watch(pushIssueProvider);
    if (issue == null) return const SizedBox.shrink();

    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final theme = Theme.of(context);
    final text = switch (issue) {
      PushIssue.notificationsOff => l10n.pushIssueNotificationsOff,
      PushIssue.callChannelMuted => l10n.pushIssueCallChannelMuted,
      PushIssue.callChannelLowered => l10n.pushIssueCallChannelLowered,
    };

    return Material(
      color: tokens.colorStatusWarningBg,
      child: SafeArea(
        bottom: false,
        child: Padding(
          key: ValueKey('push-health-banner-${issue.name}'),
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing2),
          child: Row(
            children: [
              Icon(Icons.notifications_off_outlined, size: 20, color: tokens.colorStatusWarningFg),
              const SizedBox(width: Spacing.spacing2),
              Expanded(
                child: Text(text, style: theme.textTheme.bodyMedium?.copyWith(color: tokens.colorStatusWarningFg)),
              ),
              const SizedBox(width: Spacing.spacing2),
              TextButton(
                key: const ValueKey('push-health-open-settings'),
                onPressed: () async {
                  final settings = ref.read(phoneNotificationSettingsProvider);
                  // The call channel's own page for a muted or lowered ring; the app's page when notifications are off.
                  if (issue == PushIssue.notificationsOff) {
                    await settings.open();
                  } else {
                    await settings.openCallChannel();
                  }
                },
                child: Text(l10n.pushIssueOpenSettings),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
