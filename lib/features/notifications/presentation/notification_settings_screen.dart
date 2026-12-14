import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/push/phone_notification_settings.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/user_role.dart';
import '../../../shared/utils/clock_time.dart';
import '../application/notification_center_controller.dart';
import '../domain/inbox.dart';

/// The server's category for optional offers and promotions. The Offers section appears only when the settings
/// response lists it (the server decides who is offered it).
const offersCategory = 'marketing';

/// PD-34: Settings → Notifications. Quiet hours (in this account's own zone), names on
/// the lock screen, and which kinds push. An operational kind (lessons, payments, calls)
/// is shown always on: it cannot be switched off, and saying so beats a switch that
/// silently refuses.
class NotificationSettingsScreen extends ConsumerWidget {
  const NotificationSettingsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final state = ref.watch(notificationSettingsProvider);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.settingsNotifications)),
      body: state.when(
        loading: () => const JawwidLoadingView(),
        error: (error, _) {
          final message = ErrorPresenter.present(asAppErrorOf(error), l10n);
          return JawwidErrorView(
            title: message.title,
            body: message.body,
            // Always offered: the screen must never be a dead end.
            retryLabel: l10n.retryAction,
            onRetry: () => ref.invalidate(notificationSettingsProvider),
          );
        },
        data: (settings) => _SettingsList(settings: settings),
      ),
    );
  }
}

class _SettingsList extends ConsumerWidget {
  const _SettingsList({required this.settings});

