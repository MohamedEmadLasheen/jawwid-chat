/// The kinds of conversation this client can render.
///
/// PD-6 (2026-09-23) added [teacherParentDirect]. PD-7 (2026-10-14) forbids creating that
/// channel again (BR-1), but the conversations PD-6 created still exist and stay readable,
/// so the type must still be able to name them — read-only (`wire_mappers.dart`).
///
/// This enum is **presentation and domain mapping only**. It never grants anything: the
/// server decides who may speak to whom and refuses anything else (a teacher<->parent
/// direct with `COMM.BR1_TEACHER_PARENT_DIRECT`), whatever this client believes a row to be.
enum ConversationKind {
  /// The family's single continuous support thread. Exactly one per family, and its identity
  /// survives a change of handling admin (§12).
  jawwidSupport,

  /// The official per-learner channel where a parent and teacher may speak (§24).
  studentGroup,

  /// A 1:1 with Jawwid staff. Available to both parents and teachers.
  adminDirect,

  /// A 1:1 between a parent and a teacher created under PD-6 (2026-09-23 to
  /// 2026-10-14). Read-only since PD-7: history, no new messages, calls or reactions.
  ///
  /// Only ever produced when the payload actually says so — exactly one `contact` member
  /// and exactly one `teacher` member. It is never inferred from the conversation type,
  /// from a title, or from an id.
  teacherParentDirect,

  /// A direct conversation whose participants could not be established.
  ///
  /// The honest answer when the payload carries no members (the list endpoint does not send
  /// them, by contract) or carries a set this client does not recognise. It groups and
  /// renders exactly like [adminDirect]; what it must never do is stand in for
  /// [teacherParentDirect], because that is the one classification a wrong guess could turn
  /// into an affordance the relationship does not support.
  unknownDirect;

  /// True for every 1:1 shape, known or not.
  ///
  /// List grouping and filtering must use this rather than testing `== adminDirect`: a new
  /// member of this enum that no filter recognises makes conversations silently vanish from
  /// the chat list, which is a worse failure than mislabelling one.
  bool get isDirect =>
      this == ConversationKind.adminDirect ||
      this == ConversationKind.teacherParentDirect ||
      this == ConversationKind.unknownDirect;

  /// True when a call here is a GROUP call (the screen's wording, the picker's split): every group the wire maps onto
  /// [studentGroup] -- a student group, a class group, a family group (PD-8), a trial group, a department room.
  ///
  /// The ONE check on the conversation's kind for the call label (PD-69): the thread's header button and the Calls tab
  /// both ask it, so a family group is never labelled one-to-one. It is wording, not permission: the server decides
  /// whether a call may start and of what type.
  bool get isGroupCall => this == ConversationKind.studentGroup;

  static ConversationKind parse(String? raw) => switch (raw) {
        'jawwid_support' => ConversationKind.jawwidSupport,
        'student_group' => ConversationKind.studentGroup,
        'admin_direct' => ConversationKind.adminDirect,
        'teacher_parent_direct' => ConversationKind.teacherParentDirect,
        _ => ConversationKind.adminDirect,
      };
}

/// The learner a student group belongs to, used to group rows under each child (§11).
class LearnerRef {
  const LearnerRef({required this.id, required this.displayName, this.avatarUrl});

  final String id;
  final String displayName;
  final String? avatarUrl;
}

/// PD-33: the supervisor here is away and a backup covers for them until [until]
/// ("Amira is covering for Noura until 3 Nov"). Straight from the server's
/// `cover`; the client never works it out.
class ConversationCover {
  const ConversationCover({
    required this.supervisorName,
    required this.coverName,
    this.coverId,
  });

  final String supervisorName;
  final String coverName;

  /// The covering person's id, so the list can mark "you are covering here" for THAT viewer (staff only; null otherwise).
  final String? coverId;
}

/// Whose chat this is (staff only): the supervisor who runs the group or holds the private chat with a parent.
class ConversationSupervisor {
  const ConversationSupervisor({required this.id, required this.name});

  final String id;
  final String name;
}

/// PD-61: the responsible supervisor this viewer may choose to be shown as, per message. Straight from the server's
/// `speakAs`; absent means no choice is offered (the client never works it out from a role).
class ConversationSpeakAs {
  const ConversationSpeakAs({required this.supervisorId, required this.supervisorName});

  final String supervisorId;
  final String supervisorName;
}

