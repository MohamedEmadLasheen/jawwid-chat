import '../../features/stickers/domain/sticker_video.dart';
import 'lesson.dart';
import 'user_role.dart';

/// How far an outgoing message has travelled.
///
/// The three local states ([queued], [sending], [failed]) are the only ones the client may
/// ever assign to itself. Everything from [sent] onwards is server-asserted — §16 forbids
/// fabricating "Delivered".
enum DeliveryState {
  queued,
  sending,
  sent,
  delivered,
  read,
  failed;

  bool get isLocal => this == queued || this == sending || this == failed;
  bool get isInFlight => this == queued || this == sending;

  static DeliveryState parse(String? raw) => switch (raw) {
        'sent' => DeliveryState.sent,
        'delivered' => DeliveryState.delivered,
        'read' => DeliveryState.read,
        _ => DeliveryState.sent,
      };
}

/// Student-group approval lifecycle (§26). Policy comes from the backend per conversation;
/// [notRequired] is used wherever approval does not apply.
enum ApprovalState {
  notRequired,
  pending,
  approved,
  rejected;

  static ApprovalState parse(String? raw) => switch (raw) {
        'pending' => ApprovalState.pending,
        'approved' => ApprovalState.approved,
        'rejected' => ApprovalState.rejected,
        _ => ApprovalState.notRequired,
      };

  /// Whether the message should be presented to its *sender* as not yet visible to others.
  bool get isWithheld => this == pending || this == rejected;
}

/// [card] is PD-11: a ticket's record, drawn from [Message.card]. A card this build cannot
/// draw falls back to its plain-text [Message.body].
enum MessageKind { text, image, video, file, voice, system, card }

class Attachment {
  const Attachment({
    required this.id,
    required this.kind,
    this.fileName,
    this.byteSize,
    this.url,
    this.thumbnailUrl,
    this.mimeType,
    this.durationMs,
    this.waveform = const [],
  });

  final String id;
  final MessageKind kind;
  final String? fileName;
  final int? byteSize;

  /// Short-lived, backend-issued. Never a permanent storage URL (§22), and never
  /// persisted or cached — when it expires the message is re-fetched instead.
  ///
  /// While a voice note is still in the outbox this holds the *local* file path
  /// of the recording, so the sender can replay their own note before it has
  /// finished uploading.
  final String? url;

  final String? thumbnailUrl;
  final String? mimeType;

  /// Server-stored, so a list of voice notes renders its durations without
  /// decoding a single file (handoff §9).
  final int? durationMs;

  final List<double> waveform;

  Duration? get duration => durationMs == null ? null : Duration(milliseconds: durationMs!);

  /// A local recording that has not been uploaded yet.
  bool get isLocal => url != null && !url!.startsWith('http');
}

/// PD-36: an "@..." chip in [Message.body], by UTF-16 offset -- what a Dart string indexes
/// by, and what the server stores -- so `body.substring(start, start + length)` is the chip in
/// Arabic and English alike. [actorId] for a person; [role] ('supervisor' | 'admin') for a
/// parent's role mention, which may reach several people under one chip.
class MessageMention {
  const MessageMention({required this.start, required this.length, this.actorId, this.role});

  final int start;
  final int length;
  final String? actorId;
  final String? role;

  Map<String, Object?> toWire() => {
        'start': start,
        'length': length,
        'actorId': ?actorId,
        'role': ?role,
      };

  @override
  bool operator ==(Object other) =>
      other is MessageMention &&
      other.start == start &&
      other.length == length &&
      other.actorId == actorId &&
      other.role == role;

  @override
  int get hashCode => Object.hash(start, length, actorId, role);

  @override
  String toString() => 'MessageMention($start, $length, ${actorId ?? role})';
}

/// A quoted message shown above a reply.
class ReplyPreview {
  const ReplyPreview({
    required this.messageId,
    required this.authorName,
    required this.excerpt,
  });

