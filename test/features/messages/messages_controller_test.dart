import 'dart:convert';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/http/attachment_uploader.dart' show UploadCancel;
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_vocab.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/messages/application/drafts_controller.dart' show pendingMessageStoreProvider;
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/data/pending_message_store.dart';
import 'package:jawwid_chat/features/stickers/domain/sticker.dart';
import 'package:jawwid_chat/shared/models/message.dart';

/// A repository that records what it was asked to send and can be told to fail.
class _RecordingMessageRepository implements MessageRepository {
  final sent = <OutgoingMessage>[];
  final history_ = <Message>[];

  AppError? failWith;
  int failuresRemaining = 0;

  /// When set, reading the history fails with this.
  AppError? historyFailure;
  int _sequence = 0;

  /// Every voice note this repository was asked to upload, so a test can prove
  /// a retry did not push the same bytes twice.
  final uploads = <PendingVoiceNote>[];

  /// The `internal` flag of every upload (voice or file), in order: a note's file is authorized as an internal send.
  final uploadInternals = <bool>[];
  AppError? uploadFailure;
  int uploadFailuresRemaining = 0;

  @override
  Future<Page<Message>> history(
    String conversationId, {
    String? beforeCursor,
    int limit = 30,
  }) async {
    final failure = historyFailure;
    if (failure != null) throw failure;
    return Page(items: List.of(history_), hasMore: false);
  }

  @override
  Future<List<Message>> since(
    String conversationId, {
    required int afterSequence,
  }) async =>
      history_.where((m) => (m.sequence ?? 0) > afterSequence).toList();

  @override
  Future<Message> send(OutgoingMessage message) async {
    sent.add(message);

    if (failuresRemaining > 0) {
      failuresRemaining--;
      throw failWith ?? const AppError(AppErrorKind.network);
    }

    // Idempotent: the same client id yields the same server message.
    final existing =
        history_.where((m) => m.clientMessageId == message.clientMessageId);
    if (existing.isNotEmpty) return existing.first;

    final confirmed = Message(
      id: 'srv_${++_sequence}',
      clientMessageId: message.clientMessageId,
      conversationId: message.conversationId,
      sequence: _sequence,
      kind: message.kind,
      body: message.body,
      attachments: [
        for (final a in message.attachments)
          Attachment(
            id: 'att_${a.objectKey}',
            kind: a.kind,
            mimeType: a.mimeType,
            byteSize: a.byteSize,
            durationMs: a.durationMs,
            url: 'https://signed.invalid/${a.objectKey}',
          ),
      ],
      createdAt: DateTime.utc(2026, 9, 5, 12, _sequence),
      deliveryState: DeliveryState.sent,
      isMine: true,
      isInternal: message.isInternal,
    );
    history_.add(confirmed);
    return confirmed;
  }

  @override
  Future<UploadedAttachment> uploadVoiceNote({
    required String conversationId,
    required PendingVoiceNote note,
    bool internal = false,
  }) async {
    uploads.add(note);
    uploadInternals.add(internal);

    if (uploadFailuresRemaining > 0) {
      uploadFailuresRemaining--;
      throw uploadFailure ?? const AppError(AppErrorKind.network);
    }

    return UploadedAttachment(
      kind: MessageKind.voice,
      objectKey: 'conversations/$conversationId/voice_${uploads.length}',
      mimeType: note.mimeType,
      byteSize: note.byteSize,
      durationMs: note.duration.inMilliseconds,
    );
  }

  @override
  Future<UploadedAttachment> uploadAttachment({
    required String conversationId,
    required PendingAttachment attachment,
    void Function(int sent, int total)? onProgress,
    UploadCancel? cancel,
    bool internal = false,
  }) async {
    attachmentUploads.add(attachment);
    uploadInternals.add(internal);
    if (uploadFailuresRemaining > 0) {
      uploadFailuresRemaining--;
      throw uploadFailure ?? const AppError(AppErrorKind.network);
    }

    return UploadedAttachment(
      kind: attachment.kind,
      objectKey:
          'conversations/$conversationId/${attachment.kind.name}_${attachmentUploads.length}',
      mimeType: attachment.mimeType,
      byteSize: attachment.byteSize,
    );
  }

  /// Every photo or document handed to the upload step, in order.
  final attachmentUploads = <PendingAttachment>[];

  @override
  Future<void> react({
    required String conversationId,
    required String messageId,
    required String emoji,
  }) async {
    reactions.add((messageId, emoji));
  }

