import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../calls/application/call_controller.dart';
import '../application/app_update_controller.dart';

/// "A new version of Jawwid is available", for every signed-in role on iPhone and Android.
///
/// Mounted once around the whole app (app.dart). It asks the server what is live in THIS phone's store when the app opens
/// signed in and again each time it comes back to the foreground; [AppUpdateController] decides what the answer means.
///
///  * `normal`: a small, pale strip above the app (never over it) with "حدّث" and a close button; at most once a day, and
///    it goes away by itself a few minutes after it appears (see [AppUpdateController]);
///  * `required`: a full screen with "حدّث" and no way past it;
///  * never over a call: while a call is ringing, being placed or on, nothing is laid over the app (the call screen has the
///    whole phone), and what is due appears when the call ends;
///  * never signs anyone out, and a failed check shows nothing.
class AppUpdateHost extends ConsumerStatefulWidget {
  const AppUpdateHost({super.key, required this.child});

  final Widget child;

  @override
  ConsumerState<AppUpdateHost> createState() => _AppUpdateHostState();
}

class _AppUpdateHostState extends ConsumerState<AppUpdateHost>
    with WidgetsBindingObserver {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    // The first frame, so a session that is already signed in when the app opens is checked once the tree is up.
    WidgetsBinding.instance.addPostFrameCallback((_) => _check());
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.resumed) _check();
  }

  void _check() {
    if (!mounted) return;
    if (ref.read(authControllerProvider).user == null) return;
    ref.read(appUpdateControllerProvider.notifier).check();
  }

  @override
  Widget build(BuildContext context) {
    // Signing in checks; signing out clears whatever the last account was shown.
    ref.listen(authControllerProvider.select((s) => s.user?.id), (
      previous,
      next,
    ) {
      if (next == null) {
        ref.read(appUpdateControllerProvider.notifier).reset();
      } else if (previous != next) {
        ref.read(appUpdateControllerProvider.notifier).check();
      }
    });
    final update = ref.watch(appUpdateControllerProvider);
    final callPresent = ref.watch(
      callControllerProvider.select((s) => s.phase != CallUiPhase.idle),
    );
    final mode = callPresent ? AppUpdateMode.none : update.mode;
    final controller = ref.read(appUpdateControllerProvider.notifier);
    final l10n = L10n.of(context);

    // The bar never covers anything: it takes its own strip above the app and the app sits below it. While the keyboard is
    // up (someone is writing) the strip folds away so the message box keeps all the room.
    final keyboardUp = MediaQuery.viewInsetsOf(context).bottom > 0;
    final showBar = mode == AppUpdateMode.bar && !keyboardUp;
    final inset = MediaQuery.paddingOf(context).top;
    final duration = MediaQuery.disableAnimationsOf(context)
        ? Duration.zero
        : const Duration(milliseconds: 220);

    // The tree under the app has the same shape in every mode (bar, none, required): the app is never re-created, so
    // what someone is typing, or where they have scrolled to, is not lost when the bar comes or goes.
    return Stack(
      children: [
        Positioned.fill(
          child: TweenAnimationBuilder<double>(
            tween: Tween<double>(end: showBar ? 1 : 0),
            duration: duration,
            curve: Curves.easeOut,
            builder: (context, open, _) {
              final media = MediaQuery.of(context);
              return Column(
                children: [
                  if (open > 0)
                    ClipRect(
                      child: Align(
                        alignment: AlignmentDirectional.bottomStart,
                        heightFactor: open,
                        child: _UpdateBar(
                          onUpdate: controller.openStore,
                          onClose: controller.close,
                        ),
                      ),
                    )
                  else
                    const SizedBox.shrink(),
                  Expanded(
                    // While the bar sits under the status bar, what is below it must not pad for it a second time.
                    child: MediaQuery(
                      data: media.copyWith(
                        padding: media.padding.copyWith(
                          top: inset * (1 - open),
                        ),
                      ),
                      // Behind the full screen nothing can be reached by a screen reader or a keyboard.
                      child: ExcludeSemantics(
                        excluding: mode == AppUpdateMode.required,
                        child: ExcludeFocus(
                          excluding: mode == AppUpdateMode.required,
                          child: widget.child,
                        ),
                      ),
                    ),
                  ),
                ],
              );
            },
          ),
        ),
        if (mode == AppUpdateMode.required)
          Positioned.fill(
            child: _RequiredScreen(
              key: const ValueKey('app-update-required'),
              title: l10n.appUpdateRequiredTitle,
              action: l10n.appUpdateAction,
              onUpdate: controller.openStore,
            ),
          ),
      ],
    );
  }
}

