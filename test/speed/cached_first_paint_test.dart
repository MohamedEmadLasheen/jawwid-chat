// 1.0.5 speed regression guard. These are DETERMINISTIC budgets (no wall clock): they fail the build if a screen starts
// waiting for the network again when the phone already has something to show, or if a sent message stops appearing at once.
import 'dart:async';
import 'dart:io';

import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/cache/cached_reads.dart';
import 'package:jawwid_chat/core/cache/snapshot_store.dart';
import 'package:jawwid_chat/core/cache/snapshot_store_io.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/messages/application/drafts_controller.dart' show pendingMessageStoreProvider;
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/data/pending_message_store.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../features/calls/calls_page_fakes.dart';

/// A chat list whose network never answers, with a stored list on the phone.
class _HangingList extends ListConversations implements CachedConversationReads {
  _HangingList(super.items, this.stored);
  final List<Conversation>? stored;
  final network = Completer<List<Conversation>>();
  int networkCalls = 0;

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) {
    networkCalls++;
    return network.future;
  }

  @override
  Future<List<Conversation>?> cachedList({bool includeArchived = false}) async => stored;
}

class _HangingMessages implements MessageRepository, CachedMessageReads {
  _HangingMessages(this.stored);
  final Page<Message>? stored;
  final network = Completer<Page<Message>>();
  final forgotten = <String>[];
  final sends = Completer<Message>();

  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) => network.future;
  @override
  Future<Page<Message>?> cachedHistory(String conversationId) async => stored;
  @override
  Future<void> forgetCached(String conversationId) async => forgotten.add(conversationId);
  @override
  Future<Message> send(OutgoingMessage message) => sends.future;
  @override
  Future<List<Message>> since(String conversationId, {required int afterSequence}) async => const [];
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

/// Like [_HangingMessages], but an OLDER page (a beforeCursor request) answers at once while the newest page is still on its way.
/// Like [_HangingMessages], but the newest page fails (no connection).
class _OfflineMessages extends _HangingMessages {
  _OfflineMessages(super.stored);
  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) =>
      Future.error(const AppError(AppErrorKind.network));
}

/// The first older-page request fails (connection dropped), the next ones answer.
class _OlderFailsOnce extends _HangingMessages {
  _OlderFailsOnce(super.stored);
  int olderCalls = 0;
  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) {
    if (beforeCursor == null) return network.future;
    olderCalls++;
    if (olderCalls == 1) return Future.error(const AppError(AppErrorKind.network));
    return Future.value(Page(items: [_m('z', 0, 'older zero')], hasMore: false));
  }
}

class _OlderAnswers extends _HangingMessages {
  _OlderAnswers(super.stored);
  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) => beforeCursor == null
      ? network.future
      : Future.value(Page(items: [_m('z', 0, 'older zero')], hasMore: false));
}

Message _m(String id, int seq, String body) => Message(
      id: id,
      clientMessageId: 'cm-$id',
      conversationId: 'c1',
      sequence: seq,
      kind: MessageKind.text,
      body: body,
      createdAt: DateTime.utc(2026, 12, 1, 10, seq),
      deliveryState: DeliveryState.delivered,
      isMine: false,
    );

