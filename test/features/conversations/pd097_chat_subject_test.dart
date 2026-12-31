import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// PD-97: a student with several subjects shows the subject on EVERY student chat in the list, the primary subject's
/// included. An added subject's chat title already carries its name, so it is not said twice.
void main() {
  final now = DateTime.utc(2026, 12, 31, 12);

  Conversation conv(String id, String title, {String? subject}) => Conversation(
        id: id,
        kind: ConversationKind.studentGroup,
        title: title,
        subjectName: subject,
        namedByServer: true,
        updatedAt: now,
        lastMessageAt: now,
        lastMessagePreview: 'hi',
      );

  Future<void> show(WidgetTester tester, List<Conversation> rows) async {
    await tester.pumpWidget(ProviderScope(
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
        home: Scaffold(body: Column(children: [for (final r in rows) ConversationTile(conversation: r, now: now)])),
      ),
    ));
    await tester.pumpAndSettle();
  }

  testWidgets('the primary subject chat shows its subject; an added chat does not repeat the one in its title', (tester) async {
    await show(tester, [
      conv('p', 'Adam · Jawwid', subject: 'Quran'),
      conv('a', 'Adam · Arabic · Jawwid', subject: 'Arabic'),
    ]);
    expect(find.byKey(const ValueKey('conversation-subject-p')), findsOneWidget);
    expect(find.text('Quran'), findsOneWidget);
    expect(find.byKey(const ValueKey('conversation-subject-a')), findsNothing);
  });

  testWidgets('a student with one subject: no subject label', (tester) async {
    await show(tester, [conv('o', 'Malak · Jawwid')]);
    expect(find.byKey(const ValueKey('conversation-subject-o')), findsNothing);
  });

  test('the wire `subject: {id, name}` of a list row becomes subjectName', () {
    final c = WireMappers.conversation({
      'id': 'x', 'type': 'student_group', 'title': 'Adam · Jawwid', 'lastActivityAt': '2026-12-31T10:00:00.000Z',
      'subject': {'id': null, 'name': 'Quran'},
    }, viewerRole: UserRole.parent);
    expect(c.subjectName, 'Quran');
  });
}
