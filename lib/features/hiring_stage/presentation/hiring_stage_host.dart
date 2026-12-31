import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/user_role.dart';
import '../../app_lock/application/app_lock_controller.dart';
import '../../calls/application/call_controller.dart';
import '../../legal/application/legal_gate_state.dart';
import '../application/hiring_stage_controller.dart';
import '../domain/hiring_stage.dart';

/// A new teacher's (or employee's) hiring stage, at the top of the app, and the celebration when the contract is done.
///
/// Mounted once around the app (app.dart), below the "new version" bar so both can show at once: the update bar takes the strip
/// at the very top and this one the strip under it; the app sits below both, so neither covers the header or the chat.
///
///  * Stage `training`: a calm-blue bar. Stage `probation`: a gold one. Never red. The words come from the server, so the
///    academy can change them (or switch the bar off) without a new build.
///  * Type `normal`: an X closes it, and it stays closed until the stage changes. Type `important`: no X.
///  * Contract done: the bar is gone and a celebration shows ONCE for the account (the server remembers, so a second phone
///    does not show it again). It waits for a call, the app lock and the terms gate, and is still when the phone asks to reduce
///    motion.
///  * Asked of the server only for a teacher's or a staff member's account. A failed check shows no bar. Nothing signs anyone out.
class HiringStageHost extends ConsumerStatefulWidget {
  const HiringStageHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<HiringStageHost> createState() => _HiringStageHostState();
}

class _HiringStageHostState extends ConsumerState<HiringStageHost>
    with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  late final AnimationController _confetti = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 3200),
  );
  String? _account;
  bool _resumed = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    final state = WidgetsBinding.instance.lifecycleState;
    _resumed = state == null || state == AppLifecycleState.resumed;
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _confetti.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final resumed = state == AppLifecycleState.resumed;
    if (resumed == _resumed) return;
    setState(() => _resumed = resumed);
    final controller = ref.read(hiringStageControllerProvider.notifier);
    final account = _account;
    if (resumed && account != null) {
      unawaited(controller.check(account));
      controller.startPolling();
    } else {
      controller.stopPolling();
    }
  }

  /// Who the account is, and so whether to ask at all.
  void _sync(String? accountId, UserRole? role) {
    final eligible =
        accountId != null && (role == UserRole.teacher || role == UserRole.sales);
    final next = eligible ? accountId : null;
    if (next == _account) return;
    _account = next;
    final controller = ref.read(hiringStageControllerProvider.notifier);
    // Never change a provider while the tree is building.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (next == null) {
        controller.reset();
      } else {
        unawaited(controller.check(next));
        controller.startPolling();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    _sync(user?.id, user?.role);
    final state = ref.watch(hiringStageControllerProvider);
    final lock = ref.watch(appLockControllerProvider);
    final callPresent = ref.watch(
      callControllerProvider.select((s) => s.phase != CallUiPhase.idle),
    );
    final legalGate = ref.watch(legalGateShownProvider);
    final calm = MediaQuery.disableAnimationsOf(context);
    final arabic = Localizations.localeOf(context).languageCode == 'ar';

    // The bar is a strip above the app, never over it. It folds away while the keyboard is up (someone is writing), while the
    // app lock covers the app, and during a call.
    final keyboardUp = MediaQuery.viewInsetsOf(context).bottom > 0;
    final bar = state.bar;
    final showBar =
        bar != null && !keyboardUp && !callPresent && !lock.covered && !lock.obscured;
    final celebration = state.celebration;
    final showCelebration =
        celebration != null &&
        _resumed &&
        !callPresent &&
        !lock.covered &&
        !lock.obscured &&
        !legalGate;

    if (showCelebration && !calm && !_confetti.isAnimating && !_confetti.isCompleted) {
      _confetti.forward();
    } else if (!showCelebration && (_confetti.isAnimating || _confetti.value != 0)) {
      _confetti.reset();
    }

    final inset = MediaQuery.paddingOf(context).top;
    final duration = calm ? Duration.zero : const Duration(milliseconds: 220);
    final controller = ref.read(hiringStageControllerProvider.notifier);

    // The tree under the app has the same shape whether the bar is there or not: the app is never re-created, so what someone
    // is typing, or where they have scrolled to, is not lost when the bar comes or goes.
    return Stack(
      children: [
        Positioned.fill(
          child: TweenAnimationBuilder<double>(
            tween: Tween<double>(end: showBar ? 1 : 0),
            duration: duration,
            curve: Curves.easeOut,
            builder: (context, open, _) {
              final media = MediaQuery.of(context);
              // The strip keeps its content while it folds away.
              final shown = _lastBar = bar ?? _lastBar;
              return Column(
                children: [
                  if (open > 0 && shown != null)
                    ClipRect(
                      child: Align(
                        alignment: AlignmentDirectional.bottomStart,
                        heightFactor: open,
                        child: _StageBar(
                          bar: shown,
                          arabic: arabic,
                          onClose: shown.type == HiringBarType.normal
                              ? controller.close
                              : null,
                        ),
                      ),
                    )
                  else
                    const SizedBox.shrink(),
                  Expanded(
                    // Where this bar sits under the status bar, what is below it must not pad for it a second time.
                    child: MediaQuery(
                      data: media.copyWith(
                        padding: media.padding.copyWith(top: inset * (1 - open)),
                      ),
                      child: widget.child,
                    ),
                  ),
                ],
              );
            },
          ),
        ),
        if (showCelebration)
          Positioned.fill(
            child: _CelebrationScreen(
              key: const ValueKey('hiring-celebration'),
              title: celebration.title(arabic: arabic),
              progress: _confetti,
              calm: calm,
              onContinue: controller.continueFromCelebration,
            ),
          ),
      ],
    );
  }

  HiringStageBar? _lastBar;
}

