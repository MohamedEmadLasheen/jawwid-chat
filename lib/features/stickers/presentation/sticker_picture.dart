import 'package:flutter/material.dart';

import '../../../core/media/local_image.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';

/// How wide a sticker is drawn in a chat, in logical points (the owner asked for 140-160).
const double kStickerChatWidth = 150;

/// A sticker in the message list: the picture alone, no bubble, no caption (PD-90). While it is
/// still going up it is dimmed with a spinner; if the send failed it carries the error mark.
class StickerPicture extends StatelessWidget {
  const StickerPicture({
    super.key,
    required this.attachment,
    this.isSending = false,
    this.hasFailed = false,
  });

  final Attachment attachment;
  final bool isSending;
  final bool hasFailed;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final tokens = JawwidTokens.of(context);

    return Semantics(
      image: true,
      label: l10n.stickerLabel,
      child: SizedBox.square(
        key: const ValueKey('sticker-picture'),
        dimension: kStickerChatWidth,
        child: Stack(
          alignment: Alignment.center,
          fit: StackFit.expand,
          children: [
            _image(),
            if (isSending)
              Center(
                child: SizedBox.square(
                  dimension: 22,
                  child: CircularProgressIndicator(strokeWidth: 2, color: tokens.colorBrandPrimary),
                ),
              ),
            if (hasFailed)
              Center(child: Icon(Icons.error_outline, color: Theme.of(context).colorScheme.error)),
          ],
        ),
      ),
    );
  }

  Widget _image() {
    final url = attachment.url;
    if (url == null || url.isEmpty) return const SizedBox.shrink();
    const unavailable = Icon(Icons.broken_image_outlined, size: 40);
    if (attachment.isLocal) {
      return Image(
        image: localImageProvider(url),
        fit: BoxFit.contain,
        errorBuilder: (_, _, _) => unavailable,
      );
    }
    return Image.network(
      url,
      fit: BoxFit.contain,
      errorBuilder: (_, _, _) => unavailable,
    );
  }
}
