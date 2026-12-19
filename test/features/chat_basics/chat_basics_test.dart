import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart' hide Page;
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/date_symbol_data_local.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/http/http_message_repository.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/realtime/call_realtime_client.dart';
import 'package:jawwid_chat/core/realtime/chat_signal.dart';
import 'package:jawwid_chat/core/realtime/realtime_socket.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/design/tokens.dart' show kReadTickColor;
import 'package:jawwid_chat/features/conversations/application/chat_realtime.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/application/chat_activity.dart';
import 'package:jawwid_chat/features/messages/application/chat_typing_channel.dart';
import 'package:jawwid_chat/features/messages/application/messages_controller.dart';
import 'package:jawwid_chat/features/messages/data/typing_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_activity_bubble.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_status_line.dart';
import 'package:jawwid_chat/features/messages/presentation/message_actions.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/features/presence/application/presence.dart';
import 'package:jawwid_chat/features/presence/data/presence_repository.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../messages/fake_voice_devices.dart';

class _Socket implements RealtimeSocket {
  final _frames = StreamController<RealtimeFrame>.broadcast();
  final _states = StreamController<RealtimeSocketState>.broadcast();
  final sent = <String>[];

  @override
  Stream<RealtimeFrame> get frames => _frames.stream;
  @override
  Stream<RealtimeSocketState> get states => _states.stream;
  @override
  Future<void> connect(String token) async {}
  @override
  Future<SubscriptionResult> subscribe(String conversationId) async => const SubscriptionResult(ok: true);
  @override
  Future<void> unsubscribe(String conversationId) async {}
  @override
  void emitToServer(String event, [Object? payload]) => sent.add(event);
  @override
  Future<void> dispose() async {}

  void serverSends(String event, Object? payload) => _frames.add(RealtimeFrame(event, payload));
  void state(RealtimeSocketState s) => _states.add(s);
}

/// A Dio adapter that records requests and answers `{}`.
class _Recorder implements HttpClientAdapter {
  final requests = <RequestOptions>[];
  final bodies = <Object?>[];

  @override
  Future<ResponseBody> fetch(RequestOptions options, Stream<List<int>>? requestStream, Future<void>? cancelFuture) async {
    requests.add(options);
    bodies.add(options.data);
    final body = options.path == '/presence'
        ? jsonEncode({
            'presence': [
              {'actorId': 'a1', 'online': true, 'lastSeenAt': null},
              {'actorId': 'a2', 'online': false, 'lastSeenAt': '2026-12-17T09:41:00.000Z'},
            ],
          })
        : '{}';
    return ResponseBody.fromString(body, 200, headers: {
      Headers.contentTypeHeader: ['application/json'],
    });
  }

  @override
  void close({bool force = false}) {}
}

class _Tokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => 'token';
  @override
  Future<String?> refresh() async => 'token';
  @override
  Future<void> onSessionEnded(AppError error) async {}
}

ApiClient _client(_Recorder rec) {
  final dio = Dio(BaseOptions(baseUrl: 'http://x.test'))..httpClientAdapter = rec;
  return ApiClient(dio: dio, tokens: _Tokens());
}

class _FakeTyping implements TypingRepository {
  final said = <(String, bool, ChatActivity)>[];
  @override
  bool get isAvailable => true;
  @override
  Future<void> typing(String conversationId, bool typing, {ChatActivity activity = ChatActivity.typing}) async =>
      said.add((conversationId, typing, activity));
  @override
  Future<void> setRecording(String conversationId, bool recording) async {}
}

class _FakePresence implements PresenceRepository {
  _FakePresence(this.rows);
  final List<PresenceInfo> rows;
  final asked = <String, List<String>>{};
  @override
  bool get isAvailable => true;
  @override
  Future<List<PresenceInfo>> fetch({
    List<String> staff = const [],
    List<String> teachers = const [],
    List<String> contacts = const [],
  }) async =>
      _record(staff, teachers, contacts);

  List<PresenceInfo> _record(List<String> staff, List<String> teachers, List<String> contacts) {
    asked
      ..['staff'] = staff
      ..['teachers'] = teachers
      ..['contacts'] = contacts;
    return rows;
  }
}

