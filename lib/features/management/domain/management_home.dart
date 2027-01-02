import '../../../shared/models/conversation.dart';
import '../../conversations/domain/management_feed.dart';

/// One number the dashboard returned (`GET /dashboard/<section>` tile). Draws only what the server says; a tile the
/// server left out is absent in the app too, never a zero.
class DashTile {
  const DashTile({required this.count, this.oldestAt, this.capped = false});

  final int count;
  final DateTime? oldestAt;

  /// The server stopped counting: draw "N+".
  final bool capped;

  static Map<String, DashTile> parse(Object? body) {
    final out = <String, DashTile>{};
    if (body is! Map) return out;
    for (final raw in (body['tiles'] as List?) ?? const []) {
      if (raw is! Map || raw['key'] is! String || raw['count'] is! num)
        continue;
      out[raw['key'] as String] = DashTile(
        count: (raw['count'] as num).toInt(),
        oldestAt: raw['oldestAt'] is String
            ? DateTime.tryParse(raw['oldestAt'] as String)?.toLocal()
            : null,
        capped: raw['capped'] == true,
      );
    }
    return out;
  }
}

/// The families waiting for a reply under one supervisor (الرئيسية, "عائلات مستنية رد").
class WaitingGroup {
  const WaitingGroup({
    required this.supervisor,
    required this.count,
    required this.oldest,
  });

  /// Null: chats nobody supervises yet.
  final ConversationSupervisor? supervisor;
  final int count;
  final DateTime oldest;
}

/// Groups the chats the management list calls "waiting" by their supervisor, longest wait first. The rule for
/// "waiting" is the chat list's own ([ManagementFeed] view [MgmtView.waiting]), so a number here and the list it opens
/// can never disagree.
List<WaitingGroup> waitingBySupervisor(
  List<Conversation> conversations, {
  required String? viewerId,
}) {
  final waiting = ManagementFeed.build(
    conversations: conversations,
    viewerId: viewerId,
    view: MgmtView.waiting,
  ).rows;
  final bySupervisor = <String?, List<Conversation>>{};
  for (final c in waiting) {
    bySupervisor.putIfAbsent(c.supervisor?.id, () => []).add(c);
  }
  final groups = [
    for (final rows in bySupervisor.values)
      WaitingGroup(
        supervisor: rows.first.supervisor,
        count: rows.length,
        oldest: rows
            .map((c) => c.updatedAt)
            .reduce((a, b) => a.isBefore(b) ? a : b),
      ),
  ]..sort((a, b) => a.oldest.compareTo(b.oldest));
  return groups;
}

/// The places a row of the home or tasks screen opens. Plain locations, so they are testable without a widget.
abstract final class HomeTarget {
  static const decisions = '/manage/tasks/list?view=decisions';
  static const unmanagedTasks = '/manage/tasks/list?view=all&unmanaged=true';
  static const mine = '/manage/tasks/list?view=mine';
  static const overdueTasks = '/manage/tasks/list?view=mine&overdue=true';

  static String chatsWaiting({String? supervisorId}) => Uri(
    path: '/chats',
    queryParameters: {'view': 'waiting', 'supervisor': ?supervisorId},
  ).toString();

  /// The native Payments desk (PR: management payments): waiting receipts, and the late instalments.
  static const receipts = '/manage/payments?tab=receipts';
  static const instalments = '/manage/payments?tab=instalments';

  static String web(ManageWebPage page) => '/manage/web/${page.name}';

  /// The native list of new staff, opened at the last step (the management meeting, where the final acceptance waits).
  static const hiringLastStep = '/manage/hiring?stage=management_meeting';
}

/// The Admin Web pages a home row may open while its native screen belongs to a later part. A fixed list: a route
/// parameter never becomes a path. Every page here is a TEMPORARY stand-in, listed in the PR.
enum ManageWebPage {
  needsAction('/teachers/needs-action', {}),
  unsupervised('/organization', {'tab': 'children', 'filter': 'unassigned'});

  const ManageWebPage(this.path, this.query);
  final String path;
  final Map<String, String> query;

  static ManageWebPage? tryParse(String? name) {
    for (final p in values) {
      if (p.name == name) return p;
    }
    return null;
  }
}
