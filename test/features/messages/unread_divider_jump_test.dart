import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// Opening at the first unread message, the unread bar, the jump-to-latest button, and jumping to a reply's original.
void main() {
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

  Widget app(Widget home) => ProviderScope(
    overrides: [
      currentRoleProvider.overrideWithValue(UserRole.parent),
      voiceRecorderProvider.overrideWithValue(recorder),
      voicePlayerProvider.overrideWithValue(player),
      conversationRepositoryProvider.overrideWithValue(
        FakeConversationRepository(backend),
      ),
      messageRepositoryProvider.overrideWithValue(
        FakeMessageRepository(backend),
      ),
      groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
      callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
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

  testWidgets(
    'opens at the unread bar, not at the bottom, and offers the way down',
    (tester) async {
      final conversation = backend.listConversations().first;
      for (var i = 0; i < 40; i++) {
        backend.appendIncoming(conversation.id, 'read $i');
      }
      for (var i = 0; i < 25; i++) {
        backend.appendIncoming(conversation.id, 'fresh $i');
      }

      await tester.pumpWidget(
        app(
          ChatScreen(
            conversationId: conversation.id,
            title: 'Jawwid',
            conversation: conversation.copyWith(unreadCount: 25),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final bar = find.byKey(const ValueKey('unread-bar'));
      expect(bar, findsOneWidget);
      expect(find.text('25 new messages'), findsOneWidget);
      expect(bar.hitTestable(), findsOneWidget);
      // The newest message is below the fold, and the button says how many are waiting.
      expect(find.text('fresh 24').hitTestable(), findsNothing);
      expect(find.text('25 unread messages'), findsOneWidget);

      await tester.tap(find.text('25 unread messages'));
      await tester.pumpAndSettle();
      expect(find.text('fresh 24').hitTestable(), findsOneWidget);
    },
  );

  testWidgets(
    'a chat with nothing unread has no bar and opens at the newest message',
    (tester) async {
      final conversation = backend.listConversations().first;
      for (var i = 0; i < 40; i++) {
        backend.appendIncoming(conversation.id, 'msg $i');
      }
      await tester.pumpWidget(
        app(
          ChatScreen(
            conversationId: conversation.id,
            title: 'Jawwid',
            conversation: conversation.copyWith(unreadCount: 0),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('unread-bar')), findsNothing);
      expect(find.text('msg 39').hitTestable(), findsOneWidget);
      expect(find.byKey(const ValueKey('scroll-to-latest')), findsNothing);
    },
  );

  testWidgets(
    'scrolled up with nothing new, a round button returns to the latest message',
    (tester) async {
      final conversation = backend.listConversations().first;
      for (var i = 0; i < 40; i++) {
        backend.appendIncoming(conversation.id, 'msg $i');
      }
      await tester.pumpWidget(
        app(
          ChatScreen(
            conversationId: conversation.id,
            title: 'Jawwid',
            conversation: conversation.copyWith(unreadCount: 0),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.drag(find.byType(ListView).first, const Offset(0, 600));
      await tester.pumpAndSettle();
      final button = find.byKey(const ValueKey('scroll-to-latest'));
      expect(button, findsOneWidget);
      await tester.tap(button);
      await tester.pumpAndSettle();
      expect(button, findsNothing);
      expect(find.text('msg 39').hitTestable(), findsOneWidget);
    },
  );

  testWidgets(
    'tapping a reply\'s quote loads older history, scrolls to the original and tints it',
    (tester) async {
      final conversation = backend.listConversations().first;
      final original = backend.appendIncoming(
        conversation.id,
        'the ORIGINAL words',
      );
      for (var i = 0; i < 70; i++) {
        backend.appendIncoming(conversation.id, 'filler $i');
      }
      backend.send(
        OutgoingMessage(
          clientMessageId: 'reply-1',
          conversationId: conversation.id,
          kind: MessageKind.text,
          body: 'my reply',
          replyToMessageId: original.id,
        ),
      );

      await tester.pumpWidget(
        app(
          ChatScreen(
            conversationId: conversation.id,
            title: 'Jawwid',
            conversation: conversation.copyWith(unreadCount: 0),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        find.text('the ORIGINAL words'),
        findsNothing,
      ); // not on the first page

      await tester.tap(find.text('Original message'));
      await tester.pumpAndSettle();
      expect(find.text('the ORIGINAL words').hitTestable(), findsOneWidget);
      await tester.pump(const Duration(seconds: 2)); // the tint is brief
    },
  );

  testWidgets(
    'a reply to a message that no longer exists says it was deleted',
    (tester) async {
      final conversation = backend.listConversations().first;
      backend.send(
        OutgoingMessage(
          clientMessageId: 'reply-2',
          conversationId: conversation.id,
          kind: MessageKind.text,
          body: 'orphan reply',
          replyToMessageId: 'srv_gone',
        ),
      );
      await tester.pumpWidget(
        app(
          ChatScreen(
            conversationId: conversation.id,
            title: 'Jawwid',
            conversation: conversation.copyWith(unreadCount: 0),
          ),
        ),
      );
      await tester.pumpAndSettle();
      await tester.tap(find.text('Original message'));
      await tester.pumpAndSettle();
      expect(find.text('This message was deleted'), findsOneWidget);
    },
  );
}
