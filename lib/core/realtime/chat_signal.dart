/// The chat events the backend publishes, reduced to what a client may do with
/// them: know WHICH conversation changed, and go and ask the server.
///
/// Mirrors `apps/api/src/communication/contracts/events.ts`. Every one of these
/// is a SIGNAL, never content: `message.created` deliberately carries no body,
/// and nothing here could render a message even if it wanted to. The client
/// refetches through the same authorized REST routes it reads history from, so
/// an event can never show anybody something the read path would refuse.
library;

/// What changed, at the granularity a client acts on.
enum ChatSignalKind {
  /// `message.created` — a published message exists at [ChatSignal.seq].
  messageCreated,

  /// `message.deleted`, `message.updated` (an edit), `reaction.added`,
  /// `reaction.removed`, `approval.decided` — an EXISTING message changed. Its seq is unchanged,
  /// so a catch-up "after my newest seq" would not see it.
  messageChanged,

  /// `conversation.updated` — activity, state or handler moved; also `shield.changed` (staff only).
  conversationUpdated,

  /// `conversation.membership_changed` (members joined or left) and
  /// `conversation.added` (sent to the added actor's own room: a conversation
  /// this account belongs to now exists, and it is not subscribed to it yet).
  membershipChanged,

  /// `conversation.access_revoked` — the server removed this socket from the
  /// conversation room because the actor may no longer read it.
  accessRevoked,

  /// `lesson.changed` (PD-46) -- a lesson changed, in [ChatSignal.conversationIds]:
  /// the conversations whose cards and tickets may now say something else.
  lessonChanged,

  /// `draft.changed` (PD-95) -- a message draft of this account's was saved, deleted or sent (on any device, or by
  /// a colleague for a shared staff draft). No text: the client re-reads the chat's drafts.
  draftChanged,

  /// Not a server event: the transport (re)connected, so anything may have
  /// been missed while it was down.
  reconnected,
}

class ChatSignal {
  const ChatSignal(
    this.kind, {
    this.conversationId,
    this.seq,
    this.conversationIds = const [],
    this.lessonId,
    this.messageId,
    this.draftOwnerId,
    this.draftRev,
    this.draftChange,
  });

  const ChatSignal.reconnected() : this(ChatSignalKind.reconnected);

  final ChatSignalKind kind;

  /// Null for [ChatSignalKind.reconnected] and [ChatSignalKind.lessonChanged] (which
  /// names [conversationIds] instead).
  final String? conversationId;

  /// [ChatSignalKind.lessonChanged] only: every conversation the lesson's change reaches.
  final List<String> conversationIds;

  /// [ChatSignalKind.lessonChanged] only.
  final String? lessonId;

  /// Server sequence of the new message, for [ChatSignalKind.messageCreated]; and,
  /// for `message.updated` (PD-50), of the changed message when it may sit above the
  /// newest page -- a lesson card whose make-up changed -- so the thread re-reads just it.
  /// Null for every other event.
  final int? seq;

  /// [ChatSignalKind.messageChanged]: the message a delete or a reaction concerns, so an open thread re-reads just
  /// that one even when it sits above the newest page (a stale delete would otherwise stay on screen).
  final String? messageId;

  /// [ChatSignalKind.draftChanged] only: whose draft, its revision, and `saved` | `deleted` | `sent`.
  final String? draftOwnerId;
  final int? draftRev;
  final String? draftChange;

  @override
  String toString() => 'ChatSignal($kind, $conversationId, $seq)';
}

/// The wire names, in one place.
abstract final class ChatEventNames {
  static const messageCreated = 'message.created';
  static const messageDeleted = 'message.deleted';
  static const messageUpdated = 'message.updated';
  static const reactionAdded = 'reaction.added';
  static const reactionRemoved = 'reaction.removed';
  static const approvalDecided = 'approval.decided';
  static const conversationUpdated = 'conversation.updated';

  /// PD-80, STAFF ONLY: a held message appeared, was released or was refused. Names the chat, never a message.
  static const shieldChanged = 'shield.changed';
  static const membershipChanged = 'conversation.membership_changed';
  static const conversationAdded = 'conversation.added';
  static const accessRevoked = 'conversation.access_revoked';

  /// PD-37: the ticks on this account's OWN messages changed (to the author only).
  static const messageStatus = 'message.status';

  /// PD-37: someone seated in the conversation started or stopped typing.
  static const typingStarted = 'typing.started';
  static const typingStopped = 'typing.stopped';

  /// PD-34: this account read the conversation on another device. Sent to the account's
  /// own room only; refetching the conversation clears its unread badge here too.
  static const conversationRead = 'conversation.read';

  /// PD-91: this account marked a chat unread (or took the mark off) on another device; the list is re-read.
  static const conversationUnreadMarked = 'conversation.unread_marked';

  /// PD-95: a message draft of this account's changed. A signal: the client re-reads the chat's drafts.
  static const draftChanged = 'draft.changed';

  /// PD-46: a lesson changed. A signal like every other: the client re-reads.
  static const lessonChanged = 'lesson.changed';

  /// Chat basics: someone's presence changed (`{ actorId, state: online|offline, lastSeenAt }`).
  static const presenceChanged = 'presence.changed';
}

