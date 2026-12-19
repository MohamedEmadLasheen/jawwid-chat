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
import '../application/occasion_shown_store.dart';
import '../data/occasions_repository.dart';

/// PD-74 in the app (owner, 2026-12-19): on a teacher's own birthday and join anniversary -- and, on a family's phone, a
/// child's -- opening the app shows balloons and the academy's own approved greeting (its sentence and dua, the same text the
/// push greeting carries), once for each occasion, dismissible.
///
/// Mounted once around the whole app (app.dart), like the reward celebration -- but unlike it this one takes a tap (the
/// close button) and it WAITS rather than plays over anything:
///  * not while a call is ringing, being placed or on (the call screen has the whole phone);
///  * not while the app lock covers the app or the privacy cover hides it (it sits outside the lock, so it says nothing there);
///  * not over the Terms of Use gate;
///  * not while the app is behind (a screen nobody is looking at is not "shown").
/// Whatever waits is shown when the way is clear; it counts as shown only once the person closes it. Nothing is asked of the
/// server unless the signed-in account is a teacher's or a parent's, and the server returns nothing while the academy's
/// greeting switch is off.
class OccasionCelebrationHost extends ConsumerStatefulWidget {
  const OccasionCelebrationHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<OccasionCelebrationHost> createState() => _OccasionCelebrationHostState();
}

