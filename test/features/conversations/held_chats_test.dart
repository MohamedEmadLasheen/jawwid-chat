import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/realtime/chat_signal.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/domain/chat_feed.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../stories/fake_story_repository.dart';

/// PD-80 on the phone: a chat with a held message is red with a small label for STAFF; the "محجوزة" filter lists them;
/// the preview says a message is held; `shield.changed` refreshes the list. Teachers and parents never see any of it,
/// even if a payload carried it (the server sends it to staff alone; the app reads it for staff alone).
void main() {
  Map<String, Object?> wire({int? held, bool lastHeld = false, String id = 'c1'}) => {
        'id': id,
        'type': 'student_group',
        'title': 'مجموعة أحمد',
        'lastActivityAt': '2026-12-20T10:00:00Z',
        'members': const [],
        if (held != null) 'shieldHeld': held,
        'lastMessage': {
          'type': 'text',
          'text': lastHeld ? null : 'مرحبا',
          'deleted': false,
          if (lastHeld) 'held': true,
          'createdAt': '2026-12-20T10:00:00Z',
        },
      };

  final en = lookupL10n(const Locale('en'));
  final ar = lookupL10n(const Locale('ar'));

  group('what the app reads from the wire', () {
    test('staff: the held count and the held preview', () {
      final c = WireMappers.conversation(wire(held: 2, lastHeld: true), viewerRole: UserRole.sales);
      expect(c.heldCount, 2);
      expect(c.hasHeld, isTrue);
      expect(c.lastMessageKind, 'held');
      expect(previewText(c, ar), 'رسالة محجوزة للمراجعة');
      expect(previewText(c, en), en.heldPreview);
    });

    test('staff: no field means nothing held', () {
      final c = WireMappers.conversation(wire(), viewerRole: UserRole.sales);
      expect(c.heldCount, 0);
      expect(c.hasHeld, isFalse);
      expect(c.lastMessagePreview, 'مرحبا');
    });

    test('a teacher and a parent never read it, even from a payload that carried it', () {
      for (final role in [UserRole.teacher, UserRole.parent]) {
        final c = WireMappers.conversation(wire(held: 3, lastHeld: true), viewerRole: role);
        expect(c.heldCount, 0, reason: '$role');
        expect(c.hasHeld, isFalse, reason: '$role');
        expect(c.lastMessageKind, isNot('held'), reason: '$role');
      }
    });
  });

  group('the Held filter', () {
    Conversation read(String id, {int? held}) =>
        WireMappers.conversation(wire(id: id, held: held), viewerRole: UserRole.sales);

    test('lists only the chats with an undecided held message', () {
      final sections = ConversationListBuilder.build(
        role: UserRole.sales,
        conversations: [read('a', held: 1), read('b'), read('c', held: 4)],
      );
      final ids = ChatFeed.build(sections: sections, filter: ChatFilter.held).map((c) => c.id).toSet();
      expect(ids, {'a', 'c'});
      expect(ChatFeed.count(sections: sections, filter: ChatFilter.held), 2);
    });
  });

  group('shield.changed', () {
    test('decodes to a list refresh for the chat it names, and carries nothing else', () {
      final signal = decodeChatSignal('shield.changed', {'conversationId': 'c1', 'body': 'secret'});
      expect(signal?.kind, ChatSignalKind.conversationUpdated);
      expect(signal?.conversationId, 'c1');
      expect(signal?.seq, isNull);
      expect(signal?.messageId, isNull);
    });

    test('without a chat id it is dropped', () {
      expect(decodeChatSignal('shield.changed', const {}), isNull);
    });
  });

  group('the screen', () {
    Widget harness(UserRole role, {Locale locale = const Locale('ar')}) {
      final backend = FakeBackend(role: role);
      addTearDown(backend.dispose);
      return ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(role),
          conversationRepositoryProvider.overrideWithValue(_HeldRepository(backend, role)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
          callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
          storyRepositoryProvider.overrideWithValue(FakeStoryRepository()),
        ],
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
          home: const ChatsScreen(),
        ),
      );
    }

    final chip = find.byKey(const ValueKey('chat-filter-held'));
    final heldRow = find.byKey(const ValueKey('conversation-held-row'));
    final mark = find.byKey(const ValueKey('conversation-held-mark'));

    testWidgets('staff: the chat is red with a label, the preview says held, the chip filters', (tester) async {
      await tester.pumpWidget(harness(UserRole.sales));
      await tester.pumpAndSettle();

      expect(heldRow, findsOneWidget);
      expect(mark, findsOneWidget);
      expect(find.text('محجوزة'), findsWidgets);
      expect(find.text('رسالة محجوزة للمراجعة'), findsOneWidget);
      // The row is tinted red, and says it in words too (never colour alone).
      final material = tester.widget<Material>(find.descendant(of: find.byType(ConversationTile), matching: find.byType(Material)).first);
      expect(material.color, isNot(Colors.transparent));

      expect(chip, findsOneWidget);
      final all = tester.widgetList(find.byType(ConversationTile)).length;
      expect(all, greaterThan(1));
      await tester.tap(chip);
      await tester.pumpAndSettle();
      expect(tester.widgetList(find.byType(ConversationTile)), hasLength(1));
      expect(heldRow, findsOneWidget);
    });

    testWidgets('staff in English: the same, worded in English', (tester) async {
      await tester.pumpWidget(harness(UserRole.sales, locale: const Locale('en')));
      await tester.pumpAndSettle();
      expect(find.text(en.heldPreview), findsOneWidget);
      expect(find.text(en.heldRowLabel), findsOneWidget); // the small label on the row
      expect(find.text('${en.filterHeld} 1'), findsOneWidget);
    });

    for (final role in [UserRole.teacher, UserRole.parent]) {
      testWidgets('$role never sees a red row, a label, a held chip or a held preview', (tester) async {
        await tester.pumpWidget(harness(role));
        await tester.pumpAndSettle();
        expect(heldRow, findsNothing);
        expect(mark, findsNothing);
        expect(chip, findsNothing);
        expect(find.text('رسالة محجوزة للمراجعة'), findsNothing);
        expect(find.text('محجوزة'), findsNothing);
      });
    }
  });
}

/// The list as the server would send it, with the first chat holding a message.
class _HeldRepository extends FakeConversationRepository {
  _HeldRepository(super.backend, this.role);

  final UserRole role;

  @override
  Future<List<Conversation>> list({bool includeArchived = false}) async {
    final rows = await super.list(includeArchived: includeArchived);
    if (rows.isEmpty) return rows;
    final first = rows.first;
    final held = WireMappers.conversation(
      {
        'id': first.id,
        'type': 'student_group',
        'title': first.title,
        'lastActivityAt': '2099-01-01T00:00:00Z',
        'members': const [],
        'shieldHeld': 1,
        'lastMessage': {'type': 'text', 'text': null, 'held': true, 'deleted': false, 'createdAt': '2099-01-01T00:00:00Z'},
      },
      viewerRole: role,
    );
    return [held, ...rows.skip(1)];
  }
}