  final String messageId;
  final String authorName;
  final String excerpt;
}

class Reaction {
  const Reaction({required this.emoji, required this.count, required this.mine, this.names = const []});

  final String emoji;
  final int count;
  final bool mine;

  /// Who reacted with it, by name, as the server sends them (`reactions[].actorName`, owner 2026-12-22); an
  /// older server omits them, and then "who reacted" shows only the count.
  final List<String> names;

  Reaction copyWith({int? count, bool? mine, List<String>? names}) =>
      Reaction(emoji: emoji, count: count ?? this.count, mine: mine ?? this.mine, names: names ?? this.names);
}

/// DEC-26, staff only (`MessageDto.attribution`): who really wrote a message and whether it went out under the
/// supervisor's name. The server sends it to no parent.
class MessageAttribution {
  const MessageAttribution({
    required this.senderName,
    this.shownAsName,
    this.viaCover = false,
    this.mine = false,
    this.underMyName = false,
  });

  final String senderName;

  /// The name the family read it under, when it differs from the sender's.
  final String? shownAsName;
  final bool viaCover;

  /// The viewer wrote it, covering for someone.
  final bool mine;

  /// Someone covering wrote it under the viewer's own name.
  final bool underMyName;
}

/// Contact Shield (PD-80): what the server says about a message it held or refused. Sent to the
/// sender and to staff only; absent everywhere else, and an absent field is today's behaviour.
enum ShieldState {
  held,
  rejected,
  rejectedWarned;

  static ShieldState? parse(Object? raw) => switch (raw) {
        'held' => ShieldState.held,
        'rejected' => ShieldState.rejected,
        'rejected_warned' => ShieldState.rejectedWarned,
        _ => null,
      };
}

/// A detected range in the body (UTF-16 offsets). Staff only. [kind] is the server's word for it.
class ShieldSpan {
  const ShieldSpan({required this.kind, required this.start, required this.end});

  final String kind;
  final int start;
  final int end;

  @override
  bool operator ==(Object other) =>
      other is ShieldSpan && other.kind == kind && other.start == start && other.end == end;

  @override
  int get hashCode => Object.hash(kind, start, end);
}

class MessageShield {
  const MessageShield({
    required this.state,
    this.notice = '',
    this.holdId,
    this.spans = const [],
  });

  final ShieldState state;

  /// The server's fixed Arabic line. Shown as sent; never says what was detected.
  final String notice;

  /// Present for staff: this is the hold they may decide.
  final String? holdId;
  final List<ShieldSpan> spans;

  bool get isHeld => state == ShieldState.held;
  bool get isRefused => state == ShieldState.rejected || state == ShieldState.rejectedWarned;
}

/// A single message.
///
/// [clientMessageId] is generated once when the user composes and is **reused across every
/// retry** so the server can deduplicate (§16, §17). [sequence] is the server-authoritative
/// ordering key — local timestamps are not trusted to order across devices (§18).
class Message {
  const Message({
    required this.clientMessageId,
    required this.conversationId,
    required this.kind,
    required this.createdAt,
    required this.deliveryState,
    this.id,
    this.sequence,
    this.authorId,
    this.authorName = '',
    this.authorAvatarUrl,
    this.authorVerified = false,
    this.authorRole = ParticipantRole.unknown,
    this.body = '',
    this.attachments = const [],
    this.replyTo,
    this.replyToMessageId,
    this.reactions = const [],
    this.approvalState = ApprovalState.notRequired,
    this.rejectionReason,
    this.isMine = false,
    this.isDeleted = false,
    this.failureCode,
    this.card,
    this.isStarred = false,
    this.isPinned = false,
    this.isForwarded = false,
    this.isSentBySupport = false,
    this.sentByName,
    this.editedAt,
    this.isInternal = false,
    this.mentions = const [],
    this.mentionsMe = false,
    this.isHiddenByBlock = false,
    this.shield,
    this.isSticker = false,
    this.stickerVideo,
    this.attribution,
  });

