import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/conversation.dart';
import '../../labels/presentation/labels_sheet.dart';
import '../application/conversations_controller.dart';
import '../application/management_chat_providers.dart';
import '../domain/management_feed.dart';
import '../domain/shift_handover.dart';
import 'chat_filter_bar.dart';
import 'conversation_tile.dart' show LabelChip;

/// Whose labels the viewer works with on this chat: the chat's supervisor when the viewer covers her (her labels are
/// shared both ways), else null = the viewer's own (web `labelOwnerFor`).
String? labelOwnerFor(
  Conversation c,
  List<SupervisorTab> tabs,
  String? viewerId,
) {
  final sup = c.supervisor?.id;
  if (sup == null || sup == viewerId) return null;
  for (final t in tabs) {
    if (t.id == sup) return t.canLabel ? sup : null;
  }
  return null;
}

/// One tab per supervisor plus "All", with unread counts. Only a supervisor's own tab turns red when one of her chats
/// holds an undecided held message (a shield mark and the words say so too, never colour alone).
class SupervisorTabsBar extends StatelessWidget {
  const SupervisorTabsBar({
    super.key,
    required this.tabs,
    required this.active,
    required this.unread,
    required this.held,
    required this.onSelect,
  });

  final List<SupervisorTab> tabs;

  /// Null is the "All" tab.
  final String? active;
  final Map<String, int> unread;
  final Set<String> held;
  final ValueChanged<String?> onSelect;

  @override
  Widget build(BuildContext context) {
    if (tabs.isEmpty) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);

