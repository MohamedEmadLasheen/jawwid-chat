import 'dart:async';

import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/audio/voice_player.dart';
import '../../../core/audio/voice_recorder.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/duration_format.dart';
import '../../messages/application/voice_composer_controller.dart';
import '../../messages/application/voice_playback_controller.dart';

/// PD-90 4/4: a sticker's optional sound.
///
/// The library is silent. Only a sticker the person made (inside create-your-own) can carry one. It
/// arrives silent with a small mark and plays only when tapped -- never by itself.

/// The recording flow of create-your-own reuses the voice-note composer controller (same recorder,
/// same limits, same files) under this key, so there is exactly one recorder in the app.
const kStickerSoundKey = 'sticker-sound';

/// The small sound mark on a sticker (chat) or in a panel tile. Purely a picture: [state] says what
/// it shows.
enum StickerSoundMarkState { idle, loading, playing }

class StickerSoundMark extends StatelessWidget {
  const StickerSoundMark({super.key, this.state = StickerSoundMarkState.idle, this.size = 26});

  final StickerSoundMarkState state;
  final double size;

  @override
  Widget build(BuildContext context) {
    final icon = switch (state) {
      StickerSoundMarkState.playing => Icons.stop,
      StickerSoundMarkState.loading => null,
      StickerSoundMarkState.idle => Icons.volume_up,
    };
    // The inverse surface reads on any sticker, in light and dark.
    final scheme = Theme.of(context).colorScheme;
    return Container(
      width: size,
      height: size,
      decoration: BoxDecoration(color: scheme.inverseSurface.withValues(alpha: 0.85), shape: BoxShape.circle),
      alignment: Alignment.center,
      child: icon == null
          ? SizedBox.square(
              dimension: size * 0.5,
              child: CircularProgressIndicator(strokeWidth: 2, color: scheme.onInverseSurface),
            )
          : Icon(icon, size: size * 0.62, color: scheme.onInverseSurface),
    );
  }
}

/// A sticker message that has a sound: the mark sits on its corner, and a tap plays the sound, a
/// second tap stops it. Nothing plays by itself. Uses the chat's one shared player, so a voice note
/// and a sticker sound never play together, and leaving the chat stops it.
class StickerSoundTap extends ConsumerWidget {
  const StickerSoundTap({
    super.key,
    required this.conversationId,
    required this.sound,
    required this.child,
  });

  final String conversationId;
  final Attachment sound;
  final Widget child;

  Future<void> _tap(WidgetRef ref) async {
    final url = sound.url;
    if (url == null || url.isEmpty) return;
    final session = ref.read(voicePlaybackProvider(conversationId));
    final controller = ref.read(voicePlaybackProvider(conversationId).notifier);
    final status = session.statusFor(sound.id);
    if (session.isCurrent(sound.id) && (status.isPlaying || status.isLoading)) {
      await controller.stop();
    } else {
      await controller.toggle(attachmentId: sound.id, url: url);
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final status = ref.watch(voicePlaybackProvider(conversationId)).statusFor(sound.id);
    final mark = status.isPlaying
        ? StickerSoundMarkState.playing
        : status.isLoading
            ? StickerSoundMarkState.loading
            : StickerSoundMarkState.idle;
    return Semantics(
      button: true,
      label: status.isPlaying ? l10n.stickerSoundStopPlaying : l10n.stickerWithSound,
      excludeSemantics: true,
      onTap: () => _tap(ref),
      child: GestureDetector(
        key: const ValueKey('sticker-sound-tap'),
        behavior: HitTestBehavior.opaque,
        // Only a tap: a long press still reaches the message menu (reply, delete, save).
        onTap: () => _tap(ref),
        child: Stack(
          fit: StackFit.expand,
          children: [
            child,
            PositionedDirectional(
              bottom: 2,
              end: 2,
              child: StickerSoundMark(key: const ValueKey('sticker-sound-mark'), state: mark),
            ),
          ],
        ),
      ),
    );
  }
}

/// The optional "إضافة صوت" row of both create screens: a big record button; once recorded,
/// listen, redo and remove. Never required, never in the way of sending.
class StickerSoundRow extends ConsumerStatefulWidget {
  const StickerSoundRow({super.key});

  @override
  ConsumerState<StickerSoundRow> createState() => _StickerSoundRowState();
}

class _StickerSoundRowState extends ConsumerState<StickerSoundRow> {
  late final VoiceComposerController _composer;
  VoicePlayer? _player;
  StreamSubscription<VoicePlaybackStatus>? _playerSub;
  bool _listening = false;

  @override
  void initState() {
    super.initState();
    _composer = ref.read(voiceComposerProvider(kStickerSoundKey).notifier);
  }

  @override
  void dispose() {
    unawaited(_playerSub?.cancel());
    final player = _player;
    if (player != null) {
      unawaited(player.stop().then((_) => player.dispose()));
    }
    // Leaving without sending throws the recording away (a send has already taken it, so this is
    // then a no-op). Deferred: a provider must not change while the tree is being torn down.
    final composer = _composer;
    Future.microtask(() => unawaited(composer.discard()));
    super.dispose();
  }