  /// Server id. Null until the server has accepted the message.
  final String? id;

  /// Stable client-generated id. Never changes, including across retries.
  final String clientMessageId;

  final String conversationId;

  /// Server-authoritative ordering key within the conversation. Null while pending.
  final int? sequence;

  final String? authorId;
  final String authorName;

  /// The author's profile photo: a signed link for THIS viewer in this
  /// conversation, re-authorized on every request by the server. Loaded with no
  /// bearer header (it is self-authorizing). Null when there is none.
  final String? authorAvatarUrl;

  /// The server's `authorVerified`: the shown author is staff or a teacher of the verified academy.
  final bool authorVerified;
  final ParticipantRole authorRole;
  final MessageKind kind;
  final String body;
  final List<Attachment> attachments;

  /// The quote to render above this bubble.
  ///
  /// Set only on the **local echo**, where the composer already knows what the
  /// user was replying to. Everything that came from the server carries
  /// [replyToMessageId] instead and has its quote resolved from the loaded log,
  /// because `MessageDto` embeds no preview — see `WireMappers.message`.
  final ReplyPreview? replyTo;

  /// The message this one answers, as the server records it. Always within the
  /// same conversation: the API refuses a cross-conversation reply target
  /// (`COMM.REPLY_TARGET_CROSS_CONVERSATION`).
  final String? replyToMessageId;

  final List<Reaction> reactions;
  final DeliveryState deliveryState;
  final ApprovalState approvalState;
  final String? rejectionReason;
  final DateTime createdAt;
  final bool isMine;
  final bool isDeleted;

  /// Machine-readable reason a send failed, for choosing the retry affordance.
  final String? failureCode;

  /// PD-11: what a ticket recorded, when [kind] is [MessageKind.card]. Only the server
  /// writes one; the client never composes a card.
  final MessageCard? card;

  /// The viewer's own private bookmark (server `MessageDto.starred`).
  final bool isStarred;

  /// Pinned for everyone in the conversation (server `MessageDto.pinned`).
  final bool isPinned;

  /// A copy forwarded by its author (server `MessageDto.forwarded`); shown as
  /// "Forwarded". The source is never named.
  final bool isForwarded;

  /// PD-21: an administrator sent it in a support session, acting as its author (server
  /// `MessageDto.sentBySupport`). Shown to everyone as "Sent by support".
  final bool isSentBySupport;

  /// A substitute wrote this under the covering supervisor's name (server `MessageDto.sentBy.name`). Sent only to people
  /// inside the chat (the teacher, staff), never to a parent; shown as "name, covering for author".
  final String? sentByName;

  /// When the author last edited it (server `MessageDto.editedAt`); null when
  /// never edited. [body] is already the edited wording. Shown as "Edited".
  final DateTime? editedAt;

  /// Staff-only (server `MessageDto.visibility == 'internal'`). A parent or teacher is
  /// never sent one; a Sales viewer may be, and it is labelled "Internal note" in the
  /// thread so it is never mistaken for something the family read.
  final bool isInternal;

  /// PD-36: the "@..." chips in [body] (server `MessageDto.mentions`).
  final List<MessageMention> mentions;

  /// PD-36: this viewer is one of the people mentioned, a role mention included
  /// (server `MessageDto.mentionsViewer`). The bubble is highlighted.
  final bool mentionsMe;

  /// PD-57: the viewer blocked this message's author (server `MessageDto.hiddenByBlock`).
  /// The server has already removed the body, attachments and preview -- for the blocker
  /// only -- so the bubble draws a one-line placeholder with Unblock. Never set on a
  /// `system` or `card` message (D-6).
  final bool isHiddenByBlock;

  /// PD-80 Contact Shield: set only when the server held or refused this message (sender and staff).
  final MessageShield? shield;

