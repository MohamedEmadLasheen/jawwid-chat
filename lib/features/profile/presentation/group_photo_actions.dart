import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/errors/error_presenter.dart';
import '../../../core/media/media_picker.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../application/profile_controller.dart';

/// PD-71: set, change or remove a group's own photo, on the group info screen.
///
/// Built only when the server said this viewer may (`viewerMayChangePhoto`: a supervisor, a manager or a teacher in
/// the group); the API refuses everyone else on every call, so hiding this is a courtesy, never the rule. Remove is
/// offered only when the group HAS a photo of its own: without one the picture shown is the child's, which is not
/// this group's to remove.
class GroupPhotoActions extends ConsumerStatefulWidget {
  const GroupPhotoActions({super.key, required this.groupId, required this.hasOwnPhoto});

  final String groupId;
  final bool hasOwnPhoto;

  @override
  ConsumerState<GroupPhotoActions> createState() => _GroupPhotoActionsState();
}

class _GroupPhotoActionsState extends ConsumerState<GroupPhotoActions> {
  bool _busy = false;

  Future<void> _run(Future<void> Function() action) async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      await action();
      // The profile is re-read for the new picture, and the chat list for its row.
      ref.invalidate(conversationProfileProvider(widget.groupId));
      ref.invalidate(conversationsControllerProvider);
    } on MediaPickException {
      // The picker said why; nothing was sent.
    } on AppError catch (error) {
      messenger.showSnackBar(SnackBar(
        content: Text(error.code == 'COMM.PROFILE_PHOTO_INVALID'
            ? l10n.profilePhotoInvalid
            : ErrorPresenter.present(error, l10n).title),
      ));
    } catch (_) {
      // A transport failure during the PUT is not an AppError.
      messenger.showSnackBar(SnackBar(content: Text(l10n.profilePhotoFailed)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pick() => _run(() async {
        final picked = await ref.read(mediaPickerProvider).pickImage();
        if (picked == null) return;
        await ref.read(profilePhotoRepositoryProvider).set(picked, groupId: widget.groupId);
      });

  Future<void> _remove() =>
      _run(() => ref.read(profilePhotoRepositoryProvider).remove(groupId: widget.groupId));

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: Spacing.spacing5),
      child: Wrap(
        alignment: WrapAlignment.center,
        spacing: Spacing.spacing3,
        children: [
          OutlinedButton.icon(
            key: const ValueKey('group-photo-change'),
            onPressed: _busy ? null : _pick,
            icon: const Icon(Icons.photo_camera_outlined),
            label: Text(_busy
                ? l10n.profilePhotoSaving
                : widget.hasOwnPhoto
                    ? l10n.profilePhotoChange
                    : l10n.profilePhotoAdd),
          ),
          if (widget.hasOwnPhoto)
            TextButton.icon(
              key: const ValueKey('group-photo-remove'),
              onPressed: _busy ? null : _remove,
              icon: const Icon(Icons.delete_outline),
              label: Text(l10n.profilePhotoRemove),
            ),
        ],
      ),
    );
  }
}
