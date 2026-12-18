import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/utils/duration_format.dart';
import '../application/voice_composer_controller.dart';

/// The WhatsApp-style microphone: press and hold to record, release to send,
/// slide toward the start side to cancel, slide up to lock.
///
/// It listens to raw pointer events rather than a tap/long-press recogniser so
/// the gesture keeps flowing after the finger leaves the button, and so it
/// survives the composer swapping the text field for the recording strip while
/// the finger is still down (this widget stays mounted in the same row slot).
class HoldToRecordButton extends StatefulWidget {
  const HoldToRecordButton({
    super.key,
    required this.voice,
    required this.onStart,
    required this.onRelease,
    required this.onCancel,
    required this.onLock,
    required this.onTap,
    this.cancelDistance = 80,
    this.lockDistance = 70,
    this.tapThreshold = const Duration(milliseconds: 350),
  });

  final VoiceComposerState voice;
  final VoidCallback onStart;

  /// Finger lifted while holding: send.
  final VoidCallback onRelease;
  final VoidCallback onCancel;
  final VoidCallback onLock;

  /// A press too short to be a recording: the composer shows "hold to record".
  final VoidCallback onTap;
  final double cancelDistance;
  final double lockDistance;
  final Duration tapThreshold;

  @override
  State<HoldToRecordButton> createState() => _HoldToRecordButtonState();
}

class _HoldToRecordButtonState extends State<HoldToRecordButton> {
  int? _pointer;
  Offset _origin = Offset.zero;
  Offset _drag = Offset.zero;
  Timer? _tapTimer;
  bool _heldLong = false;
  bool _ended = false;

  bool get _down => _pointer != null;

  void _down0(PointerDownEvent e) {
    if (_down || widget.voice.isActive) return;
    _pointer = e.pointer;
    _origin = e.position;
    _drag = Offset.zero;
    _heldLong = false;
    _tapTimer?.cancel();
    _tapTimer = Timer(widget.tapThreshold, () => _heldLong = true);
    _ended = false;
    HapticFeedback.mediumImpact();
    widget.onStart();
  }

  void _move(PointerMoveEvent e) {
    if (e.pointer != _pointer || _ended) return;
    final rtl = Directionality.of(context) == TextDirection.rtl;
    final delta = e.position - _origin;
    setState(() => _drag = delta);

    // "Toward the start side" is left in LTR and right in RTL.
    final towardStart = rtl ? delta.dx : -delta.dx;
    if (towardStart >= widget.cancelDistance) {
      _ended = true;
      HapticFeedback.heavyImpact();
      widget.onCancel();
      _reset();
    } else if (-delta.dy >= widget.lockDistance && widget.voice.isRecording) {
      _ended = true;
      HapticFeedback.lightImpact();
      widget.onLock();
      _reset();
    }
  }

  void _up(PointerUpEvent e) {
    if (e.pointer != _pointer) return;
    if (!_ended) {
      if (!_heldLong) {
        widget.onCancel();
        widget.onTap();
      } else {
        widget.onRelease();
      }
    }
    _reset();
  }

  void _cancelled(PointerCancelEvent e) {
    if (e.pointer != _pointer) return;
    if (!_ended) widget.onCancel();
    _reset();
  }

  @override
  void dispose() {
    _tapTimer?.cancel();
    super.dispose();
  }

  void _reset() {
    _tapTimer?.cancel();
    if (!mounted) return;
    setState(() {
      _pointer = null;
      _drag = Offset.zero;
    });
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final holding = _down && !_ended;
    final lockProgress = (-_drag.dy / widget.lockDistance).clamp(0.0, 1.0);

    return Semantics(
      button: true,
      label: l10n.composerRecord,
      child: Listener(
        behavior: HitTestBehavior.opaque,
        onPointerDown: _down0,
        onPointerMove: _move,
        onPointerUp: _up,
        onPointerCancel: _cancelled,
        child: Stack(
          clipBehavior: Clip.none,
          alignment: Alignment.center,
          children: [
            if (holding)
              PositionedDirectional(
                bottom: 56,
                child: Container(
                  key: const ValueKey('voice-lock-hint'),
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: theme.colorScheme.surfaceContainerHighest,
                    borderRadius: BorderRadius.circular(20),
                  ),
                  child: Icon(
                    lockProgress > 0.6 ? Icons.lock : Icons.lock_open,
                    size: 18,
                  ),
                ),
              ),
            Transform.translate(
              offset: holding ? Offset(_drag.dx * 0.4, (_drag.dy * 0.4).clamp(-40.0, 0.0)) : Offset.zero,
              child: Container(
                key: const ValueKey('voice-hold-mic'),
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: holding ? theme.colorScheme.primary : Colors.transparent,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  Icons.mic,
                  color: holding ? theme.colorScheme.onPrimary : theme.iconTheme.color,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Replaces the text field while the finger is down: live timer, level bars
/// and the "slide to cancel" hint.
class HoldRecordingStrip extends StatelessWidget {
  const HoldRecordingStrip({super.key, required this.state});

  final VoiceComposerState state;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final tokens = JawwidTokens.of(context);

    return SizedBox(
      height: 48,
      child: Semantics(
        liveRegion: true,
        label: l10n.voiceRecordingElapsed(DurationFormat.clock(state.elapsed)),
        child: Row(
          children: [
            Icon(Icons.fiber_manual_record, size: 14, color: tokens.colorStatusDangerFg),
            const SizedBox(width: Spacing.spacing2),
            Directionality(
              textDirection: TextDirection.ltr,
              child: Text(
                DurationFormat.clock(state.elapsed),
                key: const ValueKey('voice-hold-timer'),
                style: theme.textTheme.labelLarge,
              ),
            ),
            const SizedBox(width: Spacing.spacing3),
            Expanded(child: LevelBars(levels: state.levels, color: tokens.colorStatusDangerFg)),
            const SizedBox(width: Spacing.spacing3),
            // chevron_left mirrors in RTL, so it always points to the start side.
            Icon(Icons.chevron_left, size: 18, color: tokens.colorTextSecondary),
            Flexible(
              child: Text(
                l10n.voiceSlideToCancel,
                key: const ValueKey('voice-slide-cancel-hint'),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.labelSmall?.copyWith(color: tokens.colorTextSecondary),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// A rolling waveform of recent input levels.
class LevelBars extends StatelessWidget {
  const LevelBars({super.key, required this.levels, required this.color});

  final List<double> levels;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      height: 24,
      child: LayoutBuilder(builder: (context, box) {
        // 5 px a bar; show only the newest ones that fit, so it never overflows.
        final fit = box.maxWidth.isFinite ? (box.maxWidth ~/ 5) : levels.length;
        final shown = levels.length > fit ? levels.sublist(levels.length - fit) : levels;
        return Row(
          mainAxisAlignment: MainAxisAlignment.end,
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            for (final level in shown)
              Container(
                width: 3,
                height: 4 + level.clamp(0.0, 1.0) * 20,
                margin: const EdgeInsets.symmetric(horizontal: 1),
                decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)),
              ),
          ],
        );
      }),
    );
  }
}