  @override
  Future<void> removeReaction({
    required String conversationId,
    required String messageId,
    required String emoji,
  }) async {
    reactionRemovals.add((messageId, emoji));
  }

  /// (messageId, emoji) for every reaction added and removed.
  final reactions = <(String, String)>[];
  final reactionRemovals = <(String, String)>[];

  @override
  Future<void> deleteForMe({
    required String conversationId,
    required String messageId,
  }) async {
    deletedForMe.add(messageId);
    if (deleteFailure != null) throw deleteFailure!;
  }

  final edits = <(String, String)>[];
  AppError? editFailure;

  @override
  Future<void> editMessage({
    required String conversationId,
    required String messageId,
    required String body,
  }) async {
    edits.add((messageId, body));
    if (editFailure != null) throw editFailure!;
  }

  @override
  Future<void> deleteForEveryone({
    required String conversationId,
    required String messageId,
  }) async {
    deletedForEveryone.add(messageId);
    if (deleteFailure != null) throw deleteFailure!;
  }

  final deletedForMe = <String>[];
  final deletedForEveryone = <String>[];

  /// Set to make either delete refuse, so the rollback path is reachable.
  AppError? deleteFailure;

  @override
  Future<void> setTyping(String conversationId, {required bool isTyping}) async {}
}