    Widget tab({required String? id, required String name}) {
      final selected = active == id;
      final heldHere = id != null && held.contains(id);
      final n = id == null ? 0 : (unread[id] ?? 0);
      final bg = heldHere
          ? tokens.colorStatusDangerBg
          : selected
          ? tokens.colorBrandPrimary
          : tokens.colorSurfaceMuted;
      final fg = heldHere
          ? tokens.colorStatusDangerFg
          : selected
          ? tokens.colorBrandOnPrimary
          : tokens.colorTextSecondary;
      return Padding(
        padding: const EdgeInsetsDirectional.only(end: Spacing.spacing2),
        child: Semantics(
          button: true,
          selected: selected,
          label: [
            name,
            if (n > 0) l10n.mgmtTabUnread(n),
            if (heldHere) l10n.heldRowLabel,
          ].join('. '),
          child: ExcludeSemantics(
            child: Material(
              key: ValueKey('sup-tab-${id ?? 'all'}'),
              color: bg,
              shape: StadiumBorder(
                side: BorderSide(
                  color: heldHere
                      ? tokens.colorStatusDangerFg
                      : (selected
                            ? tokens.colorBrandPrimary
                            : tokens.colorBorderSubtle),
                ),
              ),
              clipBehavior: Clip.antiAlias,
              child: InkWell(
                onTap: () => onSelect(id),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(
                    minHeight: 36,
                    minWidth: 56,
                  ),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(
                      horizontal: Spacing.spacing4,
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        if (heldHere) ...[
                          Icon(Icons.shield_outlined, size: 14, color: fg),
                          const SizedBox(width: Spacing.spacing1),
                        ],
                        Text(
                          name,
                          style: theme.textTheme.labelMedium?.copyWith(
                            color: fg,
                            fontWeight: selected
                                ? FontWeight.w700
                                : FontWeight.w500,
                          ),
                        ),
                        if (n > 0) ...[
                          const SizedBox(width: Spacing.spacing2),
                          Container(
                            key: ValueKey('sup-tab-count-${id ?? 'all'}'),
                            constraints: const BoxConstraints(minWidth: 20),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 1,
                            ),
                            decoration: BoxDecoration(
                              color: theme.colorScheme.error,
                              borderRadius: const BorderRadius.all(
                                Radii.radiusFull,
                              ),
                            ),
                            child: Text(
                              n > 99 ? '99+' : '$n',
                              textAlign: TextAlign.center,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onError,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      );
    }

    return SizedBox(
      key: const ValueKey('sup-tabs'),
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing5,
          vertical: Spacing.spacing1,
        ),
        children: [
          tab(id: null, name: l10n.filterAll),
          for (final t in tabs) tab(id: t.id, name: t.name),
        ],
      ),
    );
  }
}

/// The filters with their counts, in the web's order (الكل، غير المقروءة، محجوزة، المفضلة، المجموعات، تنتظر ردّنا، انضممت
/// إليها، المؤرشفة، الأرشيف), plus Starred messages where this build has them. A filter that holds nothing is hidden
/// unless it is the open one; the archive is always offered.
class ManagementFilterBar extends StatelessWidget {
  const ManagementFilterBar({
    super.key,
    required this.selected,
    required this.counts,
    required this.onSelected,
    this.starredAvailable = false,
    this.starredSelected = false,
    this.onStarred,
  });

  final MgmtView selected;
  final Map<MgmtView, int> counts;
  final ValueChanged<MgmtView> onSelected;
  final bool starredAvailable;
  final bool starredSelected;
  final VoidCallback? onStarred;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    String withCount(String label, MgmtView v) => '$label ${counts[v] ?? 0}';
    bool show(MgmtView v) => selected == v || (counts[v] ?? 0) > 0;

    final entries = <(MgmtView, String)>[
      (MgmtView.all, withCount(l10n.filterAll, MgmtView.all)),
      (MgmtView.unread, withCount(l10n.filterUnread, MgmtView.unread)),
      if (show(MgmtView.held))
        (MgmtView.held, withCount(l10n.filterHeld, MgmtView.held)),
      (MgmtView.favorites, withCount(l10n.filterFavorites, MgmtView.favorites)),
      (MgmtView.groups, withCount(l10n.filterGroups, MgmtView.groups)),
      if (show(MgmtView.waiting))
        (MgmtView.waiting, withCount(l10n.mgmtFilterWaiting, MgmtView.waiting)),
      if (show(MgmtView.joined))
        (MgmtView.joined, withCount(l10n.mgmtFilterJoined, MgmtView.joined)),
      if (show(MgmtView.archived))
        (
          MgmtView.archived,
          withCount(l10n.mgmtFilterArchived, MgmtView.archived),
        ),
      (MgmtView.archive, l10n.mgmtFilterArchive),
    ];
    return SizedBox(
      key: const ValueKey('mgmt-filters'),
      height: 48,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
        children: [
          for (final (view, label) in entries)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
              child: ChatFilterPill(
                key: ValueKey('mgmt-filter-${view.name}'),
                label: label,
                selected: !starredSelected && view == selected,
                onTap: () => onSelected(view),
              ),
            ),
          if (starredAvailable)
            Padding(
              padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
              child: ChatFilterPill(
                key: const ValueKey('mgmt-filter-starred'),
                label: l10n.filterStarred,
                selected: starredSelected,
                onTap: onStarred ?? () {},
              ),
            ),
        ],
      ),
    );
  }
}

/// Filter by label: the labels in use under the open tab (the viewer's own under "All", the supervisor's under hers).
class LabelFilterRow extends StatelessWidget {
  const LabelFilterRow({
    super.key,
    required this.labels,
    required this.active,
    required this.onSelect,
  });

  final List<ConversationLabel> labels;
  final String? active;
  final ValueChanged<String?> onSelect;

