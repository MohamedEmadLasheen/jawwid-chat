import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/messages/data/message_search_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/conversation_media_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// Search filters, the date jump and the media / files / links screen.
void main() {
  Message msg(String id, DateTime at, {String body = '', MessageKind kind = MessageKind.text, List<Attachment> attachments = const []}) => Message(
        id: id,
        clientMessageId: id,
        conversationId: 'c1',
        sequence: at.millisecondsSinceEpoch,
        kind: kind,
        body: body,
        attachments: attachments,
        createdAt: at,
        deliveryState: DeliveryState.sent,
      );

  group('shared items', () {
    test('links are found in the text, trailing punctuation dropped, www gets https', () {
      expect(linksIn('see https://a.example/x, and www.b.example. ok'), ['https://a.example/x', 'https://www.b.example']);
      expect(linksIn('no link here'), isEmpty);
    });

    test('each tab keeps only its own kind, and a deleted message is skipped', () {
      final photo = Attachment(id: 'a1', kind: MessageKind.image);
      const video = Attachment(id: 'a2', kind: MessageKind.video);
      const doc = Attachment(id: 'a3', kind: MessageKind.file, fileName: 'sheet.pdf');
      const note = Attachment(id: 'a4', kind: MessageKind.voice);
      final at = DateTime(2026, 12, 1);
      final messages = [
        msg('1', at, kind: MessageKind.image, attachments: [photo, video]),
        msg('2', at, kind: MessageKind.file, attachments: [doc]),
        msg('3', at, kind: MessageKind.voice, attachments: [note]),
        msg('4', at, body: 'look https://x.example'),
        Message(
          id: '5',
          clientMessageId: '5',
          conversationId: 'c1',
          kind: MessageKind.image,
          attachments: [photo],
          createdAt: at,
          deliveryState: DeliveryState.sent,
          isDeleted: true,
        ),
      ];
      expect(sharedItemsOf(SearchKind.media, messages), hasLength(2));
      expect(sharedItemsOf(SearchKind.files, messages).single.attachment!.fileName, 'sheet.pdf');
      expect(sharedItemsOf(SearchKind.voice, messages), hasLength(1));
      expect(sharedItemsOf(SearchKind.links, messages).single.url, 'https://x.example');
    });

    test('grouped by calendar month, newest month first as given', () {
      final items = [
        SharedItem(message: msg('1', DateTime(2026, 12, 20))),
        SharedItem(message: msg('2', DateTime(2026, 12, 2))),
        SharedItem(message: msg('3', DateTime(2026, 11, 30))),
        SharedItem(message: msg('4', DateTime(2025, 12, 5))),
      ];
      final groups = groupByMonth(items);
      expect(groups.map((g) => (g.month.year, g.month.month, g.items.length)), [(2026, 12, 2), (2026, 11, 1), (2025, 12, 1)]);
    });

    test('a day is the local day, as two instants', () {
      final range = searchDayRange(DateTime(2026, 12, 18, 15, 30));
      expect(DateTime.parse(range.since).toLocal(), DateTime(2026, 12, 18));
      expect(DateTime.parse(range.until).toLocal(), DateTime(2026, 12, 19));
    });
  });

  late FakeBackend backend;
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;
  setUp(() {
    backend = FakeBackend(role: UserRole.parent);
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
  });
  tearDown(() {
    recorder.dispose();
    player.dispose();
    backend.dispose();
  });

  Widget app(Widget home, _RecordingSearch search) => ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.parent),
          voiceRecorderProvider.overrideWithValue(recorder),
          voicePlayerProvider.overrideWithValue(player),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
          callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
          messageSearchRepositoryProvider.overrideWithValue(search),
        ],
        child: MaterialApp(
          locale: const Locale('en'),
          theme: JawwidTheme.light(isArabic: false),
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

  testWidgets('a type filter in a chat searches with that kind, with no text typed', (tester) async {
    final id = backend.listConversations().first.id;
    backend.appendIncoming(id, 'hello');
    final search = _RecordingSearch();
    await tester.pumpWidget(app(ChatScreen(conversationId: id, title: 'Jawwid'), search));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Search in chat'));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('search-filter-files')));
    await tester.pumpAndSettle();
    expect(search.inChat.last, (query: '', kind: SearchKind.files, day: null));

    await tester.tap(find.byKey(const ValueKey('search-filter-links')));
    await tester.pumpAndSettle();
    expect(search.inChat.last.kind, SearchKind.links);

    // Back to All with no text: nothing to search for.
    final before = search.inChat.length;
    await tester.tap(find.byKey(const ValueKey('search-filter-all')));
    await tester.pumpAndSettle();
    expect(search.inChat.length, before);
  });

  testWidgets('the calendar jumps to the first message from the picked day', (tester) async {
    final id = backend.listConversations().first.id;
    backend.appendIncoming(id, 'hello');
    final search = _RecordingSearch();
    await tester.pumpWidget(app(ChatScreen(conversationId: id, title: 'Jawwid'), search));
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('Search in chat'));
    await tester.pumpAndSettle();

    await tester.tap(find.byKey(const ValueKey('search-filter-date')));
    await tester.pumpAndSettle();
    await tester.tap(find.text('OK'));
    await tester.pumpAndSettle();

    expect(search.jumps, hasLength(1));
    expect(search.jumps.single.$1, id);
    // Nothing from that day on: a plain notice, no scroll.
    expect(find.text('No messages from that date on'), findsOneWidget);
  });

  testWidgets('search across chats: filters open from the field, and a kind lists messages without text', (tester) async {
    final conv = backend.listConversations().first;
    final photo = backend.appendIncoming(conv.id, 'photo');
    final search = _RecordingSearch(across: [MessageSearchHit(conversationId: conv.id, message: photo)]);
    await tester.pumpWidget(app(const ChatsScreen(), search));
    await tester.pumpAndSettle();

    expect(find.byKey(const ValueKey('search-filter-media')), findsNothing);
    await tester.tap(find.byKey(const ValueKey('chat-search-filters')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('search-filter-media')));
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();

    expect(search.allQueries.last, (query: '', kind: SearchKind.media, day: null));
    expect(find.byKey(ValueKey('hit-${photo.id}')), findsOneWidget);
  });

  testWidgets('the media screen pages a tab from the server and groups it by month', (tester) async {
    const doc = Attachment(id: 'd1', kind: MessageKind.file, fileName: 'worksheet.pdf', byteSize: 2048);
    const old = Attachment(id: 'd2', kind: MessageKind.file, fileName: 'older.pdf');
    final first = MessageSearchPage(
      hits: [msg('m1', DateTime(2026, 12, 3), kind: MessageKind.file, attachments: [doc])],
      nextBefore: '9',
    );
    final second = MessageSearchPage(hits: [msg('m2', DateTime(2026, 10, 9), kind: MessageKind.file, attachments: [old])]);
    final search = _RecordingSearch(pages: [first, second]);
    await tester.pumpWidget(app(const ConversationMediaScreen(conversationId: 'c1'), search));
    await tester.pumpAndSettle();

    // The first tab is photos and videos: empty, and it asked the server for `media`.
    expect(search.inChat.map((c) => c.kind), contains(SearchKind.media));
    await tester.tap(find.text('Files'));
    await tester.pumpAndSettle();
    expect(find.text('worksheet.pdf'), findsOneWidget);
    expect(find.byKey(const ValueKey('media-month-2026-12')), findsOneWidget);

    await tester.tap(find.text('Load older'));
    await tester.pumpAndSettle();
    expect(find.text('older.pdf'), findsOneWidget);
    expect(find.byKey(const ValueKey('media-month-2026-10')), findsOneWidget);
    expect(search.inChat.last.kind, SearchKind.files);
  });
}

typedef _Call = ({String query, SearchKind? kind, DateTime? day});

/// Records what the screens ask for; answers from canned pages.
class _RecordingSearch implements MessageSearchRepository {
  _RecordingSearch({this.across = const [], this.pages = const []});

  final List<MessageSearchHit> across;
  final List<MessageSearchPage> pages;
  final inChat = <_Call>[];
  final allQueries = <_Call>[];
  final jumps = <(String, DateTime)>[];
  var _page = 0;

  @override
  bool get isAvailable => true;

  @override
  Future<MessageSearchPage> searchIn(String conversationId, String query, {String? before, SearchKind? kind, DateTime? day}) async {
    inChat.add((query: query, kind: kind, day: day));
    // The canned pages answer the Files tab only; every other tab is empty.
    if (kind != SearchKind.files || _page >= pages.length) return const MessageSearchPage();
    return pages[_page++];
  }

  @override
  Future<List<MessageSearchHit>> searchAll(String query, {SearchKind? kind, DateTime? day}) async {
    allQueries.add((query: query, kind: kind, day: day));
    return across;
  }

  @override
  Future<String?> firstMessageIdFrom(String conversationId, DateTime day) async {
    jumps.add((conversationId, day));
    return null;
  }
}
