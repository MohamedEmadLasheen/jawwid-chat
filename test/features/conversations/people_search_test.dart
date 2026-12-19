import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/data/people_search_repository.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/profile/domain/profile_view.dart';
import 'package:jawwid_chat/features/profile/presentation/group_members_search.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

class _Conversations extends FakeConversationRepository {
  _Conversations(super.backend, this.opened);

  final List<String> opened;

  @override
  Future<Conversation> openDirect(String withActorId) async {
    opened.add(withActorId);
    return backend.listConversations().first;
  }
}

class _ServerPeople implements PeopleSearchRepository {
  _ServerPeople(this.hits);

  final List<PersonHit> hits;
  final queries = <String>[];

  @override
  bool get isAvailable => true;

  @override
  Future<List<PersonHit>> search(String query) async {
    queries.add(query);
    return hits;
  }
}

/// People search: the chats list finds people as well as chats; a group's member list is searchable.
void main() {
  late FakeBackend backend;

  setUp(() => backend = FakeBackend(role: UserRole.parent));
  tearDown(() => backend.dispose());

  Widget app(Widget home, {PeopleSearchRepository? people, List<String>? opened, Locale locale = const Locale('en')}) => ProviderScope(
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.parent),
          conversationRepositoryProvider.overrideWithValue(_Conversations(backend, opened ?? [])),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
          if (people != null) peopleSearchRepositoryProvider.overrideWithValue(people),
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
          home: home,
        ),
      );

  Future<void> type(WidgetTester tester, String text) async {
    await tester.enterText(find.byType(TextField).first, text);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.pumpAndSettle();
  }

  group('chats list', () {
    testWidgets('a name finds a person from a group, Arabic-folded; tapping opens a chat with them', (tester) async {
      final opened = <String>[];
      final routed = <String>[];
      await tester.pumpWidget(app(ChatsScreen(onOpenConversation: routed.add), opened: opened));
      await tester.pumpAndSettle();

      // "المشرفه" (teh marbuta typed as heh) must find "المشرفة".
      await type(tester, 'المشرفه');
      expect(find.text('People'), findsOneWidget);
      expect(find.byKey(const ValueKey('person-m_admin')), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('person-m_admin')));
      await tester.pumpAndSettle();
      expect(opened, ['m_admin']);
      expect(routed, hasLength(1));
    });

    testWidgets('a person the viewer may not message is not offered (a parent never gets a teacher)', (tester) async {
      await tester.pumpWidget(app(const ChatsScreen()));
      await tester.pumpAndSettle();

      await type(tester, 'المعلم');
      expect(find.byKey(const ValueKey('person-m_teacher')), findsNothing);
      expect(find.text('People'), findsNothing);
    });

    testWidgets('the server search adds people, and a hit with a chat opens that chat without a new one', (tester) async {
      final opened = <String>[];
      final routed = <String>[];
      final server = _ServerPeople(const [
        PersonHit(id: 'p1', displayName: 'Sara Hassan', kind: 'teacher', conversationId: 'conv-sara'),
        PersonHit(id: 'p2', displayName: 'Sara Ali', kind: 'contact', detail: 'Ali family'),
      ]);
      await tester.pumpWidget(app(ChatsScreen(onOpenConversation: routed.add), people: server, opened: opened));
      await tester.pumpAndSettle();

      await type(tester, 'sara');
      expect(server.queries, contains('sara'));
      expect(find.text('Ali family'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('person-p1')));
      await tester.pumpAndSettle();
      expect(routed, ['conv-sara']);
      expect(opened, isEmpty);
    });

    testWidgets('one letter searches no one', (tester) async {
      final server = _ServerPeople(const [PersonHit(id: 'p1', displayName: 'Sara')]);
      await tester.pumpWidget(app(const ChatsScreen(), people: server));
      await tester.pumpAndSettle();
      await type(tester, 's');
      expect(server.queries, isEmpty);
      expect(find.text('People'), findsNothing);
    });
  });

  group('group members', () {
    final members = [
      for (final n in ['أحمد', 'أمينة', 'سارة', 'خالد', 'ليلى', 'منى', 'Omar'])
        ProfilePerson(id: n, displayName: n),
    ];

    Widget list(List<ProfilePerson> m) => app(
          Scaffold(body: SingleChildScrollView(child: GroupMembersSearch(members: m, itemBuilder: (p) => ListTile(key: ValueKey('member-${p.id}'), title: Text(p.displayName))))),
          locale: const Locale('ar'),
        );

    testWidgets('a long roster is searchable by name, alef variants folded; no match says so', (tester) async {
      await tester.pumpWidget(list(members));
      expect(find.byType(TextField), findsOneWidget);
      expect(find.byType(ListTile), findsNWidgets(7));

      await tester.enterText(find.byType(TextField), 'احمد'); // bare alef finds the hamza spelling
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('member-أحمد')), findsOneWidget);
      expect(find.byType(ListTile), findsOneWidget);

      await tester.enterText(find.byType(TextField), 'zzz');
      await tester.pumpAndSettle();
      expect(find.byType(ListTile), findsNothing);
      expect(find.byKey(const ValueKey('members-search-none')), findsOneWidget);
    });

    testWidgets('a short roster shows no search field', (tester) async {
      await tester.pumpWidget(list(members.take(3).toList()));
      expect(find.byType(TextField), findsNothing);
      expect(find.byType(ListTile), findsNWidgets(3));
    });
  });
}
