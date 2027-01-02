import 'dart:async';
import 'dart:io';

import 'package:collection/collection.dart';

import '../../features/stickers/domain/sticker_video.dart';
import '../../shared/models/auth.dart';
import '../../shared/models/conversation.dart';
import '../../shared/models/message.dart';
import '../../shared/models/user_role.dart';
import '../errors/app_error.dart';
import '../policy/communication_policy.dart';
import 'repositories.dart';

/// An in-memory stand-in for the backend.
///
/// This exists because no AI #1 / AI #2 contract has been published yet (decision D4). It is
/// a **development and test fixture only** and is never wired into a release build.
///
/// Two deliberate properties:
///
/// * The seed data uses invented placeholder names. Real staff names, real schedules, and
///   real payment state are business truth that belongs to the backend and must never be
///   hardcoded into the client (§80).
/// * It **enforces the same refusals the real backend must enforce** — a forbidden call is
///   rejected here too. That way the tests exercise the app's failure handling rather than a
///   permissive fake that would hide it.
class FakeBackend {
  FakeBackend({required this.role, DateTime? now})
      : _now = now ?? DateTime.utc(2026, 9, 5, 12) {
    _seed();
  }

  final UserRole role;
  final DateTime _now;

  final _conversations = <String, Conversation>{};
  final _messages = <String, List<Message>>{};
  final _groups = <String, StudentGroup>{};
  final _sessionRevoked = StreamController<void>.broadcast();

  int _sequence = 0;

  /// Set to make the next network-ish call fail, so tests can drive error paths.
  AppError? nextFailure;

  /// Set to make every call fail until cleared — used to assert a settled error state,
  /// which a single-shot failure cannot do once retries are in play.
  AppError? persistentFailure;

  void dispose() {
    _sessionRevoked.close();
    try {
      _voiceStore?.deleteSync(recursive: true);
    } catch (_) {
      // A leftover directory under the OS temp root is not worth failing a
      // teardown over.
    }
    _voiceStore = null;
  }

  /// Simulate the backend ending this session (§7, §9).
  void revokeSession() => _sessionRevoked.add(null);

  Stream<void> get sessionRevoked => _sessionRevoked.stream;

  AuthUser get user => AuthUser(
        id: switch (role) {
          UserRole.parent => 'u_parent',
          UserRole.teacher => 'u_teacher',
          UserRole.sales => 'u_sales',
        },
        displayName: switch (role) {
          UserRole.parent => 'ولي أمر',
          UserRole.teacher => 'معلم',
          UserRole.sales => 'فريق المبيعات',
        },
        role: role,
        timeZone: 'Africa/Cairo',
      );

  void _seed() {
    if (role == UserRole.parent) {
      _addConversation(
        Conversation(
          id: 'c_support',
          kind: ConversationKind.jawwidSupport,
          title: 'جَوِّد',
          updatedAt: _now,
          lastMessageAt: _now.subtract(const Duration(minutes: 4)),
          lastMessagePreview: 'أهلًا بك، كيف يمكننا مساعدتك؟',
          unreadCount: 1,
          isPinned: true,
          handledByLabel: 'المشرفة المناوبة',
        ),
      );

      _addGroup(
        conversationId: 'c_group_1',
        learner: const LearnerRef(id: 'l_1', displayName: 'أحمد'),
        includeParent: true,
      );
      _addGroup(
        conversationId: 'c_group_2',
        learner: const LearnerRef(id: 'l_2', displayName: 'ليلى'),
        includeParent: true,
      );
    } else if (role == UserRole.sales) {
      // PD-20: Sales sees every teacher's trial group (a GROUP, named by the server after
      // its teacher) and their own 1:1s. Placeholder names only (§80).
      _addTrialGroup(conversationId: 'c_trial_1', teacherName: 'خديجة', withViewer: true);
      _addTrialGroup(conversationId: 'c_trial_2', teacherName: 'حسن', withViewer: false);
      _addConversation(
        Conversation(
          id: 'c_admin',
          kind: ConversationKind.adminDirect,
          title: 'إدارة جَوِّد',
          updatedAt: _now.subtract(const Duration(hours: 2)),
          lastMessageAt: _now.subtract(const Duration(hours: 2)),
          lastMessagePreview: 'تم تحديث جدول الحصص التجريبية.',
        ),
      );
    } else {
      _addGroup(
        conversationId: 'c_group_1',
        learner: const LearnerRef(id: 'l_1', displayName: 'أحمد'),
        includeParent: true,
      );

      _addConversation(
        Conversation(
          id: 'c_admin',
          kind: ConversationKind.adminDirect,
          title: 'إدارة جَوِّد',
          updatedAt: _now.subtract(const Duration(hours: 2)),
          lastMessageAt: _now.subtract(const Duration(hours: 2)),
          lastMessagePreview: 'برجاء مراجعة جدول الحصص.',
        ),
      );
    }
  }

