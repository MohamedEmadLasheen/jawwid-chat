import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// The staff member's own chat labels on a list row (same look as the admin web): small tinted chips on their own line
/// under the last message, three and then "+N". Staff only -- never read for a parent or a teacher.
void main() {
  Map<String, Object?> wire({List<Map<String, Object?>>? labels}) => {
        'id': 'c1',
        'type': 'student_group',
        'title': 'مجموعة أحمد',
        'lastActivityAt': '2026-12-20T10:00:00Z',
        'members': const [],
        'labels': ?labels,
        'lastMessage': {'type': 'text', 'text': 'مرحبا', 'deleted': false, 'createdAt': '2026-12-20T10:00:00Z'},
      };

  final four = [
    {'id': 'a', 'name': 'عاجل', 'color': '1'},
    {'id': 'b', 'name': 'متابعة', 'color': '3'},
    {'id': 'c', 'name': 'VIP', 'color': '7'},
    {'id': 'd', 'name': 'Later', 'color': '2'},
  ];

  group('what the app reads', () {
    test('staff: the labels, in order, with their colour', () {
      final c = WireMappers.conversation(wire(labels: four), viewerRole: UserRole.sales);
      expect(c.labels.map((l) => l.name), ['عاجل', 'متابعة', 'VIP', 'Later']);
      expect(c.labels.first.color, '1');
    });

    test('staff: none sent means none', () {
      expect(WireMappers.conversation(wire(), viewerRole: UserRole.sales).labels, isEmpty);
    });

    test('a parent and a teacher never get labels, even if a payload carried them', () {
      for (final role in [UserRole.parent, UserRole.teacher]) {
        expect(WireMappers.conversation(wire(labels: four), viewerRole: role).labels, isEmpty);
      }
    });
  });

  Widget row(Conversation c, {Locale locale = const Locale('ar'), Brightness b = Brightness.light}) => MaterialApp(
        locale: locale,
        theme: b == Brightness.light ? JawwidTheme.light(isArabic: locale.languageCode == 'ar') : JawwidTheme.dark(isArabic: locale.languageCode == 'ar'),
        supportedLocales: const [Locale('ar'), Locale('en')],
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: Scaffold(body: ConversationTile(conversation: c, now: DateTime.utc(2026, 12, 20, 12))),
      );

  Conversation conv(int n) => WireMappers.conversation(
        wire(labels: four.take(n).toList()),
        viewerRole: UserRole.sales,
      );

  group('the row', () {
    testWidgets('shows up to three chips and a "+N" for the rest', (tester) async {
      await tester.pumpWidget(row(conv(4)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('row-label-chip')), findsNWidgets(3));
      expect(find.text('+1'), findsOneWidget);
      // Left to right even in an Arabic row, so it reads "+1" and not "1+".
      expect(tester.widget<Text>(find.text('+1')).textDirection, TextDirection.ltr);
      expect(find.text('Later'), findsNothing);
    });

    testWidgets('two labels: two chips, no "+N"; none: no line', (tester) async {
      await tester.pumpWidget(row(conv(2)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('row-label-chip')), findsNWidgets(2));
      expect(find.byKey(const ValueKey('row-label-more')), findsNothing);

      await tester.pumpWidget(row(conv(0)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('row-labels')), findsNothing);
    });

    testWidgets('the line sits under the last message, in light and dark, in English too', (tester) async {
      for (final b in [Brightness.light, Brightness.dark]) {
        for (final loc in [const Locale('ar'), const Locale('en')]) {
          await tester.pumpWidget(row(conv(3), locale: loc, b: b));
          await tester.pumpAndSettle();
          final preview = tester.getBottomLeft(find.text('مرحبا')).dy;
          final chips = tester.getTopLeft(find.byKey(const ValueKey('row-labels'))).dy;
          expect(chips, greaterThanOrEqualTo(preview));
          expect(tester.takeException(), isNull);
        }
      }
    });
  });
}
