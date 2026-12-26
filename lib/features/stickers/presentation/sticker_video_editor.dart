import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart' show ScrollCacheExtent;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/data/repositories.dart' show PendingAttachment;
import '../../../core/errors/app_error.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../application/sticker_playback.dart' show stickerClipPlayerFactoryProvider;
import '../application/sticker_providers.dart';
import '../application/sticker_video_maker.dart';
import '../data/sticker_clip_player.dart';
import '../data/sticker_video_art.dart';
import '../domain/sticker_export_policy.dart';
import '../domain/sticker_video.dart';
import 'sticker_create_screen.dart' show CreatedSticker;

/// The video sticker maker (PD-90 PR 5): the chosen video playing in a square, a slider to choose
/// WHERE the 6 seconds start (only when the video is longer), optional words on top, one Send.
///
/// Nothing is uploaded until Send. Send makes the poster here, uploads the video, and waits for the
/// server to convert it ("جارٍ تجهيز الفيديو…"); if anything fails the person sees why and presses
/// Send again.
class StickerVideoEditor extends ConsumerStatefulWidget {
  const StickerVideoEditor({super.key, required this.conversationId, required this.video});

  final String conversationId;
  final PendingAttachment video;

  @override
  ConsumerState<StickerVideoEditor> createState() => _StickerVideoEditorState();
}

class _StickerVideoEditorState extends ConsumerState<StickerVideoEditor> {
  final _text = TextEditingController();
  late final StickerClipPlayer _player;
  int _startMs = 0;
  bool _busy = false;
  bool _openFailed = false;
  String? _error;
  double? _progress;

  StickerTrim get _trim => StickerTrim(_player.value.value.duration.inMilliseconds);

  @override
  void initState() {
    super.initState();
    _player = ref.read(stickerClipPlayerFactoryProvider)();
    _player.value.addListener(_onValue);
    unawaited(_open());
  }

  Future<void> _open() async {
    await _player.open(widget.video.filePath, isFile: true);
    if (!mounted) return;
    if (_player.value.value.failed) {
      setState(() => _openFailed = true);
      return;
    }
    // The preview is always silent: sound is for the chat.
    await _player.setVolume(0);
    await _player.play();
  }

  @override
  void dispose() {
    _player.value.removeListener(_onValue);
    unawaited(_player.dispose());
    _text.dispose();
    super.dispose();
  }

  void _onValue() {
    if (!mounted) return;
    final v = _player.value.value;
    if (v.failed && !_openFailed) {
      setState(() => _openFailed = true);
      return;
    }
    // Loop ONLY the chosen window: past its end (or before its start, after the file loops) go back to its start.
    if (v.initialized && v.playing && _trim.needsTrim) {
      final pos = v.position.inMilliseconds;
      if (pos >= _startMs + kStickerClipMaxMs || pos < _startMs - 250) {
        unawaited(_player.seekTo(Duration(milliseconds: _startMs)));
      }
    }
    setState(() {});
  }

  void _onTrim(double value) {
    setState(() => _startMs = _trim.clampStart(value.round()));
  }

  void _onTrimEnd(double value) {
    _startMs = _trim.clampStart(value.round());
    unawaited(_player.seekTo(Duration(milliseconds: _startMs)));
    unawaited(_player.play());
  }

  String _clock(int ms) {
    final s = (ms / 1000).floor();
    return '${s ~/ 60}:${(s % 60).toString().padLeft(2, '0')}';
  }

  String _failureText(L10n l10n, Object error) {
    if (error is StickerVideoException) {
      return error.reason == StickerVideoFailure.noFrame ? l10n.stickerVideoOpenFailed : l10n.stickerExportFailed;
    }
    if (error is AppError) {
      if (error.code != null && error.code!.toUpperCase().contains('TOO_LARGE')) return l10n.stickerVideoTooLarge;
      if (error.kind == AppErrorKind.network || error.kind == AppErrorKind.timeout) return l10n.stickerVideoOffline;
    }
    return l10n.stickerVideoFailed;
  }