  void _addConversation(Conversation conversation) {
    _conversations[conversation.id] = conversation;
    _messages.putIfAbsent(conversation.id, () => []);

    _appendServerMessage(
      conversationId: conversation.id,
      body: conversation.lastMessagePreview,
      authorName: conversation.title,
      authorRole: ParticipantRole.admin,
      at: conversation.lastMessageAt ?? conversation.updatedAt,
    );
  }

  void _addGroup({
    required String conversationId,
    required LearnerRef learner,
    required bool includeParent,
  }) {
    _addConversation(
      Conversation(
        id: conversationId,
        kind: ConversationKind.studentGroup,
        title: '${learner.displayName} · جَوِّد',
        learner: learner,
        updatedAt: _now.subtract(const Duration(hours: 1)),
        lastMessageAt: _now.subtract(const Duration(hours: 1)),
        lastMessagePreview: 'تم تأكيد موعد الحصة القادمة.',
        // PD-14 (2026-10-20): nothing is held for approval any more.
        requiresApproval: false,
      ),
    );

    _groups[conversationId] = StudentGroup(
      conversationId: conversationId,
      learner: learner,
      requiresApproval: false, // PD-14
      members: [
        if (includeParent)
          const GroupMember(
            id: 'm_parent',
            displayName: 'ولي الأمر',
            role: ParticipantRole.parent,
            actorKind: 'contact',
          ),
        const GroupMember(
          id: 'm_teacher',
          displayName: 'المعلم',
          role: ParticipantRole.teacher,
          actorKind: 'teacher',
        ),
        const GroupMember(
          id: 'm_admin',
          displayName: 'المشرفة',
          role: ParticipantRole.admin,
          actorKind: 'staff',
        ),
      ],
    );
  }

  /// A teacher's trial group with Sales. [withViewer]: whether the signed-in Sales seat
  /// is a live member (they join one with `POST /trials/groups/:id/join`).
  void _addTrialGroup({required String conversationId, required String teacherName, required bool withViewer}) {
    _addConversation(
      Conversation(
        id: conversationId,
        kind: ConversationKind.studentGroup,
        title: teacherName,
        isTrialGroup: true,
        namedByServer: true,
        updatedAt: _now.subtract(const Duration(minutes: 30)),
        lastMessageAt: _now.subtract(const Duration(minutes: 30)),
        lastMessagePreview: 'تم حجز حصة تجريبية جديدة.',
      ),
    );
    _groups[conversationId] = StudentGroup(
      conversationId: conversationId,
      learner: const LearnerRef(id: '', displayName: ''),
      requiresApproval: false,
      members: [
        GroupMember(
          id: 'm_teacher_$conversationId',
          displayName: teacherName,
          role: ParticipantRole.teacher,
          actorKind: 'teacher',
        ),
        if (withViewer)
          GroupMember(id: user.id, displayName: user.displayName, role: ParticipantRole.admin, actorKind: 'staff'),
      ],
    );
  }

