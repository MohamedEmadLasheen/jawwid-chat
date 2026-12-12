import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/conversations/domain/chat_feed.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Owner, 2026-12-12: the chat list is ONE list. Pinned chats first, then every chat by the time of its newest message,
/// newest first -- never grouped by chat type, child or role. A message in a group lifts only that group; a message in a
/// private chat lifts only that private chat.
void main() {
  final t0 = DateTime.utc(2026, 12, 12, 12);

  Conversation conv({
    required String id,
    required ConversationKind kind,
    String title = 'untitled',
    LearnerRef? learner,
    int? minutesAgo = 0,
    bool pinned = false,
    bool archived = false,
    bool observed = false,
  }) {
    final at = t0.subtract(Duration(minutes: minutesAgo ?? 0));
    return Conversation(
      id: id,
      kind: kind,
      title: title,
      learner: learner,
      updatedAt: at,
      lastMessageAt: minutesAgo == null ? null : at,
      isPinned: pinned,
      isArchived: archived,
      isObserved: observed,
    );
  }

  const ahmed = LearnerRef(id: 'l_ahmed', displayName: 'أحمد');
  const laila = LearnerRef(id: 'l_laila', displayName: 'ليلى');

  List<String> order(UserRole role, List<Conversation> all, {bool includeArchived = false}) => [
        for (final s in ConversationListBuilder.build(role: role, conversations: all, includeArchived: includeArchived))
          ...s.conversations.map((c) => c.id),
      ];

  group('one list, no grouping by type', () {
    test('the builder returns a single section for every role', () {
      for (final role in UserRole.values) {
        final sections = ConversationListBuilder.build(role: role, conversations: [
          conv(id: 'g', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 5),
          conv(id: 'd', kind: ConversationKind.adminDirect, minutesAgo: 1),
          conv(id: 's', kind: ConversationKind.jawwidSupport, minutesAgo: 9),
        ]);
        expect(sections, hasLength(1), reason: '$role');
        expect(sections.single.key, 'all');
      }
    });

    test('a message in a group puts that group on top, and no private chat is lifted above the others', () {
      final all = [
        conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
        conv(id: 'p1', kind: ConversationKind.adminDirect, minutesAgo: 2),
        conv(id: 'g2', kind: ConversationKind.studentGroup, learner: laila, minutesAgo: 3),
        conv(id: 'p2', kind: ConversationKind.adminDirect, minutesAgo: 4),
      ];
      for (final role in UserRole.values) {
        // Purely by time, interleaved: group, private, group, private.
        expect(order(role, all), ['g1', 'p1', 'g2', 'p2'], reason: '$role');
      }
    });

    test('sending in a private chat lifts only that chat; sending in a group lifts only that group', () {
      final before = [
        conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 10),
        conv(id: 'g2', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 20),
        conv(id: 'p1', kind: ConversationKind.adminDirect, minutesAgo: 30),
        conv(id: 'p2', kind: ConversationKind.adminDirect, minutesAgo: 40),
      ];
      expect(order(UserRole.parent, before), ['g1', 'g2', 'p1', 'p2']);

      final privateSent = [for (final c in before) c.id == 'p2' ? conv(id: 'p2', kind: ConversationKind.adminDirect, minutesAgo: 0) : c];
      expect(order(UserRole.parent, privateSent), ['p2', 'g1', 'g2', 'p1']);

      final groupSent = [for (final c in before) c.id == 'g2' ? conv(id: 'g2', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 0) : c];
      expect(order(UserRole.parent, groupSent), ['g2', 'g1', 'p1', 'p2']);
    });

    test('the Jawwid support thread and a chat the viewer only reads sit where their newest message puts them', () {
      final all = [
        conv(id: 'g', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 10),
        conv(id: 'support', kind: ConversationKind.jawwidSupport, minutesAgo: 500),
        conv(id: 'observed', kind: ConversationKind.adminDirect, minutesAgo: 1, observed: true),
      ];
      expect(order(UserRole.parent, all), ['observed', 'g', 'support']);
    });

    test('pinned chats lead, whatever their kind or age, and keep the time order among themselves', () {
      final all = [
        conv(id: 'new', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
        conv(id: 'pin-old', kind: ConversationKind.adminDirect, minutesAgo: 900, pinned: true),
        conv(id: 'pin-new', kind: ConversationKind.studentGroup, learner: laila, minutesAgo: 400, pinned: true),
        conv(id: 'mid', kind: ConversationKind.adminDirect, minutesAgo: 5),
      ];
      expect(order(UserRole.teacher, all), ['pin-new', 'pin-old', 'new', 'mid']);
    });

    test('an archived chat is left out unless asked for; a tie in time is broken by title; a chat with no message is placed by its last change', () {
      final all = [
        conv(id: 'b', kind: ConversationKind.adminDirect, title: 'B', minutesAgo: 7),
        conv(id: 'a', kind: ConversationKind.studentGroup, title: 'A', learner: ahmed, minutesAgo: 7),
        conv(id: 'old', kind: ConversationKind.adminDirect, minutesAgo: 60, archived: true),
        conv(id: 'empty', kind: ConversationKind.studentGroup, learner: laila, minutesAgo: null),
      ];
      expect(order(UserRole.parent, all), ['empty', 'a', 'b']);
      expect(order(UserRole.parent, all, includeArchived: true), ['empty', 'a', 'b', 'old']);
    });

    test('no chats, no sections', () {
      expect(ConversationListBuilder.build(role: UserRole.parent, conversations: const []), isEmpty);
    });
  });

  group('the feed keeps that order under every filter', () {
    final all = [
      conv(id: 'g1', kind: ConversationKind.studentGroup, learner: ahmed, minutesAgo: 1),
      conv(id: 'p1', kind: ConversationKind.adminDirect, minutesAgo: 2),
      conv(id: 'g2', kind: ConversationKind.studentGroup, learner: laila, minutesAgo: 3, pinned: true),
    ];
    final sections = ConversationListBuilder.build(role: UserRole.parent, conversations: all);

    test('all, groups and favourites are slices of the same order', () {
      List<String> ids(ChatFilter f) => ChatFeed.build(sections: sections, filter: f).map((c) => c.id).toList();
      expect(ids(ChatFilter.all), ['g2', 'g1', 'p1']);
      expect(ids(ChatFilter.groups), ['g2', 'g1']);
      expect(ids(ChatFilter.favorites), ['g2']);
    });
  });
}
