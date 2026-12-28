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
import 'package:jawwid_chat/features/messages/data/draft_store.dart';
import 'package:jawwid_chat/features/messages/data/fake_message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/data/message_draft_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// PD-94: a finished-but-unsent recording is part of the chat's draft: kept on the server, back after closing the chat.
void main() {
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;
  late FakeBackend backend;
  late FakeMessageDraftRepository server;
  late InMemoryDraftStore store;

  setUp(() {
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
    backend = FakeBackend(role: UserRole.parent);
    server = FakeMessageDraftRepository(viewerId: 'me');
    store = InMemoryDraftStore();
  });
  tearDown(() {
    recorder.dispose();
    player.dispose();
    backend.dispose();
  });

  ProviderContainer containerFor() => ProviderContainer(overrides: [
        voiceRecorderProvider.overrideWithValue(recorder),
        voicePlayerProvider.overrideWithValue(player),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        messageDraftRepositoryProvider.overrideWithValue(server),
        draftStoreProvider.overrideWithValue(store),
        principalIdProvider.overrideWithValue('me'),
      ]);

  Widget app(ProviderContainer container, String id, {bool record = false}) => UncontrolledProviderScope(
        container: container,
        child: MaterialApp(
          theme: JawwidTheme.light(isArabic: false),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [
            L10n.delegate,
            GlobalMaterialLocalizations.delegate,
            GlobalWidgetsLocalizations.delegate,
            GlobalCupertinoLocalizations.delegate,
          ],
          home: ChatScreen(conversationId: id, title: 'Jawwid', startVoiceRecording: record),
        ),
      );

  testWidgets('a recording kept without sending is saved with the draft, and is back when the chat opens again', (tester) async {
    final id = backend.listConversations().first.id;
    final first = containerFor();
    await tester.pumpWidget(app(first, id, record: true));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));
    await tester.tap(find.byIcon(Icons.stop));
    await tester.pump();
    await tester.pump(const Duration(milliseconds: 50));

    // The finished recording is now this chat's draft (on the device at once).
    expect(first.read(draftsProvider).value?[id]?.media?.isVoice, isTrue);
    // Closing the chat saves it to the server without waiting for the timer.
    await tester.pumpWidget(const SizedBox());
    await first.read(draftsProvider.notifier).flush(id);
    await tester.pump();
    expect(server.all.single.media?.isVoice, isTrue);
    first.dispose();

    // Another session of the same account: the recording is above the box, not sent.
    final second = containerFor();
    await tester.pumpWidget(app(second, id));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('composer-draft-media')), findsOneWidget);
    expect(server.sent, isEmpty, reason: 'a draft is never sent by itself');

    // Send sends the draft once; the draft is gone.
    await tester.tap(find.byIcon(Icons.send));
    await tester.pumpAndSettle();
    expect(server.sent, hasLength(1));
    expect(find.byKey(const ValueKey('composer-draft-media')), findsNothing);
    await tester.pumpWidget(const SizedBox());
    second.dispose();
  }, timeout: const Timeout(Duration(seconds: 60)));
}
