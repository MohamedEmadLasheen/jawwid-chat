import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/conversations/domain/management_feed.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

/// The management chat list's filters, counts, labels and order, mirrored from the web's `ConversationList.tsx`.
void main() {
  final base = DateTime.utc(2026, 12, 20, 12);
  const me = 'me';

  Conversation chat(
    String id, {
    int minutesAgo = 0,
    String? supervisor,
    bool pinned = false,
    bool favorite = false,
    bool archived = false,
    bool observed = false,
    bool waiting = false,
    int unread = 0,
    bool markedUnread = false,
    int held = 0,
    String? seat,
    ConversationKind kind = ConversationKind.adminDirect,
    List<ConversationLabel> labels = const [],
    String title = '',
  }) {
    final at = base.subtract(Duration(minutes: minutesAgo));
    return Conversation(
      id: id,
      kind: kind,
      title: title.isEmpty ? 'chat $id' : title,
      updatedAt: at,
      lastMessageAt: at,
      isPinned: pinned,
      isFavorite: favorite,
      isViewerArchived: archived,
      isArchived: archived,
      isObserved: observed,
      waitingOnUs: waiting,
      unreadCount: unread,
      markedUnread: markedUnread,
      heldCount: held,
      viewerSeatReason: seat,
      supervisor: supervisor == null
          ? null
          : ConversationSupervisor(id: supervisor, name: 'sup $supervisor'),
      labels: labels,
    );
  }

  ManagementFeed feed(
    List<Conversation> all, {
    MgmtView view = MgmtView.all,
    String? sup,
    String? label,
    String query = '',
    Map<String, DateTime?> drafts = const {},
  }) => ManagementFeed.build(
    conversations: all,
    viewerId: me,
    view: view,
    activeSupervisor: sup,
    labelId: label,
    query: query,
    draftsWrittenAt: drafts,
  );

  List<String> ids(ManagementFeed f) => [for (final c in f.rows) c.id];

  group(
    'order: pinned, then chats with an unsent draft, then the newest message',
    () {
      final all = [
        chat('old', minutesAgo: 300),
        chat('new', minutesAgo: 1),
        chat('pin', minutesAgo: 900, pinned: true),
        chat('draftA', minutesAgo: 500),
        chat('draftB', minutesAgo: 600),
      ];

      test('pinned lead, drafts next (the one written last first), the rest by newest', () {
        final f = feed(
          all,
          drafts: {
            'draftA': base.subtract(const Duration(minutes: 5)),
            'draftB': base.subtract(const Duration(minutes: 1)),
          },
        );
        expect(ids(f), ['pin', 'draftB', 'draftA', 'new', 'old']);
      });

      test('a draft only this device knows yet sits under the timed ones', () {
        final f = feed(all, drafts: {'draftA': null, 'draftB': base});
        expect(ids(f), ['pin', 'draftB', 'draftA', 'new', 'old']);
      });

      test(
        'without drafts it is pinned then newest, and a tie breaks by id',
        () {
          final tie = [chat('b', minutesAgo: 10), chat('a', minutesAgo: 10)];
          expect(ids(feed(tie)), ['a', 'b']);
          expect(ids(feed(all)), ['pin', 'new', 'old', 'draftA', 'draftB']);
        },
      );
    },
  );

  group('the filters and their counts', () {
    final all = [
      chat('plain', minutesAgo: 1),
      chat('unread', minutesAgo: 2, unread: 3),
      chat('marked', minutesAgo: 3, markedUnread: true),
      chat('fav', minutesAgo: 4, favorite: true),
      chat('group', minutesAgo: 5, kind: ConversationKind.studentGroup),
      chat('waiting', minutesAgo: 6, waiting: true),
      chat('held', minutesAgo: 7, held: 2),
      chat('joined', minutesAgo: 8, seat: supervisionSeatReason),
      chat('arch', minutesAgo: 9, archived: true),
      chat('obs', minutesAgo: 10, observed: true, unread: 9),
    ];

    test('every view holds exactly its own chats', () {
      expect(ids(feed(all, view: MgmtView.unread)), ['unread', 'marked']);
      expect(ids(feed(all, view: MgmtView.favorites)), ['fav']);
      expect(ids(feed(all, view: MgmtView.groups)), ['group']);
      expect(ids(feed(all, view: MgmtView.waiting)), ['waiting']);
      expect(ids(feed(all, view: MgmtView.held)), ['held']);
      expect(ids(feed(all, view: MgmtView.joined)), ['joined']);
      expect(ids(feed(all, view: MgmtView.archived)), ['arch']);
    });

    test('All leaves out archived and joined chats, and lists the chats the viewer only reads last', () {
      final f = feed(all);
      expect(ids(f), [
        'plain',
        'unread',
        'marked',
        'fav',
        'group',
        'waiting',
        'held',
        'obs',
      ]);
    });

    test('other people\'s private chats never count as unread or anything else of the viewer\'s', () {
      final f = feed(all);
      expect(f.counts[MgmtView.unread], 2);
      expect(f.counts[MgmtView.all], 7);
    });

    test('counts per view are the lengths of the views', () {
      final f = feed(all);
      expect(f.counts, {
        MgmtView.all: 7,
        MgmtView.unread: 2,
        MgmtView.held: 1,
        MgmtView.favorites: 1,
        MgmtView.groups: 1,
        MgmtView.waiting: 1,
        MgmtView.joined: 1,
        MgmtView.archived: 1,
      });
    });

    test('the server archive is its own screen: no rows here and no count', () {
      final f = feed(all, view: MgmtView.archive);
      expect(f.rows, isEmpty);
      expect(f.counts.containsKey(MgmtView.archive), isFalse);
    });

    test('search narrows by the chat name or the child\'s name', () {
      final named = [
        chat('a', title: 'مجموعة أحمد'),
        Conversation(
          id: 'b',
          kind: ConversationKind.studentGroup,
          title: 'مجموعة',
          updatedAt: base,
          learner: const LearnerRef(id: 'l', displayName: 'سارة'),
        ),
      ];
      expect(ids(feed(named, query: 'احمد')), ['a']);
      expect(ids(feed(named, query: 'سارة')), ['b']);
    });
  });

  group('supervisor tabs', () {
    final all = [
      chat('a1', supervisor: 's1', unread: 2, minutesAgo: 1),
      chat('a2', supervisor: 's1', markedUnread: true, minutesAgo: 2),
      chat('b1', supervisor: 's2', held: 1, minutesAgo: 3),
      chat('b2', supervisor: 's2', unread: 5, archived: true, minutesAgo: 4),
      chat('nobody', minutesAgo: 5),
    ];

    test('unread per supervisor: real messages, a bare mark as one, a held message as one; her archived chats excluded', () {
      final f = feed(all);
      expect(f.supervisorUnread, {'s1': 3, 's2': 1});
    });

    test('only the supervisor whose chat holds a held message is red', () {
      final f = feed(all);
      expect(f.supervisorHeld, {'s2'});
    });

    test('a supervisor\'s tab shows only her chats', () {
      expect(ids(feed(all, sup: 's1')), ['a1', 'a2']);
      expect(ids(feed(all, sup: 's2')), ['b1']);
    });
  });

  group('labels', () {
    const mine = ConversationLabel(id: 'm', name: 'Alpha', color: '1');
    const mineOwned = ConversationLabel(
      id: 'mo',
      name: 'Beta',
      color: '2',
      ownerId: me,
    );
    const hers = ConversationLabel(
      id: 'h',
      name: 'متابعة',
      color: '3',
      ownerId: 's1',
    );
    final all = [
      chat('x', labels: [mine, hers], supervisor: 's1', minutesAgo: 1),
      chat('y', labels: [mineOwned], minutesAgo: 2),
      chat('z', minutesAgo: 3),
    ];

    test('under All: the viewer\'s own labels in use, by name', () {
      expect([for (final l in feed(all).usedLabels) l.id], ['m', 'mo']);
    });

    test('under a supervisor\'s tab: HER labels', () {
      expect([for (final l in feed(all, sup: 's1').usedLabels) l.id], ['h']);
    });

    test(
      'a label filter keeps the chats that carry it; one not in use is ignored',
      () {
        expect(ids(feed(all, label: 'mo')), ['y']);
        expect(ids(feed(all, label: 'h')), [
          'x',
          'y',
          'z',
        ], reason: 'a supervisor\'s label is not one of the All tab\'s');
      },
    );
  });

  group('how long a family has waited', () {
    final since = base;
    test('grey, then amber after an hour, then red after two', () {
      expect(
        waitTone(since, since.add(const Duration(minutes: 59))),
        WaitTone.calm,
      );
      expect(
        waitTone(since, since.add(const Duration(minutes: 60))),
        WaitTone.soon,
      );
      expect(
        waitTone(since, since.add(const Duration(minutes: 119))),
        WaitTone.soon,
      );
      expect(
        waitTone(since, since.add(const Duration(minutes: 120))),
        WaitTone.late,
      );
    });
  });
}
