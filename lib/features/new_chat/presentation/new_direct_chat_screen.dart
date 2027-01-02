import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../design/widgets/state_views.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/search_fold.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../conversations/application/open_direct_controller.dart';
import '../../conversations/application/people_search_provider.dart';
import '../../conversations/data/people_search_repository.dart';
import '../application/new_chat_providers.dart';

/// New direct chat (NewDirectChatDialog.tsx): the teachers and colleagues the server lists, and any registered person
/// (a parent too) found by typing part of a name. Opening an existing chat returns it; the server decides every pair
/// and a refusal is shown as the server worded it.
class NewDirectChatScreen extends ConsumerStatefulWidget {
  const NewDirectChatScreen({super.key, required this.onOpen});

  final void Function(String conversationId) onOpen;

  @override
  ConsumerState<NewDirectChatScreen> createState() => _NewDirectChatScreenState();
}

class _NewDirectChatScreenState extends ConsumerState<NewDirectChatScreen> {
  final _search = TextEditingController();
  String _term = '';
  String? _error;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _open(String personId, String? existing) async {
    if (existing != null) {
      widget.onOpen(existing);
      return;
    }
    final conversation = await ref.read(openDirectControllerProvider.notifier).open(personId);
    if (!mounted) return;
    if (conversation != null) {
      ref.invalidate(conversationsControllerProvider);
      widget.onOpen(conversation.id);
      return;
    }
    final failure = ref.read(openDirectControllerProvider).failure;
    if (failure == null) return; // a duplicate tap, already in flight
    ref.read(openDirectControllerProvider.notifier).acknowledge();
    setState(() => _error = refusalText(failure, L10n.of(context)));
  }

  String _kind(L10n l10n, String? kind) => switch (kind) {
    'teacher' => l10n.newChatKindTeacher,
    'staff' => l10n.newChatKindStaff,
    'contact' => l10n.newChatKindParent,
    _ => '',
  };

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final searching = isSearchable(_term);
    final opening = ref.watch(openDirectControllerProvider);

    final rows = <({String id, String name, String kind, String? conversationId})>[];
    Widget? status;
    if (searching) {
      final found = ref.watch(peopleSearchProvider(_term));
      found.when(
        data: (hits) {
          for (final PersonHit h in hits) {
            rows.add((id: h.id, name: h.displayName, kind: _kind(l10n, h.kind), conversationId: h.conversationId));
          }
        },
        loading: () => status = const JawwidLoadingView(),
        error: (_, _) => status = JawwidErrorView(
          title: l10n.errorServerTitle,
          body: l10n.errorServerBody,
          retryLabel: l10n.retryAction,
          onRetry: () => ref.invalidate(peopleSearchProvider(_term)),
        ),
      );
    } else {
      final cands = ref.watch(directCandidatesProvider);
      cands.when(
        data: (list) {
          for (final c in list) {
            // One letter is too short to ask the server, but the list the server gave is filtered here (the web does).
            if (_term.isNotEmpty && searchMatchRanges(c.name, _term).isEmpty) continue;
            rows.add((id: c.id, name: c.name, kind: _kind(l10n, c.kind), conversationId: null));
          }
        },
        loading: () => status = const JawwidLoadingView(),
        error: (e, _) => status = JawwidErrorView(
          title: l10n.errorServerTitle,
          body: refusalText(e, l10n),
          retryLabel: l10n.retryAction,
          onRetry: () => ref.invalidate(directCandidatesProvider),
        ),
      );
    }

    return Scaffold(
      appBar: AppBar(title: Text(l10n.newChatDirect)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(Spacing.spacing4),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(l10n.newChatDirectHint, style: theme.textTheme.bodySmall),
                const SizedBox(height: Spacing.spacing3),
                TextField(
                  key: const ValueKey('new-direct-search'),
                  controller: _search,
                  textInputAction: TextInputAction.search,
                  decoration: InputDecoration(prefixIcon: const Icon(Icons.search), hintText: l10n.newChatDirectSearch),
                  onChanged: (v) => setState(() {
                    _term = v.trim();
                    _error = null;
                  }),
                ),
                if (_error != null)
                  Padding(
                    padding: const EdgeInsets.only(top: Spacing.spacing2),
                    child: Text(
                      _error!,
                      key: const ValueKey('new-direct-error'),
                      style: TextStyle(color: theme.colorScheme.error),
                    ),
                  ),
              ],
            ),
          ),
          Expanded(
            child:
                status ??
                (rows.isEmpty
                    ? Center(child: Text(l10n.newChatDirectNone))
                    : ListView.builder(
                        itemCount: rows.length,
                        itemBuilder: (context, i) {
                          final r = rows[i];
                          return ListTile(
                            key: ValueKey('direct-person-${r.id}'),
                            leading: JawwidAvatar(displayName: r.name),
                            title: Text(r.name),
                            subtitle: r.kind.isEmpty ? null : Text(r.kind),
                            enabled: !opening.isInFlight,
                            trailing: opening.isOpening(r.id)
                                ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
                                : null,
                            onTap: () => _open(r.id, r.conversationId),
                          );
                        },
                      )),
          ),
        ],
      ),
    );
  }
}
