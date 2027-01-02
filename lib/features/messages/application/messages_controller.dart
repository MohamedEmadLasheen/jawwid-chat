import 'dart:async';
import 'dart:io';

import 'package:collection/collection.dart';
import 'package:flutter/foundation.dart' show immutable, kIsWeb, visibleForTesting;
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';

import '../../../app/providers.dart';
import '../../../core/cache/cached_reads.dart';
import '../../../core/data/http/attachment_uploader.dart' show UploadCancel;
import '../../../core/data/repositories.dart';
import '../../../core/data/wire/wire_vocab.dart';
import '../../../core/errors/app_error.dart';
import '../../../core/network/error_mapper.dart';
import '../../../shared/models/message.dart';
import '../../../shared/utils/app_clock.dart';
import '../../stickers/domain/sticker.dart' show Sticker;
import '../data/pending_message_store.dart';
import '../domain/message_log.dart';
import '../domain/outbox.dart';
import 'drafts_controller.dart' show pendingMessageStoreProvider;

/// LD-12 / MG-3: a text the server's content filter refused, handed back for the
/// composer to put in the box again. [seq] is new on every refusal, so the same words
/// refused twice are restored twice.
@immutable
class ContentRefusal {
  const ContentRefusal(this.seq, this.text);

  final int seq;
  final String text;

  @override
  bool operator ==(Object other) => other is ContentRefusal && other.seq == seq && other.text == text;

  @override
  int get hashCode => Object.hash(seq, text);
}

/// Everything the chat screen renders for one conversation.
class MessagesState {
  const MessagesState({
    required this.log,
    this.isLoadingInitial = false,
    this.isLoadingOlder = false,
    this.initialError,
    this.olderError,
    this.isOffline = false,
    this.uploadProgress = const {},
    this.contentRefusal,
  });

  final MessageLog log;

  /// LD-12: the latest text the content filter refused, for the composer. Null if none.
  final ContentRefusal? contentRefusal;

  /// PARENT-017: how far each uploading attachment has gone, 0..1, by client
  /// message id. Absent while it waits or once it is sent.
  final Map<String, double> uploadProgress;
  final bool isLoadingInitial;
  final bool isLoadingOlder;

  /// Failure of the *first* page — the screen shows a full error state.
  final AppError? initialError;

  /// Failure of an *older* page — the screen keeps the messages it has and offers a retry
  /// row at the top, rather than throwing away what the user is reading (§19).
  final AppError? olderError;

  final bool isOffline;

  bool get isEmpty => log.isEmpty && !isLoadingInitial && initialError == null;

  MessagesState copyWith({
    MessageLog? log,
    bool? isLoadingInitial,
    bool? isLoadingOlder,
    AppError? initialError,
    AppError? olderError,
    bool clearInitialError = false,
    bool clearOlderError = false,
    bool? isOffline,
    Map<String, double>? uploadProgress,
    ContentRefusal? contentRefusal,
    bool clearContentRefusal = false,
  }) {
    return MessagesState(
      uploadProgress: uploadProgress ?? this.uploadProgress,
      contentRefusal: clearContentRefusal ? null : (contentRefusal ?? this.contentRefusal),
      log: log ?? this.log,
      isLoadingInitial: isLoadingInitial ?? this.isLoadingInitial,
      isLoadingOlder: isLoadingOlder ?? this.isLoadingOlder,
      initialError: clearInitialError ? null : (initialError ?? this.initialError),
      olderError: clearOlderError ? null : (olderError ?? this.olderError),
      isOffline: isOffline ?? this.isOffline,
    );
  }
}

/// Drives one conversation.
///
/// The send path is the important part. A composed message is:
///
/// 1. given a UUID v4 **once**, which becomes its `client_message_id` forever;
/// 2. echoed into the log immediately as `queued`, so the user sees it without waiting;
/// 3. queued in the [Outbox], which releases only the head of each conversation, preserving
///    order even when the network is flapping;
/// 4. on success, reconciled by client id — the server's copy replaces the echo rather than
///    appearing beside it.
///
/// A retry re-sends the *same* entry, so the server deduplicates rather than creating a
/// second message.
class MessagesController extends Notifier<MessagesState> {
  MessagesController(this.conversationId);

  static const _uuid = Uuid();

  final String conversationId;

  final _outbox = Outbox();

  /// The payload for each queued client id. Held beside the outbox so a retry re-sends the
  /// original body rather than reconstructing it.
  final _pendingBodies = <String, OutgoingMessage>{};

  /// Unsent TEXT, kept on this device per account so it survives the app being killed (see [PendingMessageStore]).
  late PendingMessageStore _pending;
  String? _principal;

  void _persist(OutgoingMessage outgoing, DateTime at) {
    final who = _principal;
    if (who == null || outgoing.kind != MessageKind.text || outgoing.needsUpload || outgoing.body.trim().isEmpty) return;
    unawaited(_pending
        .add(
          who,
          PendingText(
            clientMessageId: outgoing.clientMessageId,
            conversationId: conversationId,
            body: outgoing.body,
            createdAt: at,
            replyToMessageId: outgoing.replyToMessageId,
            mentions: outgoing.mentions,
            internal: outgoing.isInternal,
          ),
        )
        .catchError((Object _) {}));
  }

