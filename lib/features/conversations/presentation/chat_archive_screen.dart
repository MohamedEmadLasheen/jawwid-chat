import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/archived_conversation.dart';
import '../../../shared/models/conversation.dart';
import '../../../shared/utils/app_clock.dart';
import '../../../shared/utils/search_text.dart';
import '../application/chat_archive_controller.dart';
import '../application/conversations_controller.dart' show asAppError;
import 'chat_filter_bar.dart' show ChatFilterPill;
import 'conversation_tile.dart';

/// The staff archive (WhatsApp's "Archived"): chats the main list holds back, in two clearly labelled sections.
///
/// 1. [ArchiveKind.dead]: nobody left to answer.
/// 2. [ArchiveKind.idle]: still two live members, no message for 30 days.
///
/// Both sections are always shown with their counts, even when empty. A row opens the chat read-only, as today.
/// "Delete permanently" is not on the rows: it is an option inside the opened chat ([confirmAndDeleteArchivedChat]).
class ChatArchiveScreen extends ConsumerWidget {
  const ChatArchiveScreen({super.key, this.onOpenConversation});

  /// Overridable so widget tests can observe navigation without a router.
  final void Function(String conversationId)? onOpenConversation;

  void _open(BuildContext context, String id) {
    final handler = onOpenConversation;
    if (handler != null) {
      handler(id);
      return;
    }
    context.push(Routes.conversation(id));
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final state = ref.watch(chatArchiveControllerProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.chatArchiveTitle),
        titleTextStyle: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700),
      ),
      body: switch (state) {
        AsyncLoading() => JawwidLoadingView(label: l10n.chatArchiveTitle),
        AsyncError(:final error) => _error(context, ref, l10n, error),
        AsyncData(:final value) => _Sections(rows: value, onOpen: (id) => _open(context, id)),
      },
    );
  }

  Widget _error(BuildContext context, WidgetRef ref, L10n l10n, Object error) {
    final message = ErrorPresenter.present(asAppError(error), l10n);
    return ListView(
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        SizedBox(height: MediaQuery.sizeOf(context).height * 0.15),
        JawwidErrorView(
          title: l10n.chatArchiveErrorTitle,
          body: message.title,
          retryLabel: message.canRetry ? l10n.retryAction : null,
          onRetry: message.canRetry ? () => ref.read(chatArchiveControllerProvider.notifier).refresh() : null,
        ),
      ],
    );
  }
}

class _Sections extends ConsumerWidget {
  const _Sections({required this.rows, required this.onOpen});

  final List<ArchivedConversation> rows;
  final void Function(String conversationId) onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) =>
      ArchiveTabsBody(rows: rows, onOpen: onOpen);
}

/// The server's archive in two TABS side by side (owner, 2026-12-22: never stacked, so nothing is reached by scrolling to
/// the bottom): chats nobody can answer, and chats still between two live members that were idle for 30 days. Each tab
/// says how many it holds, also when it is empty. [query] narrows the rows by the chat's name, as the list's search does.
class ArchiveTabsBody extends ConsumerStatefulWidget {
  const ArchiveTabsBody({
    super.key,
    required this.rows,
    required this.onOpen,
    this.query = '',
  });

  final List<ArchivedConversation> rows;
  final void Function(String conversationId) onOpen;
  final String query;

  @override
  ConsumerState<ArchiveTabsBody> createState() => _ArchiveTabsBodyState();
}

class _ArchiveTabsBodyState extends ConsumerState<ArchiveTabsBody> {
  ArchiveKind _tab = ArchiveKind.dead;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final now = AppClock.now();
    final needle = widget.query.trim();
    final rows = [
      for (final r in widget.rows)
        if (needle.isEmpty || SearchText.matches(r.conversation.title, needle))
          r,
    ];
    DateTime newest(ArchivedConversation r) =>
        r.conversation.lastMessageAt ?? r.conversation.updatedAt;
    List<ArchivedConversation> of(ArchiveKind k) =>
        [
          for (final r in rows)
            if (r.kind == k) r,
        ]..sort((a, b) {
          final byTime = newest(b).compareTo(newest(a));
          return byTime != 0
              ? byTime
              : a.conversation.id.compareTo(b.conversation.id);
        });
    final dead = of(ArchiveKind.dead);
    final idle = of(ArchiveKind.idle);
    final shown = _tab == ArchiveKind.dead ? dead : idle;
    final title = _tab == ArchiveKind.dead
        ? l10n.chatArchiveDeadTitle
        : l10n.chatArchiveIdleTitle;
    final body = _tab == ArchiveKind.dead
        ? l10n.chatArchiveDeadBody
        : l10n.chatArchiveIdleBody;

