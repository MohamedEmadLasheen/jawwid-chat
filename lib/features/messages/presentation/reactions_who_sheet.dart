import 'package:flutter/material.dart';

import '../../../design/tokens.dart';
import '../../../l10n/app_localizations.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/text_direction.dart';

/// "Who reacted" (web: `ReactionsWho`, owner 2026-12-22): every person who reacted, with their emoji.
///
/// The names are the server's (`reactions[].actorName`). An older server sends none: the rows then say "Someone" once
/// per reaction, so the count is still right and nothing is invented. The viewer's own row says "You".
Future<void> showReactionsWhoSheet(
  BuildContext context,
  List<Reaction> reactions,
) {
  return showModalBottomSheet<void>(
    context: context,
    useRootNavigator: true,
    isScrollControlled: true,
    showDragHandle: true,
    builder: (_) => ReactionsWhoSheet(reactions: reactions),
  );
}

class ReactionsWhoSheet extends StatelessWidget {
  const ReactionsWhoSheet({super.key, required this.reactions});

  final List<Reaction> reactions;

  /// One row per person: the emoji and a name. The viewer's own reaction has no name on the wire that is theirs to
  /// show twice, so [Reaction.mine] puts "You" in place of one of the names.
  static List<({String emoji, String name})> rowsFor(
    List<Reaction> reactions, {
    required String you,
    required String someone,
  }) {
    final rows = <({String emoji, String name})>[];
    for (final r in reactions) {
      final others = r.mine ? r.count - 1 : r.count;
      if (r.mine) rows.add((emoji: r.emoji, name: you));
      for (var i = 0; i < others; i++) {
        rows.add((
          emoji: r.emoji,
          name: i < r.names.length ? r.names[i] : someone,
        ));
      }
    }
    return rows;
  }

  @override
  Widget build(BuildContext context) {
    final l10n = L10n.of(context);
    final rows = rowsFor(
      reactions,
      you: l10n.reactionsWhoYou,
      someone: l10n.reactionsWhoUnknown,
    );
    return SafeArea(
      child: Column(
        key: const ValueKey('reactions-who-sheet'),
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: Spacing.spacing5,
              vertical: Spacing.spacing2,
            ),
            child: Semantics(
              header: true,
              child: Text(
                l10n.reactionsWhoAction,
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
          ),
          const Divider(height: 1),
          Flexible(
            child: ListView(
              shrinkWrap: true,
              children: [
                for (final row in rows)
                  ListTile(
                    leading: Text(
                      row.emoji,
                      style: const TextStyle(fontSize: 24),
                    ),
                    title: ContentText(row.name),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