  void _forget(String clientMessageId) {
    final who = _principal;
    if (who == null) return;
    unawaited(_pending.remove(who, clientMessageId).catchError((Object _) {}));
  }

  Future<void> _restorePending() async {
    final who = _principal;
    if (who == null) return;
    try {
      final saved = await _pending.forConversation(who, conversationId);
      if (!_alive) return;
      for (final p in saved) {
        if (_pendingBodies.containsKey(p.clientMessageId)) continue;
        final echo = Message(
          clientMessageId: p.clientMessageId,
          conversationId: conversationId,
          kind: MessageKind.text,
          body: p.body,
          createdAt: p.createdAt,
          deliveryState: DeliveryState.queued,
          isMine: true,
          isInternal: p.internal,
        );
        _enqueue(
          echo: echo,
          outgoing: OutgoingMessage(
            clientMessageId: p.clientMessageId,
            conversationId: conversationId,
            kind: MessageKind.text,
            body: p.body,
            replyToMessageId: p.replyToMessageId,
            mentions: p.mentions,
            isInternal: p.internal,
          ),
          now: p.createdAt,
        );
      }
    } catch (_) {
      // Never in the way of opening the chat.
    }
  }

  /// Temp recordings still owned by the outbox, so a sent or abandoned voice note
  /// does not leave audio in the cache directory.
  final _pendingVoiceFiles = <String, String>{};

  /// Photos and documents still in flight.
  ///
  /// Tracked separately from [_pendingVoiceFiles] because these files are
  /// **not ours to delete**: a recording lives in our own cache directory, but a
  /// picked photo is the user's, sitting in their library or in a system-owned
  /// staging copy. Deleting it on send is how an app removes a photo the user
  /// still has. So this map exists only so a retry can find the bytes again.
  final _pendingAttachmentFiles = <String, String>{};

  /// PARENT-017: the cancel handle of each upload in flight, by client message id.
  final _uploadCancels = <String, UploadCancel>{};

  Timer? _drainTimer;

  /// LD-12: numbers each [ContentRefusal].
  int _refusals = 0;

  /// Captured at build rather than read through `ref` after an await, which would throw if
  /// the user left the conversation while a request was in flight.
  ///
  /// NOT `late final`: `build()` runs again when the principal changes (below), and a second
  /// assignment to a `late final` throws `LateInitializationError`.
  late MessageRepository _messages;

  @override
  MessagesState build() {
    // THE SESSION BOUNDARY. A conversation can have members from more than one account —
    // a student group holds the parent AND the teacher — so the same conversation id is
    // reachable by two principals in turn on one device. This provider is a family keyed by
    // that id and is not autoDispose, so without this the SECOND principal is handed the
    // first one's loaded log and no refetch ever happens: measured, not assumed, and the
    // messages are not necessarily theirs to read (a message hidden for one member, or one
    // still awaiting approval, is in the other's page).
    //
    // Inline rather than through `SessionScoped`, which is a mixin on AsyncNotifier: this is
    // a plain Notifier whose empty state is a value. Same two steps in the same order —
    // reset to empty, then rebuild.
    ref.listen(principalIdProvider, (previous, next) {
      if (previous == next) return;
      state = MessagesState(log: MessageLog.empty(), isLoadingInitial: true);
      ref.invalidateSelf();
    });

    // Reset EVERYTHING this notifier owns. Riverpod reuses the instance across rebuilds, so
    // anything left here is inherited by the next principal — and the outbox is the dangerous
    // one: an unsent message composed by the previous account must never be retried, and so
    // delivered, as the account that replaced it. Losing an unsent draft is the correct
    // trade.
    _drainTimer?.cancel();
    _drainTimer = null;
    _outbox.clear();
    _pendingBodies.clear();
    _pendingVoiceFiles.clear();
    _pendingAttachmentFiles.clear();

    _messages = ref.read(messageRepositoryProvider);
    _pending = ref.read(pendingMessageStoreProvider);
    _principal = ref.read(principalIdProvider);

    ref.onDispose(() {
      _drainTimer?.cancel();
      _drainTimer = null;
    });

    // Kick the first page off without blocking the first frame; the screen renders its
    // loading state meanwhile.
    scheduleMicrotask(loadInitial);
    // Text typed before the app was killed (or while offline) is sent now: same client ids, so a message that did
    // arrive is not delivered twice.
    scheduleMicrotask(_restorePending);
    return MessagesState(log: MessageLog.empty(), isLoadingInitial: true);
  }

  /// Every async continuation checks this before touching state.
  ///
  /// A conversation can be closed while a page is loading or a send is in flight, and
  /// writing to a disposed notifier throws. This is not hypothetical: it only became
  /// reachable once the transport had real network latency in it.
  bool get _alive => ref.mounted;

  /// True while the log still holds what was read from the phone's own storage and the network has not answered yet.
  bool _fromStorage = false;

  /// What the phone's storage seeded, so the network answer can tell it apart from what arrived since (an older page the person
  /// scrolled to, a live message): only the seeded part is replaced, and the cursor of an older page already loaded is kept.
  Set<String> _seededIds = const {};
  bool _olderWhileSeeded = false;