class _OccasionCelebrationHostState extends ConsumerState<OccasionCelebrationHost> with WidgetsBindingObserver, SingleTickerProviderStateMixin {
  late final AnimationController _balloons = AnimationController(vsync: this, duration: const Duration(seconds: 7));
  final List<OccasionToday> _queue = [];
  String? _account;
  DateTime? _askedAt;
  bool _resumed = true;
  int _generation = 0;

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
    _balloons.dispose();
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final resumed = state == AppLifecycleState.resumed;
    if (resumed == _resumed) return;
    setState(() => _resumed = resumed);
    // A day may have passed while the app was behind.
    final asked = _askedAt;
    if (resumed && _account != null && (asked == null || DateTime.now().difference(asked) > const Duration(hours: 1))) {
      _load(_account!);
    }
  }

  /// Who the account is, and so whether to ask at all.
  void _sync(String? accountId, UserRole? role) {
    final eligible = accountId != null && (role == UserRole.teacher || role == UserRole.parent);
    final next = eligible ? accountId : null;
    if (next == _account) return;
    _account = next;
    _generation++;
    _queue.clear();
    _askedAt = null;
    if (next != null) _load(next);
  }

  Future<void> _load(String account) async {
    final generation = ++_generation;
    _askedAt = DateTime.now();
    try {
      final today = await ref.read(occasionsRepositoryProvider).today();
      if (today.isEmpty) return;
      final shown = await ref.read(occasionShownStoreProvider).read();
      if (!mounted || generation != _generation || _account != account) return;
      final fresh = [
        for (final o in today)
          if (!shown.contains('$account|${o.id}') && !_queue.any((q) => q.id == o.id)) o,
      ];
      if (fresh.isEmpty) return;
      setState(() => _queue.addAll(fresh));
    } on Object {
      // A celebration that cannot be fetched is not an error anybody needs to see; the next opening asks again.
      _askedAt = null;
    }
  }

  Future<void> _close(OccasionToday o) async {
    final account = _account;
    setState(() => _queue.removeWhere((q) => q.id == o.id));
    if (account != null) {
      try {
        await ref.read(occasionShownStoreProvider).add('$account|${o.id}');
      } on Object {
        // Storage that fails shows it again next launch; never worse.
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = ref.watch(authControllerProvider.select((s) => s.user));
    _sync(user?.id, user?.role);
    final lock = ref.watch(appLockControllerProvider);
    final callPresent = ref.watch(callControllerProvider.select((s) => s.phase != CallUiPhase.idle));
    final legalGate = ref.watch(legalGateShownProvider);
    final blocked = lock.covered || lock.obscured || callPresent || legalGate || !_resumed;
    final showing = blocked || _queue.isEmpty ? null : _queue.first;
    final calm = MediaQuery.maybeOf(context)?.disableAnimations ?? false;
    if (showing != null && !calm && !_balloons.isAnimating) {
      _balloons.repeat();
    } else if (showing == null && _balloons.isAnimating) {
      _balloons.stop();
    }
    return Stack(
      children: [
        widget.child,
        if (showing != null)
          Positioned.fill(
            child: _OccasionOverlay(key: ValueKey(showing.id), occasion: showing, progress: _balloons, calm: calm, onClose: () => _close(showing)),
          ),
      ],
    );
  }
}

class _OccasionOverlay extends StatelessWidget {
  const _OccasionOverlay({super.key, required this.occasion, required this.progress, required this.calm, required this.onClose});

  final OccasionToday occasion;
  final Animation<double> progress;
  final bool calm;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    return Material(
      key: const ValueKey('occasion-celebration'),
      color: theme.colorScheme.scrim.withValues(alpha: 0.55),
      child: Stack(
        children: [
          Positioned.fill(
            child: ExcludeSemantics(
              child: AnimatedBuilder(
                animation: progress,
                builder: (context, _) => CustomPaint(
                  key: const ValueKey('occasion-balloons'),
                  painter: _BalloonsPainter(t: calm ? 0.35 : progress.value, colors: RewardPalette.confetti, shine: theme.colorScheme.surface),
                ),
              ),
            ),
          ),
          SafeArea(
            child: Center(
              child: Padding(
                padding: const EdgeInsets.all(Spacing.spacing5),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 420),
                  child: Semantics(
                    liveRegion: true,
                    container: true,
                    label: occasion.body,
                    child: Card(
                      elevation: 6,
                      child: Padding(
                        padding: const EdgeInsets.all(Spacing.spacing5),
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            ExcludeSemantics(child: Text(occasion.isBirthday ? '🎈' : '🎉', style: const TextStyle(fontSize: 44))),
                            if (occasion.title.trim().isNotEmpty) ...[
                              const SizedBox(height: Spacing.spacing2),
                              Text(occasion.title, key: const ValueKey('occasion-title'), style: theme.textTheme.titleMedium, textAlign: TextAlign.center),
                            ],
                            const SizedBox(height: Spacing.spacing3),
                            Text(occasion.body, key: const ValueKey('occasion-body'), style: theme.textTheme.titleMedium?.copyWith(height: 1.6), textAlign: TextAlign.center),
                            const SizedBox(height: Spacing.spacing5),
                            FilledButton(key: const ValueKey('occasion-close'), onPressed: onClose, child: Text(l10n.occasionCelebrationClose)),
                          ],
                        ),
                      ),
                    ),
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

/// Balloons rising from below the screen, each on its own lane, speed and sway. Deterministic: a pure function of [t].
class _BalloonsPainter extends CustomPainter {
  _BalloonsPainter({required this.t, required this.colors, required this.shine});

  final double t;
  final List<Color> colors;

  /// The string and the highlight of a balloon.
  final Color shine;

  static const _count = 14;

  @override
  void paint(Canvas canvas, Size size) {
    final rnd = math.Random(74);
    for (var i = 0; i < _count; i++) {
      final lane = (i + rnd.nextDouble() * 0.6) / _count;
      final speed = 0.7 + rnd.nextDouble() * 0.6;
      final radius = 20 + rnd.nextDouble() * 16;
      final phase = rnd.nextDouble();
      final sway = 8 + rnd.nextDouble() * 12;
      final progress = (t * speed + phase) % 1.0;
      final y = size.height + radius * 3 - progress * (size.height + radius * 6);
      final x = lane * size.width + math.sin((t * 2 + phase) * math.pi * 2) * sway;
      final color = colors[i % colors.length];
      canvas.drawLine(Offset(x, y + radius * 1.2), Offset(x - 3, y + radius * 3), Paint()..color = shine.withValues(alpha: 0.6)..strokeWidth = 1.2);
      canvas.drawOval(Rect.fromCenter(center: Offset(x, y), width: radius * 1.7, height: radius * 2.1), Paint()..color = color);
      canvas.drawCircle(Offset(x - radius * 0.3, y - radius * 0.45), radius * 0.2, Paint()..color = shine.withValues(alpha: 0.4));
    }
  }

  @override
  bool shouldRepaint(_BalloonsPainter old) => old.t != t;
}