  Future<void> _send() async {
    final l10n = L10n.of(context);
    setState(() {
      _busy = true;
      _error = null;
      _progress = null;
    });
    unawaited(_player.pause());
    try {
      final made = await ref.read(stickerVideoMakerProvider).make(
            conversationId: widget.conversationId,
            video: widget.video,
            startMs: _trim.clampStart(_startMs),
            words: _text.text,
            onProgress: (sent, total) {
              if (mounted && total > 0) setState(() => _progress = sent / total);
            },
          );
      if (!mounted) return;
      Navigator.of(context).pop(CreatedSticker(webp: made.poster, words: made.words, clip: made.clip));
    } on Object catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _error = _failureText(l10n, error);
      });
      unawaited(_player.play());
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final value = _player.value.value;
    final trim = _trim;
    final ready = value.initialized && !_openFailed;

    return Scaffold(
      appBar: AppBar(title: Text(l10n.stickerVideoTitle)),
      body: SafeArea(
        child: _openFailed
            ? Center(
                child: Padding(
                  padding: const EdgeInsets.all(Spacing.spacing5),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Text(l10n.stickerVideoOpenFailed, key: const ValueKey('sticker-video-open-failed'), textAlign: TextAlign.center),
                      const SizedBox(height: Spacing.spacing4),
                      FilledButton(
                        key: const ValueKey('sticker-video-change'),
                        onPressed: () => Navigator.of(context).pop(),
                        child: Text(l10n.stickerVideoChange),
                      ),
                    ],
                  ),
                ),
              )
            : ListView(
                scrollCacheExtent: const ScrollCacheExtent.pixels(4000),
                padding: const EdgeInsets.all(Spacing.spacing5),
                children: [
                  Semantics(
                    image: true,
                    label: l10n.stickerVideoPreviewLabel,
                    child: AspectRatio(
                      aspectRatio: 1,
                      child: ClipRRect(
                        borderRadius: Radii.card,
                        child: ColoredBox(
                          color: theme.colorScheme.surfaceContainerHighest,
                          child: Stack(
                            fit: StackFit.expand,
                            children: [
                              if (ready && _player.surface != null)
                                FittedBox(
                                  fit: BoxFit.cover,
                                  child: SizedBox(
                                    key: const ValueKey('sticker-video-preview'),
                                    width: 100 * value.aspectRatio,
                                    height: 100,
                                    child: _player.surface,
                                  ),
                                )
                              else
                                const Center(child: CircularProgressIndicator()),
                              // The same fitted, outlined words the poster and the overlay carry.
                              CustomPaint(
                                key: const ValueKey('sticker-video-words'),
                                painter: VideoWordsPainter(_text.text),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: Spacing.spacing3),
                  if (ready && trim.needsTrim) ...[
                    Text(l10n.stickerVideoTrimTitle, style: theme.textTheme.labelLarge),
                    Text(
                      l10n.stickerVideoTrimRange(_clock(_startMs), _clock(_startMs + trim.lengthFrom(_startMs))),
                      key: const ValueKey('sticker-video-range'),
                      style: theme.textTheme.bodySmall,
                    ),
                    Semantics(
                      label: l10n.stickerVideoTrimSlider,
                      child: Slider(
                        key: const ValueKey('sticker-video-trim'),
                        min: 0,
                        max: trim.maxStartMs.toDouble(),
                        value: _startMs.clamp(0, trim.maxStartMs).toDouble(),
                        onChanged: _busy ? null : _onTrim,
                        onChangeEnd: _busy ? null : _onTrimEnd,
                      ),
                    ),
                  ] else if (ready)
                    Text(l10n.stickerVideoWholeClip, style: theme.textTheme.bodySmall),
                  const SizedBox(height: Spacing.spacing3),
                  TextField(
                    key: const ValueKey('sticker-video-text'),
                    controller: _text,
                    maxLength: kStickerMaxText,
                    enabled: !_busy,
                    onChanged: (_) => setState(() {}),
                    textInputAction: TextInputAction.done,
                    decoration: InputDecoration(
                      hintText: l10n.stickerTextOptionalHint,
                      border: const OutlineInputBorder(borderRadius: BorderRadius.all(Radii.radiusLg)),
                    ),
                  ),
                  if (_busy) ...[
                    const SizedBox(height: Spacing.spacing3),
                    LinearProgressIndicator(value: _progress),
                    const SizedBox(height: Spacing.spacing2),
                    Text(l10n.stickerVideoMaking, key: const ValueKey('sticker-video-making')),
                  ],
                  if (_error != null) ...[
                    const SizedBox(height: Spacing.spacing3),
                    Semantics(
                      liveRegion: true,
                      child: Text(
                        _error!,
                        key: const ValueKey('sticker-video-error'),
                        style: theme.textTheme.bodyMedium?.copyWith(color: theme.colorScheme.error),
                      ),
                    ),
                  ],
                  const SizedBox(height: Spacing.spacing4),
                  SizedBox(
                    width: double.infinity,
                    height: 56,
                    child: FilledButton.icon(
                      key: const ValueKey('sticker-send'),
                      onPressed: ready && !_busy ? _send : null,
                      icon: _busy
                          ? const SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2))
                          : const Icon(Icons.send),
                      label: Text(_busy ? l10n.stickerPreparing : l10n.stickerSendNow),
                    ),
                  ),
                ],
              ),
      ),
    );
  }
}
