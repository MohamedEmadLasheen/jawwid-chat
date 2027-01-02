import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../../profile/application/profile_controller.dart';
import '../application/new_chat_providers.dart';

/// Rename a family group (ConversationInfo.tsx FamilyGroupRename). Built only when the server said this viewer may
/// (`viewerMayRename`); the PATCH decides again and a refusal is shown as the server worded it.
class FamilyGroupRenameTile extends ConsumerStatefulWidget {
  const FamilyGroupRenameTile({super.key, required this.conversationId, required this.currentTitle});

  final String conversationId;
  final String currentTitle;

  @override
  ConsumerState<FamilyGroupRenameTile> createState() => _FamilyGroupRenameTileState();
}

class _FamilyGroupRenameTileState extends ConsumerState<FamilyGroupRenameTile> {
  bool _busy = false;

  Future<void> _rename() async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    final value = await showDialog<String>(
      context: context,
      builder: (_) => _RenameDialog(current: widget.currentTitle),
    );
    if (value == null || value.isEmpty || value == widget.currentTitle || !mounted) return;
    setState(() => _busy = true);
    try {
      await ref.read(newChatRepositoryProvider).renameGroup(widget.conversationId, value);
      ref.invalidate(conversationProfileProvider(widget.conversationId));
      ref.invalidate(conversationsControllerProvider);
    } catch (error) {
      messenger.showSnackBar(SnackBar(content: Text(refusalText(error, l10n))));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return ListTile(
      key: const ValueKey('family-group-rename'),
      leading: const Icon(Icons.edit_outlined),
      title: Text(l10n.familyGroupRenameAction),
      subtitle: Text(widget.currentTitle),
      enabled: !_busy,
      onTap: _rename,
    );
  }
}

/// Owns its controller, so it is disposed with the dialog and not while the dialog is still animating out.
class _RenameDialog extends StatefulWidget {
  const _RenameDialog({required this.current});

  final String current;

  @override
  State<_RenameDialog> createState() => _RenameDialogState();
}

class _RenameDialogState extends State<_RenameDialog> {
  late final _controller = TextEditingController(text: widget.current);

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return AlertDialog(
      title: Text(l10n.familyGroupRenameAction),
      content: TextField(
        key: const ValueKey('family-rename-field'),
        controller: _controller,
        autofocus: true,
        maxLength: 120,
        decoration: InputDecoration(labelText: l10n.familyGroupRenameLabel),
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: Text(l10n.cancelAction)),
        FilledButton(onPressed: () => Navigator.pop(context, _controller.text.trim()), child: Text(l10n.saveAction)),
      ],
    );
  }
}
