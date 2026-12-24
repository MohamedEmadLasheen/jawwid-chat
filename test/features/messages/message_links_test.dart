import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';
import 'package:jawwid_chat/shared/utils/linkify.dart';

/// A link in a message is tappable for every viewer, in the bubble, in a quote and in a caption (owner, 2026-12-22).
void main() {
  group('findLinks', () {
    test('http, https and www; trailing punctuation is not part of the address', () {
      const t = 'see https://zoom.us/j/123?pwd=a. and www.jawwid.com، ok (https://a.b/c)';
      final hrefs = findLinks(t).map((l) => l.href).toList();
      expect(hrefs, ['https://zoom.us/j/123?pwd=a', 'https://www.jawwid.com', 'https://a.b/c']);
    });
    test('no link: plain words, a bare name, javascript:, a lone scheme', () {
      expect(findLinks('hello world'), isEmpty);
      expect(findLinks('javascript:alert(1) data:text/html,x'), isEmpty);
      expect(findLinks('https://'), isEmpty);
      expect(findLinks('www.x'), isEmpty);
    });
    test('ranges index the original text', () {
      const t = 'رابط https://zoom.us/j/9 تمام';
      final l = findLinks(t).single;
      expect(t.substring(l.start, l.end), 'https://zoom.us/j/9');
    });
  });

  group('in a bubble', () {
    final opened = <Uri>[];
    setUp(() {
      opened.clear();
      linkLauncher = (u) async => opened.add(u);
    });

    Widget app(Widget child, UserRole role) => ProviderScope(
          overrides: [currentRoleProvider.overrideWithValue(role)],
          child: MaterialApp(
            theme: JawwidTheme.light(isArabic: true),
            locale: const Locale('ar'),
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

    Message received(String body) => Message(
          id: 'm1',
          clientMessageId: 'c-m1',
          conversationId: 'conv',
          sequence: 1,
          kind: MessageKind.text,
          body: body,
          authorId: 'someone-else',
          authorName: 'Supervisor',
          createdAt: DateTime.utc(2026, 12, 22, 8),
          deliveryState: DeliveryState.delivered,
        );

    Future<void> tapLink(WidgetTester tester, String text) async {
      TextSpan? hit;
      void walk(InlineSpan s) {
        if (s is TextSpan) {
          if (s.recognizer is TapGestureRecognizer && s.text == text) hit = s;
          s.children?.forEach(walk);
        }
      }

      for (final w in tester.widgetList<RichText>(find.byType(RichText))) {
        walk(w.text);
      }
      expect(hit, isNotNull, reason: 'a tappable span "$text" exists');
      (hit!.recognizer! as TapGestureRecognizer).onTap!();
    }

    for (final role in [UserRole.parent, UserRole.teacher, UserRole.sales]) {
      testWidgets('a received message: the link is tappable for ${role.name}', (tester) async {
        await tester.pumpWidget(app(
          MessageBubble(message: received('الحصة هنا https://zoom.us/j/1 يلا'), showAuthor: true),
          role,
        ));
        await tester.pumpAndSettle();
        await tapLink(tester, 'https://zoom.us/j/1');
        expect(opened.single.toString(), 'https://zoom.us/j/1');
      });
    }

    testWidgets('a caption (an attachment with text) shows the link too', (tester) async {
      final m = Message(
        id: 'm2',
        clientMessageId: 'c-m2',
        conversationId: 'conv',
        sequence: 2,
        kind: MessageKind.image,
        body: 'صورة الجدول www.jawwid.com/table',
        authorId: 'someone-else',
        authorName: 'Supervisor',
        createdAt: DateTime.utc(2026, 12, 22, 8),
        deliveryState: DeliveryState.delivered,
        attachments: const [Attachment(id: 'a1', kind: MessageKind.image, fileName: 'y.png', byteSize: 10)],
      );
      await tester.pumpWidget(app(MessageBubble(message: m, showAuthor: false), UserRole.parent));
      await tester.pumpAndSettle();
      await tapLink(tester, 'www.jawwid.com/table');
      expect(opened.single.toString(), 'https://www.jawwid.com/table');
    });

    testWidgets('a quoted text with a link is tappable', (tester) async {
      await tester.pumpWidget(app(
        MessageBubble(
          message: received('تمام'),
          showAuthor: false,
          replyTo: const ReplyPreview(messageId: 'q', authorName: 'A', excerpt: 'https://zoom.us/j/7'),
        ),
        UserRole.teacher,
      ));
      await tester.pumpAndSettle();
      await tapLink(tester, 'https://zoom.us/j/7');
      expect(opened.single.toString(), 'https://zoom.us/j/7');
    });

    testWidgets('text without a link stays plain text', (tester) async {
      await tester.pumpWidget(app(MessageBubble(message: received('مرحبا'), showAuthor: false), UserRole.parent));
      await tester.pumpAndSettle();
      expect(find.text('مرحبا'), findsOneWidget);
    });
  });
}
