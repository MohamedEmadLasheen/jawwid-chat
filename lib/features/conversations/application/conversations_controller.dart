import 'dart:async';

import 'package:collection/collection.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../../../core/cache/cached_reads.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/network/error_mapper.dart';
import '../../../shared/models/conversation.dart';
import '../../labels/application/labels_controller.dart';
import '../../staff_groups/application/staff_groups_providers.dart';
import '../domain/conversation_list.dart';
import 'management_chat_providers.dart';

/// The chat list, sectioned for the signed-in role.
///
/// Pin/mute/archive are applied optimistically and rolled back on failure — these are cheap,
/// user-private preferences (§42), and making the user wait on a round trip for a pin would
/// feel broken on the slow networks this audience is on (§47).
class ConversationsController extends AsyncNotifier<List<ConversationSection>>
    with SessionScoped<List<ConversationSection>> {
  List<Conversation> _conversations = const [];
  bool _includeArchived = false;

  /// Conversations marked read before this controller had loaded them.
  ///
  /// The race is real and the user sees it: opening a conversation straight
  /// from a notification mounts the chat screen first, so the read is reported
  /// while `_conversations` is still empty — and the list load already in
  /// flight snapshots the unread count from *before* that read. Without this,
  /// the list settles showing a badge for a conversation the parent is
  /// currently looking at.
  ///
  /// Drained by the next completed load, not kept: holding an id forever would
  /// suppress the badge for a genuinely new message arriving later.
  final _readBeforeLoaded = <String>{};

  /// The highest sequence already reported read, per conversation.
  ///
  /// Dedupe is by **watermark**, never by the local badge. Skipping the call
  /// because `unreadCount` is already zero is the bug this replaced: a parent
  /// reads, a message arrives, they read that too — and the second read is
  /// suppressed because the badge is already clear, so the server still holds
  /// it unread and it comes back on the next load.
  final _reportedThrough = <String, int>{};

  bool get includeArchived => _includeArchived;

  @override
  List<ConversationSection> get sessionEmptyValue => const [];

  @override
  Future<List<ConversationSection>> build() {
    // THE SESSION BOUNDARY — see `bindToSession`. Without it the previous person's chat list
    // stays on screen after somebody else signs in on the same device.
    bindToSession();

    // WATCHED, not read. `_sectioned()` reads the role to decide the sections, which made it
    // a hidden dependency: during a sign-in the principal changes a beat before the role is
    // readable, so the rebuild this controller does for the new session could section its
    // conversations against a null role and settle on an empty list — a signed-in teacher
    // looking at "no conversations yet" until they pulled to refresh. Declaring the
    // dependency means the role arriving rebuilds the list that needs it.
    ref.watch(currentRoleProvider);

    // Reset EVERY field this notifier owns, because the notifier instance is reused across
    // rebuilds: Riverpod re-runs `build()` on the same object rather than constructing a new
    // one, so anything not cleared here is inherited by the next principal. The unread
    // bookkeeping is the dangerous part — a watermark carried over from another account
    // suppresses badges for conversations this one has never opened.
    _conversations = const [];
    _readBeforeLoaded.clear();
    _reportedThrough.clear();
    _includeArchived = false;

    return _loadCachedThenNetwork();
  }

  /// 1.0.5 speed: a phone that has opened the app before shows its last list at once (from its own storage) and the network
  /// refreshes it behind the screen. The stored list is what the server told THIS account earlier and is replaced by the
  /// next answer; a refresh that fails keeps it on screen (see [refresh]). No stored list: the ordinary load.
  Future<List<ConversationSection>> _loadCachedThenNetwork() async {
    final repository = ref.read(conversationRepositoryProvider);
    if (repository is CachedConversationReads) {
      final cached = await (repository as CachedConversationReads).cachedList(includeArchived: _includeArchived);
      if (cached != null && cached.isNotEmpty && ref.mounted) {
        _conversations = _withoutStaffGroupsUnlessKnown(cached);
        unawaited(Future<void>.microtask(refresh));
        return _sectioned();
      }
    }
    return _load();
  }

  /// A stored list is shown before the staff-groups flag is known: the flag fails closed, so staff groups wait for the load.
  List<Conversation> _withoutStaffGroupsUnlessKnown(List<Conversation> all) => [for (final c in all) if (!c.isStaffGroup) c];

  Future<List<ConversationSection>> _load() async {
    final repository = ref.read(conversationRepositoryProvider);

    try {
      final all = await repository.list(includeArchived: _includeArchived);
      // Flag off (or unknown): staff groups are not listed at all. The flag is read once per load and fails closed.
      final staffGroups = all.any((c) => c.isStaffGroup) && await ref.read(staffGroupsEnabledProvider.future);
      final loaded = staffGroups ? all : [for (final c in all) if (!c.isStaffGroup) c];

      // Reconcile against reads this controller reported while it had nothing
      // loaded to apply them to.
      _conversations = _readBeforeLoaded.isEmpty
          ? loaded
          : [
              for (final c in loaded)
                _readBeforeLoaded.contains(c.id) ? c.copyWith(unreadCount: 0, markedUnread: false) : c,
            ];
      _readBeforeLoaded.clear();

      return _sectioned();
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }

  List<ConversationSection> _sectioned() {
    final role = ref.read(currentRoleProvider);
    if (role == null) return const [];

    return ConversationListBuilder.build(
      role: role,
      conversations: _conversations,
      includeArchived: _includeArchived,
    );
  }

  Future<void> refresh() async {
    final next = await AsyncValue.guard(_load);
    // A refresh that fails (one dropped request on the 60 s tick or a realtime signal) must not
    // blank a list the person is already looking at: keep what is shown, and only surface the
    // error when there is nothing to show.
    if (next.hasError && state.hasValue) return;
    state = next;
  }

  Future<void> setIncludeArchived(bool value) async {
    _includeArchived = value;
    await refresh();
  }

  Future<void> setPinned(String conversationId, bool pinned) => _optimistic(
        conversationId,
        (c) => c.copyWith(isPinned: pinned),
        () => ref.read(conversationRepositoryProvider).setPinned(conversationId, pinned),
      );

  Future<void> setMuted(String conversationId, bool muted) => _optimistic(
        conversationId,
        (c) => c.copyWith(isMuted: muted),
        () => ref.read(conversationRepositoryProvider).setMuted(conversationId, muted),
      );

  Future<void> setArchived(String conversationId, bool archived) => _optimistic(
        conversationId,
        (c) => c.copyWith(isArchived: archived),
        () => ref
            .read(conversationRepositoryProvider)
            .setArchived(conversationId, archived),
      );

  /// STAFF: the viewer's own favourite (`POST /conversations/:id/preferences {favorite}`), applied at once and rolled back
  /// if the server refuses. Not the pin.
  Future<void> setFavorite(String conversationId, bool favorite) => _optimistic(
    conversationId,
    (c) => c.copyWith(isFavorite: favorite),
    () => ref
        .read(managementChatRepositoryProvider)
        .setFavorite(conversationId, favorite),
  );

  /// STAFF: puts exactly [labelIds] on a chat (`PUT /conversations/:id/labels`), saved at once. The chips on the row show
  /// what the SERVER says the chat holds afterwards; [optimistic] is what they show meanwhile (from the labels already
  /// known), and it is put back if the server refuses. [ownerId]: work with a supervisor's labels the viewer covers.
  Future<void> setLabels(
    String conversationId,
    List<String> labelIds, {
    required List<ConversationLabel> optimistic,
    String? ownerId,
  }) async {
    final snapshot = _conversations;
    _conversations = [
      for (final c in _conversations)
        c.id == conversationId ? c.copyWith(labels: optimistic) : c,
    ];
    state = AsyncData(_sectioned());
    try {
      final saved = await ref
          .read(labelsRepositoryProvider)
          .setForConversation(conversationId, labelIds, ownerId: ownerId);
      _conversations = [
        for (final c in _conversations)
          c.id == conversationId
              ? c.copyWith(
                  labels: [
                    for (final l in saved)
                      ConversationLabel(
                        id: l.id,
                        name: l.name,
                        color: l.color,
                        ownerId: l.ownerId,
                      ),
                  ],
                )
              : c,
      ];
      state = AsyncData(_sectioned());
    } catch (error) {
      _conversations = snapshot;
      state = AsyncData(_sectioned());
      throw ErrorMapper.map(error);
    }
  }

  /// A label was renamed, recoloured or deleted: every row that carries it shows the change at once.
  void relabel(
    String labelId, {
    String? name,
    String? color,
    bool remove = false,
  }) {
    var touched = false;
    _conversations = [
      for (final c in _conversations)
        if (c.labels.any((l) => l.id == labelId))
          () {
            touched = true;
            return c.copyWith(
              labels: [
                for (final l in c.labels)
                  if (l.id != labelId)
                    l
                  else if (!remove)
                    ConversationLabel(
                      id: l.id,
                      name: name ?? l.name,
                      color: color ?? l.color,
                      ownerId: l.ownerId,
                    ),
              ],
            );
          }()
        else
          c,
    ];
    if (touched) state = AsyncData(_sectioned());
  }

  /// PD-91 "Mark as unread" / "Mark as read", applied at once and rolled back if the server refuses.
  ///
  /// Marking forgets what was reported read, so opening the chat again reports (and clears) it even when nothing newer
  /// arrived. "Mark as read" reads the chat to its newest message on the server.
  Future<void> setMarkedUnread(String conversationId, bool unread) async {
    _reportedThrough.remove(conversationId);
    _readBeforeLoaded.remove(conversationId);
    await _optimistic(
      conversationId,
      (c) => unread ? c.copyWith(markedUnread: true) : c.copyWith(markedUnread: false, unreadCount: 0),
      () => ref.read(conversationRepositoryProvider).setMarkedUnread(conversationId, unread),
    );
  }

  /// Mark a conversation read up to [throughSequence].
  ///
  /// This lives here rather than on the chat screen's own controller because
  /// **unread is a property of the list**: the row's badge and the tab badge are
  /// both computed from it, and a screen that told only the server would leave
  /// both showing a count for a conversation the user is currently reading.
  ///
  /// Failure is swallowed. Marking read is a side effect of opening a
  /// conversation, not something the user asked for, and a parent who has just
  /// read their messages must not be shown an error about bookkeeping — the
  /// count simply reappears on the next load, which is the honest fallback.
  /// Returns whether the server took it, so a screen can try again instead of believing it was reported.
  Future<bool> markRead(String conversationId, {required int throughSequence}) async {
    // Nothing new to report. The screen guards this too, but the controller is
    // the one place every caller goes through.
    final reported = _reportedThrough[conversationId];
    if (reported != null && throughSequence <= reported) return true;
    _reportedThrough[conversationId] = throughSequence;

    final current =
        _conversations.where((c) => c.id == conversationId).firstOrNull;

    // A conversation this controller has never heard of — opened straight from
    // a notification before the list loaded — has no badge to clear here. The
    // server is still told, because the parent did read the messages.
    if (current != null && (current.unreadCount > 0 || current.markedUnread)) {
      _conversations = [
        for (final c in _conversations)
          c.id == conversationId ? c.copyWith(unreadCount: 0, markedUnread: false) : c,
      ];
      state = AsyncData(_sectioned());
    }

    // Recorded *before* the await, not after, because the load this is racing
    // is already in flight: by the time the server answers, that load has
    // resumed and snapshotted the stale count. Optimistic like everything else
    // here, and withdrawn below if the call is refused.
    if (current == null) _readBeforeLoaded.add(conversationId);

    try {
      await ref
          .read(conversationRepositoryProvider)
          .markRead(conversationId, throughSequence: throughSequence);
      return true;
    } catch (_) {
      // Deliberately silent — see above — but a read the server never took
      // must not go on suppressing a badge the server will keep reporting, and
      // must not stop the next attempt from being made.
      _readBeforeLoaded.remove(conversationId);
      _reportedThrough.remove(conversationId);
      return false;
    }
  }

  /// PD-36: the chat was opened, so its "@" marker goes -- here at once, and on the server.
  /// Silent on failure: the next list load simply shows the marker again.
  Future<void> markMentionsSeen(String conversationId) async {
    final current = _conversations.where((c) => c.id == conversationId).firstOrNull;
    if (current == null || !current.isMentioned) return;
    _conversations = [
      for (final c in _conversations) c.id == conversationId ? c.copyWith(isMentioned: false) : c,
    ];
    state = AsyncData(_sectioned());
    try {
      await ref.read(mentionRepositoryProvider).markSeen(conversationId);
    } catch (_) {
      // Deliberately silent, like markRead.
    }
  }

  Future<void> _optimistic(
    String conversationId,
    Conversation Function(Conversation) apply,
    Future<void> Function() commit,
  ) async {
    final snapshot = _conversations;

    _conversations = [
      for (final c in _conversations) c.id == conversationId ? apply(c) : c,
    ];
    state = AsyncData(_sectioned());

    try {
      await commit();
    } catch (error) {
      _conversations = snapshot;
      state = AsyncData(_sectioned());
      throw ErrorMapper.map(error);
    }
  }

  /// Search is delegated to the backend so it stays inside the caller's authorization —
  /// the client must never assemble a directory of its own (§41).
  Future<List<Conversation>> search(String query) async {
    if (query.trim().isEmpty) return const [];

    try {
      return await ref.read(conversationRepositoryProvider).search(query.trim());
    } catch (error) {
      throw ErrorMapper.map(error);
    }
  }
}

final conversationsControllerProvider = AsyncNotifierProvider<
    ConversationsController, List<ConversationSection>>(ConversationsController.new);

/// Whether a call's WORDING says "Group call" (owner, 2026-12-12: a one-to-one call is never labelled one).
///
/// The server types a call `group` whenever the conversation seats more than two people -- a family chat with a
/// covering supervisor in it, say -- which is a fact about seats, not about what the person is doing: she is in a chat
/// with one other person. So the label follows the conversation's own kind ([ConversationKind.isGroupCall]) when the
/// conversation is in the loaded list, and the server's type only when it is not (a cold start before the list loads).
/// Wording only; the call's mechanics keep the server's type.
final callWordingIsGroupProvider = Provider.family<bool, ({String? conversationId, bool serverIsGroup})>((ref, call) {
  final id = call.conversationId;
  if (id == null || id.isEmpty) return call.serverIsGroup;
  final sections = ref.watch(conversationsControllerProvider).value;
  if (sections == null) return call.serverIsGroup;
  for (final section in sections) {
    for (final c in section.conversations) {
      if (c.id == id) return c.kind.isGroupCall;
    }
  }
  return call.serverIsGroup;
});

/// Total unread across everything, for the tab badge.
final totalUnreadProvider = Provider<int>((ref) {
  final sections = ref.watch(conversationsControllerProvider).value;
  if (sections == null) return 0;

  return sections.fold<int>(
    0,
    (sum, section) =>
        sum +
        // A chat marked unread with no new messages counts as one (the dot), like WhatsApp; real messages count themselves.
        section.conversations.fold<int>(0, (inner, c) => inner + (c.unreadCount > 0 ? c.unreadCount : (c.markedUnread ? 1 : 0))),
  );
});

/// Convenience for screens that need to show a friendly error.
AppError asAppError(Object error) => ErrorMapper.map(error);
