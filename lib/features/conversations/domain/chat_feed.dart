import '../../../shared/models/conversation.dart';
import '../../../shared/utils/search_text.dart';
import 'conversation_list.dart';

/// The chip row above the conversation list.
///
/// These are **filters of one feed**, not destinations. That is the whole point of the
/// information architecture: Groups used to be a tab competing with Chats, and a user who
/// could not find a group had to guess which of two lists it lived in.
enum ChatFilter {
  all,
  unread,

  /// PD-80, staff only: chats with a held message nobody has decided yet.
  held,
  groups,

  /// Backed by the existing per-user `isPinned` preference (§42) — there is no separate
  /// favourites field on the backend, and inventing one would be a fiction. The label is a
  /// UI choice; the stored state is the same pin the list has always ordered by.
  favorites,

  /// PD-32: the viewer's starred MESSAGES (moved here from Settings). Not a filter of
  /// conversations at all -- the Chats body shows the starred list in place of the feed,
  /// so as a conversation filter it passes nothing.
  starred,
}

/// Takes the list the controller produces (one section, already ordered) as the flat, familiar feed a
/// messaging app shows, then applies the active filter and search.
///
/// Flattening rather than re-sorting keeps the one order [ConversationListBuilder] establishes: pinned chats first, then
/// every chat by its newest message, with no grouping by kind.
abstract final class ChatFeed {
  static List<Conversation> build({
    required List<ConversationSection> sections,
    required ChatFilter filter,
    String query = '',
    Map<String, DateTime?> draftsWrittenAt = const {},
  }) {
    final flat = [
      for (final section in sections) ...section.conversations,
    ];

    final matching = flat.where((c) => _passes(c, filter) && _matches(c, query)).toList();

    return List.unmodifiable(_liftDrafts(matching, draftsWrittenAt));
  }

  /// Owner, 2026-12-29: a chat holding an unsent draft the viewer can see rises to just below the pinned chats, the draft
  /// written last on top (a draft only this device has yet, a moment old, sits under the timed ones). Everything else keeps
  /// the builder's order, so a sent or deleted draft puts its chat back where its newest message puts it.
  static List<Conversation> _liftDrafts(List<Conversation> list, Map<String, DateTime?> writtenAt) {
    if (writtenAt.isEmpty) return list;
    final pinned = <Conversation>[];
    final drafted = <Conversation>[];
    final rest = <Conversation>[];
    for (final c in list) {
      if (c.isPinned) {
        pinned.add(c);
      } else if (writtenAt.containsKey(c.id)) {
        drafted.add(c);
      } else {
        rest.add(c);
      }
    }
    if (drafted.isEmpty) return list;
    final order = {for (var i = 0; i < drafted.length; i++) drafted[i].id: i};
    drafted.sort((a, b) {
      final ta = writtenAt[a.id];
      final tb = writtenAt[b.id];
      if (ta != null && tb != null) {
        final byTime = tb.compareTo(ta);
        if (byTime != 0) return byTime;
      } else if (ta != null || tb != null) {
        return ta == null ? 1 : -1;
      }
      return order[a.id]!.compareTo(order[b.id]!);
    });
    return [...pinned, ...drafted, ...rest];
  }

  /// How many conversations a chip would show, for the badge on the Unread chip.
  static int count({
    required List<ConversationSection> sections,
    required ChatFilter filter,
  }) =>
      build(sections: sections, filter: filter).length;

  static bool _passes(Conversation conversation, ChatFilter filter) =>
      switch (filter) {
        ChatFilter.all => true,
        // Other people's private chats are not the viewer's to answer: they never count as unread for them.
        ChatFilter.unread => conversation.hasUnread && !conversation.isObserved,
        ChatFilter.held => conversation.hasHeld,
        ChatFilter.groups => conversation.kind == ConversationKind.studentGroup,
        ChatFilter.favorites => conversation.isPinned,
        ChatFilter.starred => false,
      };

  /// Matches on the conversation title and, for a student group, the child's name.
  ///
  /// It does **not** match on the last-message preview. The client holds exactly one
  /// message per conversation, so searching it would find the newest message and silently
  /// miss every older one — search that appears to cover message content while covering
  /// almost none of it is worse than search that plainly does not. Message search needs a
  /// backend endpoint; see `docs/mobile/backend-dependencies.md`.
  static bool _matches(Conversation conversation, String query) {
    if (query.trim().isEmpty) return true;

    if (SearchText.matches(conversation.title, query)) return true;

    final learner = conversation.learner;
    return learner != null && SearchText.matches(learner.displayName, query);
  }
}