  /// `POST /trials/groups/:id/join`: the Sales seat becomes a live member.
  void joinTrialGroup(String conversationId) {
    _maybeFail();
    final group = _groups[conversationId];
    if (group == null || !(_conversations[conversationId]?.isTrialGroup ?? false)) {
      throw const AppError(AppErrorKind.notFound, code: 'COMM.CONVERSATION_NOT_FOUND');
    }
    if (group.members.any((m) => m.id == user.id)) return;
    _groups[conversationId] = StudentGroup(
      conversationId: conversationId,
      learner: group.learner,
      requiresApproval: group.requiresApproval,
      members: [
        ...group.members,
        GroupMember(id: user.id, displayName: user.displayName, role: ParticipantRole.admin, actorKind: 'staff'),
      ],
    );
  }

  Message _appendServerMessage({
    required String conversationId,
    required String body,
    required String authorName,
    required ParticipantRole authorRole,
    required DateTime at,
    String? authorId,
  }) {
    final message = Message(
      id: 'srv_${++_sequence}',
      clientMessageId: 'seed_$_sequence',
      conversationId: conversationId,
      sequence: _sequence,
      authorId: authorId,
      authorName: authorName,
      authorRole: authorRole,
      kind: MessageKind.text,
      body: body,
      createdAt: at,
      deliveryState: DeliveryState.delivered,
    );

    _messages.putIfAbsent(conversationId, () => []).add(message);
    return message;
  }

  /// Append a message from the other side, the way an arrival would.
  ///
  /// Exists so a test can create the one state that matters for unread: a
  /// message that landed while the reader was looking somewhere else.
  Message appendIncoming(
    String conversationId,
    String body, {
    String? authorId,
    String authorName = 'جَوِّد',
    ParticipantRole authorRole = ParticipantRole.admin,
  }) =>
      _appendServerMessage(
        conversationId: conversationId,
        body: body,
        authorName: authorName,
        authorRole: authorRole,
        authorId: authorId,
        at: _now,
      );

  /// A card Jawwid posted (authorKind `system`, no author id) -- the "New
  /// teacher" card a transfer posts (RQA-F5).
  Message appendSystemCard(String conversationId, String body) {
    final message = Message(
      id: 'srv_${++_sequence}',
      clientMessageId: 'seed_$_sequence',
      conversationId: conversationId,
      sequence: _sequence,
      authorRole: ParticipantRole.system,
      kind: MessageKind.card,
      body: body,
      createdAt: _now,
      deliveryState: DeliveryState.delivered,
    );
    _messages.putIfAbsent(conversationId, () => []).add(message);
    return message;
  }

  /// The newest sequence this fixture has issued for a conversation.
  int? highestSequence(String conversationId) {
    int? highest;
    for (final message in _messages[conversationId] ?? const <Message>[]) {
      final seq = message.sequence;
      if (seq != null && (highest == null || seq > highest)) highest = seq;
    }
    return highest;
  }

  void _maybeFail() {
    final persistent = persistentFailure;
    if (persistent != null) throw persistent;

    final failure = nextFailure;
    if (failure != null) {
      nextFailure = null;
      throw failure;
    }
  }

  // --- Repository surface ------------------------------------------------------------

  List<Conversation> listConversations({bool includeArchived = false}) {
    _maybeFail();
    return _conversations.values
        .where((c) => includeArchived || !c.isArchived)
        .toList(growable: false);
  }

  Conversation conversationById(String id) {
    _maybeFail();
    final conversation = _conversations[id];
    if (conversation == null) {
      throw const AppError(AppErrorKind.notFound, code: 'conversation_not_found');
    }
    return conversation;
  }

  void updateConversation(String id, Conversation Function(Conversation) update) {
    final existing = _conversations[id];
    if (existing != null) _conversations[id] = update(existing);
  }

  Page<Message> history(String conversationId, {String? beforeCursor, int limit = 30}) {
    _maybeFail();
    final all = List<Message>.from(_messages[conversationId] ?? const [])
      ..sort((a, b) => (a.sequence ?? 0).compareTo(b.sequence ?? 0));

    final before = beforeCursor == null ? null : int.tryParse(beforeCursor);
    final eligible =
        before == null ? all : all.where((m) => (m.sequence ?? 0) < before).toList();

    final start = eligible.length > limit ? eligible.length - limit : 0;
    final page = eligible.sublist(start);

    return Page(
      items: page,
      nextCursor: page.isEmpty ? null : '${page.first.sequence}',
      hasMore: start > 0,
    );
  }