  Future<void> loadInitial() async {
    // 1.0.5 speed: the newest page this account last received paints at once; the network replaces it behind the bubbles.
    if (state.log.isEmpty) {
      final repo = _messages;
      if (repo is CachedMessageReads) {
        final cached = await (repo as CachedMessageReads).cachedHistory(conversationId);
        if (!_alive) return;
        if (cached != null && cached.items.isNotEmpty && state.log.isEmpty) {
          _fromStorage = true;
          _seededIds = {for (final m in cached.items) if (m.id != null) m.id!};
          state = state.copyWith(
            log: state.log.merge(cached.items, oldestCursor: cached.nextCursor, hasMoreOlder: cached.hasMore),
            isLoadingInitial: false,
          );
        }
      }
    }
    // A thread that already shows messages (sent, queued or failed) is never replaced by a
    // spinner or an error view while it reloads: the bubbles stay and the reload runs behind
    // them. Only an empty thread shows the loading or error state.
    final hasContent = !state.log.isEmpty;
    state = state.copyWith(isLoadingInitial: !hasContent, clearInitialError: true);

    try {
      final page = await _messages.history(conversationId);
      if (!_alive) return;
      // What came from storage is replaced, not merged: a message deleted or hidden since is gone from the server's page, and
      // it must not stay on screen. Messages still on their way (queued, sending, failed) are kept.
      final olderLoaded = _fromStorage && _olderWhileSeeded;
      final base = _fromStorage
          ? MessageLog.empty().merge(state.log.messages.where((m) => m.deliveryState.isLocal || (m.id == null || !_seededIds.contains(m.id))))
          : state.log;
      final keepCursor = olderLoaded;
      final keptCursor = state.log.oldestCursor;
      final keptHasMore = state.log.hasMoreOlder;
      _fromStorage = false;
      _seededIds = const {};
      _olderWhileSeeded = false;
      state = state.copyWith(
        log: base.merge(
          page.items,
          oldestCursor: keepCursor ? keptCursor : page.nextCursor,
          hasMoreOlder: keepCursor ? keptHasMore : page.hasMore,
        ),
        isLoadingInitial: false,
      );
    } catch (error) {
      if (!_alive) return;
      final mapped = ErrorMapper.map(error);
      // The chat can no longer be opened by this account: nothing of it stays on the phone, and nothing stale stays on screen.
      if (mapped.kind == AppErrorKind.forbidden || mapped.kind == AppErrorKind.notFound) {
        final repo = _messages;
        if (repo is CachedMessageReads) unawaited((repo as CachedMessageReads).forgetCached(conversationId));
        if (_fromStorage) {
          _fromStorage = false;
          state = state.copyWith(log: MessageLog.empty().merge(state.log.messages.where((m) => m.deliveryState.isLocal)));
        }
      }
      state = state.copyWith(
        isLoadingInitial: false,
        // With messages on screen a failed reload is "offline", not a replacement of the thread.
        initialError: hasContent ? null : mapped,
        isOffline: hasContent ? mapped.kind == AppErrorKind.network : null,
      );
    }
  }

  /// Load the next page of older messages (§19). The caller preserves scroll position; this
  /// only prepends.
  Future<void> loadOlder() async {
    if (state.isLoadingOlder || !state.log.hasMoreOlder) return;

    state = state.copyWith(isLoadingOlder: true, clearOlderError: true);

    try {
      final page = await _messages.history(
        conversationId,
        beforeCursor: state.log.oldestCursor,
      );
      if (!_alive) return;
      if (_fromStorage) _olderWhileSeeded = true;
      _olderRetries = 0;
      state = state.copyWith(
        log: state.log.merge(
          page.items,
          oldestCursor: page.nextCursor,
          hasMoreOlder: page.hasMore,
        ),
        isLoadingOlder: false,
      );
    } catch (error) {
      if (!_alive) return;
      final mapped = ErrorMapper.map(error);
      state = state.copyWith(
        isLoadingOlder: false,
        olderError: mapped,
      );
      // A dropped connection while the person is at the top of the thread: nothing would ask again (the scroll no longer moves),
      // so try again by itself, a few times, with a growing pause. A person who scrolls away and back asks sooner anyway.
      if (mapped.kind == AppErrorKind.network && _olderRetries < 6) {
        _olderRetries++;
        unawaited(Future<void>.delayed(olderRetryPause * _olderRetries, () {
          if (_alive && state.olderError != null) loadOlder();
        }));
      }
    }
  }

  int _olderRetries = 0;

  /// The pause before the first automatic retry of an older page after a dropped connection (grows with each try).
  @visibleForTesting
  static Duration olderRetryPause = const Duration(seconds: 2);

  /// Compose and enqueue. Returns the client id so a caller can track this message.
  ///
  /// [internal] sends an internal note (staff only, never reaches the family); [asSupervisor] shows the message under the
  /// responsible supervisor's name (PD-61, only where the server offered `speakAs`). A note is always under the own name.
  String send(
    String body, {
    ReplyPreview? replyTo,
    List<MessageMention> mentions = const [],
    bool internal = false,
    bool asSupervisor = false,
  }) {
    final clientMessageId = _uuid.v4();
    // PD-22: the echo's time reads in the account's zone, like the server copy that replaces it.
    final now = AppClock.now();

    // The echo carries no author identity beyond `isMine`. Author name and role are the
    // server's to assert, and own messages never render an author line anyway — so looking
    // up the session here would be coupling for nothing.
    final echo = Message(
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      kind: MessageKind.text,
      body: body,
      createdAt: now,
      // Only ever queued/sending/failed locally — never a server state (cross-platform §2).
      deliveryState: DeliveryState.queued,
      isMine: true,
      replyTo: replyTo,
      mentions: mentions,
      isInternal: internal,
    );

    _enqueue(
      echo: echo,
      outgoing: OutgoingMessage(
        clientMessageId: clientMessageId,
        conversationId: conversationId,
        kind: MessageKind.text,
        body: body,
        replyToMessageId: replyTo?.messageId,
        mentions: mentions,
        isInternal: internal,
        speakAsSupervisor: asSupervisor && !internal,
      ),
      now: now,
    );
    return clientMessageId;
  }