class _Groups implements GroupRepository {
  @override
  Future<StudentGroup> group(String conversationId) async => const StudentGroup(
        conversationId: 'c',
        learner: LearnerRef(id: '', displayName: ''),
        members: [
          GroupMember(id: 'me-id', displayName: 'Me', role: ParticipantRole.teacher, actorKind: 'teacher'),
          GroupMember(id: 'staff-1', displayName: 'Jawwid Management', role: ParticipantRole.admin, actorKind: 'staff'),
        ],
      );
}

Message _msg({bool mine = true, String body = 'hello', DateTime? at, DeliveryState state = DeliveryState.sent}) => Message(
      id: 'm1',
      clientMessageId: 'c1',
      conversationId: 'conv',
      sequence: 1,
      authorId: mine ? 'me' : 'them',
      authorName: 'x',
      authorRole: ParticipantRole.teacher,
      kind: MessageKind.text,
      body: body,
      deliveryState: state,
      createdAt: at ?? DateTime.now().toUtc(),
      isMine: mine,
    );

Widget _app(Widget home, {List<Override> overrides = const [], Locale locale = const Locale('en')}) => ProviderScope(
      overrides: overrides,
      child: MaterialApp(
        locale: locale,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: home,
      ),
    );

void main() {
  setUpAll(() async {
    await initializeDateFormatting('en');
    await initializeDateFormatting('ar');
  });

  final en = lookupL10n(const Locale('en'));
  final ar = lookupL10n(const Locale('ar'));

  group('wire', () {
    test('typing frames carry an activity; absent means typing (old servers)', () {
      expect(decodeTypingSignal('typing.started', {'conversationId': 'c', 'actorId': 'a'})?.activity, ChatActivity.typing);
      expect(
        decodeTypingSignal('typing.started', {'conversationId': 'c', 'actorId': 'a', 'activity': 'recording'})?.activity,
        ChatActivity.recording,
      );
    });

    test('presence.changed decodes; nothing incomplete does', () {
      final p = decodePresenceSignal('presence.changed', {'actorId': 'a', 'state': 'offline', 'lastSeenAt': '2026-12-18T09:41:00.000Z'});
      expect(p?.online, isFalse);
      expect(p?.lastSeenAt, isNotNull);
      expect(decodePresenceSignal('presence.changed', {'state': 'online'}), isNull);
      expect(decodePresenceSignal('typing.started', {'actorId': 'a'}), isNull);
      expect(decodePresenceSignal('presence.changed', {'actorId': 'a', 'state': 'online'})?.online, isTrue);
    });
  });

  group('HTTP', () {
    test('typing carries the activity; recording is renewed until stopped', () async {
      final rec = _Recorder();
      final repo = HttpTypingRepository(client: _client(rec), renewEvery: const Duration(milliseconds: 20));
      await repo.typing('c1', true);
      expect(rec.requests.single.path, '/conversations/c1/typing');
      expect(rec.bodies.single, {'typing': true, 'activity': 'typing'});

      rec.requests.clear();
      rec.bodies.clear();
      await repo.setRecording('c1', true);
      await Future<void>.delayed(const Duration(milliseconds: 90));
      expect(rec.bodies.length, greaterThanOrEqualTo(3), reason: 'renewed while recording');
      expect(rec.bodies.every((b) => (b as Map)['activity'] == 'recording'), isTrue);

      await repo.setRecording('c1', false);
      final after = rec.bodies.length;
      expect((rec.bodies.last as Map)['typing'], false);
      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(rec.bodies.length, after, reason: 'no renewals after stop');
    });

    test('presence is read per actor kind and parsed', () async {
      final rec = _Recorder();
      final rows = await HttpPresenceRepository(client: _client(rec)).fetch(staff: ['s1', 's2'], contacts: ['k1']);
      expect(rec.requests.single.queryParameters, {'staff': 's1,s2', 'contacts': 'k1'});
      expect(rows.first.online, isTrue);
      expect(rows.last.lastSeenAt, isNotNull);
    });

    test('an edit is PATCH /conversations/:id/messages/:messageId { body }', () async {
      // The repository is exercised through the production class.
      final rec = _Recorder();
      final repo = _httpMessages(_client(rec));
      await repo.editMessage(conversationId: 'c1', messageId: 'm9', body: 'fixed');
      expect(rec.requests.single.method, 'PATCH');
      expect(rec.requests.single.path, '/conversations/c1/messages/m9');
      expect(rec.bodies.single, {'body': 'fixed'});
    });
  });

  group('heartbeat', () {
    test('presence.heartbeat is sent on connect and then on every beat; presence.changed is passed on', () async {
      final socket = _Socket();
      final channel = PresenceChannel(socket, heartbeatEvery: const Duration(milliseconds: 30));
      final heard = <PresenceSignal>[];
      channel.signals.listen(heard.add);

      socket.state(RealtimeSocketState.connected);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(socket.sent.where((e) => e == 'presence.heartbeat').length, greaterThanOrEqualTo(3));

      socket.serverSends('presence.changed', {'actorId': 'a', 'state': 'online'});
      await pumpEventQueue();
      expect(heard.single.online, isTrue);

      channel.dispose();
      final n = socket.sent.length;
      await Future<void>.delayed(const Duration(milliseconds: 80));
      expect(socket.sent.length, n, reason: 'a disposed channel stops beating');
    });
  });

  group('lines', () {
    test('typing and recording lines: direct without a name, groups with one', () {
      const typing = ChatActivitySummary(ChatActivity.typing, ['Omar']);
      const recording = ChatActivitySummary(ChatActivity.recording, ['Omar']);
      expect(activityLine(en, typing, direct: true), 'typing…');
      expect(activityLine(en, recording, direct: true), 'recording audio…');
      expect(activityLine(en, typing, direct: false), 'Omar is typing…');
      expect(activityLine(en, recording, direct: false), 'Omar is recording audio…');
      expect(activityLine(ar, typing, direct: true), 'يكتب الآن…');
      expect(activityLine(ar, recording, direct: true), 'يسجّل رسالة صوتية…');
    });

    test('recording wins over typing in one chat', () {
      final now = DateTime.now();
      final s = summarizeActivity([
        ChatActivityEntry(actorId: 'a', name: 'A', activity: ChatActivity.typing, until: now),
        ChatActivityEntry(actorId: 'b', name: 'B', activity: ChatActivity.recording, until: now),
      ]);
      expect(s?.activity, ChatActivity.recording);
      expect(s?.names, ['B']);
      expect(summarizeActivity(const []), isNull);
    });

    test('online / last seen today / yesterday / earlier, in both languages', () {
      final now = DateTime(2026, 12, 18, 12);
      String? line(PresenceInfo? p, [L10n? l]) => presenceLine(l ?? en, p, locale: 'en', now: now);
      expect(line(const PresenceInfo(actorId: 'a', online: true)), 'online');
      expect(line(PresenceInfo(actorId: 'a', online: false, lastSeenAt: DateTime(2026, 12, 18, 9, 41))), 'last seen today at 9:41 AM');
      expect(line(PresenceInfo(actorId: 'a', online: false, lastSeenAt: DateTime(2026, 12, 17, 21, 5))), 'last seen yesterday at 9:05 PM');
      expect(line(PresenceInfo(actorId: 'a', online: false, lastSeenAt: DateTime(2026, 12, 1, 8))), startsWith('last seen 12/1/2026'));
      expect(line(const PresenceInfo(actorId: 'a', online: false)), isNull, reason: 'hidden last seen says nothing');
      expect(line(null), isNull);
      expect(presenceLine(ar, const PresenceInfo(actorId: 'a', online: true), locale: 'ar', now: now), 'متصل الآن');
    });
  });

  group('presence peers', () {
    test('a staff author who is not a member is asked about too (the super admin case)', () async {
      final backend = FakeBackend(role: UserRole.teacher);
      final id = backend.listConversations().first.id;
      final presence = _FakePresence(const []);
      final container = ProviderContainer(overrides: [
        messageRepositoryProvider.overrideWithValue(_BossRepo(backend)),
        conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
        groupRepositoryProvider.overrideWithValue(_Groups()),
        presenceRepositoryProvider.overrideWithValue(presence),
        viewerActorIdProvider.overrideWithValue(() => 'me-id'),
      ]);
      container.listen(messagesControllerProvider(id), (_, _) {});
      container.listen(chatPeersProvider(id), (_, _) {});
      await container.read(messagesControllerProvider(id).notifier).loadInitial();
      final others = container.read(messagesControllerProvider(id)).log.messages.where((m) => !m.isMine && (m.authorId ?? '').isNotEmpty);
      expect(others, isNotEmpty);
      final peers = await container.read(chatPeersProvider(id).future);
      expect(peers.map((p) => p.id), containsAll(['staff-1', 'boss-1']));
      expect(presence.asked['staff'], containsAll(['staff-1', 'boss-1']));
      container.dispose();
      backend.dispose();
    });
  });

  group('ChatActivityNotifier', () {
    test('live per chat, lapses after 8 s without renewal, ignores this account', () async {
      final socket = _Socket();
      final channel = ChatTypingChannel(socket);
      final container = ProviderContainer(overrides: [
        chatTypingChannelProvider.overrideWithValue(channel),
        viewerActorIdProvider.overrideWithValue(() => 'me-id'),
      ]);
      container.listen(chatActivityProvider, (_, _) {});

      socket.serverSends('typing.started', {'conversationId': 'c1', 'actorId': 'me-id', 'displayName': 'Me'});
      socket.serverSends('typing.started', {'conversationId': 'c1', 'actorId': 'a', 'displayName': 'Omar', 'activity': 'recording'});
      await pumpEventQueue();
      final c1 = container.read(chatActivityProvider)['c1'];
      expect(c1?.length, 1);
      expect(summarizeActivity(c1)?.activity, ChatActivity.recording);
      expect(container.read(chatActivityProvider)['c2'], isNull);

      socket.serverSends('typing.stopped', {'conversationId': 'c1', 'actorId': 'a'});
      await pumpEventQueue();
      expect(container.read(chatActivityProvider), isEmpty);

      container.dispose();
      channel.dispose();
    });
  });

  group('ChatActivityNotifier.clear', () {
    test("a person's indicator ends when their message lands, others stay", () async {
      final socket = _Socket();
      final channel = ChatTypingChannel(socket);
      final container = ProviderContainer(overrides: [
        chatTypingChannelProvider.overrideWithValue(channel),
        viewerActorIdProvider.overrideWithValue(() => 'me-id'),
      ]);
      container.listen(chatActivityProvider, (_, _) {});
      socket.serverSends('typing.started', {'conversationId': 'c1', 'actorId': 'a', 'displayName': 'Omar'});
      socket.serverSends('typing.started', {'conversationId': 'c1', 'actorId': 'b', 'displayName': 'Noura'});
      await pumpEventQueue();
      container.read(chatActivityProvider.notifier).clear('c1', 'a');
      expect(container.read(chatActivityProvider)['c1']?.map((e) => e.name), ['Noura']);
      container.read(chatActivityProvider.notifier).clear('c1', 'b');
      expect(container.read(chatActivityProvider), isEmpty);
      container.dispose();
      channel.dispose();
    });
  });

  group('ticks', () {
    testWidgets('sent: one grey tick; delivered: two grey; read: two blue', (tester) async {
      Future<Icon> tick(DeliveryState state) async {
        await tester.pumpWidget(_app(Scaffold(body: MessageBubble(message: _msg(state: state), showAuthor: false))));
        return tester.widget<Icon>(find.byWidgetPredicate((w) => w is Icon && (w.icon == Icons.done || w.icon == Icons.done_all)));
      }

      final sent = await tick(DeliveryState.sent);
      final delivered = await tick(DeliveryState.delivered);
      final read = await tick(DeliveryState.read);
      expect(sent.icon, Icons.done);
      expect(delivered.icon, Icons.done_all);
      expect(read.icon, Icons.done_all);
      expect(read.color, kReadTickColor);
      expect(delivered.color, isNot(kReadTickColor));
      expect(sent.color, delivered.color, reason: 'both grey');
    });

    test('message.status refreshes the open thread: one tick becomes two, then blue, without a reload', () async {
      final backend = FakeBackend(role: UserRole.teacher);
      final socket = _Socket();
      final client = CallRealtimeClient(socket: socket, tokens: _Tokens());
      final repo = _ReceiptsRepo(backend);
      final coordinator = Provider<ChatRealtimeCoordinator>((ref) {
        final c = ChatRealtimeCoordinator(ref, client, listRefreshDebounce: const Duration(milliseconds: 5));
        ref.onDispose(c.dispose);
        c.start();
        return c;
      });
      final id = backend.listConversations().first.id;
      final container = ProviderContainer(overrides: [
        currentRoleProvider.overrideWithValue(UserRole.teacher),
        messageRepositoryProvider.overrideWithValue(repo),
        conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
      ]);
      await client.connect();
      container.read(coordinator);
      container.listen(messagesControllerProvider(id), (_, _) {});
      final controller = container.read(messagesControllerProvider(id).notifier);
      await controller.loadInitial();
      controller.send('assalamu alaykum');
      await pumpEventQueue();
      DeliveryState own() => container.read(messagesControllerProvider(id)).log.messages.lastWhere((m) => m.isMine).deliveryState;
      await controller.refreshLatest();
      expect(own(), DeliveryState.sent);

      repo.state = DeliveryState.delivered;
      socket.serverSends('message.status', {'conversationId': id, 'items': <Object?>[]});
      await pumpEventQueue();
      expect(own(), DeliveryState.delivered);

      repo.state = DeliveryState.read;
      socket.serverSends('message.status', {'conversationId': id, 'items': <Object?>[]});
      await pumpEventQueue();
      expect(own(), DeliveryState.read);

      container.dispose();
      await client.dispose();
      backend.dispose();
    });
  });

  group('edit rules', () {
    test('own text within 15 minutes: offered; later, someone else\'s, deleted, media: not', () {
      final now = DateTime.utc(2026, 12, 18, 10);
      expect(actionsFor(_msg(at: now.subtract(const Duration(minutes: 14))), now: now), contains(MessageAction.edit));
      expect(actionsFor(_msg(at: now.subtract(const Duration(minutes: 16))), now: now), isNot(contains(MessageAction.edit)));
      expect(actionsFor(_msg(mine: false, at: now), now: now), isNot(contains(MessageAction.edit)));
      expect(mayEditMessage(_msg(at: now).copyWith(isDeleted: true), now: now), isFalse);
      expect(mayEditMessage(_msg(at: now, body: ''), now: now), isFalse);
    });

    test('the controller edits optimistically, marks it edited, and rolls back on refusal', () async {
      final backend = FakeBackend(role: UserRole.teacher);
      final id = backend.listConversations().first.id;
      final container = ProviderContainer(overrides: [
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
      ]);
      container.listen(messagesControllerProvider(id), (_, _) {});
      final controller = container.read(messagesControllerProvider(id).notifier);
      await controller.loadInitial();
      controller.send('first words');
      await pumpEventQueue();
      final mine = container.read(messagesControllerProvider(id)).log.messages.lastWhere((m) => m.isMine);
      expect(mine.id, isNotNull);

      final pending = controller.editMessage(mine, 'second words');
      final during = container.read(messagesControllerProvider(id)).log.byServerId(mine.id!);
      expect(during?.body, 'second words');
      expect(during?.editedAt, isNotNull);
      await pending;

      // A message that is not the author's: refused, and the old words come back.
      final theirs = container.read(messagesControllerProvider(id)).log.messages.firstWhere((m) => !m.isMine && m.id != null);
      await expectLater(controller.editMessage(theirs, 'x'), throwsA(isA<AppError>()));
      expect(container.read(messagesControllerProvider(id)).log.byServerId(theirs.id!)?.body, theirs.body);

      container.dispose();
      backend.dispose();
    });
  });

  group('composer edit mode', () {
    testWidgets('banner, text in the field, send saves; cancel leaves; the draft is untouched', (tester) async {
      final saved = <String>[];
      var cancelled = 0;
      final drafts = <String>[];
      EditTarget? editing;
      late StateSetter set;
      await tester.pumpWidget(_app(StatefulBuilder(builder: (context, setState) {
        set = setState;
        return Scaffold(
          body: MessageComposer(
            onSend: (_) => fail('an edit must not post a new message'),
            editing: editing,
            onSaveEdit: (t, body) => saved.add('${t.messageId}:$body'),
            onCancelEdit: () {
              cancelled++;
              set(() => editing = null);
            },
            onDraft: (d) => drafts.add(d.text),
          ),
        );
      })));

      expect(find.byKey(const ValueKey('composer-edit-banner')), findsNothing);
      set(() => editing = const EditTarget(messageId: 'm1', body: 'old words'));
      await tester.pump();
      expect(find.text('Editing message'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'old words'), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'new words');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
      expect(saved, ['m1:new words']);
      expect(drafts, isEmpty, reason: 'edited text is not the chat draft');

      await tester.tap(find.byKey(const ValueKey('composer-edit-cancel')));
      await tester.pump();
      expect(cancelled, 1);
      expect(find.byKey(const ValueKey('composer-edit-banner')), findsNothing);
      expect(find.widgetWithText(TextField, 'old words'), findsNothing);
    });
  });

  group('typing / recording bubble', () {
    testWidgets('typing: three animated dots, the name only in a group', (tester) async {
      const typing = ChatActivitySummary(ChatActivity.typing, ['Omar']);
      await tester.pumpWidget(_app(const Scaffold(body: ChatActivityBubble(summary: typing, showName: true))));
      expect(find.byKey(const ValueKey('chat-activity-dots')), findsOneWidget);
      expect(find.text('Omar'), findsOneWidget);
      expect(find.byIcon(Icons.mic), findsNothing);
      await tester.pump(const Duration(milliseconds: 300)); // it animates without settling or throwing
      await tester.pumpWidget(_app(const Scaffold(body: ChatActivityBubble(summary: typing, showName: false))));
      expect(find.text('Omar'), findsNothing);
      expect(find.byKey(const ValueKey('chat-activity-dots')), findsOneWidget);
    });

    testWidgets('recording: a mic and "Recording…", never the dots', (tester) async {
      const recording = ChatActivitySummary(ChatActivity.recording, ['Omar', 'Noura', 'Dina']);
      await tester.pumpWidget(_app(const Scaffold(body: ChatActivityBubble(summary: recording, showName: true))));
      expect(find.byIcon(Icons.mic), findsOneWidget);
      expect(find.text('Recording…'), findsOneWidget);
      expect(find.text('Omar +2'), findsOneWidget);
      expect(find.byKey(const ValueKey('chat-activity-dots')), findsNothing);
    });
  });

  group('chat list row', () {
    testWidgets('says typing / recording instead of the last message', (tester) async {
      final conversation = Conversation(
        id: 'c',
        kind: ConversationKind.adminDirect,
        title: 'Jawwid Management',
        updatedAt: DateTime(2026, 12, 18),
        lastMessagePreview: 'see you',
      );
      Widget tile(ChatActivitySummary? a) =>
          _app(Scaffold(body: ConversationTile(conversation: conversation, now: DateTime(2026, 12, 18), activity: a)));
      await tester.pumpWidget(tile(null));
      expect(find.text('see you'), findsOneWidget);
      await tester.pumpWidget(tile(const ChatActivitySummary(ChatActivity.typing, ['x'])));
      expect(find.text('typing…'), findsOneWidget);
      expect(find.text('see you'), findsNothing);
      await tester.pumpWidget(tile(const ChatActivitySummary(ChatActivity.recording, ['x'])));
      expect(find.text('recording audio…'), findsOneWidget);
    });
  });

  group('chat header (reproduction: teacher <-> supervision, staff on Admin Web)', () {
    testWidgets('shows online, then typing…, then recording audio…, then last seen, live', (tester) async {
      final backend = FakeBackend(role: UserRole.teacher);
      final socket = _Socket();
      final typingChannel = ChatTypingChannel(socket);
      final presenceChannel = PresenceChannel(socket, heartbeatEvery: const Duration(hours: 1));
      final conversation = backend.listConversations().firstWhere((c) => c.kind.isDirect);

      await tester.pumpWidget(_app(
        ChatScreen(
          conversationId: conversation.id,
          title: 'Supervision',
          subtitle: 'Teachers department · private',
          conversation: conversation,
        ),
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.teacher),
          voiceRecorderProvider.overrideWithValue(FakeVoiceRecorder()),
          voicePlayerProvider.overrideWithValue(FakeVoicePlayer()),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          groupRepositoryProvider.overrideWithValue(_Groups()),
          chatTypingChannelProvider.overrideWithValue(typingChannel),
          typingRepositoryProvider.overrideWithValue(_FakeTyping()),
          presenceChannelProvider.overrideWithValue(presenceChannel),
          presenceRepositoryProvider.overrideWithValue(_FakePresence([const PresenceInfo(actorId: 'staff-1', online: true)])),
          viewerActorIdProvider.overrideWithValue(() => 'me-id'),
        ],
      ));
      await tester.pumpAndSettle();
      Finder header() => find.byKey(const ValueKey('chat-header-status'));
      String text() => tester.widget<Text>(find.descendant(of: header(), matching: find.byType(Text))).data ?? '';
      Future<void> deliver() async {
        await tester.pump();
        await tester.pump();
      }

      expect(text(), 'online');

      socket.serverSends('typing.started', {'conversationId': conversation.id, 'actorId': 'staff-1', 'displayName': 'Dina'});
      await deliver();
      expect(text(), 'typing…');
      expect(find.byKey(const ValueKey('chat-activity-dots')), findsOneWidget);
      expect(find.byKey(const ValueKey('chat-activity-name')), findsNothing, reason: 'a chat of two shows no name');

      socket.serverSends('typing.started', {'conversationId': conversation.id, 'actorId': 'staff-1', 'displayName': 'Dina', 'activity': 'recording'});
      await deliver();
      expect(text(), 'recording audio…');
      expect(find.byKey(const ValueKey('chat-activity-recording')), findsOneWidget);
      expect(find.byKey(const ValueKey('chat-activity-dots')), findsNothing);

      socket.serverSends('typing.stopped', {'conversationId': conversation.id, 'actorId': 'staff-1'});
      await deliver();
      expect(text(), 'online');
      expect(find.byKey(const ValueKey('chat-activity-bubble')), findsNothing);

      socket.serverSends('presence.changed', {'actorId': 'staff-1', 'state': 'offline', 'lastSeenAt': DateTime.now().toUtc().toIso8601String()});
      await deliver();
      expect(text(), startsWith('last seen today at'));

      // An indicator that is never renewed lapses by itself.
      socket.serverSends('typing.started', {'conversationId': conversation.id, 'actorId': 'staff-1', 'displayName': 'Dina'});
      await deliver();
      expect(text(), 'typing…');
      await tester.pump(const Duration(seconds: 9));
      expect(text(), startsWith('last seen today at'));

      await tester.pumpWidget(const SizedBox());
      presenceChannel.dispose();
      typingChannel.dispose();
      backend.dispose();
    }, timeout: const Timeout(Duration(seconds: 60)));
  });
}

/// The server's receipts for the author's own messages: whatever [state] says now.
class _ReceiptsRepo extends FakeMessageRepository {
  _ReceiptsRepo(super.backend);
  DeliveryState state = DeliveryState.sent;

  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) async {
    final page = await super.history(conversationId, beforeCursor: beforeCursor, limit: limit);
    return Page(
      items: [for (final m in page.items) m.isMine ? m.copyWith(deliveryState: state) : m],
      nextCursor: page.nextCursor,
      hasMore: page.hasMore,
    );
  }
}

/// History with one message from a person who is not a member (the super admin, role unknown to the app).
class _BossRepo extends FakeMessageRepository {
  _BossRepo(super.backend);

  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) async => Page(
        items: [
          Message(
            id: 'b1',
            clientMessageId: 'cb1',
            conversationId: conversationId,
            sequence: 1,
            authorId: 'boss-1',
            authorName: 'Boss',
            kind: MessageKind.text,
            body: 'hi',
            createdAt: DateTime.utc(2026, 12, 18),
            deliveryState: DeliveryState.sent,
          ),
        ],
      );
}

MessageRepository _httpMessages(ApiClient client) => HttpMessageRepository(client: client, viewerActorId: () => 'me');
