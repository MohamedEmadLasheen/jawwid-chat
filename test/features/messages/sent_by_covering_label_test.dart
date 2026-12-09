import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';

/// A substitute's message is shown under the primary supervisor's name. The teacher of the chat is told who really wrote it
/// (`MessageDto.sentBy`): "Maryam Coverage, covering for Noor Supervisor". A parent never receives the field.
void main() {
  Map<String, Object?> json({Map<String, Object?>? sentBy}) => {
        'id': 'srv_1',
        'conversationId': 'c1',
        'seq': '5',
        'authorId': 'sup-noor',
        'authorKind': 'staff',
        'authorDisplayName': 'Noor Supervisor',
        'type': 'text',
        'body': 'Lesson moved to Thursday',
        'moderation': 'published',
        'createdAt': '2026-12-09T12:00:00.000Z',
        'receipts': const [],
        'reactions': const [],
        'attachments': const [],
        'sentBy': sentBy,
      };

  test('the wire name is read, and absent or empty means a message from the named author', () {
    expect(WireMappers.message(json(sentBy: {'id': 's', 'name': 'Maryam Coverage'}), viewerActorId: 'me').sentByName, 'Maryam Coverage');
    expect(WireMappers.message(json(), viewerActorId: 'me').sentByName, isNull);
    expect(WireMappers.message(json(sentBy: {'id': 's', 'name': ''}), viewerActorId: 'me').sentByName, isNull);
  });

  test('it survives the copies the chat makes of a message', () {
    final m = WireMappers.message(json(sentBy: {'id': 's', 'name': 'Maryam Coverage'}), viewerActorId: 'me');
    expect(m.copyWith(isStarred: true).sentByName, 'Maryam Coverage');
    expect(m.withClientMessageId('cmid').sentByName, 'Maryam Coverage');
  });

  for (final locale in const [Locale('en'), Locale('ar')]) {
    testWidgets('the bubble reads "Maryam Coverage, covering for Noor Supervisor" (${locale.languageCode}); an ordinary one has no label', (tester) async {
      Future<void> show(Message m) => tester.pumpWidget(ProviderScope(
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
              home: Scaffold(body: MessageBubble(message: m, showAuthor: true)),
            ),
          ));
      final text = lookupL10n(locale).sentByCoveringLabel('Maryam Coverage', 'Noor Supervisor');

      await show(WireMappers.message(json(sentBy: {'id': 's', 'name': 'Maryam Coverage'}), viewerActorId: 'me'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('message-sent-by-covering')), findsOneWidget);
      expect(find.text(text), findsOneWidget);
      if (locale.languageCode == 'en') expect(text, 'Maryam Coverage, covering for Noor Supervisor');

      await show(WireMappers.message(json(), viewerActorId: 'me'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('message-sent-by-covering')), findsNothing);
    });
  }
}