  /// Enqueue a finished recording.
  ///
  /// It takes exactly the path a text message takes — same outbox, same
  /// idempotency key, same ordering, same retry — with one extra step inside
  /// [drain]: the bytes go to storage before the message is sent. Nothing about
  /// voice needs a second send pipeline.
  ///
  /// The echo's attachment points at the *local* file, so the sender can replay
  /// what they just recorded while it is still uploading.
  String sendVoice(PendingVoiceNote note, {ReplyPreview? replyTo, bool internal = false}) {
    final clientMessageId = _uuid.v4();
    final now = AppClock.now();

    final echo = Message(
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      kind: MessageKind.voice,
      createdAt: now,
      deliveryState: DeliveryState.queued,
      isMine: true,
      replyTo: replyTo,
      isInternal: internal,
      attachments: [
        Attachment(
          id: clientMessageId,
          kind: MessageKind.voice,
          url: note.filePath,
          mimeType: note.mimeType,
          byteSize: note.byteSize,
          durationMs: note.duration.inMilliseconds,
        ),
      ],
    );

    _pendingVoiceFiles[clientMessageId] = note.filePath;
    _enqueue(
      echo: echo,
      outgoing: OutgoingMessage(
        clientMessageId: clientMessageId,
        conversationId: conversationId,
        kind: MessageKind.voice,
        replyToMessageId: replyTo?.messageId,
        voiceNote: note,
        isInternal: internal,
      ),
      now: now,
    );
    return clientMessageId;
  }

  /// Enqueue a chosen photo or document.
  ///
  /// Identical to [sendVoice] in every respect that matters — same outbox, same
  /// idempotency key, same ordering, same retry, same upload-then-send step in
  /// [drain]. A photo is not a different kind of sending.
  ///
  /// The echo's attachment points at the **local** file, so the bubble shows the
  /// actual photo while it uploads rather than a grey box.
  String sendAttachment(
    PendingAttachment attachment, {
    String body = '',
    ReplyPreview? replyTo,
    bool internal = false,
  }) {
    final clientMessageId = _uuid.v4();
    final now = AppClock.now();

    final echo = Message(
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      kind: attachment.kind,
      body: body,
      createdAt: now,
      deliveryState: DeliveryState.queued,
      isMine: true,
      replyTo: replyTo,
      isInternal: internal,
      attachments: [
        Attachment(
          id: clientMessageId,
          kind: attachment.kind,
          url: attachment.filePath,
          fileName: attachment.fileName,
          mimeType: attachment.mimeType,
          byteSize: attachment.byteSize,
          durationMs: attachment.duration?.inMilliseconds,
        ),
      ],
    );

    _pendingAttachmentFiles[clientMessageId] = attachment.filePath;
    _enqueue(
      echo: echo,
      outgoing: OutgoingMessage(
        clientMessageId: clientMessageId,
        conversationId: conversationId,
        kind: attachment.kind,
        body: body,
        replyToMessageId: replyTo?.messageId,
        pendingAttachment: attachment,
        isInternal: internal,
      ),
      now: now,
    );
    return clientMessageId;
  }

  /// PD-90: send a ready sticker (library or My stickers) by its id. It takes the ordinary path --
  /// same outbox, idempotency key, order and retry -- with no upload: the server copies the
  /// picture into this conversation and takes its words (which pass the contact shield).
  ///
  /// The echo shows the sticker's own picture while the server's copy is on its way.
  String sendSticker(Sticker sticker, {ReplyPreview? replyTo, bool internal = false}) {
    final clientMessageId = _uuid.v4();
    final now = AppClock.now();

    final echo = Message(
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      kind: MessageKind.image,
      createdAt: now,
      deliveryState: DeliveryState.queued,
      isMine: true,
      isSticker: true,
      replyTo: replyTo,
      isInternal: internal,
      attachments: [
        Attachment(id: clientMessageId, kind: MessageKind.image, url: sticker.url, mimeType: 'image/webp'),
      ],
    );

    _enqueue(
      echo: echo,
      outgoing: OutgoingMessage(
        clientMessageId: clientMessageId,
        conversationId: conversationId,
        kind: MessageKind.image,
        replyToMessageId: replyTo?.messageId,
        stickerId: sticker.id,
        isInternal: internal,
      ),
      now: now,
    );
    return clientMessageId;
  }

