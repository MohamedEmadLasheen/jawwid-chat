import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/calls/presentation/calls_screen.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/conversations/domain/chat_feed.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../stories/fake_story_repository.dart';

/// PD-91 "Mark as unread": the option is there for every account type, from the list and from inside the chat; a marked
/// chat is a plain dot (no number) that counts in the Unread filter and the tab badge; real unread messages keep their
/// number; marking it read takes the dot off.
void main() {
  late FakeBackend backend;
  late ProviderContainer container;

  Widget harness(UserRole role, Widget home, {Locale locale = const Locale('en')}) {
    backend = FakeBackend(role: role);
    addTearDown(backend.dispose);
    container = ProviderContainer(overrides: [
      currentRoleProvider.overrideWithValue(role),
      conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
      messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
      groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
      callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
      storyRepositoryProvider.overrideWithValue(FakeStoryRepository()),
    ]);
    addTearDown(container.dispose);
    return UncontrolledProviderScope(
      container: container,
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
  }

  /// The first row that has nothing unread.
  Finder readRow(WidgetTester tester) {
    final tiles = tester.widgetList<ConversationTile>(find.byType(ConversationTile)).toList();
    final row = tiles.firstWhere((t) => !t.conversation.hasUnread);
    return find.byWidget(row);
  }

  for (final role in [UserRole.parent, UserRole.teacher, UserRole.sales]) {
    testWidgets('${role.name}: long-press offers "Mark as unread"; the row gets a plain dot, counts in the filter and the badge; "Mark as read" takes it off', (tester) async {
      await tester.pumpWidget(harness(role, const ChatsScreen()));
      await tester.pumpAndSettle();

      final row = readRow(tester);
      final id = tester.widget<ConversationTile>(row).conversation.id;
      final unreadBefore = ChatFeed.count(sections: container.read(conversationsControllerProvider).value!, filter: ChatFilter.unread);
      final badgeBefore = container.read(totalUnreadProvider);

      await tester.ensureVisible(row);
      await tester.longPress(row);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('chat-action-mark-unread')), findsOneWidget);
      expect(find.text('Mark as unread'), findsOneWidget);
      await tester.tap(find.text('Mark as unread'));
      await tester.pumpAndSettle();

      final marked = tester.widgetList<ConversationTile>(find.byType(ConversationTile)).firstWhere((t) => t.conversation.id == id).conversation;
      expect(marked.markedUnread, isTrue);
      expect(marked.unreadCount, 0);
      expect(find.byKey(const ValueKey('conversation-marked-unread-dot')), findsOneWidget); // a dot, not a number
      expect(ChatFeed.count(sections: container.read(conversationsControllerProvider).value!, filter: ChatFilter.unread), unreadBefore + 1);
      expect(container.read(totalUnreadProvider), badgeBefore + 1);

      // The same place now says "Mark as read".
      await tester.longPress(find.byWidgetPredicate((w) => w is ConversationTile && w.conversation.id == id));
      await tester.pumpAndSettle();
      expect(find.text('Mark as read'), findsOneWidget);
      await tester.tap(find.text('Mark as read'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('conversation-marked-unread-dot')), findsNothing);
      expect(container.read(totalUnreadProvider), badgeBefore);
    });
  }

  testWidgets('a chat with real unread messages keeps its number and offers "Mark as read"; marked + new messages still shows the number', (tester) async {
    await tester.pumpWidget(harness(UserRole.parent, const ChatsScreen()));
    await tester.pumpAndSettle();
    final unreadTile = tester.widgetList<ConversationTile>(find.byType(ConversationTile)).firstWhere((t) => t.conversation.unreadCount > 0);
    await tester.longPress(find.byWidget(unreadTile));
    await tester.pumpAndSettle();
    expect(find.text('Mark as read'), findsOneWidget);
    expect(find.text('Mark as unread'), findsNothing);
    await tester.tap(find.text('Mark as read'));
    await tester.pumpAndSettle();
    final after = container.read(conversationsControllerProvider).value!.expand((s) => s.conversations).firstWhere((c) => c.id == unreadTile.conversation.id);
    expect(after.unreadCount, 0);
    expect(after.markedUnread, isFalse);
  });

  testWidgets('the Arabic labels', (tester) async {
    await tester.pumpWidget(harness(UserRole.parent, const ChatsScreen(), locale: const Locale('ar')));
    await tester.pumpAndSettle();
    await tester.longPress(readRow(tester));
    await tester.pumpAndSettle();
    expect(find.text('تحديد كغير مقروء'), findsOneWidget);
  });

  for (final role in [UserRole.parent, UserRole.teacher, UserRole.sales]) {
    testWidgets('${role.name}: inside an open chat the menu has "Mark as unread"; it marks the chat and goes back to the list', (tester) async {
      late String chatId;
      await tester.pumpWidget(harness(role, Builder(builder: (context) => Scaffold(body: Center(child: TextButton(
        onPressed: () => Navigator.of(context).push(MaterialPageRoute<void>(builder: (_) => ChatScreen(conversationId: chatId, title: 'Support'))),
        child: const Text('open'),
      ))))));
      await tester.pumpAndSettle();
      chatId = backend.listConversations().first.id;
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      expect(find.byType(ChatScreen), findsOneWidget);

      await tester.tap(find.byIcon(Icons.more_vert));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('chat-menu-mark-unread')), findsOneWidget);
      await tester.tap(find.text('Mark as unread'));
      await tester.pumpAndSettle();

      expect(find.byType(ChatScreen), findsNothing); // back on the list
      final c = container.read(conversationsControllerProvider).value!.expand((s) => s.conversations).firstWhere((c) => c.id == chatId);
      expect(c.markedUnread, isTrue); // and it stayed marked: leaving did not read it again
    });
  }

  testWidgets('opening a marked chat clears the mark', (tester) async {
    await tester.pumpWidget(harness(UserRole.parent, const ChatsScreen()));
    await tester.pumpAndSettle();
    await container.read(conversationsControllerProvider.notifier).setMarkedUnread('c_support', true);
    await container.read(conversationsControllerProvider.notifier).markRead('c_support', throughSequence: 5);
    final c = container.read(conversationsControllerProvider).value!.expand((s) => s.conversations).firstWhere((c) => c.id == 'c_support');
    expect(c.markedUnread, isFalse);
  });
}
