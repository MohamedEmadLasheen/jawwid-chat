import '../../../shared/models/conversation.dart';
import '../../../shared/models/user_role.dart';

/// The chat list. It is ONE section, `'all'`: no grouping by chat type, child or role anywhere (owner, 2026-12-12).
class ConversationSection {
  const ConversationSection({
    required this.key,
    required this.conversations,
    this.learner,
  });

  /// Always `'all'`.
  final String key;

  /// Unused since the list stopped grouping by child; kept so a section can still name a child.
  final LearnerRef? learner;

  final List<Conversation> conversations;

  bool get isEmpty => conversations.isEmpty;
}

/// Arranges conversations into the chat list.
///
/// ONE list for every role (owner, 2026-12-12): pinned chats first, then every other chat by the time of its newest
/// message, newest first -- whatever kind it is (a group, a private chat, the support thread, a chat the viewer only
/// reads). A message in a group never lifts the other groups, and a message in a private chat never lifts the other
/// private chats: only the chat that received it moves. Title breaks a tie, so the order is stable.
abstract final class ConversationListBuilder {
  static List<ConversationSection> build({
    required UserRole role,
    required List<Conversation> conversations,
    bool includeArchived = false,
  }) {
    final visible = conversations
        .where((c) => includeArchived || !c.isArchived)
        .toList()
      ..sort(_byRecency);
    if (visible.isEmpty) return const [];
    return List.unmodifiable([ConversationSection(key: 'all', conversations: List.unmodifiable(visible))]);
  }

  /// Pinned first, then the newest message, then title for a stable order.
  static int _byRecency(Conversation a, Conversation b) {
    if (a.isPinned != b.isPinned) return a.isPinned ? -1 : 1;

    final byTime = _newestMessage(b).compareTo(_newestMessage(a));
    if (byTime != 0) return byTime;

    return a.title.compareTo(b.title);
  }

  /// When a chat last received a message. A chat with no message yet is placed by the time it was last touched.
  static DateTime _newestMessage(Conversation c) => c.lastMessageAt ?? c.updatedAt;
}