/// PD-30: a family / student group locked for payment, as `GET /conversations/:id`
/// describes it to THIS viewer (`paymentLock`). Null when nothing is locked, when
/// enforcement is off, or from a server that predates PD-30.
///
/// ADVISORY. The server refuses every send, reaction and call on its own
/// (`COMM.SUBSCRIPTION_LOCKED`); this only decides what the screen draws.
class PaymentLock {
  const PaymentLock({required this.readOnly, required this.canPay, this.children = const []});

  /// The viewer's: a parent and a teacher may not write; staff still may.
  final bool readOnly;

  /// A parent: offer the way to Subscriptions.
  final bool canPay;

  /// Each locked child. A teacher's carry no reasons (nothing financial).
  final List<LockedChild> children;
}

/// PD-63 stage 4: a group whose package has no lessons left, as `GET /conversations/:id` describes it to THIS viewer
/// (`packageClosure`). Null when open, when enforcement is off, or from an older server. ADVISORY: the server refuses a
/// parent's post on its own; this only decides what the screen draws.
class PackageClosure {
  const PackageClosure({
    required this.canWrite,
    required this.canRenew,
    this.children = const [],
    this.noticeAr,
    this.noticeEn,
  });

  /// The server's own notice, per language (group package lock): the parent's renewal text, or a teacher's
  /// "{student} متوقف لحين التجديد". Null from an older server; the screen then falls back to its own words.
  final String? noticeAr;
  final String? noticeEn;

  /// The notice for a language code ('ar' reads Arabic, anything else English); null when the server sent none.
  String? noticeFor(String languageCode) => languageCode == 'ar' ? noticeAr : noticeEn;

  /// False for a parent: the group is read-only until the package is renewed.
  final bool canWrite;

  /// A parent: show what the package covered and how to renew.
  final bool canRenew;
  final List<ClosedPackage> children;
}

/// One child whose package is finished, with what it covered.
class ClosedPackage {
  const ClosedPackage({required this.id, required this.name, this.lessonsIncluded, this.startsOn, this.endsOn});

  final String id;
  final String name;
  final int? lessonsIncluded;
  final DateTime? startsOn;
  final DateTime? endsOn;
}

/// One child whose lessons are paused.
class LockedChild {
  const LockedChild({
    required this.id,
    required this.name,
    this.reasons = const [],
    this.overdueLabel,
    this.overdueDueDate,
  });

  final String id;
  final String name;

  /// `balance` / `overdue`; empty for a teacher.
  final List<String> reasons;
  final String? overdueLabel;

  /// The instalment's due day; it is overdue from the day after.
  final DateTime? overdueDueDate;
}

/// PD-80: the lesson link pinned at the top of a family/lesson chat. [overridden] is true when
/// staff set a link for this chat alone.
class LessonLink {
  const LessonLink({required this.url, required this.label, this.overridden = false});

  final String url;
  final String label;
  final bool overridden;

  @override
  bool operator ==(Object other) =>
      other is LessonLink && other.url == url && other.label == label && other.overridden == overridden;

  @override
  int get hashCode => Object.hash(url, label, overridden);
}

/// One of the viewer's own private labels on a chat (staff only). [color] is the palette key '1'..'8' the web uses.
class ConversationLabel {
  const ConversationLabel({
    required this.id,
    required this.name,
    required this.color,
    this.ownerId,
  });

  final String id;
  final String name;
  final String color;

  /// The supervisor the label belongs to (her cover shares it); null from an older server: then it is the viewer's own.
  final String? ownerId;
}

/// Group package lock: exceptional lessons running in a group, as `GET /conversations/:id` says it (`packageExtras`;
/// staff and the teacher only). After the report of the last one the group locks again.
class ExtraLessonsLeft {
  const ExtraLessonsLeft({required this.id, required this.name, required this.lessonsLeft});

  final String id;
  final String name;
  final int lessonsLeft;
}

/// PD-36: the viewer's own open or unseen mention here (`viewerState.mention`). A `summons` is a request to step in
/// while not a member; a `member` mention is only a highlight and a ping.
class ViewerMention {
  const ViewerMention({
    required this.mentionId,
    required this.isSummons,
    required this.isPending,
    required this.mentionedById,
    this.at,
    this.seen = false,
  });

  final String mentionId;
  final bool isSummons;

  /// A summons still waiting for an answer.
  final bool isPending;
  final String mentionedById;
  final DateTime? at;
  final bool seen;
}