void main() {
  group('the chat list', () {
    test('shows the stored list at once and does not wait for the network', () async {
      final repo = _HangingList(const [], [conv('c1', 'Stored chat')]);
      final c = ProviderContainer(overrides: [
        currentRoleProvider.overrideWithValue(UserRole.teacher),
        conversationRepositoryProvider.overrideWithValue(repo),
      ]);
      addTearDown(c.dispose);
      final sub = c.listen(conversationsControllerProvider, (_, _) {});
      addTearDown(sub.close);

      // The network NEVER answers in this test: the list must still be there.
      final sections = await c.read(conversationsControllerProvider.future).timeout(const Duration(seconds: 2));
      expect(sections.expand((s) => s.conversations).map((x) => x.id), ['c1']);
      await Future<void>.delayed(Duration.zero);
      expect(repo.networkCalls, 1, reason: 'the refresh runs behind the stored list');

      // The answer arrives: it replaces the stored list quietly.
      repo.network.complete([conv('c1', 'Stored chat'), conv('c2', 'New chat')]);
      await Future<void>.delayed(const Duration(milliseconds: 20));
      final after = c.read(conversationsControllerProvider).requireValue;
      expect(after.expand((s) => s.conversations).map((x) => x.id).toSet(), {'c1', 'c2'});
    });

    test('with nothing stored it loads from the network as before', () async {
      final repo = _HangingList([conv('c1', 'A')], null);
      final c = ProviderContainer(overrides: [
        currentRoleProvider.overrideWithValue(UserRole.teacher),
        conversationRepositoryProvider.overrideWithValue(repo),
      ]);
      addTearDown(c.dispose);
      final sub = c.listen(conversationsControllerProvider, (_, _) {});
      addTearDown(sub.close);
      repo.network.complete([conv('c1', 'A')]);
      expect((await c.read(conversationsControllerProvider.future)).expand((s) => s.conversations), isNotEmpty);
    });
  });

  group('a chat', () {
    ProviderContainer open(_HangingMessages repo) => ProviderContainer(overrides: [
          messageRepositoryProvider.overrideWithValue(repo),
          pendingMessageStoreProvider.overrideWithValue(InMemoryPendingMessageStore()),
          principalIdProvider.overrideWithValue('teacher-1'),
        ]);

    test('opens with the stored newest messages and no spinner while the network is silent', () async {
      final repo = _HangingMessages(Page(items: [_m('a', 1, 'old one'), _m('b', 2, 'old two')], hasMore: false));
      final c = open(repo);
      addTearDown(c.dispose);
      final sub = c.listen(messagesControllerProvider('c1'), (_, _) {});
      addTearDown(sub.close);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      final s = c.read(messagesControllerProvider('c1'));
      expect(s.log.messages.map((m) => m.body), ['old one', 'old two']);
      expect(s.isLoadingInitial, isFalse, reason: 'no full-page spinner when the phone has something to show');

      // The network answers WITHOUT message b (deleted since): the stored copy must not linger.
      repo.network.complete(Page(items: [_m('a', 1, 'old one'), _m('c', 3, 'new three')], hasMore: false));
      await Future<void>.delayed(const Duration(milliseconds: 20));
      expect(c.read(messagesControllerProvider('c1')).log.messages.map((m) => m.body), ['old one', 'new three']);
    });

    test('opened from storage with no connection: the stored messages stay, no full-page error', () async {
      final repo = _OfflineMessages(Page(items: [_m('a', 1, 'old one'), _m('b', 2, 'old two')], hasMore: false));
      final c = open(repo);
      addTearDown(c.dispose);
      final sub = c.listen(messagesControllerProvider('c1'), (_, _) {});
      addTearDown(sub.close);
      await Future<void>.delayed(const Duration(milliseconds: 30));
      final s = c.read(messagesControllerProvider('c1'));
      expect(s.log.messages.map((m) => m.body), ['old one', 'old two']);
      expect(s.initialError, isNull, reason: 'an error view would hide the chat the phone can still show');
      expect(s.isOffline, isTrue);
    });

    test('an older page that failed on a dropped connection is asked again by itself', () async {
      MessagesController.olderRetryPause = const Duration(milliseconds: 20);
      addTearDown(() => MessagesController.olderRetryPause = const Duration(seconds: 2));
      final repo = _OlderFailsOnce(Page(items: [_m('a', 1, 'old one')], nextCursor: 'cur-1', hasMore: true));
      final c = open(repo);
      addTearDown(c.dispose);
      final sub = c.listen(messagesControllerProvider('c1'), (_, _) {});
      addTearDown(sub.close);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      await c.read(messagesControllerProvider('c1').notifier).loadOlder();
      expect(c.read(messagesControllerProvider('c1')).olderError, isNotNull);
      await Future<void>.delayed(const Duration(milliseconds: 120));
      final s = c.read(messagesControllerProvider('c1'));
      expect(s.olderError, isNull);
      expect(s.log.messages.map((m) => m.body), ['older zero', 'old one']);
      expect(repo.olderCalls, 2);
    });

    test('an older page loaded while the newest page is still refreshing is not wiped by the answer', () async {
      final repo = _OlderAnswers(Page(items: [_m('a', 1, 'old one'), _m('b', 2, 'old two')], nextCursor: 'cur-1', hasMore: true));
      final c = open(repo);
      addTearDown(c.dispose);
      final sub = c.listen(messagesControllerProvider('c1'), (_, _) {});
      addTearDown(sub.close);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      await c.read(messagesControllerProvider('c1').notifier).loadOlder();
      expect(c.read(messagesControllerProvider('c1')).log.messages.map((m) => m.body), ['older zero', 'old one', 'old two']);

      // The newest page arrives (b deleted since, c new): stored copies are replaced, the older page the person reached stays.
      repo.network.complete(Page(items: [_m('a', 1, 'old one'), _m('c', 3, 'new three')], nextCursor: 'cur-1', hasMore: true));
      await Future<void>.delayed(const Duration(milliseconds: 20));
      final s = c.read(messagesControllerProvider('c1'));
      expect(s.log.messages.map((m) => m.body), ['older zero', 'old one', 'new three']);
      expect(s.log.hasMoreOlder, isFalse, reason: 'the older page said there is nothing before it; the head answer must not reopen that');
    });

    test('my message is on screen at once, queued, before any network answer', () async {
      final repo = _HangingMessages(null);
      final c = open(repo);
      addTearDown(c.dispose);
      final sub = c.listen(messagesControllerProvider('c1'), (_, _) {});
      addTearDown(sub.close);
      repo.network.complete(const Page(items: [], hasMore: false));
      await Future<void>.delayed(const Duration(milliseconds: 10));
      final id = c.read(messagesControllerProvider('c1').notifier).send('Salam');
      // No await: the echo is there in the same turn (0 ms of network).
      final echo = c.read(messagesControllerProvider('c1')).log.byClientId(id);
      expect(echo, isNotNull);
      expect(echo!.deliveryState.isLocal, isTrue);
      expect(echo.body, 'Salam');
    });
  });

  group('the snapshot store', () {
    late Directory dir;
    setUp(() => dir = Directory.systemTemp.createTempSync('snap'));
    tearDown(() => dir.deleteSync(recursive: true));

    test('belongs to one account, forgets on sign-out, prunes chats that are gone', () async {
      final store = FileSnapshotStore(root: () async => dir);
      await store.write('actor-a', 'conversations', '[1]');
      await store.write('actor-a', 'messages_c1', '{}');
      await store.write('actor-a', 'messages_c2', '{}');
      expect(await store.read('actor-a', 'conversations'), '[1]');
      expect(await store.read('actor-b', 'conversations'), isNull, reason: 'another account never reads it');

      await store.retain('actor-a', 'messages_', {'messages_c1'});
      expect(await store.read('actor-a', 'messages_c1'), isNotNull);
      expect(await store.read('actor-a', 'messages_c2'), isNull, reason: 'a chat no longer in the list is dropped');

      await store.clearAll();
      expect(await store.read('actor-a', 'conversations'), isNull, reason: 'sign-out clears everything');
    });

    test('is bounded', () async {
      final store = FileSnapshotStore(root: () async => dir, maxEntries: 5);
      for (var i = 0; i < 12; i++) {
        await store.write('a', 'messages_$i', '{}');
        await Future<void>.delayed(const Duration(milliseconds: 5));
      }
      expect(dir.listSync().whereType<File>().where((f) => f.path.endsWith('.json')).length, lessThanOrEqualTo(5));
    });

    test('memory store round trip', () async {
      final s = MemorySnapshotStore();
      await s.write('a', 'k', 'v');
      expect(await s.read('a', 'k'), 'v');
      expect(await s.read('b', 'k'), isNull);
    });
  });
}
