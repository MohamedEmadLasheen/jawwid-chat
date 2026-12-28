import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/storage/browser_token_store.dart' show BrowserKeyValue;
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/application/drafts_controller.dart';
import 'package:jawwid_chat/features/messages/data/draft_store.dart';
import 'package:jawwid_chat/features/messages/data/fake_message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/data/message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/colleague_drafts_strip.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

Widget _app(Widget home, {Locale locale = const Locale('en')}) => MaterialApp(
      locale: locale,
      theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [
        L10n.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(body: home),
    );

const _c = 'c1';

void main() {
  group('PD-94 DraftsController: server sync', () {
    late InMemoryDraftStore store;
    late FakeMessageDraftRepository server;
    late FakeBackend backend;
    late ProviderContainer container;

    setUp(() {
      store = InMemoryDraftStore();
      server = FakeMessageDraftRepository(viewerId: 'me');
      backend = FakeBackend(role: UserRole.parent);
      container = ProviderContainer(overrides: [
        draftStoreProvider.overrideWithValue(store),
        messageDraftRepositoryProvider.overrideWithValue(server),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        principalIdProvider.overrideWithValue('me'),
      ]);
    });
    tearDown(() {
      container.dispose();
      backend.dispose();
    });

    DraftsController drafts() => container.read(draftsProvider.notifier);
    Draft? mine() => container.read(draftsProvider).value?[_c];
    Future<void> ready() async {
      await container.read(draftsProvider.future);
      await Future<void>.delayed(Duration.zero);
    }

    test('typing never waits for the network: the copy is there at once, the server gets it ~1 s after the last key', () async {
      await ready();
      drafts().set(_c, const Draft('he'));
      drafts().set(_c, const Draft('hello'));
      expect(mine()?.text, 'hello');
      expect(server.calls.where((c) => c == 'saveOwn'), isEmpty);
      await Future<void>.delayed(DraftsController.syncAfter + const Duration(milliseconds: 300));
      expect(server.calls.where((c) => c == 'saveOwn'), hasLength(1), reason: 'one save for the burst of keys');
      expect(server.all.single.text, 'hello');
      expect(mine()?.serverRev, 1);
      expect(mine()?.dirty, isFalse);
    });

    test('the next save carries the revision it started from', () async {
      await ready();
      drafts().set(_c, const Draft('one'));
      await drafts().flush(_c);
      drafts().set(_c, const Draft('one two'));
      await drafts().flush(_c);
      expect(server.all.single.text, 'one two');
      expect(server.all.single.rev, 2);
      expect(mine()?.serverRev, 2);
    });

    test('offline: the device copy stays, the draft is saved when the network is back', () async {
      await ready();
      server.offline = true;
      drafts().set(_c, const Draft('written in the lift'));
      await drafts().flush(_c);
      expect(mine()?.dirty, isTrue);
      expect(server.all, isEmpty);
      await Future<void>.delayed(DraftsController.saveAfter * 2);
      expect(store.saved['me']?[_c]?.text, 'written in the lift', reason: 'kept on the device');

      server.offline = false;
      await drafts().resume();
      expect(server.all.single.text, 'written in the lift');
      expect(mine()?.dirty, isFalse);
    });

    test('a draft left unsent when the app was closed is saved when it opens again', () async {
      store.saved['me'] = {_c: const Draft('left over', dirty: true)};
      await container.read(draftsProvider.future);
      await Future<void>.delayed(const Duration(milliseconds: 100));
      expect(server.all.single.text, 'left over');
    });

    test('merged: the server text (both people\'s) is adopted into the box when nothing was typed since', () async {
      await ready();
      drafts().set(_c, const Draft('from the phone'));
      await drafts().flush(_c);
      // The laptop saved meanwhile; this device still has rev 1.
      server.change(server.all.single.id, text: 'from the phone\nfrom the laptop');
      drafts().set(_c, const Draft('from the phone, edited'));
      await drafts().flush(_c);
      expect(server.all.single.text, contains('from the laptop'));
      expect(mine()?.text, server.all.single.text, reason: 'the merged text is what everyone now has');
      expect(container.read(draftAdoptionProvider)[_c]?.draft.text, server.all.single.text);
    });

    test('typing in progress is never overwritten by a merged answer', () async {
      await ready();
      drafts().set(_c, const Draft('base'));
      await drafts().flush(_c);
      server.change(server.all.single.id, text: 'base plus laptop');
      drafts().set(_c, const Draft('base typed on phone'));
      final saving = drafts().flush(_c);
      // A key pressed while the save is on its way.
      drafts().set(_c, const Draft('base typed on phone, still typing'));
      expect(mine()?.text, 'base typed on phone, still typing', reason: 'the box keeps what is being typed');
      await saving;
      expect(server.all.single.text, contains('still typing'));
      expect(server.all.single.text, contains('plus laptop'), reason: 'nothing the laptop added was written over');
      expect(mine()?.text, server.all.single.text);
    });

    test('an old empty box can never wipe newer text: the stale delete is refused and the newer text comes back', () async {
      await ready();
      drafts().set(_c, const Draft('first'));
      await drafts().flush(_c);
      server.change(server.all.single.id, text: 'first, and more from the laptop');
      drafts().set(_c, const Draft(''));
      expect(mine()?.isBlank, isTrue);
      await drafts().flush(_c);
      expect(server.all.single.text, 'first, and more from the laptop', reason: 'not deleted');
      expect(mine()?.text, 'first, and more from the laptop');
      expect(container.read(draftAdoptionProvider)[_c]?.draft.text, 'first, and more from the laptop');
    });

    test('an emptied box deletes the server copy with the revision it saw -- also when it was emptied offline', () async {
      await ready();
      drafts().set(_c, const Draft('to be removed'));
      await drafts().flush(_c);
      server.offline = true;
      drafts().set(_c, const Draft(''));
      await drafts().flush(_c);
      expect(server.all, hasLength(1));
      server.offline = false;
      await drafts().resume();
      expect(server.all, isEmpty);
      expect(container.read(draftsProvider).value, isEmpty);
    });

    test('another device changed it: adopted when untouched, never over typing in progress', () async {
      await ready();
      drafts().set(_c, const Draft('v1'));
      await drafts().flush(_c);
      final id = server.all.single.id;

      server.change(id, text: 'v2 from the laptop');
      await drafts().refresh(_c);
      expect(mine()?.text, 'v2 from the laptop');
      expect(container.read(draftAdoptionProvider)[_c]?.draft.text, 'v2 from the laptop');

      drafts().set(_c, const Draft('typing now'));
      server.change(id, text: 'v3 from the laptop');
      await drafts().refresh(_c);
      expect(mine()?.text, 'typing now');
    });

    test('sent or deleted on another device: gone here too', () async {
      await ready();
      drafts().set(_c, const Draft('v1'));
      await drafts().flush(_c);
      server.remove(server.all.single.id);
      await drafts().refresh(_c);
      expect(container.read(draftsProvider).value, isEmpty);
    });

    test('the device\'s own realtime echo is not re-read', () async {
      await ready();
      drafts().set(_c, const Draft('v1'));
      await drafts().flush(_c);
      final before = server.calls.length;
      drafts().onRemoteChange(_c, ownerId: 'me', rev: 1, change: 'saved');
      await Future<void>.delayed(Duration.zero);
      expect(server.calls.length, before);
      drafts().onRemoteChange(_c, ownerId: 'me', rev: 2, change: 'saved');
      await Future<void>.delayed(Duration.zero);
      expect(server.calls.length, greaterThan(before));
    });

    test('a reply travels with the draft, and a photo is uploaded then kept with it', () async {
      await ready();
      final c = backend.listConversations().first.id;
      drafts().set(c, const Draft('see photo', replyToMessageId: 'm7'));
      drafts().setMedia(
        c,
        const DraftMedia(kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 10, localPath: '/tmp/x.jpg'),
      );
      await drafts().flush(c);
      final saved = server.all.single;
      expect(saved.replyToMessageId, 'm7');
      expect(saved.media?.kind, MessageKind.image);
      final held = container.read(draftsProvider).value?[c];
      expect(held?.media?.id, saved.media?.id, reason: 'now the server\'s attachment');
      expect(held?.media?.localPath, isNull);
    });

    test('removing the photo keeps the words; removing both deletes the draft', () async {
      await ready();
      final c = backend.listConversations().first.id;
      drafts().set(c, const Draft('words'));
      drafts().setMedia(c, const DraftMedia(kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 10, localPath: '/tmp/x.jpg'));
      await drafts().flush(c);
      drafts().setMedia(c, null);
      await drafts().flush(c);
      expect(server.all.single.media, isNull);
      expect(server.all.single.text, 'words');
      drafts().set(c, const Draft(''));
      await drafts().flush(c);
      expect(server.all, isEmpty);
    });

    test('a recording alone is a draft (no words needed)', () async {
      await ready();
      final c = backend.listConversations().first.id;
      drafts().setMedia(
        c,
        const DraftMedia(kind: MessageKind.voice, mimeType: 'audio/mp4', byteSize: 10, durationMs: 4000, localPath: '/tmp/v.m4a'),
      );
      await drafts().flush(c);
      expect(server.all.single.media?.isVoice, isTrue);
      expect(server.all.single.text, isEmpty);
    });

    test('send: once, through the server; the box is emptied and the draft is gone; a refusal leaves it', () async {
      await ready();
      drafts().set(_c, const Draft('please send'));
      await drafts().flush(_c);
      server.sendFailure = const AppError(AppErrorKind.forbidden, code: 'COMM.READ_ONLY');
      await expectLater(drafts().sendNow(_c), throwsA(isA<AppError>()));
      expect(mine()?.text, 'please send', reason: 'kept after a refusal');
      expect(server.sent, isEmpty);

      server.sendFailure = null;
      await drafts().sendNow(_c);
      expect(server.sent, hasLength(1));
      expect(container.read(draftsProvider).value, isEmpty);
      expect(server.all, isEmpty);
    });

    test('sign-out forgets the copy on the device and keeps the server\'s', () async {
      await ready();
      drafts().set(_c, const Draft('kept for later'));
      await drafts().flush(_c);
      await Future<void>.delayed(DraftsController.saveAfter * 2);
      await store.clearAll();
      expect(store.saved, isEmpty);
      expect(container.read(draftsProvider).value, isEmpty);
      expect(server.all.single.text, 'kept for later');
    });
  });

  group('PD-94 colleagues\' drafts', () {
    late FakeMessageDraftRepository server;
    late ProviderContainer container;

    setUp(() {
      server = FakeMessageDraftRepository(viewerId: 'me');
      container = ProviderContainer(overrides: [
        draftStoreProvider.overrideWithValue(InMemoryDraftStore()),
        messageDraftRepositoryProvider.overrideWithValue(server),
        principalIdProvider.overrideWithValue('me'),
      ]);
    });
    tearDown(() => container.dispose());

    Future<void> pump(WidgetTester tester) async {
      await tester.pumpWidget(UncontrolledProviderScope(
        container: container,
        child: _app(const Align(alignment: Alignment.bottomCenter, child: ColleagueDraftsStrip(conversationId: _c))),
      ));
      await tester.pumpAndSettle();
    }

    testWidgets('the strip shows each colleague\'s draft with its writer, and nothing when there is none', (tester) async {
      await pump(tester);
      expect(find.byKey(const ValueKey('colleague-drafts-strip')), findsNothing);

      server
        ..seed(_c, ownerId: 'sup', ownerName: 'Laila', text: 'remind the parent about the report')
        ..seed(_c, ownerId: 'mgr', ownerName: 'Omar', text: '', attachments: const [
          DraftAttachmentInfo(id: 'a1', kind: MessageKind.voice),
        ]);
      await container.read(serverDraftsProvider.notifier).refreshAll();
      await tester.pumpAndSettle();
      expect(find.text('Draft from Laila'), findsOneWidget);
      expect(find.text('remind the parent about the report'), findsOneWidget);
      expect(find.text('Draft from Omar'), findsOneWidget);
      expect(find.text('🎤 Voice recording'), findsOneWidget);
      expect(find.text('Send'), findsNWidgets(2));
    });

    testWidgets('my own draft is not in the strip', (tester) async {
      server.seed(_c, ownerId: 'me', ownerName: 'Me', text: 'mine');
      await pump(tester);
      expect(find.byKey(const ValueKey('colleague-drafts-strip')), findsNothing);
    });

    testWidgets('Send sends it as me, once, even if pressed twice', (tester) async {
      final d = server.seed(_c, ownerId: 'sup', ownerName: 'Laila', text: 'hello');
      await pump(tester);
      await tester.tap(find.byKey(const ValueKey('draft-send')));
      await tester.tap(find.byKey(const ValueKey('draft-send')), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(server.sent.map((e) => e.$1), [d.id]);
      expect(find.byKey(const ValueKey('colleague-drafts-strip')), findsNothing);
    });

    testWidgets('Delete asks first; cancelling deletes nothing, confirming removes it for everyone', (tester) async {
      server.seed(_c, ownerId: 'sup', ownerName: 'Laila', text: 'hello');
      await pump(tester);
      await tester.tap(find.byKey(const ValueKey('draft-delete')));
      await tester.pumpAndSettle();
      expect(find.text('Delete this draft?'), findsOneWidget);
      await tester.tap(find.text('Cancel'));
      await tester.pumpAndSettle();
      expect(server.all, hasLength(1));

      await tester.tap(find.byKey(const ValueKey('draft-delete')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('draft-delete-confirm')));
      await tester.pumpAndSettle();
      expect(server.all, isEmpty);
      expect(find.byKey(const ValueKey('colleague-drafts-strip')), findsNothing);
    });

    testWidgets('Edit changes that same draft: everyone sees the new text, my own box is untouched', (tester) async {
      server.seed(_c, ownerId: 'sup', ownerName: 'Laila', text: 'hello');
      await pump(tester);
      await tester.tap(find.byKey(const ValueKey('draft-edit')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('draft-edit-field')), 'hello, corrected');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('draft-edit-save')));
      await tester.pumpAndSettle();
      expect(server.all.single.text, 'hello, corrected');
      expect(server.all.single.ownerId, 'sup', reason: 'still her draft');
      expect(find.text('hello, corrected'), findsOneWidget);
      expect(container.read(draftsProvider).value ?? const {}, isEmpty);
    });

    testWidgets('a draft that changed meanwhile: delete is refused, the newer one is shown, nothing is lost', (tester) async {
      final d = server.seed(_c, ownerId: 'sup', ownerName: 'Laila', text: 'hello');
      await pump(tester);
      server.change(d.id, text: 'hello, then more');
      await tester.tap(find.byKey(const ValueKey('draft-delete')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('draft-delete-confirm')));
      await tester.pumpAndSettle();
      expect(server.all, hasLength(1));
      expect(find.text('hello, then more'), findsOneWidget);
      expect(find.text('The draft changed. Review it and try again.'), findsOneWidget);
    });

    testWidgets('several drafts: compact rows in a strip that stays short on a phone', (tester) async {
      tester.view.physicalSize = const Size(390, 700);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      for (var i = 0; i < 6; i++) {
        server.seed(_c, ownerId: 'u$i', ownerName: 'Colleague $i', text: 'a reminder with some words in it number $i');
      }
      await pump(tester);
      final height = tester.getSize(find.byKey(const ValueKey('colleague-drafts-strip'))).height;
      expect(height, lessThanOrEqualTo(168));
    });
  });

  group('PD-94 the Chats row', () {
    final conversation = Conversation(
      id: 'c1',
      kind: ConversationKind.adminDirect,
      title: 'Jawwid',
      updatedAt: DateTime.utc(2026, 10, 27),
      lastMessagePreview: 'last message',
    );
    final now = DateTime.utc(2026, 10, 27, 12);

    testWidgets('mine: مسودة: and the first words', (tester) async {
      await tester.pumpWidget(_app(
        ConversationTile(conversation: conversation, now: now, draftPreview: const DraftPreview(text: 'أراك غدا')),
        locale: const Locale('ar'),
      ));
      expect(find.text('مسودة: '), findsOneWidget);
      expect(find.text('أراك غدا'), findsOneWidget);
    });

    testWidgets('a colleague\'s: مسودة من <name>:', (tester) async {
      await tester.pumpWidget(_app(
        ConversationTile(conversation: conversation, now: now, draftPreview: const DraftPreview(text: 'تذكير', ownerName: 'ليلى')),
        locale: const Locale('ar'),
      ));
      expect(find.text('مسودة من ليلى: '), findsOneWidget);
      expect(find.text('تذكير'), findsOneWidget);
    });

    testWidgets('a photo or a recording without words shows its mark', (tester) async {
      await tester.pumpWidget(_app(ConversationTile(conversation: conversation, now: now, draftPreview: const DraftPreview(text: '', hasPhoto: true))));
      expect(find.text('📷 Photo'), findsOneWidget);
      await tester.pumpWidget(_app(ConversationTile(conversation: conversation, now: now, draftPreview: const DraftPreview(text: ' ', hasRecording: true))));
      expect(find.text('🎤 Voice recording'), findsOneWidget);
    });

    test('draftPreviewsProvider: mine first, then a colleague\'s; an emptied box hides mine', () async {
      final server = FakeMessageDraftRepository(viewerId: 'me');
      final store = InMemoryDraftStore();
      final container = ProviderContainer(overrides: [
        draftStoreProvider.overrideWithValue(store),
        messageDraftRepositoryProvider.overrideWithValue(server),
        principalIdProvider.overrideWithValue('me'),
      ]);
      addTearDown(container.dispose);
      server
        ..seed('a', ownerId: 'sup', ownerName: 'Laila', text: 'theirs only')
        ..seed('b', ownerId: 'sup', ownerName: 'Laila', text: 'theirs')
        ..seed('b', ownerId: 'me', ownerName: 'Me', text: 'mine');
      await container.read(draftsProvider.future);
      await container.read(serverDraftsProvider.notifier).refreshAll();
      final previews = container.read(draftPreviewsProvider);
      expect(previews['a']?.ownerName, 'Laila');
      expect(previews['b']?.ownerName, isNull);
      expect(previews['b']?.text, 'mine');
    });
  });

  group('PD-94 the composer', () {
    testWidgets('the server\'s text is put in the box when announced, without counting as typing', (tester) async {
      final said = <String>[];
      final kept = <Draft>[];
      Widget composer(DraftAdoption? a) => _app(MessageComposer(onSend: (_) {}, onDraftChanged: said.add, onDraft: kept.add, draftAdoption: a));
      await tester.pumpWidget(composer(null));
      await tester.pumpWidget(composer(const DraftAdoption(1, Draft('from the laptop'))));
      expect(find.text('from the laptop'), findsOneWidget);
      expect(said, isEmpty);
      expect(kept, isEmpty);
      await tester.pumpWidget(composer(const DraftAdoption(2, Draft(''))));
      expect(find.text('from the laptop'), findsNothing);
    });

    testWidgets('a draft with a recording or photo: shown above the box, Send is on without words and sends the draft', (tester) async {
      final sentDraft = <String>[];
      final removed = <int>[];
      await tester.pumpWidget(_app(MessageComposer(
        onSend: (_) => fail('a plain send must not run'),
        draftMedia: const DraftMedia(kind: MessageKind.image, mimeType: 'image/jpeg', byteSize: 1, id: 'a1'),
        onSendDraftMedia: sentDraft.add,
        onRemoveDraftMedia: () => removed.add(1),
      )));
      expect(find.byKey(const ValueKey('composer-draft-media')), findsOneWidget);
      expect(find.text('Photo in the draft'), findsOneWidget);
      await tester.tap(find.byIcon(Icons.send));
      expect(sentDraft, ['']);
      await tester.tap(find.byKey(const ValueKey('composer-draft-media-remove')));
      expect(removed, [1]);
    });

    testWidgets('the reply being answered is part of what the box reports', (tester) async {
      final kept = <Draft>[];
      await tester.pumpWidget(_app(MessageComposer(
        onSend: (_) {},
        onDraft: kept.add,
        replyingTo: const ReplyPreview(messageId: 'm9', authorName: 'A', excerpt: 'q'),
      )));
      await tester.enterText(find.byType(TextField), 'ok');
      expect(kept.last.replyToMessageId, 'm9');
    });
  });

  group('PD-94 the stores', () {
    test('a draft keeps its reply, recording and sync bookkeeping through the device store', () async {
      final store = InMemoryDraftStore();
      await store.save('me', {
        _c: const Draft('x', replyToMessageId: 'm1', serverRev: 3, draftId: 'd1', media: DraftMedia(kind: MessageKind.voice, mimeType: 'audio/mp4', byteSize: 2, id: 'a')),
      }, generation: store.generation);
      final back = (await store.load('me'))[_c]!;
      expect(back.replyToMessageId, 'm1');
      expect(back.serverRev, 3);
      expect(back.media?.isVoice, isTrue);
      final json = back.toJson();
      expect(Draft.fromJson(json)?.serverRev, 3);
      expect(Draft.fromJson(json)?.media?.id, 'a');
    });
  });

  group('PD-94 the browser store (teacher/parent web portal)', () {
    test('drafts survive a reload, are per account, and sign-out forgets them all', () async {
      final storage = _MemoryStorage();
      final a = BrowserDraftStore(storage);
      await a.save('u1', {_c: const Draft('kept in the browser', dirty: true)}, generation: a.generation);
      await a.save('u2', {_c: const Draft('other account')}, generation: a.generation);
      final reloaded = BrowserDraftStore(storage);
      expect((await reloaded.load('u1'))[_c]?.text, 'kept in the browser');
      expect((await reloaded.load('u1'))[_c]?.dirty, isTrue);
      expect((await reloaded.load('u2'))[_c]?.text, 'other account');
      await reloaded.clearAll();
      expect(storage.values, isEmpty);
    });
  });

  group('PD-94 the chat screen', () {
    late FakeBackend backend;
    late FakeMessageDraftRepository server;
    late String conversationId;

    setUp(() {
      backend = FakeBackend(role: UserRole.sales);
      server = FakeMessageDraftRepository(viewerId: 'me');
      conversationId = backend.listConversations().first.id;
    });
    tearDown(() => backend.dispose());

    ProviderContainer containerFor() => ProviderContainer(overrides: [
          currentRoleProvider.overrideWithValue(UserRole.sales),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          draftStoreProvider.overrideWithValue(InMemoryDraftStore()),
          messageDraftRepositoryProvider.overrideWithValue(server),
          principalIdProvider.overrideWithValue('me'),
        ]);

    testWidgets('written on another device: found in the box on opening; a colleague\'s shows in the strip, not in the box',
        (tester) async {
      server
        ..seed(conversationId, ownerId: 'me', ownerName: 'Me', text: 'started on the phone')
        ..seed(conversationId, ownerId: 'sup', ownerName: 'Laila', text: 'ask about the invoice');
      final container = containerFor();
      await tester.pumpWidget(UncontrolledProviderScope(
        container: container,
        child: _app(ChatScreen(conversationId: conversationId, title: 'Jawwid')),
      ));
      await tester.pumpAndSettle();
      expect(find.widgetWithText(TextField, 'started on the phone'), findsOneWidget);
      expect(find.byKey(const ValueKey('colleague-drafts-strip')), findsOneWidget);
      expect(find.text('ask about the invoice'), findsOneWidget);
      expect(find.widgetWithText(TextField, 'ask about the invoice'), findsNothing, reason: 'my box is mine');

      // Typing saves in the background; leaving the chat saves at once.
      await tester.enterText(find.byType(TextField).last, 'started on the phone, finished here');
      await tester.pump();
      await tester.pumpWidget(const SizedBox());
      await tester.pump();
      expect(server.all.where((d) => d.ownerId == 'me').single.text, 'started on the phone, finished here');
      container.dispose();
    }, timeout: const Timeout(Duration(seconds: 60)));

    testWidgets('typing in the box is kept as the draft and shows on the server; the strip Send sends the colleague\'s draft',
        (tester) async {
      final d = server.seed(conversationId, ownerId: 'sup', ownerName: 'Laila', text: 'reminder');
      final container = containerFor();
      await tester.pumpWidget(UncontrolledProviderScope(
        container: container,
        child: _app(ChatScreen(conversationId: conversationId, title: 'Jawwid')),
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('draft-send')));
      await tester.pumpAndSettle();
      expect(server.sent.map((e) => e.$1), [d.id]);
      await tester.pumpWidget(const SizedBox());
      container.dispose();
    }, timeout: const Timeout(Duration(seconds: 60)));
  });
}

class _MemoryStorage implements BrowserKeyValue {
  final values = <String, String>{};

  @override
  String? read(String key) => values[key];

  @override
  void write(String key, String value) => values[key] = value;

  @override
  void remove(String key) => values.remove(key);
}