/// A member as `GET /conversations/:id` lists them: enough to name who asked the viewer in, and to count members.
class ConversationMemberRef {
  const ConversationMemberRef({required this.actorId, required this.displayName, this.actorKind = ''});

  final String actorId;
  final String displayName;
  final String actorKind;
}

class Conversation {
  const Conversation({
    required this.id,
    required this.kind,
    required this.title,
    required this.updatedAt,
    this.avatarUrl,
    this.learner,
    this.lastMessagePreview = '',
    this.lastMessageKind,
    this.lastMessageAt,
    this.unreadCount = 0,
    this.markedUnread = false,
    this.isPinned = false,
    this.isMuted = false,
    this.isArchived = false,
    this.handledByLabel,
    this.requiresApproval = false,
    this.isReadOnly = false,
    this.isObserved = false,
    this.memberCount,
    this.isTeacherSupervision = false,
    this.isTrialGroup = false,
    this.isStaffGroup = false,
    this.namedByServer = false,
    this.themeKey,
    this.wallpaperUrl,
    this.cover,
    this.isMentioned = false,
    this.counterpartVerified = false,
    this.paymentLock,
    this.packageClosure,
    this.mayChangePhoto = false,
    this.mayRename = false,
    this.hasOwnPhoto = false,
    this.lessonLink,
    this.mayDeleteArchived = false,
    this.heldCount = 0,
    this.viewerSeatReason,
    this.subjectName,
    this.labels = const [],
    this.isFavorite = false,
    this.isViewerArchived = false,
    this.isServerArchived = false,
    this.needsReply = false,
    this.waitingOnUs = false,
    this.supervisor,
    this.lastAuthorName,
    this.lastFromViewer = false,
    this.summonsPending = false,
    this.speakAs,
    this.viewerModerates = const {},
    this.familyId,
    this.members = const [],
    this.viewerMention,
    this.packageExtras = const [],
    this.supervisorName,
  });

  final String id;
  final ConversationKind kind;
  final String title;
  final String? avatarUrl;

  /// Set for [ConversationKind.studentGroup].
  final LearnerRef? learner;

  final String lastMessagePreview;

  /// What the last message is when it has no text to preview: `image`, `video`,
  /// `voice`, `file`, `deleted`, or `system:<kind>`. Null when there is none, or
  /// when [lastMessagePreview] carries its text. The tile words it (§ preview).
  final String? lastMessageKind;
  final DateTime? lastMessageAt;
  final DateTime updatedAt;
  final int unreadCount;

  /// PD-91: the viewer marked this chat unread ("Mark as unread") and has not opened it since. Personal. Shown as a plain
  /// dot and a bold name; real unread messages still show their number.
  final bool markedUnread;

  /// Per-user preferences — never shared between users (§42).
  final bool isPinned;
  final bool isMuted;
  final bool isArchived;

  /// Who is currently handling the support thread, e.g. "Handled by Dina".
  ///
  /// Supplied verbatim by the backend; the client never derives it and never shows an
  /// internal handler id (§12, decision D3).
  final String? handledByLabel;

  /// Whether messages sent here enter the approval flow (§26). Backend-supplied policy.
  final bool requiresApproval;

  /// Composer disabled — e.g. the user was removed from the group, or it was archived
  /// server-side (§72).
  final bool isReadOnly;

  /// A PRIVATE conversation between two other people that this viewer may READ (the owner, a manager) and is not a
  /// member of. It is not "my conversation": it is listed apart, named "A ↔ B", opens read-only with no composer, and
  /// every message in it keeps its own author's name.
  final bool isObserved;

  /// DEC-25: how many live members the server says this conversation has. Sender names show on a message only when
  /// it is more than two (a chat of two says who it is in its header, as WhatsApp does). Null: the server did not say
  /// (an older server or a row without members), and the previous rule stands.
  final int? memberCount;

  /// PD-12: the teacher's private conversation with the Teachers department. It groups
  /// and behaves like a 1:1 with Jawwid ([ConversationKind.adminDirect]); this flag only
  /// gives it its own name and its own tickets under "+". Taken from the server's type,
  /// never inferred from a title.
  final bool isTeacherSupervision;

  /// PD-11 T4: the teacher's staff-only group with Sales about their trial lessons. Like
  /// the supervision conversation it has its own name and its own "+" (the trial report).
  /// Taken from the server's type, never inferred from a title.
  final bool isTrialGroup;

