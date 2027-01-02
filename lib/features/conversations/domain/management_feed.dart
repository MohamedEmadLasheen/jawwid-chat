import '../../../shared/models/conversation.dart';
import '../../../shared/utils/search_text.dart';

/// One supervisor tab above the management chat list (`GET /me/supervisor-tabs`). The SERVER decides who sees which tab:
/// the super admin all of them, a manager her department's, a primary supervisor her own, a backup one for every primary
/// she covers. [canLabel]: the viewer may change this supervisor's labels.
class SupervisorTab {
  const SupervisorTab({
    required this.id,
    required this.name,
    this.canLabel = false,
  });

  final String id;
  final String name;
  final bool canLabel;
}

/// The views (filter chips) of the management chat list, in the order the web shows them
/// (`ConversationList.tsx`). [archive] is the SERVER's archive, a screen of its own inside the list.
enum MgmtView {
  all,
  unread,
  held,
  favorites,
  groups,
  waiting,
  joined,
  archived,
  archive,
}

/// `?view=` of a link into the management list (`waiting`, `unread`...): null for anything that is not a view.
MgmtView? mgmtViewFromQuery(String? name) {
  for (final v in MgmtView.values) {
    if (v.name == name) return v;
  }
  return null;
}

/// The SEAT reason of a group a teachers' supervisor joined to support (web `SUPERVISION_SEAT`).
const supervisionSeatReason = 'supervision';

/// A conversation list as the management app draws it, computed from the list the server returned: the supervisor tabs,
/// the filters with their counts, the labels in use, and the order. Every line mirrors `ConversationList.tsx`; nothing
/// here grants anything, the server decides what is in the list at all.
class ManagementFeed {
  const ManagementFeed._({
    required this.rows,
    required this.counts,
    required this.supervisorUnread,
    required this.supervisorHeld,
    required this.usedLabels,
  });

  /// The rows of the chosen view, in display order.
  final List<Conversation> rows;

  /// How many chats each view holds (the archive has no count).
  final Map<MgmtView, int> counts;

  /// Unread per supervisor id (real unread messages, a bare "marked unread" as one, a held message as one).
  final Map<String, int> supervisorUnread;

  /// Supervisors whose chats hold an undecided held message: only their own tab turns red.
  final Set<String> supervisorHeld;

  /// The labels the chosen supervisor tab works with that are on at least one chat, by name.
  final List<ConversationLabel> usedLabels;

