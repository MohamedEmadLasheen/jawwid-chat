import 'package:flutter/material.dart';

import '../../l10n/app_localizations.dart';
import '../tokens.dart';

/// The blue verified check beside a name: staff or a teacher of the verified academy (the server's `verified` /
/// `authorVerified`, derived from the organization's one official-academy flag).
///
/// One widget for the chat list, the chat header, the sender line and the profile, so the four cannot drift. It is a
/// fact the server sent; nothing here decides who is verified. (The call screen keeps its own tappable check.)
class VerifiedBadge extends StatelessWidget {
  const VerifiedBadge({super.key, this.size = 14});

  final double size;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      label: L10n.of(context).callVerifiedLabel,
      excludeSemantics: true,
      child: DecoratedBox(
        key: const ValueKey('verified-badge'),
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          color: RewardPalette.blue,
        ),
        child: Padding(
          padding: EdgeInsets.all(size * 0.14),
          child: Icon(
            Icons.check,
            size: size * 0.72,
            color: CallPalette.onFill,
          ),
        ),
      ),
    );
  }
}
