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
import 'package:jawwid_chat/features/messages/presentation/chat_screen_route.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// DEC-25 (owner, 2026-12-10): a message names its sender only where that helps. A chat of TWO members says who it is
/// in its header, so no name on either side; above two, every message names its sender. The author is still recorded
/// (the server keeps `author_id`); only what the screen draws changes.
void main() {
  group('showsSenderNames', () {
    bool shows({ConversationKind kind = ConversationKind.adminDirect, int? count, bool observed = false, int others = 1}) =>
        showsSenderNames(kind: kind, memberCount: count, isObserved: observed, otherSenders: others);

    test('two members: no name, whatever the kind and however many staff have answered', () {
      expect(shows(count: 2), isFalse);
      expect(shows(count: 2, kind: ConversationKind.studentGroup), isFalse);
      expect(shows(count: 2, others: 4), isFalse);
    });

    test('more than two members: every message names its sender', () {
      expect(shows(count: 3), isTrue);
      expect(shows(count: 5, kind: ConversationKind.studentGroup), isTrue);
    });

    test('someone only reading a private chat of two others still sees who spoke', () {
      expect(shows(count: 2, observed: true), isTrue);
    });

    test('no member count (an older server): the previous rule stands', () {
      expect(shows(kind: ConversationKind.studentGroup), isTrue);
      expect(shows(others: 1), isFalse);
      expect(shows(others: 2), isTrue);
    });
  });

  group('the wire', () {
    Map<String, Object?> wire({Object? count = 2, bool? mayWrite, List<String> members = const ['sup', 'teacher']}) => {
          'id': 'd1',
          'type': 'direct',
          'title': null,
          'lastActivityAt': '2026-12-10T10:00:00Z',
          'memberCount': ?count,
          'viewerMayWrite': ?mayWrite,
          'members': [for (final id in members) {'actorId': id, 'displayName': id}],
        };

    test('memberCount is read when the server sends it, and null when it does not', () {
      expect(WireMappers.conversation(wire(), viewerRole: UserRole.sales, viewerActorId: 'sup').memberCount, 2);
      expect(WireMappers.conversation(wire(count: null), viewerRole: UserRole.sales, viewerActorId: 'sup').memberCount, isNull);
    });

    test('a substitute the server lets write in the primary\'s teacher chat (not a member) is NOT an observer, and may write', () {
      final c = WireMappers.conversation(wire(mayWrite: true), viewerRole: UserRole.sales, viewerActorId: 'substitute');
      expect(c.isObserved, isFalse);
      expect(c.isReadOnly, isFalse);
    });

    test('without that word she is, as before, someone reading a chat of two others', () {
      final c = WireMappers.conversation(wire(), viewerRole: UserRole.sales, viewerActorId: 'substitute');
      expect(c.isObserved, isTrue);
      expect(c.isReadOnly, isTrue);
    });
  });

  Widget app(Widget home, {List<Override> overrides = const [], UserRole role = UserRole.parent}) => ProviderScope(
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

  Future<void> open(WidgetTester tester, {required int? memberCount, required ConversationKind kind}) async {
    final backend = FakeBackend(role: UserRole.parent);
    addTearDown(backend.dispose);
    final base = backend.listConversations().first;
    final conversation = Conversation(id: base.id, kind: kind, title: base.title, updatedAt: base.updatedAt, memberCount: memberCount);
    await tester.pumpWidget(app(
      ChatScreenRoute(conversationId: base.id),
      overrides: [
        conversationRepositoryProvider.overrideWithValue(_Fixed(backend, conversation)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
      ],
    ));
    await tester.pumpAndSettle();
  }

  // The fake thread's incoming messages are authored by `authorName`; find which one appears as a sender label.
  Set<String> senderLabels(WidgetTester tester) => {
        for (final w in tester.widgetList<Text>(find.byType(Text)))
          if (w.data != null && w.style?.fontWeight == FontWeight.w700 && w.data!.isNotEmpty) w.data!,
      };

  testWidgets('a chat of two members draws no sender label on an incoming message', (tester) async {
    await open(tester, memberCount: 2, kind: ConversationKind.adminDirect);
    expect(find.byType(ChatScreenRoute), findsOneWidget);
    expect(senderLabels(tester), isEmpty);
  });

  testWidgets('a conversation of more than two members draws the sender label', (tester) async {
    await open(tester, memberCount: 3, kind: ConversationKind.studentGroup);
    expect(senderLabels(tester), isNotEmpty);
  });
}

class _Fixed extends FakeConversationRepository {
  _Fixed(super.backend, this.conversation);
  final Conversation conversation;

  @override
  Future<Conversation> byId(String conversationId) async => conversation;
}
