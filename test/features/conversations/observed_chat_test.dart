import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/domain/chat_feed.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen_route.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Someone else's private chat that the owner or a manager may READ is not "my conversation": listed apart, named
/// "A ↔ B", opened read-only with a banner, and never counted as theirs to answer.
void main() {
  Map<String, Object?> wire({required List<String> memberIds, String title = 'QA Supervisor، QA Parent — محادثة مباشرة', String type = 'direct'}) => {
        'id': 'd1',
        'type': type,
        'title': title,
        'lastActivityAt': '2026-12-05T10:00:00Z',
        'members': [
          for (final id in memberIds) {'actorId': id, 'displayName': id == 's1' ? 'QA Supervisor' : id == 'p1' ? 'QA Parent' : 'Owner'},
        ],
      };

  group('the wire', () {
    test('a direct chat the viewer is NOT a member of is observed: named "A ↔ B", never by the server\'s title, and read only', () {
      final c = WireMappers.conversation(wire(memberIds: ['s1', 'p1']), viewerRole: UserRole.sales, viewerActorId: 'owner');
      expect(c.isObserved, isTrue);
      expect(c.isReadOnly, isTrue);
      expect(c.title, 'QA Supervisor ↔ QA Parent');
    });

    test('the viewer\'s OWN direct chat is not observed, and is writable', () {
      final c = WireMappers.conversation(wire(memberIds: ['s1', 'p1']), viewerRole: UserRole.parent, viewerActorId: 'p1');
      expect(c.isObserved, isFalse);
      expect(c.isReadOnly, isFalse);
    });

    test('a group, or a chat whose members were not listed, is never observed', () {
      expect(WireMappers.conversation(wire(memberIds: ['s1', 'p1'], type: 'student_group'), viewerRole: UserRole.sales, viewerActorId: 'owner').isObserved, isFalse);
      final unlisted = wire(memberIds: [])..remove('members');
      expect(WireMappers.conversation(unlisted, viewerRole: UserRole.sales, viewerActorId: 'owner').isObserved, isFalse);
    });
  });

  group('the list', () {
    Conversation chat(String id, {bool observed = false, int unread = 0, DateTime? at}) => Conversation(
          id: id,
          kind: ConversationKind.adminDirect,
          title: id,
          updatedAt: at ?? DateTime(2026, 12, 5),
          isObserved: observed,
          isReadOnly: observed,
          unreadCount: unread,
        );

    test('other people\'s chats come LAST, in their own section, whatever their recency', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.sales,
        conversations: [chat('theirs-newest', observed: true, at: DateTime(2026, 12, 9)), chat('mine', at: DateTime(2026, 12, 1))],
      );
      expect(sections.map((s) => s.key), ['staff', 'observed']);
      expect(sections.last.conversations.single.id, 'theirs-newest');
      expect(ChatFeed.build(sections: sections, filter: ChatFilter.all).map((c) => c.id), ['mine', 'theirs-newest']);
    });

    test('they never count as unread: they are not the viewer\'s to answer', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.sales,
        conversations: [chat('mine', unread: 2), chat('theirs', observed: true, unread: 5)],
      );
      expect(ChatFeed.build(sections: sections, filter: ChatFilter.unread).map((c) => c.id), ['mine']);
    });
  });

  Widget app(Widget home, {List<Override> overrides = const [], UserRole role = UserRole.sales}) => ProviderScope(
        retry: JawwidRetryPolicy.policy,
        overrides: [currentRoleProvider.overrideWithValue(role), ...overrides],
        child: MaterialApp(
          locale: const Locale('en'),
          theme: JawwidTheme.light(isArabic: false),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
          home: Scaffold(body: home),
        ),
      );

  testWidgets('a row says it is read only and someone else\'s', (tester) async {
    final c = Conversation(id: 'd1', kind: ConversationKind.adminDirect, title: 'QA Supervisor ↔ QA Parent', updatedAt: DateTime(2026, 12, 5), isObserved: true, isReadOnly: true, lastMessagePreview: 'hello');
    await tester.pumpWidget(app(ConversationTile(conversation: c, now: DateTime(2026, 12, 5, 12), onTap: () {})));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('conversation-observed-tag')), findsOneWidget);
    expect(find.textContaining('Read only'), findsOneWidget);
  });

  testWidgets('opened, it carries a banner and the composer cannot send', (tester) async {
    final backend = FakeBackend(role: UserRole.sales);
    addTearDown(backend.dispose);
    final base = backend.listConversations().first;
    final observed = Conversation(
      id: base.id, kind: ConversationKind.adminDirect, title: 'QA Supervisor ↔ QA Parent', updatedAt: base.updatedAt, isObserved: true, isReadOnly: true,
    );
    await tester.pumpWidget(app(
      ChatScreenRoute(conversationId: base.id),
      overrides: [
        conversationRepositoryProvider.overrideWithValue(_Observing(backend, observed)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
      ],
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('observed-banner')), findsOneWidget);
    expect(find.textContaining('only its two members can write'), findsOneWidget);
    expect(find.text('QA Supervisor ↔ QA Parent'), findsWidgets);
  });

  // 2026-12-05: "a direct chat opens as a contact-info card instead of a conversation, with no composer". A direct chat
  // ALWAYS opens as the conversation; contact information is one tap away from its header, never in its place.
  testWidgets('a direct chat opens as the conversation: its composer is there and contact information is not', (tester) async {
    final backend = FakeBackend(role: UserRole.teacher);
    addTearDown(backend.dispose);
    final base = backend.listConversations().first;
    final own = Conversation(id: base.id, kind: ConversationKind.adminDirect, title: 'QA Supervisor', updatedAt: base.updatedAt);
    await tester.pumpWidget(app(
      ChatScreenRoute(conversationId: base.id),
      role: UserRole.teacher,
      overrides: [
        conversationRepositoryProvider.overrideWithValue(_Observing(backend, own)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
      ],
    ));
    await tester.pumpAndSettle();
    expect(find.byType(MessageComposer), findsOneWidget);
    expect(find.byKey(const ValueKey('observed-banner')), findsNothing);
    expect(find.text('Contact information'), findsNothing);
    expect(find.text('QA Supervisor'), findsWidgets);
  });
}

class _Observing extends FakeConversationRepository {
  _Observing(super.backend, this.conversation);
  final Conversation conversation;

  @override
  Future<Conversation> byId(String conversationId) async => conversation;
}