  /// PD-90: send a sticker the person just made: the one 512x512 WebP goes up exactly like a photo
  /// (authorize, PUT, then the message), and [words] -- its text, possibly empty -- are checked by
  /// the contact shield on the server. The server also saves it to My stickers.
  ///
  /// PD-90 4/4: [sound] is the optional recording made inside create-your-own. It goes up exactly
  /// like a voice note and rides as the second attachment; the sticker arrives silent with a small
  /// sound mark.
  ///
  /// PD-90 PR 5: [clip] is the converted video of a video sticker (already uploaded; [webp] is then its
  /// still poster). A clip and a recording are never combined.
  String sendCreatedSticker(
    PendingAttachment webp, {
    String words = '',
    PendingVoiceNote? sound,
    UploadedAttachment? clip,
    ReplyPreview? replyTo,
    bool internal = false,
  }) {
    final clientMessageId = _uuid.v4();
    final now = AppClock.now();

    final echo = Message(
      clientMessageId: clientMessageId,
      conversationId: conversationId,
      kind: MessageKind.image,
      body: words,
      createdAt: now,
      deliveryState: DeliveryState.queued,
      isMine: true,
      isSticker: true,
      replyTo: replyTo,
      isInternal: internal,
      attachments: [
        Attachment(
          id: clientMessageId,
          kind: MessageKind.image,
          url: webp.filePath,
          mimeType: webp.mimeType,
          byteSize: webp.byteSize,
        ),
        if (sound != null)
          Attachment(
            id: '$clientMessageId-sound',
            kind: MessageKind.voice,
            url: sound.filePath,
            mimeType: sound.mimeType,
            byteSize: sound.byteSize,
            durationMs: sound.duration.inMilliseconds,
          ),
      ],
    );

    _pendingAttachmentFiles[clientMessageId] = webp.filePath;
    if (sound != null) _pendingVoiceFiles[clientMessageId] = sound.filePath;
    _enqueue(
      echo: echo,
      outgoing: OutgoingMessage(
        clientMessageId: clientMessageId,
        conversationId: conversationId,
        kind: MessageKind.image,
        body: words,
        replyToMessageId: replyTo?.messageId,
        // PD-90 PR 5: a video sticker's clip is already in storage (the screen converted it), so only
        // the poster goes up here; both ride in the one message.
        attachments: [?clip],
        pendingAttachment: webp,
        stickerCreate: true,
        stickerSound: sound,
        isInternal: internal,
      ),
      now: now,
    );
    return clientMessageId;
  }

  void _enqueue({
    required Message echo,
    required OutgoingMessage outgoing,
    required DateTime now,
  }) {
    state = state.copyWith(log: state.log.merge([echo]));

    _outbox.enqueue(
      OutboxEntry(
        clientMessageId: outgoing.clientMessageId,
        conversationId: conversationId,
        enqueuedAt: now,
        carriesUpload: outgoing.needsUpload,
      ),
    );
    _pendingBodies[outgoing.clientMessageId] = outgoing;
    _persist(outgoing, now);

    unawaited(drain());
  }

  /// Release whatever the outbox says is ready, one head per conversation.
  Future<void> drain() async {
    if (!_alive) return;
    final now = DateTime.now();
    final entry = _outbox.nextReady(conversationId, now);
    if (entry == null) {
      _scheduleNextDrain();
      return;
    }

    final outgoing = _pendingBodies[entry.clientMessageId];
    if (outgoing == null) {
      // Nothing to send under this id — drop it rather than spin.
      _outbox.discard(entry.clientMessageId);
      return;
    }

    _outbox.markSending(entry.clientMessageId);
    state = state.copyWith(
      log: state.log.updateOne(
        entry.clientMessageId,
        (m) => m.copyWith(deliveryState: DeliveryState.sending),
      ),
    );

    // A failure while the bytes go to storage says nothing about the API: storage is
    // another host. Only the API's own answer may say "offline" (PARENT-005).
    var uploading = false;
    try {
      var outbound = outgoing;

      // Upload first, then send. Storing the result back into the queue is what
      // makes a retry cheap: the second attempt re-sends an object key instead
      // of pushing the same bytes again.
      // A sticker with a sound has two uploads (the picture, then the sound); every other message
      // has one. Each finished upload is stored back, so a retry only repeats what is left.
      while (outbound.needsUpload) {
        final note = outbound.voiceNote;
        final attachment = outbound.pendingAttachment;
        final sound = outbound.stickerSound;

        uploading = true;
        final cancel = _uploadCancels[entry.clientMessageId] = UploadCancel();
        final UploadedAttachment uploaded;
        try {
          uploaded = attachment != null
              ? await _messages.uploadAttachment(
                  conversationId: conversationId,
                  attachment: attachment,
                  onProgress: (sent, total) => _progress(entry.clientMessageId, sent, total),
                  cancel: cancel,
                  internal: outbound.isInternal,
                )
              : await _messages.uploadVoiceNote(
                  conversationId: conversationId,
                  note: (note ?? sound)!,
                  internal: outbound.isInternal,
                );
        } finally {
          _uploadCancels.remove(entry.clientMessageId);
          if (_alive) _clearProgress(entry.clientMessageId);
        }
        if (!_alive) return;
        uploading = false;
        outbound = outbound.withUploaded(uploaded);
        _pendingBodies[entry.clientMessageId] = outbound;
      }

      // Cancelled or discarded while it uploaded: it never goes out (the user withdrew it).
      if (!_pendingBodies.containsKey(entry.clientMessageId)) return;
      final confirmed = await _messages.send(outbound);

      _outbox.markSent(entry.clientMessageId);
      _pendingBodies.remove(entry.clientMessageId);
      _forget(entry.clientMessageId);
      _discardRecording(entry.clientMessageId);

      if (!_alive) return;
      // Reconciled by client id, so the echo is replaced rather than duplicated.
      state = state.copyWith(log: state.log.merge([confirmed]), isOffline: false);

      unawaited(drain());
    } catch (error) {
      final failure = ErrorMapper.map(error);
      if (!_alive) return;
      // PARENT-017: a cancelled upload was discarded by cancelUpload; nothing failed.
      if (failure.code == AppError.uploadCancelled) return;

      // LD-12 / MG-3: a text the content filter refused leaves the chat -- nobody saw it --
      // and goes back to the composer to be changed. A caption stays on its photo as
      // "Not sent" with the reason (below), to be discarded: the photo is not the composer's.
      if (failure.code == WireErrors.contentNotAllowed && outgoing.kind == MessageKind.text) {
        _outbox.discard(entry.clientMessageId);
        _pendingBodies.remove(entry.clientMessageId);
        _forget(entry.clientMessageId);
        state = state.copyWith(
          log: state.log.removeLocal(entry.clientMessageId),
          contentRefusal: ContentRefusal(++_refusals, outgoing.body),
          isOffline: false,
        );
        unawaited(drain());
        return;
      }

      _outbox.markFailed(
        entry.clientMessageId,
        DateTime.now(),
        // A policy refusal or a validation failure will fail identically forever, so it is
        // parked for an explicit retry instead of being re-attempted (§3). So is an upload
        // that ran out of time: an automatic retry would re-send the whole file at once.
        retryable: failure.isTransient && failure.code != AppError.uploadTimeout,
        failureCode: failure.code,
      );

      state = state.copyWith(
        log: state.log.updateOne(
          entry.clientMessageId,
          (m) => m.copyWith(
            deliveryState: DeliveryState.failed,
            failureCode: failure.code,
          ),
        ),
        isOffline: !uploading && failure.kind == AppErrorKind.network,
      );

      // What waited behind a failure that steps aside goes now (PARENT-005).
      unawaited(drain());
    }
  }

