import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/conversations/domain/management_feed.dart';
import 'package:jawwid_chat/features/management/domain/management_home.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

void main() {
  test('tiles: only what the server returned; malformed rows are skipped', () {
    final tiles = DashTile.parse({
      'tiles': [
        {
          'key': 'chats.waiting',
          'count': 7,
          'oldestAt': '2027-01-01T08:00:00Z',
          'capped': false,
        },
        {'key': 'x', 'count': 'many'},
        {'count': 1},
        {'key': 'receipts.pending', 'count': 0, 'capped': true},
      ],
    });
    expect(tiles.keys, ['chats.waiting', 'receipts.pending']);
    expect(tiles['chats.waiting']!.count, 7);
    expect(tiles['chats.waiting']!.oldestAt, isNotNull);
    expect(tiles['receipts.pending']!.capped, isTrue);
    expect(tiles.containsKey('tasks.unmanaged'), isFalse);
    expect(DashTile.parse(null), isEmpty);
  });

  test('locations are plain and fixed', () {
    expect(HomeTarget.chatsWaiting(), '/chats?view=waiting');
    expect(
      HomeTarget.chatsWaiting(supervisorId: 's1'),
      '/chats?view=waiting&supervisor=s1',
    );
    // The receipts and the late instalments open the native Payments desk, not a web page.
    expect(HomeTarget.receipts, '/manage/payments?tab=receipts');
    expect(HomeTarget.instalments, '/manage/payments?tab=instalments');
    expect(ManageWebPage.tryParse('receipts'), isNull);
    expect(ManageWebPage.tryParse('instalments'), isNull);
    // New staff has its own native list now; it is no longer an Admin Web stand-in.
    expect(HomeTarget.hiringLastStep, '/manage/hiring?stage=management_meeting');
    expect(ManageWebPage.tryParse('hiring'), isNull);
    expect(ManageWebPage.tryParse('../secret'), isNull);
  });

  test('waiting families are grouped by supervisor, longest wait first; a chat that is not waiting is left out', () {
    final base = DateTime.utc(2027, 1, 2, 12);
    Conversation chat(
      String id,
      int minutesAgo, {
      String? sup,
      bool waiting = true,
    }) => Conversation(
      id: id,
      kind: ConversationKind.adminDirect,
      title: 'chat $id',
      updatedAt: base.subtract(Duration(minutes: minutesAgo)),
      lastMessageAt: base.subtract(Duration(minutes: minutesAgo)),
      waitingOnUs: waiting,
      supervisor: sup == null
          ? null
          : ConversationSupervisor(id: sup, name: 'sup $sup'),
    );
    final groups = waitingBySupervisor([
      chat('a', 5, sup: 's1'),
      chat('b', 90, sup: 's1'),
      chat('c', 300, sup: 's2'),
      chat('d', 20),
      chat('e', 1, sup: 's2', waiting: false),
    ], viewerId: 'me');
    expect(
      [for (final g in groups) (g.supervisor?.id, g.count)],
      [('s2', 1), ('s1', 2), (null, 1)],
    );
    expect(groups.first.oldest, base.subtract(const Duration(minutes: 300)));
  });

  test('a link names a chat view only by a name the list knows', () {
    expect(mgmtViewFromQuery('waiting'), MgmtView.waiting);
    expect(mgmtViewFromQuery('unread'), MgmtView.unread);
    expect(mgmtViewFromQuery('nonsense'), isNull);
    expect(mgmtViewFromQuery(null), isNull);
  });
}