/// The quiet version (design option A, chosen by the owner): a pale rounded card inset from the screen edges, one line, a soft
/// "Update" pill and a close button. It is a strip above the app, not a layer over it.
class _UpdateBar extends StatelessWidget {
  const _UpdateBar({required this.onUpdate, required this.onClose});

  final VoidCallback onUpdate;
  final VoidCallback onClose;

  /// The close button is at least this big in both directions: easy to hit with a thumb.
  static const double _tap = 44;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final theme = Theme.of(context);
    final scheme = theme.colorScheme;
    return ColoredBox(
      color: scheme.surface,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsetsDirectional.fromSTEB(12, 8, 12, 8),
          child: Material(
            key: const ValueKey('app-update-bar'),
            color: scheme.primaryContainer.withValues(alpha: 0.55),
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              height: 48,
              child: Padding(
                padding: const EdgeInsetsDirectional.only(start: 12, end: 2),
                child: Row(
                  children: [
                    ExcludeSemantics(
                      child: Icon(
                        Icons.arrow_circle_up_rounded,
                        size: 20,
                        color: scheme.primary,
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        l10n.appUpdateBarText,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: theme.textTheme.bodySmall?.copyWith(
                          color: scheme.onSurface,
                        ),
                      ),
                    ),
                    // A soft pill, not the theme's full-width filled button.
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 4),
                      child: Material(
                        color: scheme.primary.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(15),
                        child: InkWell(
                          key: const ValueKey('app-update-action'),
                          borderRadius: BorderRadius.circular(15),
                          onTap: onUpdate,
                          child: Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 14,
                              vertical: 7,
                            ),
                            child: Text(
                              l10n.appUpdateAction,
                              style: theme.textTheme.labelMedium?.copyWith(
                                color: scheme.primary,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    // No tooltip: the bar sits above the app's Navigator, so there is no Overlay for one to float in.
                    IconButton(
                      key: const ValueKey('app-update-close'),
                      constraints: const BoxConstraints(
                        minWidth: _tap,
                        minHeight: 48,
                      ),
                      padding: EdgeInsets.zero,
                      iconSize: 18,
                      color: scheme.onSurfaceVariant,
                      onPressed: onClose,
                      icon: Icon(
                        Icons.close_rounded,
                        semanticLabel: l10n.appUpdateClose,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _RequiredScreen extends StatelessWidget {
  const _RequiredScreen({
    super.key,
    required this.title,
    required this.action,
    required this.onUpdate,
  });

  final String title;
  final String action;
  final VoidCallback onUpdate;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Material(
      color: theme.scaffoldBackgroundColor,
      child: SafeArea(
        child: Center(
          child: Padding(
            padding: const EdgeInsets.all(Spacing.spacing7),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  ExcludeSemantics(
                    child: Icon(
                      Icons.system_update,
                      size: 64,
                      color: theme.colorScheme.primary,
                    ),
                  ),
                  const SizedBox(height: Spacing.spacing6),
                  Semantics(
                    liveRegion: true,
                    header: true,
                    child: Text(
                      title,
                      key: const ValueKey('app-update-required-title'),
                      style: theme.textTheme.titleLarge,
                      textAlign: TextAlign.center,
                    ),
                  ),
                  const SizedBox(height: Spacing.spacing7),
                  SizedBox(
                    width: double.infinity,
                    child: FilledButton(
                      key: const ValueKey('app-update-required-action'),
                      onPressed: onUpdate,
                      child: Text(action),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
