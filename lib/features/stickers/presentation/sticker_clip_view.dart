import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../l10n/app_localizations.dart';
import '../application/sticker_playback.dart';
import '../data/sticker_clip_player.dart';
import '../domain/sticker_video.dart';

/// A video sticker: its still [poster] with the clip playing on top, by itself, looping and MUTED.
///
///  - The poster is always underneath, so the sticker never flashes empty and, if the clip cannot
///    be loaded or played, the still poster is simply what stays. Nothing here throws.
///  - Plays only while on screen, with the app in the foreground and the route on top, and (with
///    "reduce motion" on) only after a tap. At most [kMaxStickerClipPlayers] play at once.
///  - [soundMark]: a small speaker at the TOP corner (the words sit at the bottom), only when the
///    clip has sound. Tap: the sound plays; tap again: muted. One clip has the sound at a time.
class StickerClipView extends ConsumerStatefulWidget {
  const StickerClipView({super.key, required this.video, required this.poster, this.soundMark = true, this.tapToPlay = true});

  final StickerVideo video;
  final Widget poster;

  /// The speaker mark. False in the picker panel's small tiles (a tap there sends the sticker).
  final bool soundMark;

  /// With "reduce motion" on: a tap on the picture starts it. False where a tap means something else
  /// (the panel tile sends the sticker): the tile then stays a still picture.
  final bool tapToPlay;

  @override
  ConsumerState<StickerClipView> createState() => _StickerClipViewState();
}

class _StickerClipViewState extends ConsumerState<StickerClipView> with WidgetsBindingObserver {
  /// Identifies this clip to the shared [StickerPlayback].
  final Object _token = Object();

  late final StickerPlayback _hub;
  StickerClipPlayer? _player;
  int _generation = 0;
  bool _visible = true;
  bool _foreground = true;
  bool _routeActive = true;
  bool _reduceMotion = false;
  bool _tapStarted = false;
  ScrollPosition? _scroll;

  bool get _wantsPlay => _visible && _foreground && _routeActive && (!_reduceMotion || _tapStarted);