  /// [activeSupervisor] null means the "all" tab. [labelId] is ignored unless it is in [usedLabels]. [draftsWrittenAt]
  /// holds a chat id for every chat with an unsent draft the viewer can see, with when it was written (null: only this
  /// device knows it yet, a moment old, so it sits under the timed ones).
  static ManagementFeed build({
    required List<Conversation> conversations,
    required String? viewerId,
    required MgmtView view,
    String? activeSupervisor,
    String? labelId,
    String query = '',
    Map<String, DateTime?> draftsWrittenAt = const {},
  }) {
    bool labelOfTab(ConversationLabel l) => activeSupervisor == null
        ? (l.ownerId == null || l.ownerId == viewerId)
        : l.ownerId == activeSupervisor;

    final byId = <String, ConversationLabel>{};
    for (final c in conversations) {
      for (final l in c.labels) {
        if (labelOfTab(l)) byId[l.id] = l;
      }
    }
    final used = byId.values.toList()..sort((a, b) => a.name.compareTo(b.name));
    final activeLabel = labelId != null && used.any((l) => l.id == labelId)
        ? labelId
        : null;

    final unread = <String, int>{};
    final held = <String>{};
    for (final c in conversations) {
      final s = c.supervisor;
      if (s == null || c.isViewerArchived) continue;
      unread[s.id] =
          (unread[s.id] ?? 0) + _unreadWeight(c) + (c.hasHeld ? 1 : 0);
      if (c.hasHeld) held.add(s.id);
    }

    final named = [
      for (final c in conversations)
        if ((activeSupervisor == null ||
                c.supervisor?.id == activeSupervisor) &&
            (activeLabel == null || c.labels.any((l) => l.id == activeLabel)) &&
            _matches(c, query))
          c,
    ];
    final observed = [
      for (final c in named)
        if (c.isObserved) c,
    ];
    final own = [
      for (final c in named)
        if (!c.isObserved) c,
    ];
    final archived = [
      for (final c in own)
        if (c.isViewerArchived) c,
    ];
    final joined = [
      for (final c in own)
        if (!c.isViewerArchived && c.viewerSeatReason == supervisionSeatReason)
          c,
    ];
    final active = [
      for (final c in own)
        if (!c.isViewerArchived && c.viewerSeatReason != supervisionSeatReason)
          c,
    ];
    // What the Dashboard's waiting tile counts, across the whole list: this viewer's archive and joined groups included.
    final waiting = [
      for (final c in own)
        if (c.waitingOnUs && !c.isServerArchived) c,
    ];
    final heldChats = [
      for (final c in own)
        if (c.hasHeld && !c.isServerArchived) c,
    ];

    List<Conversation> inView(MgmtView v) => switch (v) {
      MgmtView.held => heldChats,
      MgmtView.waiting => waiting,
      MgmtView.archived => archived,
      MgmtView.joined => joined,
      MgmtView.unread => [
        for (final c in active)
          if (c.hasUnread) c,
      ],
      MgmtView.favorites => [
        for (final c in active)
          if (c.isFavorite) c,
      ],
      MgmtView.groups => [
        for (final c in active)
          if (c.kind == ConversationKind.studentGroup) c,
      ],
      MgmtView.all || MgmtView.archive => active,
    };

    int rank(Conversation c) =>
        c.isPinned ? 2 : (draftsWrittenAt.containsKey(c.id) ? 1 : 0);
    int byNewest(Conversation a, Conversation b) {
      final r = rank(b) - rank(a);
      if (r != 0) return r;
      if (rank(a) == 1) {
        final ta = draftsWrittenAt[a.id];
        final tb = draftsWrittenAt[b.id];
        if (ta != null && tb != null) {
          final byTime = tb.compareTo(ta);
          if (byTime != 0) return byTime;
        } else if (ta != null || tb != null) {
          return ta == null ? 1 : -1;
        }
      }
      final t = _newest(b).compareTo(_newest(a));
      return t != 0 ? t : a.id.compareTo(b.id);
    }

    final shown = [...inView(view), if (view == MgmtView.all) ...observed]
      ..sort(byNewest);
    return ManagementFeed._(
      rows: List.unmodifiable(
        view == MgmtView.archive ? const <Conversation>[] : shown,
      ),
      counts: {
        for (final v in MgmtView.values)
          if (v != MgmtView.archive) v: inView(v).length,
      },
      supervisorUnread: unread,
      supervisorHeld: held,
      usedLabels: used,
    );
  }

  /// A label owner's labels are the ones the tab works with; the label's name is its ordering (web `localeCompare`).
  static int _unreadWeight(Conversation c) =>
      c.unreadCount > 0 ? c.unreadCount : (c.markedUnread ? 1 : 0);

  static DateTime _newest(Conversation c) => c.lastMessageAt ?? c.updatedAt;

  /// The same box as the web's: the chat's name, or the child's name.
  static bool _matches(Conversation c, String query) {
    if (query.trim().isEmpty) return true;
    if (SearchText.matches(c.title, query)) return true;
    final learner = c.learner;
    return learner != null && SearchText.matches(learner.displayName, query);
  }
}

/// The longest a chat may wait for an answer before the wait is a warning (amber) and then a problem (red). The API
/// carries no reply target of its own, so this is the client's one named constant, the same as the web's `REPLY_WAIT`.
const replyWaitSoon = Duration(minutes: 60);
const replyWaitLate = Duration(minutes: 120);

enum WaitTone { calm, soon, late }

/// Grey while there is time, amber in the last window, red past it.
WaitTone waitTone(DateTime since, DateTime now) {
  final waited = now.difference(since);
  return waited >= replyWaitLate
      ? WaitTone.late
      : (waited >= replyWaitSoon ? WaitTone.soon : WaitTone.calm);
}