  List<Message> since(String conversationId, {required int afterSequence}) {
    _maybeFail();
    return (_messages[conversationId] ?? const <Message>[])
        .where((m) => (m.sequence ?? 0) > afterSequence)
        .toList(growable: false);
  }

  /// Accept an outgoing message, honouring idempotency: re-sending the same
  /// [OutgoingMessage.clientMessageId] returns the original rather than creating a second
  /// message. This mirrors the server behaviour requested in C6.
  Message send(OutgoingMessage outgoing) {
    _maybeFail();

    final conversation = conversationById(outgoing.conversationId);
    final existing = (_messages[outgoing.conversationId] ?? const <Message>[])
        .where((m) => m.clientMessageId == outgoing.clientMessageId);
    if (existing.isNotEmpty) return existing.first;

    final approval = conversation.requiresApproval
        ? ApprovalState.pending
        : ApprovalState.notRequired;

    final message = Message(
      id: 'srv_${++_sequence}',
      clientMessageId: outgoing.clientMessageId,
      conversationId: outgoing.conversationId,
      sequence: _sequence,
      authorId: user.id,
      authorName: user.displayName,
      authorRole: switch (role) {
        UserRole.parent => ParticipantRole.parent,
        UserRole.teacher => ParticipantRole.teacher,
        UserRole.sales => ParticipantRole.admin,
      },
      kind: outgoing.kind,
      body: outgoing.body,
      replyToMessageId: outgoing.replyToMessageId,
      attachments: [
        // Like the server: a video sticker's clip rides as `stickerVideo`, never in `attachments`.
        for (final a in outgoing.attachments)
          if (!(outgoing.stickerCreate && a.kind == MessageKind.video))
          Attachment(
            id: 'att_${_sequence}_${a.objectKey.hashCode}',
            kind: a.kind,
            fileName: _objectNames[a.objectKey],
            byteSize: a.byteSize,
            mimeType: a.mimeType,
            durationMs: a.durationMs,
            // Whatever this fixture actually kept, so a note recorded here can
            // be played back here. Only a note whose bytes never reached the
            // store falls back to the stand-in for the short-lived signed URL
            // the real backend mints per read, which is not a real address.
            url: _voiceObjects[a.objectKey] ??
                'https://fixtures.invalid/${a.objectKey}',
          ),
      ],
      createdAt: _now,
      deliveryState: DeliveryState.sent,
      approvalState: approval,
      isMine: true,
      isInternal: outgoing.isInternal,
      isSticker: outgoing.isSticker,
      stickerVideo: _stickerClip(outgoing),
    );

    _messages.putIfAbsent(outgoing.conversationId, () => []).add(message);
    return message;
  }

  StickerVideo? _stickerClip(OutgoingMessage outgoing) {
    if (!outgoing.stickerCreate) return null;
    final clip = outgoing.attachments.where((a) => a.kind == MessageKind.video).firstOrNull;
    if (clip == null) return null;
    return StickerVideo(
      url: _voiceObjects[clip.objectKey] ?? 'https://fixtures.invalid/${clip.objectKey}',
      durationMs: clip.durationMs ?? 6000,
      hasAudio: true,
    );
  }

  /// Stand in for authorize + PUT.
  ///
  /// It refuses exactly what the real backend refuses — an empty recording, and
  /// one past the 16 MB voice ceiling — so the tests exercise the app's failure
  /// handling rather than a fake that accepts anything.
  UploadedAttachment uploadVoiceNote(String conversationId, PendingVoiceNote note) {
    _maybeFail();
    conversationById(conversationId);

    const maxVoiceBytes = 16 * 1024 * 1024;
    if (note.byteSize <= 0 || note.byteSize > maxVoiceBytes) {
      throw const AppError(
        AppErrorKind.server,
        code: 'COMM.ATTACHMENT_TOO_LARGE',
      );
    }

    final objectKey = 'conversations/$conversationId/voice_${++_sequence}';
    _keepVoiceObject(objectKey, note.filePath);

    return UploadedAttachment(
      kind: MessageKind.voice,
      objectKey: objectKey,
      mimeType: note.mimeType,
      byteSize: note.byteSize,
      durationMs: note.duration.inMilliseconds,
    );
  }

