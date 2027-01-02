import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/drafts_controller.dart';
import 'package:jawwid_chat/features/messages/application/staff_writing_tools.dart';
import 'package:jawwid_chat/features/messages/data/draft_store.dart';
import 'package:jawwid_chat/features/messages/data/fake_message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/data/message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// A note draft is saved to the server as a note (`visibility: internal`) and comes back as one after a restart:
/// never as a message to the family. Synthetic data only.
const _c = 'c1';

void main() {
  group('the draft store and the request', () {
    test('the note flag round-trips; an old entry without it is an ordinary draft', () {
      expect(Draft.fromJson(const Draft('x', internal: true).toJson())?.internal, isTrue);
      expect(const Draft('x').toJson().containsKey('internal'), isFalse);
      expect(Draft.fromJson(const {'text': 'x'})?.internal, isFalse);
      expect(const Draft('x', internal: true) == const Draft('x'), isFalse, reason: 'switching to a note is a change to save');
    });

    test('only a note sends visibility; an ordinary draft sends exactly what it always did', () {
      expect(const DraftSaveRequest(text: 'a', internal: true).toWire()['visibility'], 'internal');
      expect(const DraftSaveRequest(text: 'a').toWire().containsKey('visibility'), isFalse);
    });
  });

  group('sync with the server (PD-95)', () {
    late InMemoryDraftStore store;
    late FakeMessageDraftRepository server;
    late FakeBackend backend;
    late ProviderContainer container;

    ProviderContainer open() => ProviderContainer(overrides: [
          draftStoreProvider.overrideWithValue(store),
          messageDraftRepositoryProvider.overrideWithValue(server),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          principalIdProvider.overrideWithValue('me'),
        ]);

    setUp(() {
      store = InMemoryDraftStore();
      server = FakeMessageDraftRepository(viewerId: 'me');
      backend = FakeBackend(role: UserRole.sales);
      container = open();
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

    test('a note draft is saved as internal, and comes back as a note when the chat is opened on a fresh start', () async {
      await ready();
      drafts().set(_c, const Draft('call them back', internal: true));
      await drafts().flush(_c);
      expect(server.all.single.visibility, 'internal');
      expect(mine()?.internal, isTrue);

      // The app is killed and started again with nothing on the device: only the server holds it.
      container.dispose();
      store = InMemoryDraftStore();
      container = open();
      await ready();
      await drafts().resume();
      expect(mine()?.text, 'call them back');
      expect(mine()?.internal, isTrue, reason: 'back as a note, never as a message to the family');
    });

    test('an ordinary draft is saved as before (customer) and comes back ordinary', () async {
      await ready();
      drafts().set(_c, const Draft('hello family'));
      await drafts().flush(_c);
      expect(server.all.single.visibility, 'customer');
      expect(mine()?.internal, isFalse);
    });

    test('turning a saved note back into a message saves it as a message', () async {
      await ready();
      drafts().set(_c, const Draft('x', internal: true));
      await drafts().flush(_c);
      drafts().set(_c, const Draft('x'));
      await drafts().flush(_c);
      expect(server.all.single.visibility, 'customer');
    });

    test('the same note kept on the device only (offline) is still a note when it is saved later', () async {
      await ready();
      server.offline = true;
      drafts().set(_c, const Draft('later', internal: true));
      await drafts().flush(_c);
      await Future<void>.delayed(DraftsController.saveAfter * 2);
      expect(store.saved['me']?[_c]?.internal, isTrue);
      server.offline = false;
      await drafts().resume();
      expect(server.all.single.visibility, 'internal');
    });
  });

  group('inside the chat screen', () {
    late FakeBackend backend;
    late String id;
    late FakeMessageDraftRepository server;
    late InMemoryDraftStore store;
    late Directory scratch;

    setUp(() {
      scratch = Directory.systemTemp.createTempSync('note_draft');
      store = InMemoryDraftStore();
      server = FakeMessageDraftRepository(viewerId: 'me');
    });
    tearDown(() {
      backend.dispose();
      scratch.deleteSync(recursive: true);
    });

    ProviderContainer containerFor(UserRole role, bool offer) {
      backend = FakeBackend(role: role);
      id = backend.listConversations().first.id;
      return ProviderContainer(overrides: [
        currentRoleProvider.overrideWithValue(role),
        principalIdProvider.overrideWithValue('me'),
        staffWritingToolsProvider.overrideWithValue(offer),
        conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        messageDraftRepositoryProvider.overrideWithValue(server),
        draftStoreProvider.overrideWithValue(store),
      ]);
    }

    Widget app(ProviderContainer c, {Locale locale = const Locale('en')}) => UncontrolledProviderScope(
          container: c,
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
            home: ChatScreen(conversationId: id, title: 'Jawwid'),
          ),
        );

    testWidgets('a note typed, the chat closed and opened again: the words are back and the composer is still in note mode', (tester) async {
      final first = containerFor(UserRole.sales, true);
      await tester.pumpWidget(app(first));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      await tester.enterText(find.byType(TextField).last, 'private plan');
      await tester.pump();
      await tester.pumpWidget(const SizedBox());
      await first.read(draftsProvider.notifier).flush(id);
      await tester.pump(const Duration(seconds: 2));
      expect(server.all.single.visibility, 'internal');
      first.dispose();

      // Restart: nothing on the phone, the server holds the draft.
      store = InMemoryDraftStore();
      final second = containerFor(UserRole.sales, true);
      addTearDown(second.dispose);
      await tester.pumpWidget(app(second));
      await tester.pumpAndSettle();
      await second.read(draftsProvider.notifier).resume();
      await tester.pumpAndSettle();
      expect(find.text('private plan'), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-note-flag')), findsOneWidget, reason: 'still visibly a note');
    });

    testWidgets('an ordinary draft opens as an ordinary message box', (tester) async {
      final first = containerFor(UserRole.sales, true);
      addTearDown(first.dispose);
      await tester.pumpWidget(app(first));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, 'hello family');
      await tester.pump();
      await first.read(draftsProvider.notifier).flush(id);
      await tester.pump(const Duration(seconds: 2));
      expect(server.all.single.visibility, 'customer');
      await tester.pumpWidget(const SizedBox());
      await tester.pumpWidget(app(first));
      await tester.pumpAndSettle();
      expect(find.text('hello family'), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-note-flag')), findsNothing);
    });

    testWidgets('a parent and a teacher: drafts are ordinary, no note, and an internal draft never turns their box into one', (tester) async {
      for (final role in [UserRole.parent, UserRole.teacher]) {
        server = FakeMessageDraftRepository(viewerId: 'me');
        store = InMemoryDraftStore();
        final c = containerFor(role, false);
        addTearDown(c.dispose);
        await tester.pumpWidget(app(c));
        await tester.pumpAndSettle();
        await tester.enterText(find.byType(TextField).last, 'plain');
        await tester.pump();
        await c.read(draftsProvider.notifier).flush(id);
        await tester.pump(const Duration(seconds: 2));
        expect(server.all.single.visibility, 'customer', reason: '$role');
        expect(find.byKey(const ValueKey('composer-note-switch')), findsNothing, reason: '$role');
        expect(find.byType(MessageComposer), findsOneWidget);
        await tester.pumpWidget(const SizedBox());
        backend.dispose();
      }
      backend = FakeBackend(role: UserRole.parent);
    });
  });
}
