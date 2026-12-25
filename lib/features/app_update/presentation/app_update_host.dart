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
///  * `normal`: a small bar over the top of the app with "حدّث" and a close button, at most once a day;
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

    return Stack(
      children: [
        if (mode == AppUpdateMode.bar)
          Column(
            children: [
              _UpdateBar(
                onUpdate: controller.openStore,
                onClose: controller.close,
              ),
              // The bar already sits under the status bar: what is below it must not pad for it a second time.
              Expanded(
                child: MediaQuery.removePadding(
                  context: context,
                  removeTop: true,
                  child: widget.child,
                ),
              ),
            ],
          )
        else
          Positioned.fill(
            // Behind the full screen nothing can be reached by a screen reader or a keyboard.
            child: ExcludeSemantics(
              excluding: mode == AppUpdateMode.required,
              child: ExcludeFocus(
                excluding: mode == AppUpdateMode.required,
                child: widget.child,
              ),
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

class _UpdateBar extends StatelessWidget {
  const _UpdateBar({required this.onUpdate, required this.onClose});

  final VoidCallback onUpdate;
  final VoidCallback onClose;

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final scheme = Theme.of(context).colorScheme;
    return Material(
      key: const ValueKey('app-update-bar'),
      color: scheme.primaryContainer,
      child: SafeArea(
        bottom: false,
        child: Padding(
          padding: const EdgeInsetsDirectional.only(
            start: Spacing.spacing5,
            end: Spacing.spacing3,
            top: Spacing.spacing2,
            bottom: Spacing.spacing2,
          ),
          child: Row(
            children: [
              Expanded(
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    l10n.appUpdateBarText,
                    style: Theme.of(context).textTheme.bodyMedium
                        ?.copyWith(color: scheme.onPrimaryContainer),
                  ),
                ),
              ),
              const SizedBox(width: Spacing.spacing3),
              // The theme's buttons are full-width by default; in a row this one is only as wide as its label.
              FilledButton(
                key: const ValueKey('app-update-action'),
                style: FilledButton.styleFrom(minimumSize: const Size(0, 40)),
                onPressed: onUpdate,
                child: Text(l10n.appUpdateAction),
              ),
              // No tooltip: the bar sits above the app's Navigator, so there is no Overlay for one to float in.
              IconButton(
                key: const ValueKey('app-update-close'),
                onPressed: onClose,
                icon: Icon(Icons.close, semanticLabel: l10n.appUpdateClose),
              ),
            ],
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