  /// Where a fixture build keeps the recordings it has been handed.
  Directory? _voiceStore;

  /// Object key to the file this fixture holds for it.
  final _voiceObjects = <String, String>{};

  /// Keep the bytes, the way real storage would.
  ///
  /// The sender's temp file is deleted the moment a send is confirmed, so a
  /// fixture that only minted a URL left nothing behind to play: every voice
  /// note in a fixture build failed on the first tap of play. Copying into a
  /// directory this fixture owns makes the round trip real — what comes back
  /// out is the file that went in.
  ///
  /// A path with no file behind it is not an error: most tests hand this
  /// fixture a name rather than a recording. Those notes keep the unroutable
  /// URL, and the player fails on them exactly as it did before.
  void _keepVoiceObject(String objectKey, String sourcePath) {
    try {
      final source = File(sourcePath);
      if (!source.existsSync()) return;

      final store = _voiceStore ??=
          Directory.systemTemp.createTempSync('jawwid_fixture_voice');
      // The container is identified by the extension, so a copy that drops it
      // is a file no player can open.
      final dot = sourcePath.lastIndexOf('.');
      final extension = dot <= sourcePath.lastIndexOf(Platform.pathSeparator)
          ? ''
          : sourcePath.substring(dot);
      final target = '${store.path}${Platform.pathSeparator}'
          '${objectKey.replaceAll('/', '_')}$extension';

      source.copySync(target);
      _voiceObjects[objectKey] = target;
    } catch (_) {
      // Storage that cannot keep a note is a fixture limitation, never a send
      // failure: the note still sends, and playback fails as it would with a
      // URL that leads nowhere.
    }
  }

  /// Stand in for authorize + PUT for a photo or a document.
  ///
  /// Refuses exactly what the real backend refuses — an empty file, and one past
  /// the per-kind ceiling — so the tests exercise the app's failure handling
  /// rather than a fake that accepts anything.
  UploadedAttachment uploadAttachment(
    String conversationId,
    PendingAttachment attachment,
  ) {
    _maybeFail();
    conversationById(conversationId);

    final ceiling = switch (attachment.kind) {
      MessageKind.image => 10 * 1024 * 1024,
      MessageKind.video => 100 * 1024 * 1024,
      _ => 25 * 1024 * 1024,
    };
    if (attachment.byteSize <= 0 || attachment.byteSize > ceiling) {
      throw const AppError(
        AppErrorKind.server,
        code: 'COMM.ATTACHMENT_TOO_LARGE',
      );
    }

    final objectKey =
        'conversations/$conversationId/${attachment.kind.name}_${++_sequence}';
    // Kept the way real storage would keep it, so a photo sent in a fixture
    // build is still there to open after the sender's temp file is cleaned up.
    _keepVoiceObject(objectKey, attachment.filePath);
    _objectNames[objectKey] = attachment.fileName;

    return UploadedAttachment(
      kind: attachment.kind,
      objectKey: objectKey,
      mimeType: attachment.mimeType,
      byteSize: attachment.byteSize,
      durationMs: attachment.duration?.inMilliseconds,
    );
  }

  /// Original file names, by object key — storage metadata, not message state.
  final _objectNames = <String, String?>{};

  /// One reaction per actor per message, as the server upserts it: a second
  /// emoji **replaces** the first rather than adding to it.
  void react(String conversationId, String messageId, String emoji) {
    _maybeFail();
    _updateMessage(conversationId, messageId, (m) {
      final others = m.reactions.where((r) => !r.mine).toList();
      final existing = others.indexWhere((r) => r.emoji == emoji);
      if (existing >= 0) {
        others[existing] = others[existing]
            .copyWith(count: others[existing].count + 1, mine: true);
        return m.copyWith(reactions: others);
      }
      return m.copyWith(
        reactions: [...others, Reaction(emoji: emoji, count: 1, mine: true)],
      );
    });
  }

