import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/archived_conversation.dart';
import '../../../shared/utils/app_clock.dart';
import '../application/chat_archive_controller.dart';
import '../application/conversations_controller.dart' show asAppError;
import 'conversation_tile.dart';

/// The staff archive (WhatsApp's "Archived"): chats the main list holds back, in two clearly labelled sections.
///
/// 1. [ArchiveKind.dead]: nobody left to answer.
/// 2. [ArchiveKind.idle]: still two live members, no message for 30 days.
///
/// A row opens the chat read-only, as today. "Delete permanently" is offered here and nowhere else, only on rows the
/// server marked `viewerMayDeleteArchived`, behind a confirmation that names the chat.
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
        AsyncData(:final value) => value.isEmpty
            ? ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: [
                  const SizedBox(height: Spacing.spacing9),
                  JawwidEmptyView(
                    icon: Icons.archive_outlined,
                    title: l10n.chatArchiveEmptyTitle,
                    body: l10n.chatArchiveEmptyBody,
                  ),
                ],
              )
            : _Sections(rows: value, onOpen: (id) => _open(context, id)),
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
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final now = AppClock.now();
    final dead = [for (final r in rows) if (r.kind == ArchiveKind.dead) r];
    final idle = [for (final r in rows) if (r.kind == ArchiveKind.idle) r];

    Widget section(Key key, String title, String body, List<ArchivedConversation> items) => SliverMainAxisGroup(
          key: key,
          slivers: [
            SliverToBoxAdapter(child: _SectionHeader(title: title, body: body, count: items.length)),
            SliverList.separated(
              itemCount: items.length,
              separatorBuilder: (context, index) => const Divider(height: 1),
              itemBuilder: (context, index) => _ArchivedRow(row: items[index], now: now, onOpen: onOpen),
            ),
          ],
        );

    return RefreshIndicator(
      onRefresh: () => ref.read(chatArchiveControllerProvider.notifier).refresh(),
      child: CustomScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        slivers: [
          if (dead.isNotEmpty)
            section(const ValueKey('archive-section-dead'), l10n.chatArchiveDeadTitle, l10n.chatArchiveDeadBody, dead),
          if (idle.isNotEmpty)
            section(const ValueKey('archive-section-idle'), l10n.chatArchiveIdleTitle, l10n.chatArchiveIdleBody, idle),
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

class _ArchivedRow extends ConsumerWidget {
  const _ArchivedRow({required this.row, required this.now, required this.onOpen});

  final ArchivedConversation row;
  final DateTime now;
  final void Function(String conversationId) onOpen;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final conversation = row.conversation;
    return Column(
      key: ValueKey('archive-row-${conversation.id}'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        ConversationTile(conversation: conversation, now: now, onTap: () => onOpen(conversation.id)),
        if (row.mayDelete)
          Align(
            alignment: AlignmentDirectional.centerEnd,
            child: Padding(
              padding: const EdgeInsetsDirectional.only(end: Spacing.spacing3),
              child: TextButton.icon(
                key: ValueKey('archive-delete-${conversation.id}'),
                style: TextButton.styleFrom(foregroundColor: Theme.of(context).colorScheme.error),
                icon: const Icon(Icons.delete_forever_outlined),
                label: Text(l10n.chatArchiveDeletePermanently),
                onPressed: () => _confirmAndDelete(context, ref),
              ),
            ),
          ),
      ],
    );
  }

  Future<void> _confirmAndDelete(BuildContext context, WidgetRef ref) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final title = row.conversation.title;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(l10n.chatArchiveDeleteTitle),
        content: Text(l10n.chatArchiveDeleteBody(title)),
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
    if (confirmed != true) return;

    try {
      await ref.read(chatArchiveControllerProvider.notifier).deletePermanently(row.conversation.id);
      messenger.showSnackBar(SnackBar(content: Text(l10n.chatArchiveDeleted)));
    } catch (error) {
      final app = asAppError(error);
      // The 409s say why in the server's own words (a record that must be handled first); anything else is generic.
      final text = archiveRefusalCarriesMessage(app) ? app.serverMessage! : l10n.chatArchiveDeleteFailed;
      messenger.showSnackBar(SnackBar(content: Text(text)));
    }
  }
}