  Future<void> _stopListening() async {
    await _player?.stop();
    if (mounted) setState(() => _listening = false);
  }

  Future<void> _record() async {
    await _stopListening();
    await _composer.start();
  }

  Future<void> _redo() async {
    await _stopListening();
    await _composer.discard();
    await _composer.start();
  }

  Future<void> _remove() async {
    await _stopListening();
    await _composer.discard();
  }

  Future<void> _toggleListen(String path) async {
    if (_listening) return _stopListening();
    final player = _player ??= ref.read(storyVoicePlayerFactoryProvider)();
    _playerSub ??= player.status.listen((status) {
      if (!mounted) return;
      final active = status.state == VoicePlaybackState.playing || status.state == VoicePlaybackState.loading;
      if (_listening != active) setState(() => _listening = active);
    });
    setState(() => _listening = true);
    await player.load(path);
    await player.play();
  }

  String _failure(L10n l10n, VoiceRecorderFailure f) => switch (f) {
        VoiceRecorderFailure.permissionDenied => l10n.stickerSoundPermission,
        VoiceRecorderFailure.unsupported => l10n.stickerSoundUnsupported,
        VoiceRecorderFailure.tooShort => l10n.stickerSoundTooShort,
        VoiceRecorderFailure.failed => l10n.stickerSoundFailed,
      };

  @override
  Widget build(BuildContext context) {
    // The recorder is not offered in a browser (voice notes are not recorded there either).
    if (kIsWeb) return const SizedBox.shrink();
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final state = ref.watch(voiceComposerProvider(kStickerSoundKey));
    final draft = state.draft;

    final Widget body;
    if (state.stage == VoiceComposerStage.starting || state.stage == VoiceComposerStage.recording) {
      body = _Big(
        key: const ValueKey('sticker-sound-stop'),
        icon: Icons.stop_circle_outlined,
        label: state.isRecording
            ? '${l10n.stickerSoundStop}  ${DurationFormat.clock(state.elapsed)}'
            : l10n.stickerSoundStop,
        danger: true,
        onPressed: state.isRecording ? _composer.stop : null,
      );
    } else if (state.isReviewing && draft != null) {
      body = Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            l10n.stickerSoundAdded(DurationFormat.clock(draft.duration)),
            key: const ValueKey('sticker-sound-added'),
            style: theme.textTheme.bodyMedium,
          ),
          const SizedBox(height: Spacing.spacing3),
          _Big(
            key: const ValueKey('sticker-sound-play'),
            icon: _listening ? Icons.stop : Icons.play_arrow,
            label: _listening ? l10n.stickerSoundPause : l10n.stickerSoundListen,
            onPressed: () => _toggleListen(draft.filePath),
          ),
          const SizedBox(height: Spacing.spacing3),
          Row(
            children: [
              Expanded(
                child: _Big(
                  key: const ValueKey('sticker-sound-redo'),
                  icon: Icons.refresh,
                  label: l10n.stickerSoundRedo,
                  onPressed: _redo,
                ),
              ),
              const SizedBox(width: Spacing.spacing3),
              Expanded(
                child: _Big(
                  key: const ValueKey('sticker-sound-remove'),
                  icon: Icons.delete_outline,
                  label: l10n.stickerSoundRemove,
                  onPressed: _remove,
                ),
              ),
            ],
          ),
        ],
      );
    } else {
      body = _Big(
        key: const ValueKey('sticker-sound-record'),
        icon: Icons.mic_none,
        label: l10n.stickerSoundRecord,
        onPressed: _record,
      );
    }

    final failure = state.failure;
    return Column(
      key: const ValueKey('sticker-sound-row'),
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(l10n.stickerSoundTitle, style: theme.textTheme.labelLarge),
        const SizedBox(height: Spacing.spacing1),
        Text(l10n.stickerSoundOptional, style: theme.textTheme.bodySmall),
        const SizedBox(height: Spacing.spacing3),
        body,
        if (failure != null)
          Padding(
            padding: const EdgeInsets.only(top: Spacing.spacing3),
            child: Text(
              _failure(l10n, failure),
              key: const ValueKey('sticker-sound-failure'),
              style: theme.textTheme.bodySmall?.copyWith(color: theme.colorScheme.error),
            ),
          ),
      ],
    );
  }
}

class _Big extends StatelessWidget {
  const _Big({super.key, required this.icon, required this.label, required this.onPressed, this.danger = false});

  final IconData icon;
  final String label;
  final VoidCallback? onPressed;
  final bool danger;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return SizedBox(
      height: 56,
      child: FilledButton.tonalIcon(
        onPressed: onPressed,
        style: danger
            ? FilledButton.styleFrom(backgroundColor: scheme.errorContainer, foregroundColor: scheme.onErrorContainer)
            : null,
        icon: Icon(icon),
        label: Text(label),
      ),
    );
  }
}