  /// Re-arm the drain for whenever the head's backoff expires.
  void _scheduleNextDrain() {
    _drainTimer?.cancel();
    if (!_alive || _outbox.isEmpty) return;

    // The earliest backoff anywhere in the queue: a failed upload waits beside the
    // messages that stepped past it, not only at the head.
    final notBefore = _outbox.nextRetryAt(conversationId);
    if (notBefore == null) return;

    final delay = notBefore.difference(DateTime.now());
    _drainTimer = Timer(
      delay.isNegative ? Duration.zero : delay,
      () => unawaited(drain()),
    );
  }

  /// LD-12: the composer has put the refused words back; a chat opened later must not.
  void contentRefusalShown() {
    if (!_alive || state.contentRefusal == null) return;
    state = state.copyWith(clearContentRefusal: true);
  }

  /// User-initiated retry. Reuses the same entry and therefore the same client id.
  Future<void> retry(String clientMessageId) async {
    _outbox.retryNow(clientMessageId);
    state = state.copyWith(
      log: state.log.updateOne(
        clientMessageId,
        (m) => m.copyWith(deliveryState: DeliveryState.queued),
      ),
    );
    await drain();
  }

  /// The user abandoned a message that was never sent: it leaves the queue AND the chat
  /// (no "deleted" ghost: nobody else ever saw it), and what waited behind it goes
  /// (PARENT-005).
  /// PARENT-017: stop a sending attachment's upload and take the message back.
  /// Before its upload starts it is simply discarded.
  void cancelUpload(String clientMessageId) {
    _uploadCancels.remove(clientMessageId)?.cancel();
    discard(clientMessageId);
  }

  /// Progress at whole percents only: a 100 MB video must not rebuild the chat
  /// for every 64 KB chunk.
  void _progress(String clientMessageId, int sent, int total) {
    if (!_alive || total <= 0) return;
    final value = (sent * 100 ~/ total) / 100;
    if (state.uploadProgress[clientMessageId] == value) return;
    state = state.copyWith(uploadProgress: {...state.uploadProgress, clientMessageId: value});
  }

  void _clearProgress(String clientMessageId) {
    if (!state.uploadProgress.containsKey(clientMessageId)) return;
    state = state.copyWith(uploadProgress: {...state.uploadProgress}..remove(clientMessageId));
  }

  void discard(String clientMessageId) {
    _outbox.discard(clientMessageId);
    _pendingBodies.remove(clientMessageId);
    _forget(clientMessageId);
    _discardRecording(clientMessageId);
    state = state.copyWith(log: state.log.removeLocal(clientMessageId));
    unawaited(drain());
  }