  void removeReaction(String conversationId, String messageId, String emoji) {
    _maybeFail();
    _updateMessage(conversationId, messageId, (m) {
      final next = <Reaction>[];
      for (final reaction in m.reactions) {
        if (!reaction.mine || reaction.emoji != emoji) {
          next.add(reaction);
          continue;
        }
        if (reaction.count > 1) {
          next.add(reaction.copyWith(count: reaction.count - 1, mine: false));
        }
      }
      return m.copyWith(reactions: next);
    });
  }

  /// Hidden for this reader only. The row is untouched for everyone else, which
  /// a single-user fixture cannot demonstrate — so it simply disappears here.
  void deleteForMe(String conversationId, String messageId) {
    _maybeFail();
    final messages = _messages[conversationId];
    if (messages == null) return;
    messages.removeWhere((m) => m.id == messageId);
  }

  /// Retracted for everyone. The row stays, and is served without its body or
  /// attachments from now on — exactly what `deletedForAll` does server-side.
  void deleteForEveryone(String conversationId, String messageId) {
    _maybeFail();

    final message = (_messages[conversationId] ?? const <Message>[])
        .where((m) => m.id == messageId)
        .firstOrNull;
    if (message == null) {
      throw const AppError(AppErrorKind.notFound, code: 'COMM.MESSAGE_NOT_FOUND');
    }
    if (!message.isMine) {
      throw const AppError(
        AppErrorKind.forbidden,
        code: 'COMM.NOT_MESSAGE_AUTHOR',
      );
    }

    _updateMessage(conversationId, messageId, (m) => m.copyWith(isDeleted: true));
  }

  /// The author's own text, within 15 minutes -- the server's rule, mirrored.
  void editMessage(String conversationId, String messageId, String body) {
    _maybeFail();
    final message = (_messages[conversationId] ?? const <Message>[]).where((m) => m.id == messageId).firstOrNull;
    if (message == null) {
      throw const AppError(AppErrorKind.notFound, code: 'COMM.MESSAGE_NOT_FOUND');
    }
    if (!message.isMine) {
      throw const AppError(AppErrorKind.forbidden, code: 'COMM.NOT_MESSAGE_AUTHOR');
    }
    _updateMessage(conversationId, messageId, (m) => m.copyWith(body: body, editedAt: DateTime.now()));
  }

  void _updateMessage(
    String conversationId,
    String messageId,
    Message Function(Message) update,
  ) {
    final messages = _messages[conversationId];
    if (messages == null) return;

    final index = messages.indexWhere((m) => m.id == messageId);
    if (index < 0) {
      throw const AppError(AppErrorKind.notFound, code: 'COMM.MESSAGE_NOT_FOUND');
    }
    messages[index] = update(messages[index]);
  }

  StudentGroup group(String conversationId) {
    _maybeFail();
    final group = _groups[conversationId];
    if (group == null) {
      throw const AppError(AppErrorKind.notFound, code: 'group_not_found');
    }
    return group;
  }

  /// Start a call, refusing the forbidden pairing exactly as the backend must (§32).
  ///
  /// The fixture mirrors the real split: starting a call and obtaining a media
  /// credential are two operations, as they are on the server.
  StartedCall startCall({required String conversationId}) {
    _maybeFail();
    final conversation = conversationById(conversationId);

    if (conversation.kind == ConversationKind.adminDirect ||
        conversation.kind == ConversationKind.jawwidSupport) {
      if (!CommunicationPolicy.allowsDirectCall(role, ParticipantRole.admin)) {
        throw const AppError(AppErrorKind.forbidden, code: 'call_not_allowed');
      }
    }

    return StartedCall(
      callId: 'call_${conversationId}_$_sequence',
      roomName: 'jawwid-$conversationId-fixture',
    );
  }

  CallMediaGrant mediaToken({required String callId}) {
    _maybeFail();
    return CallMediaGrant(
      token: 'fake-token',
      serverUrl: 'wss://livekit.invalid',
      roomName: 'jawwid-fixture',
      expiresAt: _now.add(const Duration(minutes: 5)),
    );
  }
}
