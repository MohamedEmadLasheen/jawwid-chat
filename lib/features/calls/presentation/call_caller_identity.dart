import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../design/tokens.dart';
import '../../../design/widgets/jawwid_avatar.dart';
import '../../../l10n/app_localizations.dart';
import '../../conversations/application/conversations_controller.dart';
import '../application/call_controller.dart';

/// The wire role keys a parent is told about (the server's `Actor.staffRole`, or "teacher"). Anything else is not
/// named: an unknown role shows no label rather than an internal key.
String? callRoleLabel(L10n l10n, String? role) => switch (role) {
  'admin' => l10n.callRoleSupervisor,
  'manager' => l10n.callRoleManager,
  'teacher' => l10n.callRoleTeacher,
  _ => null,
};

/// Who is calling, on the incoming-call screen.
///
/// TWO LAYOUTS, chosen by what the SERVER said, never by a name:
///
///  * the official academy account -- the academy's circular logo, "Jawwid Academy" with the verified check beside it,
///    and under it a pill with the caller's initial, her name and her role;
///  * anybody else (staff, a substitute, a teacher) -- her own avatar, her own name and her own role. No check. A
///    substitute is shown as herself because her voice is audible: the PD-61 message mask does not apply to a call.
class CallCallerIdentity extends ConsumerWidget {
  const CallCallerIdentity({super.key, required this.state});

  final CallUiState state;

  static const double _avatar = 128;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = L10n.of(context);
    final name = state.peerLabel ?? '';
    final role = callRoleLabel(l10n, state.peerRole);

    if (!state.peerOfficialAcademy) {
      return Column(
        children: [
          JawwidAvatar(displayName: name, size: _avatar),
          const SizedBox(height: Spacing.spacing6),
          Text(
            name,
            textAlign: TextAlign.center,
            style: Theme.of(context).textTheme.headlineMedium?.copyWith(
              color: CallPalette.foreground,
              fontWeight: FontWeight.w700,
            ),
          ),
          if (role != null) ...[
            const SizedBox(height: Spacing.spacing2),
            Text(
              role,
              style: Theme.of(context).textTheme.bodyMedium
                  ?.copyWith(color: CallPalette.muted),
            ),
          ],
        ],
      );
    }

    return Column(
      children: [
        const AcademyLogo(size: _avatar),
        const SizedBox(height: Spacing.spacing6),
        InkWell(
          key: const ValueKey('call-academy-name'),
          onTap: () => showOfficialAcademyExplanation(context),
          borderRadius: const BorderRadius.all(Radii.radiusFull),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing3,
              vertical: Spacing.spacing1,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                Flexible(
                  child: Text(
                    l10n.callAcademyName,
                    textAlign: TextAlign.center,
                    // The name is English in every locale; it must not be mirrored into an Arabic run.
                    textDirection: TextDirection.ltr,
                    style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                      color: CallPalette.foreground,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
                const SizedBox(width: Spacing.spacing2),
                const OfficialAcademyCheck(),
              ],
            ),
          ),
        ),
        if (name.isNotEmpty) ...[
          const SizedBox(height: Spacing.spacing3),
          CallerPill(name: name, role: role),
        ],
        if (ref.watch(callWordingIsGroupProvider((conversationId: state.conversationId, serverIsGroup: state.isGroup)))) ...[
          const SizedBox(height: Spacing.spacing2),
          Text(l10n.callGroup, style: Theme.of(context).textTheme.bodyMedium?.copyWith(color: CallPalette.muted)),
        ],
      ],
    );
  }
}

/// The academy's logo in a TRUE circle: a circular clip of the square store icon, so no component can round it into a
/// squircle.
class AcademyLogo extends StatelessWidget {
  const AcademyLogo({super.key, required this.size});

  final double size;

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      key: const ValueKey('call-academy-logo'),
      width: size,
      height: size,
      child: ClipOval(
        child: Image.asset(
          'assets/brand/play-store-icon-512.png',
          width: size,
          height: size,
          fit: BoxFit.cover,
          excludeFromSemantics: true,
          errorBuilder: (context, _, _) =>
              const ColoredBox(color: CallPalette.foreground),
        ),
      ),
    );
  }
}