/// The two tones, light and dark. Calm blue for training, gold for probation; nothing here is red.
class _Tone {
  const _Tone({required this.background, required this.foreground, required this.accent});

  final Color background;
  final Color foreground;
  final Color accent;

  static _Tone of(HiringBarStage stage, Brightness brightness) {
    final dark = brightness == Brightness.dark;
    return switch (stage) {
      HiringBarStage.training => dark
          ? const _Tone(
              background: HiringBarPalette.trainingDarkBackground,
              foreground: HiringBarPalette.trainingDarkForeground,
              accent: HiringBarPalette.trainingDarkAccent,
            )
          : const _Tone(
              background: HiringBarPalette.trainingLightBackground,
              foreground: HiringBarPalette.trainingLightForeground,
              accent: HiringBarPalette.trainingLightAccent,
            ),
      HiringBarStage.probation => dark
          ? const _Tone(
              background: HiringBarPalette.probationDarkBackground,
              foreground: HiringBarPalette.probationDarkForeground,
              accent: HiringBarPalette.probationDarkAccent,
            )
          : const _Tone(
              background: HiringBarPalette.probationLightBackground,
              foreground: HiringBarPalette.probationLightForeground,
              accent: HiringBarPalette.probationLightAccent,
            ),
    };
  }
}

class _StageBar extends StatelessWidget {
  const _StageBar({required this.bar, required this.arabic, required this.onClose});