  @override
  void initState() {
    super.initState();
    _hub = ref.read(stickerPlaybackProvider);
    _hub.addListener(_onHub);
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _checkVisible());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _routeActive = TickerMode.valuesOf(context).enabled;
    _reduceMotion = MediaQuery.maybeDisableAnimationsOf(context) ?? false;
    final position = Scrollable.maybeOf(context)?.position;
    if (!identical(position, _scroll)) {
      _scroll?.removeListener(_checkVisible);
      _scroll = position?..addListener(_checkVisible);
    }
    _evaluate();
  }

  @override
  void didUpdateWidget(StickerClipView old) {
    super.didUpdateWidget(old);
    if (old.video.url != widget.video.url) {
      _stop();
      _tapStarted = false;
      _evaluate();
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _foreground = state == AppLifecycleState.resumed;
    _evaluate();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _scroll?.removeListener(_checkVisible);
    _hub.removeListener(_onHub);
    _stop(notify: false);
    super.dispose();
  }

  /// Whether this sticker is inside the scrolling list's window (no list around it: it is).
  void _checkVisible() {
    if (!mounted) return;
    final box = context.findRenderObject();
    final viewport = Scrollable.maybeOf(context)?.context.findRenderObject();
    var visible = true;
    if (box is RenderBox && box.hasSize && viewport is RenderBox && viewport.hasSize) {
      final top = box.localToGlobal(Offset.zero, ancestor: viewport).dy;
      visible = top < viewport.size.height && top + box.size.height > 0;
    }
    if (visible != _visible) {
      _visible = visible;
      _evaluate();
    }
  }

  void _onHub() {
    if (!mounted) return;
    final player = _player;
    if (player != null) unawaited(player.setVolume(_hub.hasSound(_token) ? 1 : 0));
    // A slot may have been freed by another clip; the mark may have changed.
    _evaluate();
    setState(() {});
  }

  void _evaluate() {
    if (!mounted) return;
    if (_wantsPlay) {
      if (_player == null && _hub.acquire(_token)) unawaited(_start());
      if (_player != null) unawaited(_player!.play());
    } else if (_player != null) {
      // Off screen / backgrounded: give the decoder back; coming back starts it again.
      _stop();
      setState(() {});
    }
  }

  Future<void> _start() async {
    final generation = ++_generation;
    final player = ref.read(stickerClipPlayerFactoryProvider)();
    _player = player;
    player.value.addListener(_onValue);
    await player.open(widget.video.url);
    if (!mounted || generation != _generation) return;
    await player.setVolume(_hub.hasSound(_token) ? 1 : 0);
    if (!mounted || generation != _generation) return;
    if (player.value.value.failed) {
      setState(() {});
      return;
    }
    await player.play();
    if (mounted && generation == _generation) setState(() {});
  }

  void _onValue() {
    if (mounted) setState(() {});
  }

  void _stop({bool notify = true}) {
    _generation++;
    final player = _player;
    _player = null;
    if (player != null) {
      player.value.removeListener(_onValue);
      unawaited(player.dispose());
    }
    _hub.release(_token);
  }

  void _toggleSound() {
    _hub.setSound(_token, on: !_hub.hasSound(_token));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final player = _player;
    final value = player?.value.value;
    final failed = value?.failed ?? false;
    final surface = failed ? null : player?.surface;
    final playing = surface != null && (value?.initialized ?? false);
    final soundOn = _hub.hasSound(_token);
    final showMark = widget.soundMark && widget.video.hasAudio && !failed;

    Widget picture = Stack(
      fit: StackFit.expand,
      children: [
        widget.poster,
        if (playing)
          ClipRect(
            child: FittedBox(
              fit: BoxFit.cover,
              child: SizedBox(
                key: const ValueKey('sticker-clip-surface'),
                width: 100 * (value?.aspectRatio ?? 1),
                height: 100,
                child: surface,
              ),
            ),
          ),
        // Reduced motion: still picture with a small "play" mark until it is tapped.
        if (_reduceMotion && !_tapStarted && !failed && widget.tapToPlay)
          const Center(
            child: _PlayMark(key: ValueKey('sticker-clip-play')),
          ),
      ],
    );

    if (_reduceMotion && !_tapStarted && !failed && widget.tapToPlay) {
      picture = GestureDetector(
        behavior: HitTestBehavior.opaque,
        onTap: () {
          _tapStarted = true;
          _evaluate();
          setState(() {});
        },
        child: picture,
      );
    }

    return Stack(
      fit: StackFit.expand,
      children: [
        picture,
        if (showMark)
          PositionedDirectional(
            top: 0,
            end: 0,
            child: Semantics(
              button: true,
              label: soundOn ? l10n.stickerVideoSoundMute : l10n.stickerVideoSoundPlay,
              child: InkResponse(
                key: const ValueKey('sticker-clip-sound'),
                onTap: _toggleSound,
                radius: 22,
                child: SizedBox.square(
                  dimension: 40,
                  child: Center(
                    child: DecoratedBox(
                      // The inverse surface reads on any picture, in light and dark (as the recording mark).
                      decoration: BoxDecoration(
                        color: Theme.of(context).colorScheme.inverseSurface.withValues(alpha: 0.85),
                        shape: BoxShape.circle,
                      ),
                      child: Padding(
                        padding: const EdgeInsets.all(5),
                        child: Icon(
                          soundOn ? Icons.volume_up : Icons.volume_off,
                          key: ValueKey(soundOn ? 'sticker-clip-sound-on' : 'sticker-clip-sound-off'),
                          size: 16,
                          color: Theme.of(context).colorScheme.onInverseSurface,
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

/// The small "play" mark on a still picture (reduced motion).
class _PlayMark extends StatelessWidget {
  const _PlayMark({super.key});

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    return DecoratedBox(
      decoration: BoxDecoration(color: scheme.inverseSurface.withValues(alpha: 0.85), shape: BoxShape.circle),
      child: Padding(
        padding: const EdgeInsets.all(8),
        child: Icon(Icons.play_arrow, size: 28, color: scheme.onInverseSurface),
      ),
    );
  }
}