  @override
  Widget build(BuildContext context) {
    if (labels.isEmpty) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return Semantics(
      container: true,
      label: l10n.mgmtLabelFilter,
      child: SizedBox(
        key: const ValueKey('label-filter'),
        height: 44,
        child: ListView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
          children: [
            for (final l in labels)
              Padding(
                padding: const EdgeInsetsDirectional.only(
                  end: Spacing.spacing2,
                ),
                child: Semantics(
                  button: true,
                  selected: active == l.id,
                  child: InkWell(
                    key: ValueKey('label-filter-${l.id}'),
                    borderRadius: BorderRadius.circular(6),
                    onTap: () => onSelect(active == l.id ? null : l.id),
                    child: Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 2,
                        vertical: 6,
                      ),
                      decoration: active == l.id
                          ? BoxDecoration(
                              borderRadius: BorderRadius.circular(6),
                              border: Border.all(
                                color: Theme.of(context).colorScheme.onSurface,
                                width: 1.5,
                              ),
                            )
                          : null,
                      child: ExcludeSemantics(
                        child: LabelChip(name: l.name, color: l.color),
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The banners above the management list: the live connection is down, a handover holds the viewer's chats (with the way
/// back) or she holds someone's, and a cover (away, or covering). Nothing draws for an account the server says has none.
class ManagementBanners extends ConsumerWidget {
  const ManagementBanners({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return const Column(
      mainAxisSize: MainAxisSize.min,
      children: [ChatOfflineBanner(), HandoverBanners(), CoverBanners()],
    );
  }
}

/// How long the live connection must stay down before the banner shows: re-making it when the app wakes is not an outage.
const offlineBannerDelay = Duration(seconds: 5);

class ChatOfflineBanner extends ConsumerStatefulWidget {
  const ChatOfflineBanner({super.key, this.delay = offlineBannerDelay});

  final Duration delay;

  @override
  ConsumerState<ChatOfflineBanner> createState() => _ChatOfflineBannerState();
}

class _ChatOfflineBannerState extends ConsumerState<ChatOfflineBanner> {
  Timer? _timer;
  bool _show = false;

  void _onConnected(bool connected) {
    if (connected) {
      _timer?.cancel();
      _timer = null;
      if (_show && mounted) setState(() => _show = false);
      return;
    }
    _timer ??= Timer(widget.delay, () {
      _timer = null;
      if (mounted && ref.read(chatsConnectedProvider).value != true) {
        setState(() => _show = true);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<AsyncValue<bool>>(chatsConnectedProvider, (_, next) {
      final connected = next.value;
      if (connected != null) _onConnected(connected);
    });
    final first = ref.watch(chatsConnectedProvider).value;
    if (first == false && _timer == null && !_show) _onConnected(false);
    if (!_show) return const SizedBox.shrink();
    return JawwidBanner(
      key: const ValueKey('chats-offline-banner'),
      message: L10n.of(context).chatsOfflineBanner,
      tone: JawwidBannerTone.warning,
    );
  }
}

/// "{substitute} holds your chats" with "Take my chats back", and "You are holding {primary}'s chats".
class HandoverBanners extends ConsumerWidget {
  const HandoverBanners({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final me = ref.watch(principalIdProvider);
    final rows =
        ref.watch(shiftHandoversProvider).value ?? const <ShiftHandover>[];
    if (me == null || rows.isEmpty) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        for (final h in rows.where((h) => h.primaryStaffId == me))
          _BannerRow(
            key: ValueKey('handover-mine-${h.id}'),
            text: l10n.handoverMine(h.substituteName),
            actionLabel: l10n.handoverTakeBack,
            onAction: () async {
              await ref
                  .read(managementChatRepositoryProvider)
                  .endHandover(h.id);
              ref.invalidate(shiftHandoversProvider);
            },
          ),
        for (final h in rows.where((h) => h.substituteStaffId == me))
          _BannerRow(
            key: ValueKey('handover-holding-${h.id}'),
            text: l10n.handoverHolding(h.primaryName),
          ),
      ],
    );
  }
}

/// The cover: who covers the viewer while she is away, and whom she covers, with Extend and End cover now where the
/// server says she may.
class CoverBanners extends ConsumerWidget {
  const CoverBanners({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final cover = ref.watch(myCoverProvider).value;
    if (cover == null) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final repo = ref.read(managementChatRepositoryProvider);

    Widget row(CoverInfo c, String text) => _BannerRow(
      key: ValueKey('cover-${c.id}'),
      text: text,
      actions: [
        if (c.canExtend)
          (
            l10n.coverExtend,
            () async {
              await repo.extendCover(c.id);
              ref.invalidate(myCoverProvider);
            },
          ),
        if (c.canEnd)
          (
            l10n.coverEndNow,
            () async {
              await repo.endCover(c.id);
              ref.invalidate(myCoverProvider);
            },
          ),
      ],
    );

    final away = cover.away;
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        if (away != null)
          row(
            away,
            away.status == 'scheduled'
                ? l10n.coverScheduledBanner(away.backupName)
                : l10n.coverAwayBanner(away.backupName),
          ),
        for (final c in cover.covering.where((c) => c.status == 'active'))
          row(c, l10n.coverCoveringBanner(c.supervisorName)),
      ],
    );
  }
}

class _BannerRow extends StatefulWidget {
  const _BannerRow({
    super.key,
    required this.text,
    this.actionLabel,
    this.onAction,
    this.actions = const [],
  });

  final String text;
  final String? actionLabel;
  final Future<void> Function()? onAction;
  final List<(String, Future<void> Function())> actions;

  @override
  State<_BannerRow> createState() => _BannerRowState();
}

class _BannerRowState extends State<_BannerRow> {
  bool _busy = false;
  String? _error;

  Future<void> _go(Future<void> Function() action) async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
    });
    try {
      await action();
    } catch (error) {
      if (mounted) setState(() => _error = refusalText(error, l10n));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    final actions = [
      if (widget.actionLabel != null && widget.onAction != null)
        (widget.actionLabel!, widget.onAction!),
      ...widget.actions,
    ];
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        color: tokens.colorSurfaceMuted,
        padding: const EdgeInsets.symmetric(
          horizontal: Spacing.spacing5,
          vertical: Spacing.spacing2,
        ),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(widget.text, style: theme.textTheme.bodyMedium),
                ),
                for (final (label, action) in actions)
                  TextButton(
                    onPressed: _busy ? null : () => _go(action),
                    child: Text(label),
                  ),
              ],
            ),
            if (_error != null)
              Text(
                _error!,
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.error,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// The row's actions, the web's `Menu`: mark unread or read, pin, favourite, mute, labels, archive. The labels entry works
/// with the labels the viewer has on this chat (a supervisor's when the viewer covers her).
Future<void> showManagementChatActions(
  BuildContext context,
  WidgetRef ref,
  Conversation c,
) async {
  final l10n = L10n.of(context);
  final controller = ref.read(conversationsControllerProvider.notifier);
  final messenger = ScaffoldMessenger.of(context);
  final viewerId = ref.read(principalIdProvider);
  final tabs =
      ref.read(supervisorTabsProvider).value ?? const <SupervisorTab>[];
  final owner = labelOwnerFor(c, tabs, viewerId);

  Future<void> run(Future<void> Function() action) async {
    try {
      await action();
    } catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
    }
  }

  await showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    builder: (sheet) {
      Widget entry(
        String key,
        IconData icon,
        String label,
        VoidCallback onTap,
      ) => ListTile(
        key: ValueKey(key),
        leading: Icon(icon),
        title: Text(label),
        onTap: () {
          Navigator.of(sheet).pop();
          onTap();
        },
      );
      return SafeArea(
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: Spacing.spacing5,
                  vertical: Spacing.spacing4,
                ),
                child: Semantics(
                  header: true,
                  child: Text(
                    c.displayTitle(
                      l10n.supervisionChatTitle,
                      trialGroupLabel: l10n.trialGroupTitle,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: Theme.of(sheet).textTheme.titleSmall,
                  ),
                ),
              ),
              const Divider(height: 1),
              entry(
                'chat-action-mark-unread',
                c.hasUnread
                    ? Icons.mark_chat_read_outlined
                    : Icons.mark_chat_unread_outlined,
                c.hasUnread ? l10n.markReadAction : l10n.markUnreadAction,
                () => run(() => controller.setMarkedUnread(c.id, !c.hasUnread)),
              ),
              entry(
                'chat-action-pin',
                c.isPinned ? Icons.push_pin : Icons.push_pin_outlined,
                c.isPinned ? l10n.mgmtActionUnpin : l10n.mgmtActionPin,
                () => run(() => controller.setPinned(c.id, !c.isPinned)),
              ),
              entry(
                'chat-action-favorite',
                c.isFavorite ? Icons.favorite : Icons.favorite_border,
                c.isFavorite ? l10n.unfavoriteAction : l10n.favoriteAction,
                () => run(() => controller.setFavorite(c.id, !c.isFavorite)),
              ),
              entry(
                'chat-action-labels',
                Icons.label_outline,
                l10n.mgmtActionLabels,
                () => showLabelsSheet(
                  context,
                  conversationId: c.id,
                  ownerId: owner,
                ),
              ),
              entry(
                'chat-action-mute',
                c.isMuted
                    ? Icons.notifications_active_outlined
                    : Icons.notifications_off_outlined,
                c.isMuted ? l10n.unmuteAction : l10n.muteAction,
                () => run(() => controller.setMuted(c.id, !c.isMuted)),
              ),
              entry(
                'chat-action-archive',
                c.isViewerArchived
                    ? Icons.unarchive_outlined
                    : Icons.archive_outlined,
                c.isViewerArchived ? l10n.unarchiveAction : l10n.archiveAction,
                () => run(
                  () => controller.setArchived(c.id, !c.isViewerArchived),
                ),
              ),
            ],
          ),
        ),
      );
    },
  );
}