/// Decode a frame. Null when it is not a chat event, or when it names no
/// conversation -- a signal that cannot be routed is dropped, never guessed at.
ChatSignal? decodeChatSignal(String event, Object? payload) {
  // PD-46: names its conversations as a list, not one conversationId.
  if (event == ChatEventNames.lessonChanged) {
    if (payload is! Map) return null;
    final ids = [
      for (final id in (payload['conversationIds'] as List?) ?? const [])
        if (id is String && id.isNotEmpty) id,
    ];
    if (ids.isEmpty) return null;
    final lessonId = payload['lessonId'];
    return ChatSignal(ChatSignalKind.lessonChanged, conversationIds: ids, lessonId: lessonId is String ? lessonId : null);
  }
  if (event == ChatEventNames.draftChanged) {
    if (payload is! Map) return null;
    final conversationId = payload['conversationId'];
    if (conversationId is! String || conversationId.isEmpty) return null;
    final rev = payload['rev'];
    return ChatSignal(
      ChatSignalKind.draftChanged,
      conversationId: conversationId,
      draftOwnerId: payload['ownerId'] is String ? payload['ownerId'] as String : null,
      draftRev: rev is num ? rev.toInt() : null,
      draftChange: payload['change'] is String ? payload['change'] as String : null,
    );
  }
  final kind = switch (event) {
    ChatEventNames.messageCreated => ChatSignalKind.messageCreated,
    ChatEventNames.messageDeleted ||
    ChatEventNames.messageUpdated ||
    ChatEventNames.reactionAdded ||
    ChatEventNames.reactionRemoved ||
    ChatEventNames.approvalDecided ||
    ChatEventNames.messageStatus =>
      ChatSignalKind.messageChanged,
    ChatEventNames.conversationUpdated ||
    // PD-80: the list re-reads, so the red row, the chip count and the preview follow a hold or a decision.
    ChatEventNames.shieldChanged ||
    ChatEventNames.conversationRead ||
    ChatEventNames.conversationUnreadMarked =>
      ChatSignalKind.conversationUpdated,
    ChatEventNames.membershipChanged ||
    ChatEventNames.conversationAdded =>
      ChatSignalKind.membershipChanged,
    ChatEventNames.accessRevoked => ChatSignalKind.accessRevoked,
    _ => null,
  };
  if (kind == null || payload is! Map) return null;

  final conversationId = payload['conversationId'];
  if (conversationId is! String || conversationId.isEmpty) return null;

  // Only these two name one message by seq; no other change is routed on one.
  final rawSeq = event == ChatEventNames.messageCreated || event == ChatEventNames.messageUpdated ? payload['seq'] : null;
  final seq = rawSeq is int
      ? rawSeq
      : rawSeq is String
          ? int.tryParse(rawSeq)
          : null;

  final rawMessageId = payload['messageId'];
  return ChatSignal(
    kind,
    conversationId: conversationId,
    seq: seq,
    // Only a delete or a reaction (an update without a seq stays a newest-page re-read: PD-50).
    messageId: (event == ChatEventNames.messageDeleted || event == ChatEventNames.reactionAdded || event == ChatEventNames.reactionRemoved) &&
            rawMessageId is String &&
            rawMessageId.isNotEmpty
        ? rawMessageId
        : null,
  );
}

/// What the other person is doing in a chat (wire `activity`; absent means [typing]).
enum ChatActivity {
  typing,
  recording;

  static ChatActivity parse(Object? raw) => raw == 'recording' ? ChatActivity.recording : ChatActivity.typing;

  String get wire => name;
}

/// PD-37: "someone is typing" -- ephemeral, never stored. The server sends it
/// only to seated members, and only from a seated member; this client draws it
/// and lets it lapse.
class TypingSignal {
  const TypingSignal({
    required this.conversationId,
    required this.actorId,
    required this.displayName,
    required this.typing,
    this.activity = ChatActivity.typing,
  });

  /// What the person is doing: typing text, or recording a voice note.
  final ChatActivity activity;

  final String conversationId;
  final String actorId;
  final String displayName;

  /// True for `typing.started`, false for `typing.stopped`.
  final bool typing;
}

/// Decode a typing frame; null for anything else or anything incomplete.
TypingSignal? decodeTypingSignal(String event, Object? payload) {
  final typing = switch (event) {
    ChatEventNames.typingStarted => true,
    ChatEventNames.typingStopped => false,
    _ => null,
  };
  if (typing == null || payload is! Map) return null;
  final conversationId = payload['conversationId'];
  final actorId = payload['actorId'];
  if (conversationId is! String || conversationId.isEmpty) return null;
  if (actorId is! String || actorId.isEmpty) return null;
  final name = payload['displayName'];
  return TypingSignal(
    conversationId: conversationId,
    actorId: actorId,
    displayName: name is String ? name : '',
    typing: typing,
    activity: ChatActivity.parse(payload['activity']),
  );
}

/// `presence.changed`: [actorId] came online, or went offline at [lastSeenAt] (null when the server hides it).
class PresenceSignal {
  const PresenceSignal({required this.actorId, required this.online, this.lastSeenAt});

  final String actorId;
  final bool online;
  final DateTime? lastSeenAt;
}

/// Decode a `presence.changed` frame; null for anything else or anything incomplete.
PresenceSignal? decodePresenceSignal(String event, Object? payload) {
  if (event != ChatEventNames.presenceChanged || payload is! Map) return null;
  final actorId = payload['actorId'];
  if (actorId is! String || actorId.isEmpty) return null;
  final state = payload['state'];
  final seen = payload['lastSeenAt'];
  return PresenceSignal(
    actorId: actorId,
    online: state == 'online',
    lastSeenAt: seen is String ? DateTime.tryParse(seen)?.toLocal() : null,
  );
}