  /// Called on reconnect. Resyncs from the highest sequence we hold rather than refetching
  /// the whole conversation, which is what §49 and the handoff both ask for.
  ///
  /// It follows the watermark until the server has nothing newer, so a gap longer than one
  /// page is closed in full rather than up to the first page boundary. The bound is a guard
  /// against a server that never stops answering, not an expected limit.
  Future<void> resync() async {
    if (state.log.highestSequence == null) {
      await loadInitial();
      return;
    }

    try {
      for (var page = 0; page < 20; page++) {
        final watermark = state.log.highestSequence;
        if (watermark == null) break;
        final missed = await _messages.since(conversationId, afterSequence: watermark);
        if (!_alive) return;
        state = state.copyWith(log: state.log.merge(missed), isOffline: false);
        final advanced = (state.log.highestSequence ?? watermark) > watermark;
        if (missed.isEmpty || !advanced) break;
      }
      await drain();
    } catch (error) {
      if (!_alive) return;
      state = state.copyWith(
        isOffline: ErrorMapper.map(error).kind == AppErrorKind.network,
      );
    }
  }

  /// A realtime `message.created` for this conversation.
  ///
  /// Events carry no body, so this always asks the server. Usually the new message is above
  /// our watermark and [resync] fetches it. A message APPROVED after being held keeps the seq
  /// it was given when it was sent, which can be BELOW the watermark -- "after my newest"
  /// would never return it -- so that case is fetched from just below its own seq.
  Future<void> onMessageCreated(int? seq) async {
    final watermark = state.log.highestSequence;
    if (seq == null || watermark == null || seq > watermark) {
      await resync();
      return;
    }
    try {
      final arrived = await _messages.since(conversationId, afterSequence: seq - 1);
      if (!_alive) return;
      state = state.copyWith(log: state.log.merge(arrived), isOffline: false);
    } catch (error) {
      if (!_alive) return;
      state = state.copyWith(
        isOffline: ErrorMapper.map(error).kind == AppErrorKind.network,
      );
    }
  }

  /// An EXISTING message changed (deleted, reacted to, approved or rejected), or the
  /// connection came back. Re-read the newest page and let the server's copy win: a change
  /// does not move a seq, so the watermark catch-up alone would never see it.
  Future<void> refreshLatest() async {
    if (state.log.highestSequence == null) {
      await loadInitial();
      return;
    }
    try {
      final page = await _messages.history(conversationId);
      if (!_alive) return;
      state = state.copyWith(log: state.log.merge(page.items), isOffline: false);
    } catch (error) {
      if (!_alive) return;
      state = state.copyWith(
        isOffline: ErrorMapper.map(error).kind == AppErrorKind.network,
      );
    }
  }

  /// A delete or reaction concerns this message: if the thread holds it, re-read exactly that one (it may be far above
  /// the newest page, which [refreshLatest] alone would never reach).
  Future<void> refreshMessageById(String messageId) async {
    final seq = state.log.byServerId(messageId)?.sequence;
    if (seq != null) await refreshMessage(seq);
  }

  /// PD-50: one EXISTING message changed that may sit far above the newest page -- a
  /// lesson card whose make-up was booked, moved or cancelled -- so [refreshLatest]
  /// alone would leave this log's copy stale. Re-read exactly that message through the
  /// ordinary history read (`before=seq+1&limit=1`), which answers only what the reader
  /// may see, and let the server's copy win. Only a message this log already holds is
  /// re-read: one not loaded yet arrives fresh with its page.
  Future<void> refreshMessage(int seq) async {
    if (!state.log.messages.any((m) => m.sequence == seq)) return;
    try {
      final page = await _messages.history(conversationId, beforeCursor: '${seq + 1}', limit: 1);
      if (!_alive) return;
      final changed = page.items.where((m) => m.sequence == seq).toList();
      if (changed.isEmpty) return;
      state = state.copyWith(log: state.log.merge(changed), isOffline: false);
    } catch (error) {
      if (!_alive) return;
      state = state.copyWith(
        isOffline: ErrorMapper.map(error).kind == AppErrorKind.network,
      );
    }
  }

  /// Delete a temp recording the outbox no longer needs.
  ///
  /// Failure is ignored on purpose: an undeleted file in the OS cache directory
  /// is not worth surfacing an error for, and never worth failing a send over.
  void _discardRecording(String clientMessageId) {
    // A picked photo or document is the user's own file. Forget the reference;
    // never delete the bytes.
    _pendingAttachmentFiles.remove(clientMessageId);

    final path = _pendingVoiceFiles.remove(clientMessageId);
    // PD-28: a browser has no file to delete (and records no voice notes, see voice_recorder).
    if (path == null || kIsWeb) return;
    unawaited(
      File(path).delete().catchError((Object _) => File(path)),
    );
  }

  // --- Acting on a message --------------------------------------------------------------
  //
  // All four apply optimistically and roll back on refusal. That is the right
  // trade for this audience: on the networks these parents are on, waiting a
  // round trip before a heart appears reads as a tap that did not register, and
  // every one of these is cheap to undo. The server stays the authority — a
  // rollback is not an error the app hides, it is re-thrown for the screen to
  // announce.

  /// Add or replace the viewer's reaction.
  ///
  /// One reaction per person per message, because that is what the server
  /// stores: reacting again with a different emoji **replaces** the first. The
  /// optimistic update mirrors that upsert rather than inventing a second one.
  Future<void> react(Message message, String emoji) async {
    final messageId = message.id;
    if (messageId == null) return;

    final snapshot = state.log;
    state = state.copyWith(
      log: state.log.updateByServerId(
        messageId,
        (m) => m.copyWith(reactions: _withReaction(m.reactions, emoji)),
      ),
    );

    try {
      await _messages.react(
        conversationId: conversationId,
        messageId: messageId,
        emoji: emoji,
      );
    } catch (error) {
      if (_alive) state = state.copyWith(log: snapshot);
      throw ErrorMapper.map(error);
    }
  }