/// The blue verified check. It is drawn ONLY from [CallCallerIdentity]'s academy branch, which only runs when the server
/// flagged the account; nothing else constructs it for a call. Tapping it says what it means.
class OfficialAcademyCheck extends StatelessWidget {
  const OfficialAcademyCheck({super.key});

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    return Semantics(
      button: true,
      label: l10n.callVerifiedLabel,
      excludeSemantics: true,
      child: GestureDetector(
        key: const ValueKey('call-academy-check'),
        behavior: HitTestBehavior.opaque,
        onTap: () => showOfficialAcademyExplanation(context),
        child: const DecoratedBox(
          decoration: BoxDecoration(
            shape: BoxShape.circle,
            color: RewardPalette.blue,
          ),
          child: Padding(
            padding: EdgeInsets.all(3),
            child: Icon(Icons.check, size: 16, color: CallPalette.onFill),
          ),
        ),
      ),
    );
  }
}

/// One short line: what the check means, and nothing more. It names no other company or platform and claims no
/// verification by anyone but the academy.
Future<void> showOfficialAcademyExplanation(BuildContext context) {
  final l10n = L10n.of(context);
  return showModalBottomSheet<void>(
    context: context,
    showDragHandle: true,
    builder: (sheet) => Padding(
      padding: const EdgeInsetsDirectional.fromSTEB(
        Spacing.spacing5,
        0,
        Spacing.spacing5,
        Spacing.spacing7,
      ),
      child: Row(
        children: [
          const OfficialAcademyCheck(),
          const SizedBox(width: Spacing.spacing3),
          Expanded(
            child: Text(
              l10n.callVerifiedExplain,
              key: const ValueKey('call-academy-explain'),
              style: Theme.of(sheet).textTheme.bodyLarge,
            ),
          ),
        ],
      ),
    ),
  );
}

/// The caller's initial avatar, her name and her role, in one pill.
class CallerPill extends StatelessWidget {
  const CallerPill({super.key, required this.name, this.role});

  final String name;
  final String? role;

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyMedium
        ?.copyWith(color: CallPalette.foreground);
    return DecoratedBox(
      key: const ValueKey('call-caller-pill'),
      decoration: const BoxDecoration(
        color: CallPalette.control,
        borderRadius: BorderRadius.all(Radii.radiusFull),
      ),
      child: Padding(
        padding: const EdgeInsetsDirectional.fromSTEB(
          Spacing.spacing2,
          Spacing.spacing2,
          Spacing.spacing4,
          Spacing.spacing2,
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            JawwidAvatar(displayName: name, size: 28),
            const SizedBox(width: Spacing.spacing2),
            Flexible(
              child: Text(
                name,
                style: style?.copyWith(fontWeight: FontWeight.w600),
              ),
            ),
            if (role != null) ...[
              Text('  ·  ', style: style?.copyWith(color: CallPalette.muted)),
              Text(role!, style: style?.copyWith(color: CallPalette.muted)),
            ],
          ],
        ),
      ),
    );
  }
}

/// "Incoming voice call" and the dots that say it is still ringing. The text is its own widget, so it reads (and is
/// found) as one line; the dots are decoration and are hidden from assistive technology.
class RingingStateLine extends StatefulWidget {
  const RingingStateLine({super.key, required this.text});

  final String text;

  @override
  State<RingingStateLine> createState() => _RingingStateLineState();
}

class _RingingStateLineState extends State<RingingStateLine> {
  Timer? _timer;
  int _dots = 1;

  @override
  void initState() {
    super.initState();
    _timer = Timer.periodic(const Duration(milliseconds: 450), (_) {
      if (mounted) setState(() => _dots = _dots % 3 + 1);
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final style = Theme.of(context).textTheme.bodyLarge
        ?.copyWith(color: CallPalette.muted);
    return Row(
      mainAxisSize: MainAxisSize.min,
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        Text(widget.text, textAlign: TextAlign.center, style: style),
        // A fixed three-dot box, so the line does not shift as the dots change.
        ExcludeSemantics(
          child: SizedBox(
            width: 22,
            child: Text(
              '.' * _dots,
              key: const ValueKey('call-ringing-dots'),
              style: style,
            ),
          ),
        ),
      ],
    );
  }
}
