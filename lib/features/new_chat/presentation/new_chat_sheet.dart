import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../app/router.dart';
import '../../../l10n/app_localizations.dart';
import '../../staff_groups/application/staff_groups_providers.dart';
import '../application/new_chat_providers.dart';
import 'join_group_screen.dart';
import 'new_direct_chat_screen.dart';
import 'new_family_group_screen.dart';

/// The chat list's "new chat" entry for management accounts: a sheet offering what the server allows this person.
///   * a chat with a person: always;
///   * a family group: while `GET /org/group-candidates` lists a family;
///   * a staff group: while `GET /conversations/staff-groups/access` says yes (the flag is the server's);
///   * join a group: while `GET /seats/candidates` lists a group of their teachers.
/// [onOpen] opens a conversation (default: the chat route).
Future<void> showNewChatSheet(BuildContext context, {void Function(String conversationId)? onOpen}) {
  final router = GoRouter.maybeOf(context);
  void open(String id) => onOpen != null ? onOpen(id) : router?.push(Routes.conversation(id));
  final navigator = Navigator.of(context);

  Future<void> page(Widget Function(void Function(String) done) build) => navigator.push<void>(
    MaterialPageRoute<void>(
      builder: (_) => build((id) {
        // Close the sub page first, then open the chat over the list.
        navigator.pop();
        open(id);
      }),
    ),
  );

  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => _NewChatSheet(
      onDirect: () {
        Navigator.pop(sheet);
        page((done) => NewDirectChatScreen(onOpen: done));
      },
      onFamily: () {
        Navigator.pop(sheet);
        page((done) => NewFamilyGroupScreen(onCreated: done));
      },
      onStaffGroup: () {
        Navigator.pop(sheet);
        router?.push(Routes.newStaffGroup);
      },
      onJoin: () {
        Navigator.pop(sheet);
        page((done) => JoinGroupScreen(onJoined: done));
      },
    ),
  );
}

class _NewChatSheet extends ConsumerWidget {
  const _NewChatSheet({
    required this.onDirect,
    required this.onFamily,
    required this.onStaffGroup,
    required this.onJoin,
  });

  final VoidCallback onDirect;
  final VoidCallback onFamily;
  final VoidCallback onStaffGroup;
  final VoidCallback onJoin;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final family = ref.watch(canCreateFamilyGroupProvider).value ?? false;
    final staff = ref.watch(canCreateStaffGroupProvider);
    final join = ref.watch(canJoinSeatProvider).value ?? false;
    return SafeArea(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          ListTile(
            key: const ValueKey('new-chat-direct'),
            leading: const Icon(Icons.chat_bubble_outline),
            title: Text(l10n.newChatDirect),
            onTap: onDirect,
          ),
          if (family)
            ListTile(
              key: const ValueKey('new-chat-family'),
              leading: const Icon(Icons.family_restroom_outlined),
              title: Text(l10n.newChatFamilyGroup),
              onTap: onFamily,
            ),
          if (staff)
            ListTile(
              key: const ValueKey('new-chat-staff'),
              leading: const Icon(Icons.group_add_outlined),
              title: Text(l10n.staffGroupNew),
              onTap: onStaffGroup,
            ),
          if (join)
            ListTile(
              key: const ValueKey('new-chat-join'),
              leading: const Icon(Icons.login_outlined),
              title: Text(l10n.newChatJoinGroup),
              onTap: onJoin,
            ),
        ],
      ),
    );
  }
}

/// The app-bar button that opens [showNewChatSheet]; absent unless [newChatEntryEnabledProvider] says so.
class NewChatButton extends ConsumerWidget {
  const NewChatButton({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (!ref.watch(newChatEntryEnabledProvider)) return const SizedBox.shrink();
    return IconButton(
      key: const ValueKey('new-chat'),
      tooltip: L10n.of(context).newChatTooltip,
      icon: const Icon(Icons.edit_square),
      onPressed: () => showNewChatSheet(context),
    );
  }
}