  final HiringStageBar bar;
  final bool arabic;
  final VoidCallback? onClose;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final tone = _Tone.of(bar.stage, theme.brightness);
    final text = bar.text(arabic: arabic);
    return ColoredBox(
      color: theme.colorScheme.surface,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(12, 6, 12, 6),
          child: Semantics(
            container: true,
            liveRegion: true,
            label: text,
            child: Material(
              key: ValueKey('hiring-stage-bar-${bar.stage.name}'),
              color: tone.background,
              borderRadius: BorderRadius.circular(12),
              child: ConstrainedBox(
                constraints: const BoxConstraints(minHeight: 38),
                child: Padding(
                  padding: EdgeInsetsDirectional.only(
                    start: 12,
                    end: onClose == null ? 12 : 2,
                    top: 6,
                    bottom: 6,
                  ),
                  child: Row(
                    children: [
                      ExcludeSemantics(
                        child: Icon(
                          bar.stage == HiringBarStage.training
                              ? Icons.school_outlined
                              : Icons.hourglass_empty_rounded,
                          size: 18,
                          color: tone.accent,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: ExcludeSemantics(
                          child: Text(
                            text,
                            key: const ValueKey('hiring-stage-bar-text'),
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: tone.foreground,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                      ),
                      if (onClose != null)
                        IconButton(
                          key: const ValueKey('hiring-stage-bar-close'),
                          constraints: const BoxConstraints(minWidth: 44, minHeight: 36),
                          padding: EdgeInsets.zero,
                          iconSize: 18,
                          color: tone.foreground.withValues(alpha: 0.8),
                          onPressed: onClose,
                          icon: Icon(
                            Icons.close_rounded,
                            semanticLabel: L10n.of(context).hiringStageClose,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _CelebrationScreen extends StatelessWidget {
  const _CelebrationScreen({
    super.key,
    required this.title,
    required this.progress,
    required this.calm,
    required this.onContinue,
  });

  final String title;
  final Animation<double> progress;
  final bool calm;
  final VoidCallback onContinue;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final l10n = L10n.of(context);
    return Material(
      color: theme.scaffoldBackgroundColor,
      child: Stack(
        children: [
          Positioned.fill(
            child: ExcludeSemantics(
              child: IgnorePointer(
                child: AnimatedBuilder(
                  animation: progress,
                  builder: (context, _) => CustomPaint(
                    key: const ValueKey('hiring-celebration-confetti'),
                    painter: _ConfettiPainter(
                      t: calm ? 0.42 : progress.value,
                      colors: const [
                        RewardPalette.gold,
                        RewardPalette.blue,
                        RewardPalette.green,
                        RewardPalette.purple,
                        RewardPalette.orange,
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing7),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const ExcludeSemantics(
                        child: Text('🎉', style: TextStyle(fontSize: 64)),
                      ),
                      const SizedBox(height: Spacing.spacing5),
                      Semantics(
                        liveRegion: true,
                        header: true,
                        child: Text(
                          title,
                          key: const ValueKey('hiring-celebration-title'),
                          style: theme.textTheme.titleLarge?.copyWith(
                            fontWeight: FontWeight.w700,
                            height: 1.5,
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ),
                      const SizedBox(height: Spacing.spacing7),
                      SizedBox(
                        width: double.infinity,
                        child: FilledButton(
                          key: const ValueKey('hiring-celebration-continue'),
                          onPressed: onContinue,
                          child: Text(l10n.hiringStageContinue),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

/// Light confetti that falls once and settles off screen. Deterministic: every piece has its own lane, size, drift and colour.
class _ConfettiPainter extends CustomPainter {
  _ConfettiPainter({required this.t, required this.colors});

  final double t;
  final List<Color> colors;

  static const _pieces = 36;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint();
    for (var i = 0; i < _pieces; i++) {
      final lane = (i * 0.6180339887) % 1.0;
      final delay = (i % 9) * 0.045;
      final local = ((t - delay) / (1 - 0.4)).clamp(0.0, 1.0);
      final x = size.width * lane + math.sin(local * 6 + i) * 14;
      final y = -20 + (size.height + 40) * local;
      final w = 6.0 + (i % 4) * 2;
      paint.color = colors[i % colors.length].withValues(alpha: (1 - local * 0.6) * 0.85);
      canvas.save();
      canvas.translate(x, y);
      canvas.rotate(local * 5 + i);
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromCenter(center: Offset.zero, width: w, height: w * 1.6), const Radius.circular(2)),
        paint,
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(_ConfettiPainter old) => old.t != t;
}
