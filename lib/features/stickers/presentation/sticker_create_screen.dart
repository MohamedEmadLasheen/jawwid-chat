import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/repositories.dart' show PendingAttachment, PendingVoiceNote, UploadedAttachment;
import '../../../core/media/media_picker.dart' show MediaPickException, MediaPickFailure;
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../messages/application/voice_composer_controller.dart';
import '../application/sticker_providers.dart';
import '../data/sticker_art.dart';
import '../data/sticker_images.dart';
import '../domain/sticker.dart';
import '../domain/sticker_export_policy.dart';
import 'sticker_sound.dart';
import 'sticker_video_editor.dart';

/// A sticker the person made, ready to send: the WebP upload and the words on it.
class CreatedSticker {
  const CreatedSticker({required this.webp, required this.words, this.sound, this.clip});

  /// The still picture. For a video sticker it is the POSTER (the frame, the words on it).
  final PendingAttachment webp;
  final String words;

  /// PD-90 4/4: the optional recording made on the create screen (null: a silent sticker).
  final PendingVoiceNote? sound;

  /// PD-90 PR 5: the converted clip of a video sticker, already in storage. Null for a still sticker.
  final UploadedAttachment? clip;
}

/// Create-your-own (PD-90). Big choices, "من صورة", "كلام بس" and (PR 5) "فيديو"; no settings.
/// [conversationId] is the chat the sticker is for: a video goes up into it to be converted, so the
/// "فيديو" choice shows only when it is given.
Future<CreatedSticker?> showStickerCreate(BuildContext context, {String? conversationId}) {
  return Navigator.of(context, rootNavigator: true).push<CreatedSticker>(
    MaterialPageRoute(fullscreenDialog: true, builder: (_) => StickerCreateScreen(conversationId: conversationId)),
  );
}

class StickerCreateScreen extends ConsumerWidget {
  const StickerCreateScreen({super.key, this.conversationId});

  final String? conversationId;

