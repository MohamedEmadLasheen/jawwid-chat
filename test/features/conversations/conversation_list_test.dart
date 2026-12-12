import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

void main() {
  final t0 = DateTime.utc(2026, 9, 5, 12);

  Conversation conv({
    required String id,
    required ConversationKind kind,
    String title = 'untitled',
    LearnerRef? learner,
    int minutesAgo = 0,
    bool pinned = false,
    bool archived = false,
  }) {
    final at = t0.subtract(Duration(minutes: minutesAgo));
    return Conversation(
      id: id,
      kind: kind,
      title: title,
      learner: learner,
      updatedAt: at,
      lastMessageAt: at,
      isPinned: pinned,
      isArchived: archived,
    );
  }

  const ahmed = LearnerRef(id: 'l_ahmed', displayName: 'أحمد');
  const mariam = LearnerRef(id: 'l_mariam', displayName: 'ليلى');

  group('parent layout', () {
    test('DEC-26: the Jawwid support thread sits where its latest message puts it: it leads when it is the newest', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 30),
          conv(id: 'support', kind: ConversationKind.jawwidSupport, minutesAgo: 1),
        ],
      );

      expect(sections.first.key, 'primary');
      expect(sections.first.conversations.single.id, 'support');
    });

    test('DEC-26: ...and it no longer sits above a chat that has a newer message', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
          conv(id: 'support', kind: ConversationKind.jawwidSupport, minutesAgo: 500),
        ],
      );

      expect(sections.first.key, 'learner:l_ahmed');
      expect(sections.last.key, 'primary');
    });

    test('student groups are grouped under each child', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'g_ahmed', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 10),
          conv(id: 'g_mariam', kind: ConversationKind.studentGroup, learner: mariam, minutesAgo: 5),
        ],
      );

      expect(sections.map((s) => s.key), ['learner:l_mariam', 'learner:l_ahmed']);
      expect(sections.first.learner?.displayName, 'ليلى');
    });

    test('the child with the most recent activity is listed first', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'a1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 60),
          conv(id: 'm1', kind: ConversationKind.studentGroup, learner: mariam, minutesAgo: 90),
          conv(id: 'a2', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 2),
        ],
      );

      expect(sections.first.key, 'learner:l_ahmed');
    });

    test('DEC-26: a new message in a one-to-one chat lifts it above the groups and the support thread', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'admin', kind: ConversationKind.adminDirect, minutesAgo: 1),
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 20),
          conv(id: 'support', kind: ConversationKind.jawwidSupport, minutesAgo: 100),
        ],
      );

      expect(sections.first.key, 'staff');
      expect(sections.first.conversations.single.id, 'admin');
      expect(sections.map((s) => s.key), ['staff', 'learner:l_ahmed', 'primary']);
    });

    test('DEC-26: the next message in a group takes the top again, and the order is the same after a refresh (a rebuild from the same data)', () {
      List<String> ids(DateTime Function(int) at) {
        Conversation c(String id, ConversationKind k, DateTime when, {LearnerRef? learner}) =>
            Conversation(id: id, kind: k, title: id, learner: learner, updatedAt: when, lastMessageAt: when);
        final built = ConversationListBuilder.build(role: UserRole.parent, conversations: [
          c('admin', ConversationKind.adminDirect, at(1)),
          c('g1', ConversationKind.studentGroup, at(2), learner: ahmed),
        ]);
        return [for (final s in built) for (final c in s.conversations) c.id];
      }

      expect(ids((n) => t0.add(Duration(minutes: n == 1 ? 5 : 1))), ['admin', 'g1']);
      // A new message in the group: it leads. Building twice from the same data gives the same list.
      final afterGroupMessage = ids((n) => t0.add(Duration(minutes: n == 1 ? 5 : 9)));
      expect(afterGroupMessage, ['g1', 'admin']);
      expect(ids((n) => t0.add(Duration(minutes: n == 1 ? 5 : 9))), afterGroupMessage);
    });

    test('DEC-26: the server\'s activity time lifts a chat even when the preview message is older', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          Conversation(
            id: 'admin',
            kind: ConversationKind.adminDirect,
            title: 'admin',
            updatedAt: t0, // the server says it moved just now
            lastMessageAt: t0.subtract(const Duration(hours: 3)),
          ),
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 5),
        ],
      );

      expect(sections.first.conversations.single.id, 'admin');
    });
  });

  group('teacher layout', () {
    test('DEC-26: the group leads when it is newer, and a new message in a one-to-one lifts it above the groups', () {
      final groupNewer = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: [
          conv(id: 'admin', kind: ConversationKind.adminDirect, minutesAgo: 60),
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 5),
        ],
      );
      expect(groupNewer.map((s) => s.key), ['primary', 'staff']);

      final directNewer = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: [
          conv(id: 'admin', kind: ConversationKind.adminDirect, minutesAgo: 1),
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 50),
        ],
      );
      expect(directNewer.map((s) => s.key), ['staff', 'primary']);
      expect(directNewer.first.conversations.single.id, 'admin');
    });

    test('DEC-26: Sales reads the same way', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.sales,
        conversations: [
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 50),
          conv(id: 'admin', kind: ConversationKind.adminDirect, minutesAgo: 2),
        ],
      );
      expect(sections.first.conversations.single.id, 'admin');
    });

    test('a teacher list is never grouped per child', () {
      // §25: group membership must not read as a family directory.
      final sections = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: [
          conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed),
          conv(id: 'g2', kind: ConversationKind.studentGroup, learner: mariam),
        ],
      );

      expect(sections.single.key, 'primary');
      expect(sections.single.conversations, hasLength(2));
      expect(sections.any((s) => s.key.startsWith('learner:')), isFalse);
    });
  });

  group('ordering and filtering', () {
    test('pinned conversations sort above more recent unpinned ones', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: [
          conv(id: 'recent', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
          conv(
            id: 'pinned',
            kind: ConversationKind.studentGroup,
            learner: ahmed,
            minutesAgo: 999,
            pinned: true,
          ),
        ],
      );

      expect(sections.first.conversations.first.id, 'pinned');
    });

    test('archived conversations are hidden by default and shown on request', () {
      final conversations = [
        conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed),
        conv(id: 'old', kind: ConversationKind.studentGroup, learner: ahmed, archived: true),
      ];

      final hidden = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: conversations,
      );
      expect(hidden.single.conversations.map((c) => c.id), ['g1']);

      final shown = ConversationListBuilder.build(
        role: UserRole.teacher,
        conversations: conversations,
        includeArchived: true,
      );
      expect(shown.single.conversations, hasLength(2));
    });

    test('an empty input produces no sections rather than empty ones', () {
      expect(
        ConversationListBuilder.build(role: UserRole.parent, conversations: []),
        isEmpty,
      );
    });

    test('a student group with no learner is not dropped into a phantom section', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [conv(id: 'orphan', kind: ConversationKind.studentGroup)],
      );

      expect(sections.any((s) => s.key.startsWith('learner:')), isFalse);
    });

    test('PD-8: a group about no single child (a family group) is still listed, never dropped', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.parent,
        conversations: [
          conv(id: 'family_group', kind: ConversationKind.studentGroup, minutesAgo: 3),
          conv(id: 'g_ahmed', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
        ],
      );

      final ids = [for (final s in sections) ...s.conversations.map((c) => c.id)];
      expect(ids, containsAll(['family_group', 'g_ahmed']));
      expect(sections.singleWhere((s) => s.key == 'groups').conversations.single.id, 'family_group');
    });
  });
}