  final NotificationSettings settings;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);
    final role = ref.watch(currentRoleProvider);
    final controller = ref.read(notificationSettingsProvider.notifier);

    Future<void> apply(Future<void> Function() change) async {
      final messenger = ScaffoldMessenger.maybeOf(context);
      try {
        await change();
      } catch (error) {
        final message = ErrorPresenter.present(asAppErrorOf(error), l10n);
        messenger
          ?..hideCurrentSnackBar()
          ..showSnackBar(SnackBar(content: Text(message.title)));
      }
    }

    Future<void> pickTime({required bool start}) async {
      final minute = start ? settings.quietStartMinute : settings.quietEndMinute;
      final picked = await showTime12(
        context,
        initialTime: TimeOfDay(hour: minute ~/ 60, minute: minute % 60),
      );
      if (picked == null) return;
      final value = picked.hour * 60 + picked.minute;
      await apply(() => controller.change(
            quietEnabled: true,
            quietStartMinute: start ? value : settings.quietStartMinute,
            quietEndMinute: start ? settings.quietEndMinute : value,
          ));
    }

    // The phone's own notification settings: where the last word is. Says where to go when it cannot be opened.
    Future<void> openPhoneSettings() async {
      final messenger = ScaffoldMessenger.maybeOf(context);
      final opened = await ref.read(phoneNotificationSettingsProvider).open();
      if (!opened) messenger?.showSnackBar(SnackBar(content: Text(l10n.notificationSettingsOsNote)));
    }

    final offers = settings.categories.where((c) => c.category == offersCategory).firstOrNull;

    String clock(int minute) =>
        formatClockTime(context, TimeOfDay(hour: minute ~/ 60, minute: minute % 60));

    return ListView(
      padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing9),
      children: [
        SwitchListTile(
          key: const ValueKey('notification-settings-quiet'),
          title: Text(l10n.notificationSettingsQuietHours),
          subtitle: Text(l10n.notificationSettingsQuietHoursBody),
          value: settings.quietEnabled,
          onChanged: (on) => apply(() => controller.change(
                quietEnabled: on,
                quietStartMinute: settings.quietStartMinute,
                quietEndMinute: settings.quietEndMinute,
              )),
        ),
        if (settings.quietEnabled) ...[
          ListTile(
            key: const ValueKey('notification-settings-quiet-from'),
            title: Text(l10n.notificationSettingsFrom),
            trailing: Text(clock(settings.quietStartMinute)),
            onTap: () => pickTime(start: true),
          ),
          ListTile(
            key: const ValueKey('notification-settings-quiet-until'),
            title: Text(l10n.notificationSettingsUntil),
            trailing: Text(clock(settings.quietEndMinute)),
            onTap: () => pickTime(start: false),
          ),
        ],
        if (!settings.quietIsDefault)
          ListTile(
            key: const ValueKey('notification-settings-quiet-default'),
            title: Text(l10n.notificationSettingsUseDefault, style: TextStyle(color: tokens.colorTextLink)),
            onTap: () => apply(() => controller.change(resetQuietHours: true)),
          ),
        const Divider(),
        SwitchListTile(
          key: const ValueKey('notification-settings-names'),
          title: Text(l10n.notificationSettingsShowNames),
          subtitle: Text(
            role == UserRole.teacher ? l10n.notificationSettingsShowNamesTeacherBody : l10n.notificationSettingsShowNamesBody,
          ),
          value: settings.showPreviews,
          onChanged: (on) => apply(() => controller.change(showPreviews: on)),
        ),
        const Divider(),
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing3, Spacing.spacing5, 0),
          child: Text(l10n.notificationSettingsCategories, style: Theme.of(context).textTheme.titleSmall),
        ),
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing2, Spacing.spacing5, 0),
          child: Text(l10n.notificationSettingsCategoriesBody, style: TextStyle(color: tokens.colorTextSecondary)),
        ),
        for (final c in settings.categories.where((c) => c.category != offersCategory))
          // A locked category (calls, lessons, payments, tasks, system) is always on: it reads as "on", not as a
          // greyed-out switch that looks broken.
          if (c.locked)
            ListTile(
              key: ValueKey('notification-settings-category-${c.category}'),
              title: Text(_categoryName(l10n, c.category)),
              // WHY it cannot be changed here, and WHERE the phone controls it.
              subtitle: Text(l10n.notificationSettingsLockedWhy),
              isThreeLine: true,
              trailing: Icon(Icons.check_circle, color: tokens.colorTextSecondary),
              // Tapping it goes to where it CAN be changed: the phone's own notification settings.
              onTap: openPhoneSettings,
            )
          else
            SwitchListTile(
              key: ValueKey('notification-settings-category-${c.category}'),
              title: Text(_categoryName(l10n, c.category)),
              subtitle: c.category == 'call' ? Text(l10n.notificationSettingsCallsHint) : null,
              value: c.push,
              onChanged: (on) => apply(() => controller.change(categories: {c.category: on})),
            ),
        // Offers: a separate, optional consent. Only when the server offers it to this person; never locked, never
        // pre-selected (the server's value is shown as is, and a missing/unknown value reads as off).
        if (offers != null && !offers.locked) ...[
          const Divider(),
          Padding(
            padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing3, Spacing.spacing5, 0),
            child: Text(l10n.notificationSettingsOffers, style: Theme.of(context).textTheme.titleSmall),
          ),
          SwitchListTile(
            key: const ValueKey('notification-settings-offers'),
            title: Text(l10n.notificationSettingsOffersSwitch),
            subtitle: Text(l10n.notificationSettingsOffersBody),
            isThreeLine: true,
            value: offers.push,
            onChanged: (on) => apply(() => controller.change(categories: {offersCategory: on})),
          ),
        ],
        Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(Spacing.spacing5, Spacing.spacing4, Spacing.spacing5, 0),
          child: Text(
            key: const ValueKey('notification-settings-os-note'),
            l10n.notificationSettingsOsNote,
            style: TextStyle(color: tokens.colorTextSecondary),
          ),
        ),
        ListTile(
          key: const ValueKey('notification-settings-open-phone'),
          leading: const Icon(Icons.settings_outlined),
          title: Text(l10n.notificationSettingsOpenPhone),
          trailing: const Icon(Icons.open_in_new),
          onTap: openPhoneSettings,
        ),
      ],
    );
  }

  static String _categoryName(L10n l10n, String category) => switch (category) {
        'lesson' => l10n.notificationsTabLessons,
        'payment' => l10n.notificationsTabPayments,
        'conversation' => l10n.notificationCategoryMessages,
        'call' => l10n.notificationCategoryCalls,
        'task' => l10n.notificationCategoryTasks,
        'announcement' => l10n.notificationCategoryAnnouncements,
        _ => l10n.notificationCategorySystem,
      };
}
