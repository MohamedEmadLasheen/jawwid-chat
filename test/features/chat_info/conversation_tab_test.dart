import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/features/chat_info/presentation/conversation_info_entry.dart';
import 'package:jawwid_chat/features/profile/presentation/profile_screen.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'chat_info_kit.dart';

const _members = [
  InfoMember(actorId: 'p1', actorKind: 'contact', displayName: 'Um Sara'),
  InfoMember(actorId: 't1', actorKind: 'teacher', displayName: 'Mona'),
  InfoMember(actorId: 's1', actorKind: 'staff', displayName: 'Layla', isGroupAdmin: true),
];

Future<void> _size(WidgetTester tester) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
}

void main() {
  testWidgets('3.6 members with their roles, and the gallery opens its own screen', (tester) async {
    await _size(tester);
    final info = FakeInfoRepo(convo: const InfoConversation(id: 'g1', type: 'student_group', members: _members));
    await tester.pumpWidget(routedHarness(user: operationsManagerUser, info: info, child: const ChatInfoScreen(conversationId: 'g1')));
    await tester.pumpAndSettle();
    for (final id in ['p1', 't1', 's1']) {
      expect(find.byKey(ValueKey('ci-member-$id')), findsOneWidget);
    }
    // Roles: parent / teacher / staff (the group admin is marked too).
    expect(find.descendant(of: find.byKey(const ValueKey('ci-member-p1')), matching: find.textContaining('ولي')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const ValueKey('ci-member-t1')), matching: find.textContaining('معلم')), findsOneWidget);
    expect(find.descendant(of: find.byKey(const ValueKey('ci-member-s1')), matching: find.textContaining('إدارة')), findsOneWidget);

    await tester.tap(find.byKey(const ValueKey('ci-media')));
    await tester.pumpAndSettle();
    expect(find.text('media:g1'), findsOneWidget);
  });

  testWidgets('3.6 mute, pin and archive change the chat for this viewer', (tester) async {
    await _size(tester);
    final backend = FakeBackend(role: UserRole.sales);
    addTearDown(backend.dispose);
    final info = FakeInfoRepo(convo: const InfoConversation(id: 'c_admin', type: 'direct', members: _members));
    await tester.pumpWidget(infoHarness(
      user: operationsManagerUser,
      info: info,
      backend: backend,
      child: const ChatInfoScreen(conversationId: 'c_admin'),
    ));
    await tester.pumpAndSettle();
    final before = await backend.conversationById('c_admin');
    expect([before.isMuted, before.isPinned, before.isArchived], [false, false, false]);

    await tester.tap(find.byKey(const ValueKey('ci-mute')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('ci-pin')));
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey('ci-archive')));
    await tester.pumpAndSettle();
    final after = await backend.conversationById('c_admin');
    expect(after.isMuted, isTrue);
    expect(after.isPinned, isTrue);
    expect(after.isArchived, isTrue);
  });

  group('the entry chooses its screen; nobody else\'s screen changes', () {
    Widget entry(AuthUser user, {bool roleTabs = true}) => infoHarness(
          user: user,
          info: FakeInfoRepo(),
          child: ConversationInfoEntry(conversationId: 'c_group_1', roleTabs: roleTabs),
        );

    testWidgets('a management account with the role tabs on gets the chat information', (tester) async {
      await _size(tester);
      await tester.pumpWidget(entry(supervisorUser));
      await tester.pump();
      expect(find.byType(ChatInfoScreen), findsOneWidget);
      expect(find.byType(ConversationProfileScreen), findsNothing);
    });

    testWidgets('a management account with the flag off keeps the screen it had', (tester) async {
      await _size(tester);
      await tester.pumpWidget(entry(supervisorUser, roleTabs: false));
      await tester.pump();
      expect(find.byType(ConversationProfileScreen), findsOneWidget);
      expect(find.byType(ChatInfoScreen), findsNothing);
    });

    testWidgets('a parent keeps the screen they had, flag on or off', (tester) async {
      await _size(tester);
      await tester.pumpWidget(entry(parentUser));
      await tester.pump();
      expect(find.byType(ConversationProfileScreen), findsOneWidget);
      expect(find.byType(ChatInfoScreen), findsNothing);
    });

    testWidgets('a teacher keeps the screen they had', (tester) async {
      await _size(tester);
      await tester.pumpWidget(entry(const AuthUser(id: 't1', displayName: 'T', role: UserRole.teacher)));
      await tester.pump();
      expect(find.byType(ConversationProfileScreen), findsOneWidget);
      expect(find.byType(ChatInfoScreen), findsNothing);
    });

    testWidgets('a sales-role account the server does not identify as management keeps the old screen', (tester) async {
      await _size(tester);
      await tester.pumpWidget(entry(const AuthUser(id: 's', displayName: 'S', role: UserRole.sales)));
      await tester.pump();
      expect(find.byType(ConversationProfileScreen), findsOneWidget);
    });
  });
}