  /// Take the viewer's reaction back off a message.
  Future<void> removeReaction(Message message, String emoji) async {
    final messageId = message.id;
    if (messageId == null) return;

    final snapshot = state.log;
    state = state.copyWith(
      log: state.log.updateByServerId(
        messageId,
        (m) => m.copyWith(reactions: _withoutReaction(m.reactions, emoji)),
      ),
    );

    try {
      await _messages.removeReaction(
        conversationId: conversationId,
        messageId: messageId,
        emoji: emoji,
      );
    } catch (error) {
      if (_alive) state = state.copyWith(log: snapshot);
      throw ErrorMapper.map(error);
    }
  }

  /// Toggle: react if the viewer has not, replace if they reacted differently,
  /// remove if they tap the one they already chose.
  Future<void> toggleReaction(Message message, String emoji) {
    final mine = message.reactions.where((r) => r.mine).firstOrNull;
    return mine?.emoji == emoji
        ? removeReaction(message, emoji)
        : react(message, emoji);
  }

  /// Hide a message for this user alone.
  ///
  /// A message that never reached the server has no server id — it is still in
  /// the outbox, so deleting it means discarding the queued entry, not calling
  /// an endpoint about a message nobody else has.
  Future<void> deleteForMe(Message message) async {
    final messageId = message.id;
    if (messageId == null) {
      discard(message.clientMessageId);
      return;
    }

    final snapshot = state.log;
    state = state.copyWith(
      log: state.log.updateByServerId(
        messageId,
        (m) => m.copyWith(isDeleted: true),
      ),
    );

    try {
      await _messages.deleteForMe(
        conversationId: conversationId,
        messageId: messageId,
      );
    } catch (error) {
      if (_alive) state = state.copyWith(log: snapshot);
      throw ErrorMapper.map(error);
    }
  }

  /// Retract a message for everyone.
  ///
  /// The server decides: the author may do this only inside a window whose
  /// length is on no DTO this client can read. So a refusal here is a normal
  /// outcome, not a bug — the bubble comes back and the screen says why.
  Future<void> deleteForEveryone(Message message) async {
    final messageId = message.id;
    if (messageId == null) {
      discard(message.clientMessageId);
      return;
    }

    final snapshot = state.log;
    state = state.copyWith(
      log: state.log.updateByServerId(
        messageId,
        (m) => m.copyWith(isDeleted: true),
      ),
    );

    try {
      await _messages.deleteForEveryone(
        conversationId: conversationId,
        messageId: messageId,
      );
    } catch (error) {
      if (_alive) state = state.copyWith(log: snapshot);
      throw ErrorMapper.map(error);
    }
  }

  /// Change the text of one's own message. Optimistic: the bubble shows the new words and "edited" at once; a refusal
  /// (the 15 minutes passed, not the author) puts the old words back and is presented by the caller. Everyone else gets
  /// `message.updated` and re-reads it.
  Future<void> editMessage(Message message, String body) async {
    final messageId = message.id;
    if (messageId == null) return;

    final snapshot = state.log;
    state = state.copyWith(
      log: state.log.updateByServerId(messageId, (m) => m.copyWith(body: body, editedAt: DateTime.now())),
    );

    try {
      await _messages.editMessage(conversationId: conversationId, messageId: messageId, body: body);
    } catch (error) {
      if (_alive) state = state.copyWith(log: snapshot);
      throw ErrorMapper.map(error);
    }
  }

  /// The viewer's reaction, applied as an upsert.
  static List<Reaction> _withReaction(List<Reaction> current, String emoji) {
    // Whatever they had before is gone, because the server replaces it.
    final cleared = _withoutMine(current);

    final index = cleared.indexWhere((r) => r.emoji == emoji);
    if (index < 0) {
      return [...cleared, Reaction(emoji: emoji, count: 1, mine: true)];
    }

    final existing = cleared[index];
    return [
      ...cleared.take(index),
      existing.copyWith(count: existing.count + 1, mine: true),
      ...cleared.skip(index + 1),
    ];
  }

  static List<Reaction> _withoutReaction(List<Reaction> current, String emoji) {
    return [
      for (final reaction in current)
        if (!reaction.mine || reaction.emoji != emoji)
          reaction
        else if (reaction.count > 1)
          reaction.copyWith(count: reaction.count - 1, mine: false),
    ];
  }

  /// Strip the viewer from every reaction, dropping any that was theirs alone.
  static List<Reaction> _withoutMine(List<Reaction> current) {
    return [
      for (final reaction in current)
        if (!reaction.mine)
          reaction
        else if (reaction.count > 1)
          reaction.copyWith(count: reaction.count - 1, mine: false),
    ];
  }

  /// Apply a realtime arrival. Events are signals: the message is merged, and identity by
  /// client id means our own echo coming back is not duplicated.
  void onRealtimeMessage(Message message) {
    if (message.conversationId != conversationId) return;
    state = state.copyWith(log: state.log.merge([message]));
  }
}

final messagesControllerProvider =
    NotifierProvider.family<MessagesController, MessagesState, String>(
  MessagesController.new,
);