  /// "فيديو": record now or pick one, then the editor (trim, words, send).
  Future<void> _fromVideo(BuildContext context, WidgetRef ref) async {
    final l10n = L10n.of(context);
    final picker = ref.read(stickerVideoPickerProvider);
    final record = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(Spacing.spacing5),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(l10n.stickerVideoUpToSix, style: Theme.of(sheet).textTheme.bodyMedium),
              const SizedBox(height: Spacing.spacing4),
              if (picker.canRecord) ...[
                _BigButton(
                  key: const ValueKey('sticker-video-record'),
                  icon: Icons.videocam_outlined,
                  label: l10n.stickerVideoRecord,
                  onPressed: () => Navigator.of(sheet).pop(true),
                ),
                const SizedBox(height: Spacing.spacing4),
              ],
              _BigButton(
                key: const ValueKey('sticker-video-pick'),
                icon: Icons.video_library_outlined,
                label: l10n.stickerVideoPickGallery,
                onPressed: () => Navigator.of(sheet).pop(false),
              ),
            ],
          ),
        ),
      ),
    );
    if (record == null || !context.mounted) return;
    try {
      final video = record ? await picker.record() : await picker.pick();
      if (video == null || !context.mounted) return;
      final result = await Navigator.of(context).push<CreatedSticker>(
        MaterialPageRoute(builder: (_) => StickerVideoEditor(conversationId: conversationId!, video: video)),
      );
      if (result != null && context.mounted) Navigator.of(context).pop(result);
    } on Object catch (error) {
      if (context.mounted) _say(context, _pickFailure(l10n, error, camera: record));
    }
  }

  void _say(BuildContext context, String text) {
    ScaffoldMessenger.of(context)
      ..hideCurrentSnackBar()
      ..showSnackBar(SnackBar(content: Text(text), behavior: SnackBarBehavior.floating));
  }

  String _pickFailure(L10n l10n, Object error, {bool camera = false}) {
    if (error is MediaPickException) {
      return switch (error.reason) {
        MediaPickFailure.typeNotAllowed => l10n.stickerFileNotSupported,
        MediaPickFailure.tooLarge => l10n.attachmentTooLarge,
        MediaPickFailure.unsupported => camera ? l10n.cameraUnavailable : l10n.stickerPickFailed,
        MediaPickFailure.permissionDenied =>
          camera ? l10n.cameraPermissionDenied : l10n.attachmentPermissionDenied,
        MediaPickFailure.failed => l10n.stickerPickFailed,
      };
    }
    return l10n.stickerPickFailed;
  }

  Future<void> _openPhotoEditor(BuildContext context, Uint8List bytes) async {
    final result = await Navigator.of(context).push<CreatedSticker>(
      MaterialPageRoute(builder: (_) => StickerPhotoEditor(bytes: bytes)),
    );
    if (result != null && context.mounted) Navigator.of(context).pop(result);
  }

  Future<void> _fromPhoto(BuildContext context, WidgetRef ref) async {
    final l10n = L10n.of(context);
    final source = await showModalBottomSheet<bool>(
      context: context,
      useRootNavigator: true,
      builder: (sheet) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(Spacing.spacing5),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              _BigButton(
                key: const ValueKey('sticker-source-gallery'),
                icon: Icons.photo_library_outlined,
                label: l10n.stickerChooseGallery,
                onPressed: () => Navigator.of(sheet).pop(false),
              ),
              if (!kIsWeb) ...[
                const SizedBox(height: Spacing.spacing4),
                _BigButton(
                  key: const ValueKey('sticker-source-camera'),
                  icon: Icons.photo_camera_outlined,
                  label: l10n.stickerTakePhoto,
                  onPressed: () => Navigator.of(sheet).pop(true),
                ),
              ],
            ],
          ),
        ),
      ),
    );
    if (source == null || !context.mounted) return;
    try {
      final picker = ref.read(stickerSourcePickerProvider);
      final bytes = source ? await picker.takePhoto() : await picker.pickPhoto();
      if (bytes == null || !context.mounted) return;
      await _openPhotoEditor(context, bytes);
    } on Object catch (error) {
      if (context.mounted) _say(context, _pickFailure(l10n, error, camera: source));
    }
  }

  Future<void> _fromFile(BuildContext context, WidgetRef ref) async {
    final l10n = L10n.of(context);
    try {
      final bytes = await ref.read(stickerSourcePickerProvider).pickStickerFile();
      if (bytes == null || !context.mounted) return;
      await _openPhotoEditor(context, bytes);
    } on Object catch (error) {
      if (context.mounted) _say(context, _pickFailure(l10n, error));
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.stickerCreateTitle)),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(Spacing.spacing5),
          children: [
            _BigChoice(
              key: const ValueKey('sticker-create-photo'),
              icon: Icons.photo_outlined,
              label: l10n.stickerFromPhoto,
              onPressed: () => _fromPhoto(context, ref),
            ),
            const SizedBox(height: Spacing.spacing5),
            _BigChoice(
              key: const ValueKey('sticker-create-words'),
              icon: Icons.text_fields,
              label: l10n.stickerWordsOnly,
              onPressed: () async {
                final result = await Navigator.of(context).push<CreatedSticker>(
                  MaterialPageRoute(builder: (_) => const StickerWordsEditor()),
                );
                if (result != null && context.mounted) Navigator.of(context).pop(result);
              },
            ),
            if (conversationId != null) ...[
              const SizedBox(height: Spacing.spacing5),
              _BigChoice(
                key: const ValueKey('sticker-create-video'),
                icon: Icons.videocam_outlined,
                label: l10n.stickerFromVideo,
                onPressed: () => _fromVideo(context, ref),
              ),
            ],
            const SizedBox(height: Spacing.spacing6),
            Center(
              child: TextButton(
                key: const ValueKey('sticker-create-file'),
                onPressed: () => _fromFile(context, ref),
                child: Text(l10n.stickerFromFile),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _BigChoice extends StatelessWidget {
  const _BigChoice({super.key, required this.icon, required this.label, required this.onPressed});

  final IconData icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Semantics(
      button: true,
      label: label,
      child: Material(
        color: theme.colorScheme.secondaryContainer,
        borderRadius: Radii.card,
        child: InkWell(
          borderRadius: Radii.card,
          onTap: onPressed,
          child: SizedBox(
            height: 150,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(icon, size: 52, color: theme.colorScheme.onSecondaryContainer),
                const SizedBox(height: Spacing.spacing3),
                Text(
                  label,
                  style: theme.textTheme.titleLarge?.copyWith(color: theme.colorScheme.onSecondaryContainer),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _BigButton extends StatelessWidget {
  const _BigButton({super.key, required this.icon, required this.label, required this.onPressed});

  final IconData icon;
  final String label;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => SizedBox(
        width: double.infinity,
        height: 56,
        child: FilledButton.tonalIcon(onPressed: onPressed, icon: Icon(icon), label: Text(label)),
      );
}

/// The send button of both editors: big, one action. [busy] shows "جارٍ تجهيز الستيكر…".
class _SendBar extends StatelessWidget {
  const _SendBar({required this.enabled, required this.busy, required this.onSend});

  final bool enabled;
  final bool busy;
  final VoidCallback onSend;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return SizedBox(
      width: double.infinity,
      height: 56,
      child: FilledButton.icon(
        key: const ValueKey('sticker-send'),
        onPressed: enabled && !busy ? onSend : null,
        icon: busy
            ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
            : const Icon(Icons.send),
        label: Text(busy ? l10n.stickerPreparing : l10n.stickerSendNow),
      ),
    );
  }
}

/// The square preview, painted by the same code that makes the exported picture.
class _Preview extends StatelessWidget {
  const _Preview({required this.spec, this.onScaleStart, this.onScaleUpdate});

  final StickerSpec spec;
  final GestureScaleStartCallback? onScaleStart;
  final GestureScaleUpdateCallback? onScaleUpdate;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Semantics(
      image: true,
      label: l10n.stickerPreviewLabel,
      child: AspectRatio(
        aspectRatio: 1,
        child: DecoratedBox(
          decoration: BoxDecoration(
            color: theme.colorScheme.surfaceContainerHighest,
            borderRadius: Radii.card,
          ),
          child: GestureDetector(
            behavior: HitTestBehavior.opaque,
            onScaleStart: onScaleStart,
            onScaleUpdate: onScaleUpdate,
            child: LayoutBuilder(
              builder: (context, box) => CustomPaint(
                key: const ValueKey('sticker-preview'),
                size: Size.square(box.maxWidth),
                painter: StickerPainter(spec),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Photo
// ---------------------------------------------------------------------------------------------

/// A photo (or a ready sticker file) becomes a sticker. The background is removed on the phone;
/// if that cannot be done the picture is used with rounded corners -- the person is never blocked.
class StickerPhotoEditor extends ConsumerStatefulWidget {
  const StickerPhotoEditor({super.key, required this.bytes});

  final Uint8List bytes;

  @override
  ConsumerState<StickerPhotoEditor> createState() => _StickerPhotoEditorState();
}

class _StickerPhotoEditorState extends ConsumerState<StickerPhotoEditor> {
  PreparedPhoto? _prepared;
  PhotoArt? _art;
  final _text = TextEditingController();
  bool _busy = false;
  bool _failedToOpen = false;

  double _startZoom = 1;

  @override
  void initState() {
    super.initState();
    _prepare();
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _prepare() async {
    try {
      final prepared = await preparePhoto(widget.bytes, ref.read(backgroundRemoverProvider));
      if (!mounted) return;
      setState(() {
        _prepared = prepared;
        _art = PhotoArt(image: prepared.image, roundedCorners: prepared.roundedFallback);
      });
    } on Object {
      if (mounted) setState(() => _failedToOpen = true);
    }
  }

  /// A recording in progress must be stopped before sending (the sound is optional, never half-made).
  bool get _recordingSound => ref.watch(voiceComposerProvider(kStickerSoundKey)).isActive &&
      !ref.watch(voiceComposerProvider(kStickerSoundKey)).isReviewing;

  StickerSpec get _spec => StickerSpec(photo: _art, text: _text.text);

  Future<void> _send() async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      final webp = await ref.read(stickerExporterProvider).export(_spec);
      if (!mounted) return;
      if (webp == null) {
        messenger.showSnackBar(SnackBar(content: Text(l10n.stickerExportFailed), behavior: SnackBarBehavior.floating));
        setState(() => _busy = false);
        return;
      }
      // The recording (if any) leaves the screen with the sticker: taking it also stops this
      // screen from throwing it away when it closes.
      final sound = ref.read(voiceComposerProvider(kStickerSoundKey).notifier).takeDraft();
      Navigator.of(context).pop(CreatedSticker(webp: webp, words: _text.text.trim(), sound: sound));
    } on Object {
      if (!mounted) return;
      messenger.showSnackBar(SnackBar(content: Text(l10n.stickerExportFailed), behavior: SnackBarBehavior.floating));
      setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final art = _art;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.stickerFromPhoto)),
      body: SafeArea(
        child: _failedToOpen
            ? Center(child: Text(l10n.stickerPickFailed))
            : art == null
                ? Center(
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const CircularProgressIndicator(),
                        const SizedBox(height: Spacing.spacing4),
                        Text(l10n.stickerRemovingBackground),
                      ],
                    ),
                  )
                : ListView(
                    // A short form: everything is built, so nothing below the fold is missing for a screen reader.
                    scrollCacheExtent: const ScrollCacheExtent.pixels(4000),
                    padding: const EdgeInsets.all(Spacing.spacing5),
                    children: [
                      _Preview(
                        spec: _spec,
                        onScaleStart: (_) => _startZoom = _art!.zoom,
                        onScaleUpdate: (d) => setState(() {
                          // Optional: pinch to resize, drag to move. Offset is in the 512 space.
                          final side = (context.size?.shortestSide ?? 300) - 2 * Spacing.spacing5;
                          final k = 512 / (side <= 0 ? 300 : side);
                          _art = _art!.copyWith(
                            zoom: (_startZoom * d.scale).clamp(0.4, 4.0),
                            offset: _art!.offset + d.focalPointDelta * k,
                          );
                        }),
                      ),
                      const SizedBox(height: Spacing.spacing3),
                      if (_prepared?.roundedFallback ?? false)
                        Padding(
                          padding: const EdgeInsets.only(bottom: Spacing.spacing3),
                          child: Text(
                            l10n.stickerBackgroundKept,
                            key: const ValueKey('sticker-fallback-note'),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      Text(l10n.stickerMoveHint, style: Theme.of(context).textTheme.bodySmall),
                      const SizedBox(height: Spacing.spacing4),
                      TextField(
                        key: const ValueKey('sticker-photo-text'),
                        controller: _text,
                        maxLength: kStickerMaxText,
                        onChanged: (_) => setState(() {}),
                        textInputAction: TextInputAction.done,
                        decoration: InputDecoration(
                          hintText: l10n.stickerTextOptionalHint,
                          border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radii.radiusLg)),
                        ),
                      ),
                      const SizedBox(height: Spacing.spacing4),
                      const StickerSoundRow(),
                      const SizedBox(height: Spacing.spacing4),
                      _SendBar(enabled: !_recordingSound, busy: _busy, onSend: _send),
                    ],
                  ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------------------------
// Words only
// ---------------------------------------------------------------------------------------------

/// "كلام بس": type, pick a ready shape and a font (both preselected), see it live, send.
class StickerWordsEditor extends ConsumerStatefulWidget {
  const StickerWordsEditor({super.key});

  @override
  ConsumerState<StickerWordsEditor> createState() => _StickerWordsEditorState();
}

class _StickerWordsEditorState extends ConsumerState<StickerWordsEditor> {
  final _text = TextEditingController();
  int _shape = 0;
  int _font = 0;
  bool _busy = false;
  final _shapeImages = <String, ui.Image>{};

  List<StickerShapeInfo> get _shapes {
    final home = ref.read(stickerHomeProvider).value;
    return home?.shapesOrPlaceholders ?? kPlaceholderShapes;
  }

  @override
  void initState() {
    super.initState();
    // The server's artwork, once it has any. Until it loads (or if it never does) a plain shape is drawn.
    for (final s in _shapes) {
      _loadShape(s);
    }
  }

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<ui.Image?> _loadShape(StickerShapeInfo shape) async {
    final url = shape.url;
    if (url == null) return null;
    final known = _shapeImages[shape.id];
    if (known != null) return known;
    try {
      final bytes = await ref.read(stickerImageLoaderProvider).load('shape-${shape.id}', url);
      if (bytes == null) return null;
      final image = await decodeFirstFrame(bytes, maxEdge: 1024);
      _shapeImages[shape.id] = image;
      if (mounted) setState(() {});
      return image;
    } on Object {
      return null;
    }
  }

  /// A recording in progress must be stopped before sending (the sound is optional, never half-made).
  bool get _recordingSound => ref.watch(voiceComposerProvider(kStickerSoundKey)).isActive &&
      !ref.watch(voiceComposerProvider(kStickerSoundKey)).isReviewing;

  StickerSpec get _spec {
    final shapes = _shapes;
    final shape = shapes[_shape.clamp(0, shapes.length - 1)];
    return StickerSpec(
      words: WordsArt(shape: shape, image: _shapeImages[shape.id]),
      text: _text.text,
      fontFamily: kStickerFonts[_font].family,
    );
  }

  Future<void> _send() async {
    final l10n = L10n.of(context);
    final messenger = ScaffoldMessenger.of(context);
    setState(() => _busy = true);
    try {
      final shapes = _shapes;
      await _loadShape(shapes[_shape.clamp(0, shapes.length - 1)]);
      final webp = await ref.read(stickerExporterProvider).export(_spec);
      if (!mounted) return;
      if (webp == null) {
        messenger.showSnackBar(SnackBar(content: Text(l10n.stickerExportFailed), behavior: SnackBarBehavior.floating));
        setState(() => _busy = false);
        return;
      }
      // The recording (if any) leaves the screen with the sticker: taking it also stops this
      // screen from throwing it away when it closes.
      final sound = ref.read(voiceComposerProvider(kStickerSoundKey).notifier).takeDraft();
      Navigator.of(context).pop(CreatedSticker(webp: webp, words: _text.text.trim(), sound: sound));
    } on Object {
      if (!mounted) return;
      messenger.showSnackBar(SnackBar(content: Text(l10n.stickerExportFailed), behavior: SnackBarBehavior.floating));
      setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final shapes = _shapes;
    return Scaffold(
      appBar: AppBar(title: Text(l10n.stickerWordsOnly)),
      body: SafeArea(
        child: ListView(
          scrollCacheExtent: const ScrollCacheExtent.pixels(4000),
          padding: const EdgeInsets.all(Spacing.spacing5),
          children: [
            TextField(
              key: const ValueKey('sticker-words-text'),
              controller: _text,
              autofocus: true,
              maxLength: kStickerMaxText,
              minLines: 2,
              maxLines: 4,
              onChanged: (_) => setState(() {}),
              decoration: InputDecoration(
                hintText: l10n.stickerWordsHint,
                border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radii.radiusLg)),
              ),
            ),
            const SizedBox(height: Spacing.spacing3),
            _Preview(spec: _spec),
            const SizedBox(height: Spacing.spacing4),
            Text(l10n.stickerShapeLabel, style: theme.textTheme.labelLarge),
            const SizedBox(height: Spacing.spacing2),
            SizedBox(
              height: 72,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: shapes.length,
                separatorBuilder: (_, _) => const SizedBox(width: Spacing.spacing3),
                itemBuilder: (context, i) {
                  final shape = shapes[i];
                  final selected = i == _shape;
                  return Semantics(
                    button: true,
                    selected: selected,
                    label: shape.nameAr,
                    child: InkWell(
                      key: ValueKey('sticker-shape-$i'),
                      borderRadius: Radii.card,
                      onTap: () => setState(() => _shape = i),
                      child: Container(
                        width: 72,
                        height: 72,
                        decoration: BoxDecoration(
                          borderRadius: Radii.card,
                          color: theme.colorScheme.surfaceContainerHighest,
                          border: Border.all(
                            color: selected ? theme.colorScheme.primary : Colors.transparent,
                            width: 2,
                          ),
                        ),
                        child: CustomPaint(
                          painter: StickerPainter(StickerSpec(
                            words: WordsArt(shape: shape, image: _shapeImages[shape.id]),
                          )),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: Spacing.spacing4),
            Text(l10n.stickerFontLabel, style: theme.textTheme.labelLarge),
            const SizedBox(height: Spacing.spacing2),
            Wrap(
              spacing: Spacing.spacing3,
              runSpacing: Spacing.spacing3,
              children: [
                for (var i = 0; i < kStickerFonts.length; i++)
                  ChoiceChip(
                    key: ValueKey('sticker-font-$i'),
                    selected: i == _font,
                    onSelected: (_) => setState(() => _font = i),
                    label: Text(
                      kStickerFonts[i].sample,
                      textDirection: TextDirection.rtl,
                      style: TextStyle(fontFamily: kStickerFonts[i].family, fontSize: 22),
                    ),
                  ),
              ],
            ),
            const SizedBox(height: Spacing.spacing5),
            const StickerSoundRow(),
            const SizedBox(height: Spacing.spacing5),
            _SendBar(enabled: _text.text.trim().isNotEmpty && !_recordingSound, busy: _busy, onSend: _send),
          ],
        ),
      ),
    );
  }
}