  /// A staff group (type `staff_group`): staff and teachers only, created by a staff member. Taken from the server's type.
  /// Listed only while the `staff_groups` flag is on for the viewer.
  final bool isStaffGroup;

  /// PD-20: shown under the server's title even when it is a trial group. A teacher has
  /// one trial group and reads it as "Trial lessons"; Sales sees one per teacher, and
  /// only the server's title (the teacher's name) tells them apart.
  final bool namedByServer;

  /// The viewer's OWN background preset for this chat (owner decisions
  /// 2026-10-20: private, synced). Null is the default look.
  final String? themeKey;

  /// The viewer's OWN wallpaper photo for this chat, a link signed for them.
  final String? wallpaperUrl;

  /// PD-33: who covers for the away supervisor here, and until when; null when nobody.
  final ConversationCover? cover;

  /// PD-61: whose name the viewer may choose to write under here (`speakAs`); null = no choice.
  final ConversationSpeakAs? speakAs;

  /// PD-36: the viewer was @mentioned here and has not opened the chat since (server
  /// `viewerState.mention`, unseen). An "@" on the row until then.
  final bool isMentioned;

  /// A 1:1 whose other person is staff or a teacher of the verified academy (the server's member `verified`).
  final bool counterpartVerified;
  /// PD-30: the group is locked for payment (only `GET /conversations/:id` says so).
  final PaymentLock? paymentLock;

  /// PD-63 stage 4: the package has no lessons left (only `GET /conversations/:id` says so).
  final PackageClosure? packageClosure;

  /// PD-71: this viewer may set or remove the group's own photo (only `GET /conversations/:id` says so, and only a supervisor,
  /// manager or teacher in the group gets true). The server enforces it on every write; this only shows the control.
  final bool mayChangePhoto;

  /// A family group, for staff: the server says this viewer manages it and may rename it (`viewerMayRename`).
  final bool mayRename;

  /// PD-71: the group has a photo of its OWN (so "Remove" means something), as opposed to showing its one child's photo.
  final bool hasOwnPhoto;

  /// PD-80: the pinned lesson link; null when the server sends none (an older server, or no link).
  final LessonLink? lessonLink;

  /// The chat is in the staff archive and the server says THIS viewer may delete it for good (super admin, managers).
  /// Offered inside the open chat only, never on a list row; the server checks again.
  final bool mayDeleteArchived;

  /// PD-80, STAFF ONLY: held messages in this chat that nobody has decided yet. Zero for everyone else: the server sends
  /// it to staff alone and the mapper reads it for staff alone.
  final int heldCount;

  /// The viewer's own labels on this chat, staff only (the server sends them to no one else).
  final List<ConversationLabel> labels;

  /// STAFF ONLY (the wire mapper reads these for staff alone; a parent or teacher always gets the defaults):
  ///
  /// The viewer's own favourite (`viewerState.favorite`), which is not the pin.
  final bool isFavorite;

  /// The viewer archived this chat from their own list (`viewerState.archived`); [isArchived] also covers the server's.
  final bool isViewerArchived;

  /// The server closed this chat for everyone (`archivedAt`): read-only, and listed in the server archive.
  final bool isServerArchived;

  /// A family is owed an answer (`needsReply`): the row shows how long it has waited.
  final bool needsReply;

  /// The server's conversation state is `waiting_on_jawwid` (the "waiting for our reply" filter).
  final bool waitingOnUs;

  /// Whose chat this is, or null when the server names nobody.
  final ConversationSupervisor? supervisor;

  /// Who wrote the newest message, for a row that says "name: text"; null for a system message or an unknown author.
  final String? lastAuthorName;

  /// The newest message is the viewer's own.
  final bool lastFromViewer;

  /// The viewer was asked to step in here (a pending summons): the row says so instead of the unread count.
  final bool summonsPending;
  /// PD-14, detail route, staff: the author kinds (`teacher`, `contact`, `staff`) whose sent messages this viewer may edit
  /// or delete for everyone, at any time, in this chat. Advisory: the server decides again.
  final Set<String> viewerModerates;

  /// The family this chat belongs to (a family or student group); the header's money line reads it.
  final String? familyId;

  /// The members, when the server sent them (the detail route does, the list does not).
  final List<ConversationMemberRef> members;

  /// PD-36: the viewer's own mention here, or null.
  final ViewerMention? viewerMention;

  /// Group package lock: exceptional lessons running here (staff and the teacher).
  final List<ExtraLessonsLeft> packageExtras;

  /// Staff only: the supervisor who runs this chat.
  final String? supervisorName;

