import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/profile/domain/profile_view.dart';
import 'package:jawwid_chat/features/profile/presentation/profile_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// The verified badge on a staff member or teacher of the verified academy: the sender line, the chat list, the
/// profile. The server decides (`authorVerified` / `verified`); the client draws only what it is told.
void main() {
  Widget host(Widget child) => ProviderScope(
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
          home: Scaffold(body: child),
        ),
      );

  Map<String, Object?> wireMessage(bool verified) => {
        'id': 'm1',
        'conversationId': 'c1',
        'seq': '1',
        'authorKind': 'staff',
        'authorId': 's1',
        'authorDisplayName': 'Manager Mona',
        'type': 'text',
        'body': 'hello',
        'createdAt': '2026-10-19T12:00:00.000Z',
        if (verified) 'authorVerified': true,
      };

  testWidgets('the sender line shows the badge for a verified author, and not for anyone else', (tester) async {
    for (final verified in [true, false]) {
      final m = WireMappers.message(wireMessage(verified), viewerActorId: 'me');
      await tester.pumpWidget(host(MessageBubble(message: m, showAuthor: true)));
      await tester.pumpAndSettle();
      expect(find.text('Manager Mona'), findsOneWidget);
      expect(find.byKey(const ValueKey('verified-badge')), verified ? findsOneWidget : findsNothing);
    }
  });

  testWidgets('the chat list row of a 1:1 with a verified person shows the badge', (tester) async {
    for (final verified in [true, false]) {
      final c = WireMappers.conversation(
        {
          'id': 'c1',
          'type': 'direct',
          'title': 'Supervisor Sara',
          'lastActivityAt': '2026-10-19T12:00:00.000Z',
          'members': [
            {'actorId': 'me', 'actorKind': 'contact', 'memberRole': 'parent'},
            {'actorId': 's1', 'actorKind': 'staff', 'memberRole': 'admin', 'displayName': 'Supervisor Sara', if (verified) 'verified': true},
          ],
        },
        viewerRole: UserRole.parent,
        viewerActorId: 'me',
      );
      await tester.pumpWidget(host(ConversationTile(conversation: c, now: DateTime.utc(2026, 10, 19, 13), onTap: () {})));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('verified-badge')), verified ? findsOneWidget : findsNothing);
    }
  });

  testWidgets('a profile and a group member row show the badge only for a verified person', (tester) async {
    await tester.pumpWidget(host(const MemberTile(
      member: ProfilePerson(id: 's1', displayName: 'Teacher Tala', verified: true),
    )));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('verified-badge')), findsOneWidget);

    await tester.pumpWidget(host(const MemberTile(
      member: ProfilePerson(id: 'p1', displayName: 'Parent Pia'),
    )));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('verified-badge')), findsNothing);
  });
}