    Widget tab(ArchiveKind kind, String label, int count) => Expanded(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing1),
        child: ChatFilterPill(
          key: ValueKey('archive-tab-${kind.name}'),
          label: '$label $count',
          selected: _tab == kind,
          onTap: () => setState(() => _tab = kind),
        ),
      ),
    );

    return RefreshIndicator(
      onRefresh: () => ref.read(chatArchiveControllerProvider.notifier).refresh(),
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          SliverToBoxAdapter(
            child: Padding(
              key: const ValueKey('archive-tabs'),
              padding: const EdgeInsets.symmetric(
                horizontal: Spacing.spacing4,
                vertical: Spacing.spacing3,
              ),
              // Two tabs always fit side by side, even on a phone: they share the row instead of scrolling it.
              child: Row(
                children: [
                  tab(ArchiveKind.dead, l10n.archiveTabDead, dead.length),
                  tab(ArchiveKind.idle, l10n.archiveTabIdle, idle.length),
                ],
              ),
            ),
          ),
          SliverMainAxisGroup(
            key: ValueKey('archive-section-${_tab.name}'),
            slivers: [
              SliverToBoxAdapter(
                child: _SectionHeader(
                  title: title,
                  body: body,
                  count: shown.length,
                ),
              ),
              if (shown.isEmpty)
                SliverToBoxAdapter(
                  child: Padding(
                    padding: const EdgeInsets.all(Spacing.spacing5),
                    child: Text(
                      l10n.archiveSectionEmpty,
                      key: const ValueKey('archive-section-empty'),
                    ),
                  ),
                ),
              SliverList.separated(
                itemCount: shown.length,
                separatorBuilder: (context, index) => const Divider(height: 1),
                itemBuilder: (context, index) => _ArchivedRow(
                  row: shown[index],
                  now: now,
                  onOpen: widget.onOpen,
                ),
              ),
            ],
          ),
          const SliverToBoxAdapter(child: SizedBox(height: Spacing.spacing5)),
        ],
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  const _SectionHeader({required this.title, required this.body, required this.count});

  final String title;
  final String body;
  final int count;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);
    return Container(
      width: double.infinity,
      color: tokens.colorSurfaceDefault,
      padding: const EdgeInsetsDirectional.fromSTEB(
        Spacing.spacing5,
        Spacing.spacing5,
        Spacing.spacing5,
        Spacing.spacing3,
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Semantics(
            header: true,
            child: Text(
              '$title ($count)',
              style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.w700),
            ),
          ),
          const SizedBox(height: Spacing.spacing1),
          Text(body, style: theme.textTheme.bodySmall),
        ],
      ),
    );
  }
}

class _ArchivedRow extends StatelessWidget {
  const _ArchivedRow({required this.row, required this.now, required this.onOpen});

  final ArchivedConversation row;
  final DateTime now;
  final void Function(String conversationId) onOpen;

  @override
  Widget build(BuildContext context) {
    final conversation = row.conversation;
    return KeyedSubtree(
      key: ValueKey('archive-row-${conversation.id}'),
      child: ConversationTile(conversation: conversation, now: now, onTap: () => onOpen(conversation.id)),
    );
  }
}

/// "Delete permanently" for an archived chat, from inside the open chat (its ⋮ menu): confirmation naming the chat,
/// then the server call. Returns true when the chat is gone (the caller leaves the screen).
Future<bool> confirmAndDeleteArchivedChat(BuildContext context, WidgetRef ref, Conversation conversation) async {
  final l10n = L10n.of(context);
  final messenger = ScaffoldMessenger.of(context);
  final confirmed = await showDialog<bool>(
    context: context,
    builder: (dialogContext) => AlertDialog(
      title: Text(l10n.chatArchiveDeleteTitle),
      content: Text(l10n.chatArchiveDeleteBody(conversation.title)),
      actions: [
        TextButton(
          key: const ValueKey('archive-delete-cancel'),
          onPressed: () => Navigator.of(dialogContext).pop(false),
          child: Text(l10n.cancelAction),
        ),
        TextButton(
          key: const ValueKey('archive-delete-confirm'),
          style: TextButton.styleFrom(foregroundColor: Theme.of(dialogContext).colorScheme.error),
          onPressed: () => Navigator.of(dialogContext).pop(true),
          child: Text(l10n.chatArchiveDeletePermanently),
        ),
      ],
    ),
  );
  if (confirmed != true) return false;
  try {
    await ref.read(chatArchiveControllerProvider.notifier).deletePermanently(conversation.id);
    messenger.showSnackBar(SnackBar(content: Text(l10n.chatArchiveDeleted)));
    return true;
  } catch (error) {
    final app = asAppError(error);
    // The 409s say why in the server's own words (a record that must be handled first); anything else is generic.
    final text = archiveRefusalCarriesMessage(app) ? app.serverMessage! : l10n.chatArchiveDeleteFailed;
    messenger.showSnackBar(SnackBar(content: Text(text)));
    return false;
  }
}