void main() {
  late _RecordingMessageRepository repository;
  late ProviderContainer container;

  setUp(() {
    repository = _RecordingMessageRepository();
    container = ProviderContainer(
      overrides: [messageRepositoryProvider.overrideWithValue(repository)],
    );
  });

  tearDown(() => container.dispose());

  MessagesController controller() =>
      container.read(messagesControllerProvider('c1').notifier);

  MessagesState read() => container.read(messagesControllerProvider('c1'));

  /// Let the microtask queue and any zero-length timers run.
  Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 10));

  group('sending', () {
    test('echoes the message immediately as queued, never as sent', () async {
      final c = controller();
      await settle();

      c.send('السلام عليكم');

      final echo = read().log.messages.single;
      expect(echo.deliveryState.isLocal, isTrue);
      expect(
        echo.deliveryState,
        anyOf(DeliveryState.queued, DeliveryState.sending),
        reason: 'the client may only author queued/sending/failed',
      );
      expect(echo.sequence, isNull, reason: 'ordering is the server\'s to assign');
    });

    test('the confirmed message replaces the echo rather than duplicating it', () async {
      final c = controller();
      await settle();

      c.send('مرحبا');
      await settle();

      expect(read().log.length, 1);
      expect(read().log.messages.single.deliveryState, DeliveryState.sent);
      expect(read().log.messages.single.sequence, 1);
    });

    test('a retry reuses the same client message id', () async {
      final c = controller();
      await settle();

      repository.failuresRemaining = 1;
      final clientId = c.send('مرحبا');
      await settle();

      expect(read().log.byClientId(clientId)?.deliveryState, DeliveryState.failed);

      await c.retry(clientId);
      await settle();

      expect(repository.sent, hasLength(2));
      expect(
        repository.sent.map((m) => m.clientMessageId).toSet(),
        {clientId},
        reason: 'the server must see one id so it can deduplicate',
      );
      expect(read().log.length, 1, reason: 'no duplicate message may appear');
    });

    test('each composed message gets its own id', () async {
      final c = controller();
      await settle();

      final first = c.send('one');
      await settle();
      final second = c.send('two');
      await settle();

      expect(first, isNot(second));
      expect(read().log.length, 2);
    });
  });

  group('internal note with a file, a sticker or a voice note (mgmt chat polish)', () {
    const photo = PendingAttachment(filePath: '/tmp/p.jpg', kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 1200);
    const voice = PendingVoiceNote(filePath: '/tmp/v.m4a', mimeType: 'audio/mp4', byteSize: 900, duration: Duration(seconds: 3));

    test('a file sent in a note is authorized as internal, sent as internal and confirmed as an internal note', () async {
      final c = controller();
      await settle();
      final id = c.sendAttachment(photo, body: 'for the team', internal: true);
      expect(read().log.byClientId(id)?.isInternal, isTrue, reason: 'the echo already looks like a note');
      await settle();
      expect(repository.uploadInternals, [true]);
      expect(repository.sent.single.isInternal, isTrue);
      expect(read().log.byClientId(id)?.isInternal, isTrue);
    });

    test('an ordinary file is not internal: nothing changes for the family path', () async {
      final c = controller();
      await settle();
      c.sendAttachment(photo);
      await settle();
      expect(repository.uploadInternals, [false]);
      expect(repository.sent.single.isInternal, isFalse);
    });

    test('a failed upload of a note file, retried, stays internal (no silent turn into a message)', () async {
      final c = controller();
      await settle();
      repository.uploadFailuresRemaining = 1;
      final id = c.sendAttachment(photo, internal: true);
      await settle();
      expect(read().log.byClientId(id)?.deliveryState, DeliveryState.failed);
      await c.retry(id);
      await settle();
      expect(repository.uploadInternals, [true, true]);
      expect(repository.sent.single.isInternal, isTrue);
    });

    test('a failed send after the upload, retried, is still internal and the file is not uploaded twice', () async {
      final c = controller();
      await settle();
      repository.failuresRemaining = 1;
      final id = c.sendAttachment(photo, internal: true);
      await settle();
      await c.retry(id);
      await settle();
      expect(repository.attachmentUploads, hasLength(1));
      expect(repository.sent.map((m) => m.isInternal), [true, true]);
      expect(repository.sent.map((m) => m.clientMessageId).toSet(), hasLength(1), reason: 'one message, one client id');
    });

    test('a voice note in a note goes internal end to end', () async {
      final c = controller();
      await settle();
      final id = c.sendVoice(voice, internal: true);
      expect(read().log.byClientId(id)?.isInternal, isTrue);
      await settle();
      expect(repository.uploadInternals, [true]);
      expect(repository.sent.single.isInternal, isTrue);
    });

    test('a sticker in a note goes internal; one outside a note does not', () async {
      final c = controller();
      await settle();
      const sticker = Sticker(id: 'stk1', isLibrary: true, thumbUrl: 'https://x.invalid/t', url: 'https://x.invalid/s');
      c.sendSticker(sticker, internal: true);
      c.sendSticker(sticker);
      await settle();
      await settle();
      expect(repository.sent.map((m) => m.isInternal), [true, false]);
    });

    test('a made sticker (picture and sound) in a note authorizes both uploads as internal', () async {
      final c = controller();
      await settle();
      const webp = PendingAttachment(filePath: '/tmp/s.webp', kind: MessageKind.image, mimeType: 'image/webp', byteSize: 500);
      c.sendCreatedSticker(webp, sound: voice, internal: true);
      await settle();
      await settle();
      expect(repository.uploadInternals, [true, true]);
      expect(repository.sent.single.isInternal, isTrue);
    });

    test('the note flag round-trips through what is written to the phone; an old entry without it reads as a message', () {
      final at = DateTime.utc(2026, 12, 1);
      final note = PendingText(clientMessageId: 'a', conversationId: 'c1', body: 'x', createdAt: at, internal: true);
      expect(PendingText.fromJson('a', note.toJson())?.internal, isTrue);
      final plain = PendingText(clientMessageId: 'b', conversationId: 'c1', body: 'x', createdAt: at);
      expect(plain.toJson().containsKey('n'), isFalse);
      expect(PendingText.fromJson('b', plain.toJson())?.internal, isFalse);
    });

    test('a typed note that survives the app being killed is sent as a note, never as a message to the family', () async {
      final store = InMemoryPendingMessageStore();
      final offline = _RecordingMessageRepository()..failuresRemaining = 1000;
      final first = ProviderContainer(overrides: [
        messageRepositoryProvider.overrideWithValue(offline),
        pendingMessageStoreProvider.overrideWithValue(store),
        principalIdProvider.overrideWithValue('staff-1'),
      ]);
      final c1 = first.read(messagesControllerProvider('c1').notifier);
      await settle();
      final id = c1.send('call them back', internal: true);
      await settle();
      expect((await store.forConversation('staff-1', 'c1')).single.internal, isTrue);
      first.dispose();

      final online = _RecordingMessageRepository();
      final second = ProviderContainer(overrides: [
        messageRepositoryProvider.overrideWithValue(online),
        pendingMessageStoreProvider.overrideWithValue(store),
        principalIdProvider.overrideWithValue('staff-1'),
      ]);
      addTearDown(second.dispose);
      second.read(messagesControllerProvider('c1'));
      await settle();
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(online.sent.single.clientMessageId, id);
      expect(online.sent.single.isInternal, isTrue);
    });
  });

  group('an unsent message survives the app being killed (2026-12-04)', () {
    ProviderContainer app(PendingMessageStore store, _RecordingMessageRepository repo, {String? principal = 'parent-1'}) =>
        ProviderContainer(overrides: [
          messageRepositoryProvider.overrideWithValue(repo),
          pendingMessageStoreProvider.overrideWithValue(store),
          principalIdProvider.overrideWithValue(principal),
        ]);

    test('typed offline, the app killed, the app reopened: it is sent once, with the same client id, and forgotten', () async {
      final store = InMemoryPendingMessageStore();
      final offline = _RecordingMessageRepository()..failuresRemaining = 1000;
      var first = app(store, offline);
      final c1 = first.read(messagesControllerProvider('c1').notifier);
      await settle();
      final id = c1.send('Salam, I will be late');
      await settle();
      expect(first.read(messagesControllerProvider('c1')).log.byClientId(id)?.deliveryState, isNot(DeliveryState.sent));
      expect((await store.forConversation('parent-1', 'c1')).map((p) => p.clientMessageId), [id], reason: 'kept on the device');
      first.dispose(); // the app is killed

      final online = _RecordingMessageRepository();
      final second = app(store, online);
      addTearDown(second.dispose);
      second.read(messagesControllerProvider('c1'));
      await settle();
      await Future<void>.delayed(const Duration(milliseconds: 50));

      expect(online.sent.map((m) => m.clientMessageId), [id], reason: 'sent when the app is back, under the SAME client id');
      expect(online.sent.single.body, 'Salam, I will be late');
      expect(second.read(messagesControllerProvider('c1')).log.byClientId(id), isNotNull);
      expect(await store.forConversation('parent-1', 'c1'), isEmpty, reason: 'once confirmed it is forgotten');
    });

    test('its @-mentions survive the kill too: the message still pings the people it named', () async {
      const mention = MessageMention(start: 0, length: 6, actorId: 'staff-9');
      final store = InMemoryPendingMessageStore();
      final offline = _RecordingMessageRepository()..failuresRemaining = 1000;
      final first = app(store, offline);
      final c1 = first.read(messagesControllerProvider('c1').notifier);
      await settle();
      final id = c1.send('@Rehab one more thing', mentions: const [mention]);
      await settle();
      expect((await store.forConversation('parent-1', 'c1')).single.mentions, const [mention]);
      first.dispose();

      final online = _RecordingMessageRepository();
      final second = app(store, online);
      addTearDown(second.dispose);
      second.read(messagesControllerProvider('c1'));
      await settle();
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(online.sent.single.clientMessageId, id);
      expect(online.sent.single.mentions, const [mention]);
    });

    test('what is written to the phone round-trips with its mentions (the real store serializes)', () {
      final text = PendingText(
        clientMessageId: 'k1',
        conversationId: 'c1',
        body: '@Noor hello',
        createdAt: DateTime.utc(2026, 12, 8),
        mentions: const [MessageMention(start: 0, length: 5, actorId: 'a1'), MessageMention(start: 6, length: 5, role: 'supervisor')],
      );
      final back = PendingText.fromJson('k1', jsonDecode(jsonEncode(text.toJson())));
      expect(back?.mentions, text.mentions);
      expect(PendingText.fromJson('k2', {'c': 'c1', 'b': 'old', 't': '2026-12-08T00:00:00Z'})?.mentions, isEmpty, reason: 'a message saved before this change still loads');
    });

    test('a message confirmed in this session is not kept', () async {
      final store = InMemoryPendingMessageStore();
      final c = app(store, _RecordingMessageRepository());
      addTearDown(c.dispose);
      final ctl = c.read(messagesControllerProvider('c1').notifier);
      await settle();
      ctl.send('hello');
      await settle();
      await Future<void>.delayed(const Duration(milliseconds: 50));
      expect(await store.forConversation('parent-1', 'c1'), isEmpty);
    });

    test('a discarded message is forgotten and never comes back', () async {
      final store = InMemoryPendingMessageStore();
      final offline = _RecordingMessageRepository()..failuresRemaining = 1000;
      final c = app(store, offline);
      final ctl = c.read(messagesControllerProvider('c1').notifier);
      await settle();
      final id = ctl.send('never mind');
      await settle();
      ctl.discard(id);
      await settle();
      expect(await store.forConversation('parent-1', 'c1'), isEmpty);
      c.dispose();

      final online = _RecordingMessageRepository();
      final again = app(store, online);
      addTearDown(again.dispose);
      again.read(messagesControllerProvider('c1'));
      await settle();
      expect(online.sent, isEmpty);
    });

    test('another account on the same phone never sends it (kept per account)', () async {
      final store = InMemoryPendingMessageStore();
      final offline = _RecordingMessageRepository()..failuresRemaining = 1000;
      final mine = app(store, offline);
      mine.read(messagesControllerProvider('c1').notifier).send('private to the first account');
      await settle();
      mine.dispose();

      final online = _RecordingMessageRepository();
      final other = app(store, online, principal: 'parent-2');
      addTearDown(other.dispose);
      other.read(messagesControllerProvider('c1'));
      await settle();
      expect(online.sent, isEmpty);
    });

    test('another conversation\'s unsent text is not sent into this one', () async {
      final store = InMemoryPendingMessageStore();
      await store.add('parent-1', PendingText(clientMessageId: 'x1', conversationId: 'c2', body: 'for c2', createdAt: DateTime.utc(2026, 12, 4)));
      final online = _RecordingMessageRepository();
      final c = app(store, online);
      addTearDown(c.dispose);
      c.read(messagesControllerProvider('c1'));
      await settle();
      expect(online.sent, isEmpty);
    });
  });

  group('failure handling', () {
    test('a network failure marks the message failed and flags offline', () async {
      final c = controller();
      await settle();

      repository.failuresRemaining = 1;
      final clientId = c.send('مرحبا');
      await settle();

      expect(read().log.byClientId(clientId)?.deliveryState, DeliveryState.failed);
      expect(read().isOffline, isTrue);
      expect(read().log.byClientId(clientId)?.canRetry, isTrue);
    });

    test('a policy refusal is not retried automatically', () async {
      final c = controller();
      await settle();

      repository.failWith =
          const AppError(AppErrorKind.forbidden, code: 'not_allowed');
      repository.failuresRemaining = 1;

      c.send('مرحبا');
      await settle();
      await settle();

      expect(
        repository.sent,
        hasLength(1),
        reason: 'a forbidden send would fail identically forever',
      );
      expect(read().isOffline, isFalse);
    });

    test('a discarded message is gone: no "deleted" ghost, and what waited behind it goes (PARENT-005)', () async {
      final c = controller();
      await settle();

      repository.failuresRemaining = 1;
      final first = c.send('one');
      await settle();
      // `one` backs off and holds its place; `two` waits behind it.
      final second = c.send('two');
      await settle();
      expect(repository.sent.map((m) => m.body), ['one']);

      c.discard(first);
      await settle();
      expect(read().log.byClientId(first), isNull, reason: 'a never-sent message leaves no bubble');
      expect(read().log.byClientId(second)?.deliveryState, DeliveryState.sent);
      expect(repository.sent.map((m) => m.body), ['one', 'two']);
    });
  });

  group('a failed attachment never holds up the chat (PARENT-005)', () {
    const photo = PendingAttachment(filePath: '/tmp/p.jpg', kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 1200);

    test('a photo whose upload failed steps aside: the text sent after it is delivered', () async {
      final c = controller();
      await settle();

      repository.uploadFailuresRemaining = 1;
      final photoId = c.sendAttachment(photo);
      await settle();
      expect(read().log.byClientId(photoId)?.deliveryState, DeliveryState.failed);

      final textId = c.send('and a text');
      await settle();
      expect(read().log.byClientId(textId)?.deliveryState, DeliveryState.sent);
      expect(repository.sent.map((m) => m.body), ['and a text']);
      // The photo keeps its own Retry.
      expect(read().log.byClientId(photoId)?.canRetry, isTrue);
    });

    test('a photo parked after its upload ran out of time is not re-sent on its own, and does not hold the text', () async {
      final c = controller();
      await settle();

      repository
        ..uploadFailure = const AppError(AppErrorKind.timeout, code: AppError.uploadTimeout)
        ..uploadFailuresRemaining = 1;
      c.sendAttachment(photo);
      await settle();

      final textId = c.send('text');
      await settle();
      await settle();
      expect(read().log.byClientId(textId)?.deliveryState, DeliveryState.sent);
      expect(repository.attachmentUploads, hasLength(1), reason: 'parked: only an explicit retry uploads it again');
    });

    test('discarding the failed photo removes it, and its retry is never scheduled again', () async {
      final c = controller();
      await settle();

      repository.uploadFailuresRemaining = 1;
      final photoId = c.sendAttachment(photo);
      await settle();
      c.discard(photoId);
      await settle();
      expect(read().log.byClientId(photoId), isNull);
      expect(read().log.messages, isEmpty);
    });

    test('storage that cannot be reached is not "offline": the API answered (no banner)', () async {
      final c = controller();
      await settle();

      repository.uploadFailuresRemaining = 1;
      c.sendAttachment(photo);
      await settle();
      expect(read().isOffline, isFalse);
    });
  });

  group('history and resync', () {
    test('a failed reload never replaces a thread that shows messages with an error or a spinner', () async {
      final c = controller();
      await settle();
      repository.failuresRemaining = 1;
      final clientId = c.send('مرحبا');
      await settle();
      expect(read().log.byClientId(clientId)?.deliveryState, DeliveryState.failed);

      repository.historyFailure = const AppError(AppErrorKind.network);
      await c.loadInitial();

      expect(read().initialError, isNull, reason: 'the bubbles stay, an error view must not hide them');
      expect(read().isLoadingInitial, isFalse);
      expect(read().log.byClientId(clientId), isNotNull);
      expect(read().isOffline, isTrue);
    });

    test('an EMPTY thread whose first load fails still shows the error', () async {
      repository.historyFailure = const AppError(AppErrorKind.network);
      controller();
      await settle();
      expect(read().initialError, isNotNull);
    });

    test('loads the first page into the log', () async {
      repository.history_.add(
        Message(
          id: 'srv_seed',
          clientMessageId: 'seed',
          conversationId: 'c1',
          sequence: 1,
          kind: MessageKind.text,
          body: 'أهلا',
          createdAt: DateTime.utc(2026, 9, 5),
          deliveryState: DeliveryState.delivered,
        ),
      );

      controller();
      await settle();

      expect(read().log.length, 1);
      expect(read().isLoadingInitial, isFalse);
    });

    test('resync fetches only what came after the highest known sequence', () async {
      final c = controller();
      await settle();

      c.send('first');
      await settle();

      repository.history_.add(
        Message(
          id: 'srv_new',
          clientMessageId: 'from_other_device',
          conversationId: 'c1',
          sequence: 99,
          kind: MessageKind.text,
          body: 'رسالة جديدة',
          createdAt: DateTime.utc(2026, 9, 5, 13),
          deliveryState: DeliveryState.delivered,
        ),
      );

      await c.resync();

      expect(read().log.length, 2);
      expect(read().log.highestSequence, 99);
    });

    test('a realtime arrival for another conversation is ignored', () async {
      final c = controller();
      await settle();

      c.onRealtimeMessage(
        Message(
          id: 'srv_x',
          clientMessageId: 'elsewhere',
          conversationId: 'OTHER',
          sequence: 5,
          kind: MessageKind.text,
          createdAt: DateTime.utc(2026, 9, 5),
          deliveryState: DeliveryState.delivered,
        ),
      );

      expect(read().log.isEmpty, isTrue);
    });
  });

  // LD-12 / MG-3: the server refuses a text holding a word on its list
  // (COMM.CONTENT_NOT_ALLOWED). The words go back to the person to change.
  group('a text the content filter refuses', () {
    const refused = AppError(AppErrorKind.validation, code: WireErrors.contentNotAllowed);

    test('leaves the chat and comes back as the composer\'s text, never retried', () async {
      final c = controller();
      await settle();

      repository
        ..failWith = refused
        ..failuresRemaining = 1;
      c.send('please change this');
      await settle();

      expect(read().log.isEmpty, isTrue, reason: 'nobody else saw it; no "Not sent" ghost');
      expect(read().contentRefusal?.text, 'please change this');
      await Future<void>.delayed(const Duration(seconds: 3));
      expect(repository.sent, hasLength(1), reason: 'a refusal fails identically on every attempt');
    });

    test('each refusal is new, so the same words refused twice are restored twice', () async {
      final c = controller();
      await settle();

      repository
        ..failWith = refused
        ..failuresRemaining = 2;
      c.send('again');
      await settle();
      final first = read().contentRefusal!;
      c.send('again');
      await settle();
      final second = read().contentRefusal!;
      expect(second.text, 'again');
      expect(second.seq, isNot(first.seq));
    });

    test('a photo whose caption is refused stays as "Not sent" with the reason, to discard', () async {
      const photo = PendingAttachment(filePath: '/tmp/p.jpg', kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 1200);
      final c = controller();
      await settle();

      repository
        ..failWith = refused
        ..failuresRemaining = 1;
      c.sendAttachment(photo, body: 'a caption');
      await settle();

      final bubble = read().log.messages.single;
      expect(bubble.deliveryState, DeliveryState.failed);
      expect(bubble.failureCode, WireErrors.contentNotAllowed);
      expect(read().contentRefusal, isNull);
    });
  });
}
