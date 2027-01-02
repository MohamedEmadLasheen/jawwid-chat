import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../data/applicant_repository.dart';
import '../domain/applicant_models.dart';

/// A file the applicant sent. Private: every open asks the server for a short-lived link first (never stored on screen
/// or logged), then hands it to the phone, exactly as the chat does for a document.
class ApplicantFileTile extends ConsumerStatefulWidget {
  const ApplicantFileTile({super.key, required this.circle, required this.applicationId, required this.file});
  final ApplicantCircle circle;
  final String applicationId;
  final ApplicantFile file;

  @override
  ConsumerState<ApplicantFileTile> createState() => _ApplicantFileTileState();
}

class _ApplicantFileTileState extends ConsumerState<ApplicantFileTile> {
  bool _busy = false;
  bool _failed = false;

  Future<void> _open() async {
    setState(() {
      _busy = true;
      _failed = false;
    });
    var ok = false;
    try {
      final url = await ref.read(applicantRepositoryProvider).fileUrl(widget.circle, widget.applicationId, widget.file.fileId);
      ok = await ref.read(attachmentOpenerProvider).open(url);
    } catch (_) {
      ok = false;
    }
    if (mounted) {
      setState(() {
        _busy = false;
        _failed = !ok;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final f = widget.file;
    final icon = f.isVideo
        ? Icons.play_circle_outline
        : f.isAudio
        ? Icons.graphic_eq
        : f.isImage
        ? Icons.image_outlined
        : Icons.insert_drive_file_outlined;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ListTile(
          key: ValueKey('ap-file-${f.fileId}'),
          contentPadding: EdgeInsets.zero,
          leading: Icon(icon),
          title: Text(f.name ?? f.kind, maxLines: 2, overflow: TextOverflow.ellipsis),
          trailing: _busy
              ? const SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2))
              : TextButton(onPressed: _open, child: Text(l10n.apFileOpen)),
          onTap: _busy ? null : _open,
        ),
        if (_failed)
          Padding(
            padding: const EdgeInsetsDirectional.only(bottom: Spacing.spacing3),
            child: Text(l10n.apFileFailed, style: TextStyle(color: Theme.of(context).colorScheme.error)),
          ),
      ],
    );
  }
}