  /// PD-90: a picture message that is a sticker (server `MessageDto.sticker`). Drawn without a
  /// bubble; its [body] is the words on it, which the picture already shows. An older app (or a
  /// message without the flag) shows it as an ordinary picture.
  final bool isSticker;

  /// PD-90 PR 5: the clip of a video sticker (`MessageDto.stickerVideo`). [attachments] holds only its
  /// still poster, so an app that does not know this field shows the still sticker.
  final StickerVideo? stickerVideo;

  /// DEC-26, staff only: who really wrote it (`MessageDto.attribution`); null for everyone else.
  final MessageAttribution? attribution;

  bool get isSystem => kind == MessageKind.system;
  bool get isPending => deliveryState.isInFlight;
  bool get canRetry => deliveryState == DeliveryState.failed;

  /// A pending or rejected group message must not look delivered to its sender (§15, §26).
  bool get isVisibleToOthers =>
      !approvalState.isWithheld && !deliveryState.isLocal && !isDeleted;

  /// Re-key this message to the client id it was composed under.
  ///
  /// Used only for the response to our own send, where the correspondence is certain.
  Message withClientMessageId(String value) => Message(
        id: id,
        clientMessageId: value,
        conversationId: conversationId,
        sequence: sequence,
        authorId: authorId,
        authorName: authorName,
        authorAvatarUrl: authorAvatarUrl,
        authorVerified: authorVerified,
        authorRole: authorRole,
        kind: kind,
        body: body,
        attachments: attachments,
        replyTo: replyTo,
        replyToMessageId: replyToMessageId,
        reactions: reactions,
        deliveryState: deliveryState,
        approvalState: approvalState,
        rejectionReason: rejectionReason,
        createdAt: createdAt,
        isMine: isMine,
        isDeleted: isDeleted,
        failureCode: failureCode,
        card: card,
        isStarred: isStarred,
        isPinned: isPinned,
        isForwarded: isForwarded,
        isSentBySupport: isSentBySupport,
        sentByName: sentByName,
        editedAt: editedAt,
        isInternal: isInternal,
        mentions: mentions,
        mentionsMe: mentionsMe,
        isHiddenByBlock: isHiddenByBlock,
        shield: shield,
        isSticker: isSticker,
        stickerVideo: stickerVideo,
        attribution: attribution,
      );

  Message copyWith({
    String? id,
    int? sequence,
    DeliveryState? deliveryState,
    ApprovalState? approvalState,
    String? rejectionReason,
    List<Reaction>? reactions,
    String? failureCode,
    bool? isDeleted,
    bool? isStarred,
    bool? isPinned,
    String? body,
    DateTime? editedAt,
  }) {
    return Message(
      id: id ?? this.id,
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      sequence: sequence ?? this.sequence,
      authorId: authorId,
      authorName: authorName,
      authorAvatarUrl: authorAvatarUrl,
        authorVerified: authorVerified,
      authorRole: authorRole,
      kind: kind,
      body: body ?? this.body,
      attachments: attachments,
      replyTo: replyTo,
      replyToMessageId: replyToMessageId,
      reactions: reactions ?? this.reactions,
      deliveryState: deliveryState ?? this.deliveryState,
      approvalState: approvalState ?? this.approvalState,
      rejectionReason: rejectionReason ?? this.rejectionReason,
      createdAt: createdAt,
      isMine: isMine,
      isDeleted: isDeleted ?? this.isDeleted,
      failureCode: failureCode ?? this.failureCode,
      card: card,
      isStarred: isStarred ?? this.isStarred,
      isPinned: isPinned ?? this.isPinned,
      isForwarded: isForwarded,
      isSentBySupport: isSentBySupport,
      sentByName: sentByName,
      editedAt: editedAt ?? this.editedAt,
      isInternal: isInternal,
      mentions: mentions,
      mentionsMe: mentionsMe,
      isHiddenByBlock: isHiddenByBlock,
      shield: shield,
      isSticker: isSticker,
      stickerVideo: stickerVideo,
      attribution: attribution,
    );
  }
}