  bool get hasHeld => heldCount > 0;

  bool get hasUnread => unreadCount > 0 || markedUnread;
  /// PD-35: why the viewer holds an open visible seat here (server `viewerState.seat.reason`); null when they hold none.
  final String? viewerSeatReason;

  /// PD-97: the subject of this student group chat; sent only when the student has several group chats.
  final String? subjectName;

  /// A supervisor brought the viewer (a staff member with no standing of their own) into this student or family group:
  /// they may write, and may leave by themselves at any time.
  bool get isAddedStaffSeat => viewerSeatReason == 'added';


  /// The name to show: the server's title, except for a supervision conversation, which
  /// the teacher reads under its own localized name ([supervisionLabel]).
  String displayTitle(String supervisionLabel, {String? trialGroupLabel}) => isTeacherSupervision
      ? supervisionLabel
      : isTrialGroup && trialGroupLabel != null && !namedByServer
          ? trialGroupLabel
          : title;

  Conversation copyWith({
    bool? isPinned,
    bool? isMuted,
    bool? isArchived,
    int? unreadCount,
    bool? markedUnread,
    String? themeKey,
    String? wallpaperUrl,
    bool? isMentioned,
    LessonLink? Function()? lessonLink,
    bool? isFavorite,
    List<ConversationLabel>? labels,
  }) {
    return Conversation(
      id: id,
      kind: kind,
      title: title,
      avatarUrl: avatarUrl,
      learner: learner,
      lastMessagePreview: lastMessagePreview,
      lastMessageKind: lastMessageKind,
      lastMessageAt: lastMessageAt,
      updatedAt: updatedAt,
      unreadCount: unreadCount ?? this.unreadCount,
      markedUnread: markedUnread ?? this.markedUnread,
      isPinned: isPinned ?? this.isPinned,
      isMuted: isMuted ?? this.isMuted,
      isArchived: isArchived ?? this.isArchived,
      handledByLabel: handledByLabel,
      requiresApproval: requiresApproval,
      isReadOnly: isReadOnly,
      isObserved: isObserved,
      memberCount: memberCount,
      isTeacherSupervision: isTeacherSupervision,
      isTrialGroup: isTrialGroup,
      isStaffGroup: isStaffGroup,
      namedByServer: namedByServer,
      themeKey: themeKey ?? this.themeKey,
      wallpaperUrl: wallpaperUrl ?? this.wallpaperUrl,
      cover: cover,
      isMentioned: isMentioned ?? this.isMentioned,
      counterpartVerified: counterpartVerified,
      paymentLock: paymentLock,
      packageClosure: packageClosure,
      mayChangePhoto: mayChangePhoto,
      mayRename: mayRename,
      hasOwnPhoto: hasOwnPhoto,
      lessonLink: lessonLink != null ? lessonLink() : this.lessonLink,
      mayDeleteArchived: mayDeleteArchived,
      heldCount: heldCount,
      viewerSeatReason: viewerSeatReason,
      subjectName: subjectName,
      labels: labels ?? this.labels,
      isFavorite: isFavorite ?? this.isFavorite,
      isViewerArchived: isArchived ?? isViewerArchived,
      isServerArchived: isServerArchived,
      needsReply: needsReply,
      waitingOnUs: waitingOnUs,
      supervisor: supervisor,
      lastAuthorName: lastAuthorName,
      lastFromViewer: lastFromViewer,
      summonsPending: summonsPending,
      speakAs: speakAs,
      viewerModerates: viewerModerates,
      familyId: familyId,
      members: members,
      viewerMention: viewerMention,
      packageExtras: packageExtras,
      supervisorName: supervisorName,
    );
  }
}

/// DEC-25 (owner, 2026-12-10): does a message in this conversation name its sender? Only where that helps. A chat of
/// TWO members says who it is in its header, so no name on either side; above two, each message names its sender.
/// Someone who only reads a chat of two others ([isObserved]) still sees names: the header cannot say which of the two
/// spoke. With no member count (an older server, a row without members) the previous rule stands: a group names, and a
/// private chat names once more than one other person has spoken in it. The author is recorded either way.
bool showsSenderNames({
  required ConversationKind kind,
  required int? memberCount,
  required bool isObserved,
  required int otherSenders,
}) {
  if (isObserved) return true;
  if (memberCount != null) return memberCount > 2;
  return kind == ConversationKind.studentGroup || otherSenders > 1;
}
