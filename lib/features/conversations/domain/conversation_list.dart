import '../../../shared/models/conversation.dart';
import '../../../shared/models/user_role.dart';

/// One rendered section of the chat list.
class ConversationSection {
  const ConversationSection({
    required this.key,
    required this.conversations,
    this.learner,
  });

  /// Stable identifier: `'primary'`, `'staff'`, `'observed'` (other people's private chats, read only), `'groups'` (groups about no single child,
  /// PD-8) or `'learner:<id>'`. The visible heading is
  /// resolved through localisation at render time, never stored here (§46).
  final String key;

  /// Set when this section groups a child's conversations, so the heading can show the
  /// child's name.
  final LearnerRef? learner;

  final List<Conversation> conversations;

  bool get isEmpty => conversations.isEmpty;
}

/// Arranges conversations into the sectioned chat list.
///
/// Parent layout (§11): the Jawwid support thread, each child's student groups under that child's name, the family
/// groups and the staff conversations. DEC-26 (owner, 2026-12-12): ANY new message lifts its chat to the top of the list,
/// whatever it is -- so the sections are ordered by the newest activity inside each (a section that holds a pinned chat
/// first), and every chat inside a section by its own newest activity (pinned first). No section sits above another
/// by kind.
///
/// Teacher layout (§13): assigned student groups, then admin conversations. A teacher is
/// never grouped by child in a way that would read as a family directory (§25).
abstract final class ConversationListBuilder {
  static List<ConversationSection> build({
    required UserRole role,
    required List<Conversation> conversations,
    bool includeArchived = false,
  }) {
    final visible = conversations
        .where((c) => includeArchived || !c.isArchived)
        .toList(growable: false);
    // Private chats between two OTHER people that the viewer may read (the owner, a manager) are not their
    // conversations: they are listed apart, last, under their own heading.
    final mine = visible.where((c) => !c.isObserved).toList(growable: false);
    final observed = visible.where((c) => c.isObserved).toList()..sort(_byRecency);

    final sections = _bySectionRecency(switch (role) {
      UserRole.parent => _buildForParent(mine),
      UserRole.teacher => _buildForTeacher(mine),
      // PD-20: Sales reads like a teacher -- groups (the trial groups, any group they
      // supervise) and their 1:1s. Never by child: Sales sees many families.
      UserRole.sales => _buildForTeacher(mine),
    });
    if (observed.isEmpty) return sections;
    return List.unmodifiable([...sections, ConversationSection(key: 'observed', conversations: observed)]);
  }

  static List<ConversationSection> _buildForParent(List<Conversation> all) {
    final support = all
        .where((c) => c.kind == ConversationKind.jawwidSupport)
        .toList()
      ..sort(_byRecency);

    final groups =
        all.where((c) => c.kind == ConversationKind.studentGroup).toList();

    // Every 1:1 shape, not only adminDirect. Testing `== adminDirect` here
    // would make a PD-6-era parent<->teacher chat (read-only since PD-7) vanish
    // from the list entirely, which is a worse failure than showing it in the
    // wrong section.
    final staff = all.where((c) => c.kind.isDirect).toList()..sort(_byRecency);

    final sections = <ConversationSection>[];

    if (support.isNotEmpty) {
      sections.add(ConversationSection(key: 'primary', conversations: support));
    }

    // Group by child, ordered by each child's most recent activity so the family member who
    // needs attention surfaces first.
    final byLearner = <String, List<Conversation>>{};
    final learners = <String, LearnerRef>{};
    // A group about no single child -- a supervisor's family group (PD-8) can be
    // about several -- still has to be listed. Skipping it would make it vanish
    // from the chat list, the failure `isDirect` exists to prevent for 1:1s.
    final familyGroups = <Conversation>[];

    for (final conversation in groups) {
      final learner = conversation.learner;
      if (learner == null) {
        familyGroups.add(conversation);
        continue;
      }
      byLearner.putIfAbsent(learner.id, () => []).add(conversation);
      learners[learner.id] = learner;
    }

    final learnerIds = byLearner.keys.toList()
      ..sort((a, b) {
        final left = _mostRecent(byLearner[a]!);
        final right = _mostRecent(byLearner[b]!);
        return right.compareTo(left);
      });

    for (final id in learnerIds) {
      final forLearner = byLearner[id]!..sort(_byRecency);
      sections.add(
        ConversationSection(
          key: 'learner:$id',
          learner: learners[id],
          conversations: forLearner,
        ),
      );
    }

    if (familyGroups.isNotEmpty) {
      familyGroups.sort(_byRecency);
      sections.add(ConversationSection(key: 'groups', conversations: familyGroups));
    }

    if (staff.isNotEmpty) {
      sections.add(ConversationSection(key: 'staff', conversations: staff));
    }

    return List.unmodifiable(sections);
  }

  static List<ConversationSection> _buildForTeacher(List<Conversation> all) {
    final groups = all
        .where((c) => c.kind == ConversationKind.studentGroup)
        .toList()
      ..sort(_byRecency);

    // PD-6: see the note in _buildForParent.
    final staff = all.where((c) => c.kind.isDirect).toList()..sort(_byRecency);

    return List.unmodifiable([
      if (groups.isNotEmpty)
        ConversationSection(key: 'primary', conversations: groups),
      if (staff.isNotEmpty)
        ConversationSection(key: 'staff', conversations: staff),
    ]);
  }

  /// Pinned first, then most recent activity, then title for a stable order.
  static int _byRecency(Conversation a, Conversation b) {
    if (a.isPinned != b.isPinned) return a.isPinned ? -1 : 1;

    final byTime = _activity(b).compareTo(_activity(a));
    if (byTime != 0) return byTime;

    return a.title.compareTo(b.title);
  }

  /// When a chat last moved: the later of its last message and the server's activity time (the column the server
  /// orders the list by), so a message the preview does not show still lifts the chat.
  static DateTime _activity(Conversation c) {
    final message = c.lastMessageAt;
    return message != null && message.isAfter(c.updatedAt) ? message : c.updatedAt;
  }

  static DateTime _mostRecent(List<Conversation> conversations) {
    return conversations.map(_activity).reduce((a, b) => a.isAfter(b) ? a : b);
  }

  /// Sections by the newest activity inside them -- the section that holds a pinned chat first -- so a new message in any
  /// chat puts that chat at the top of the whole list, not only at the top of its own section. Dart's sort is not stable:
  /// the position is the tie-break.
  static List<ConversationSection> _bySectionRecency(List<ConversationSection> sections) {
    final indexed = [for (var i = 0; i < sections.length; i++) (i, sections[i])];
    indexed.sort((a, b) {
      final aPinned = a.$2.conversations.any((c) => c.isPinned);
      final bPinned = b.$2.conversations.any((c) => c.isPinned);
      if (aPinned != bPinned) return aPinned ? -1 : 1;
      final byTime = _mostRecent(b.$2.conversations).compareTo(_mostRecent(a.$2.conversations));
      return byTime != 0 ? byTime : a.$1.compareTo(b.$1);
    });
    return List.unmodifiable([for (final entry in indexed) entry.$2]);
  }
}
