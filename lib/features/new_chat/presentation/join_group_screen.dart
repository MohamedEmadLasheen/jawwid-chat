import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../application/new_chat_providers.dart';
import '../data/new_chat_repository.dart';

/// "Join a group" (SeatParts.tsx JoinGroupDialog): the groups of the viewer's own teachers, by title, teacher and
/// children (never a message). Joining posts a line every member reads, then opens the chat. The server lists and
/// decides; a refusal is shown as the server worded it.
class JoinGroupScreen extends ConsumerStatefulWidget {
  const JoinGroupScreen({super.key, required this.onJoined});

  final void Function(String conversationId) onJoined;

  @override
  ConsumerState<JoinGroupScreen> createState() => _JoinGroupScreenState();
}

class _JoinGroupScreenState extends ConsumerState<JoinGroupScreen> {
  String _query = '';
  String? _joining;
  String? _error;

  Future<void> _join(SeatGroup group) async {
    setState(() {
      _joining = group.conversationId;
      _error = null;
    });
    try {
      await ref.read(newChatRepositoryProvider).joinSeat(group.conversationId);
      ref.invalidate(conversationsControllerProvider);
      ref.invalidate(seatCandidatesProvider);
      if (mounted) widget.onJoined(group.conversationId);
    } catch (error) {
      if (mounted) {
        setState(() {
          _joining = null;
          _error = refusalText(error, L10n.of(context));
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final groups = ref.watch(seatCandidatesProvider(_query));

    return Scaffold(
      appBar: AppBar(title: Text(l10n.newChatJoinGroup)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(Spacing.spacing4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l10n.newChatJoinHint, style: theme.textTheme.bodySmall),
                const SizedBox(height: Spacing.spacing3),
                TextField(
                  key: const ValueKey('join-search'),
                  decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l10n.newChatJoinSearch),
                  onChanged: (v) => setState(() => _query = v.trim()),
                ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: Spacing.spacing2),
                    child: Text(
                      _error!,
                      key: const ValueKey('join-error'),
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child: switch (groups) {
              AsyncLoading() => const JawwidLoadingView(),
              AsyncError(:final error) => JawwidErrorView(
                title: l10n.errorServerTitle,
                body: refusalText(error, l10n),
                retryLabel: l10n.retryAction,
                onRetry: () => ref.invalidate(seatCandidatesProvider(_query)),
              ),
              AsyncData(:final value) when value.isEmpty => JawwidEmptyView(
                title: l10n.newChatJoinEmpty,
                icon: Icons.groups_outlined,
              ),
              AsyncData(:final value) => ListView(
                children: [
                  for (final g in value)
                    Padding(
                      key: ValueKey('seat-${g.conversationId}'),
                      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing4, vertical: Spacing.spacing2),
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(g.displayTitle, style: theme.textTheme.titleSmall),
                                Text(
                                  [
                                    if (g.teacherName.isNotEmpty) l10n.newChatJoinTeacher(g.teacherName),
                                    if (g.learners.isNotEmpty && (g.title ?? '').isNotEmpty) g.learners.join('، '),
                                  ].join('، '),
                                  style: theme.textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                          const SizedBox(width: Spacing.spacing3),
                          if (g.membership == 'none')
                            FilledButton.tonal(
                              key: ValueKey('join-${g.conversationId}'),
                              style: FilledButton.styleFrom(minimumSize: const Size(0, 40)),
                              onPressed: _joining != null ? null : () => _join(g),
                              child: Text(l10n.newChatJoinAction),
                            )
                          else
                            OutlinedButton(
                              key: ValueKey('open-${g.conversationId}'),
                              style: OutlinedButton.styleFrom(minimumSize: const Size(0, 40)),
                              onPressed: () => widget.onJoined(g.conversationId),
                              child: Text(g.membership == 'seated' ? l10n.newChatJoinJoined : l10n.newChatJoinMember),
                            ),
                        ],
                      ),
                    ),
                ],
              ),
            },
          ),
        ],
      ),
    );
  }
}
