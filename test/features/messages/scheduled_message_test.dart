import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/shared/models/message.dart' show MessageMention;
import 'package:jawwid_chat/features/messages/data/scheduled_message_repository.dart';
import 'package:jawwid_chat/features/messages/domain/scheduled_message.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/features/messages/presentation/schedule_send_sheet.dart';
import 'package:jawwid_chat/features/messages/presentation/scheduled_messages_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/utils/cairo_time.dart';

/// PD-81 "Send later" in the app: Cairo time in and out, the long-press on Send (staff and teachers only),
/// the date and time sheet, and the list with edit / send now / cancel.
void main() {
  Widget host(Widget child, {List<Override> overrides = const []}) => ProviderScope(
        overrides: overrides,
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

  group('Cairo time', () {
    test('a wall clock in Cairo is the UTC instant it names, and back (winter UTC+2, summer UTC+3)', () {
      expect(CairoTime.wallClockToUtc(2030, 3, 5, 14, 0), DateTime.utc(2030, 3, 5, 12, 0));
      expect(CairoTime.wallClockToUtc(2030, 7, 5, 14, 0), DateTime.utc(2030, 7, 5, 11, 0));
      final back = CairoTime.view(DateTime.utc(2030, 3, 5, 12, 0));
      expect([back.year, back.month, back.day, back.hour, back.minute], [2030, 3, 5, 14, 0]);
    });
  });

  group('the scheduled message', () {
    test('is read from the server, and a row without an id or a time is ignored', () {
      final m = ScheduledMessage.tryParse({
        'id': 's1',
        'conversationId': 'c1',
        'body': 'hello',
        'attachments': [{}, {}],
        'sendAt': '2030-03-05T12:00:00.000Z',
        'dueAt': '2030-03-05T12:00:00.000Z',
        'respectQuietHours': false,
        'status': 'pending',
      })!;
      expect(m.isWaiting, isTrue);
      expect(m.attachmentCount, 2);
      expect(m.sendAt, DateTime.utc(2030, 3, 5, 12));
      expect(ScheduledMessage.tryParse({'id': 's1'}), isNull);
    });

    test('waiting for quiet hours means due later than chosen, and asked for', () {
      ScheduledMessage at(String due, bool respect) => ScheduledMessage.tryParse({
            'id': 's',
            'conversationId': 'c',
            'sendAt': '2030-03-05T01:30:00Z',
            'dueAt': due,
            'respectQuietHours': respect,
            'status': 'pending',
          })!;
      expect(at('2030-03-05T06:00:00Z', true).waitsForQuietHours, isTrue);
      expect(at('2030-03-05T01:30:00Z', true).waitsForQuietHours, isFalse);
    });
  });

  group('Send later sheet', () {
    testWidgets('returns the chosen Cairo time as UTC, with the quiet-hours choice', (tester) async {
      ScheduleChoice? chosen;
      await tester.pumpWidget(host(Builder(
        builder: (context) => TextButton(
          onPressed: () async => chosen = await showScheduleSendSheet(
            context,
            preview: 'see you at five',
            // Cairo 2030-03-05 14:00 == 12:00 UTC. "Now" is well before it.
            initial: DateTime.utc(2030, 3, 5, 12),
            clock: () => DateTime.utc(2030, 3, 1),
          ),
          child: const Text('open'),
        ),
      )));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();

      expect(find.text('Send later'), findsOneWidget);
      expect(find.text('see you at five'), findsOneWidget);
      expect(find.text('Cairo time'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('schedule-send-quiet')));
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('schedule-send-confirm')));
      await tester.pumpAndSettle();

      expect(chosen?.sendAt, DateTime.utc(2030, 3, 5, 12));
      expect(chosen?.respectQuietHours, isTrue);
    });

    testWidgets('refuses a time that has passed', (tester) async {
      ScheduleChoice? chosen;
      await tester.pumpWidget(host(Builder(
        builder: (context) => TextButton(
          onPressed: () async => chosen = await showScheduleSendSheet(
            context,
            initial: DateTime.utc(2030, 3, 5, 12),
            clock: () => DateTime.utc(2030, 3, 6),
          ),
          child: const Text('open'),
        ),
      )));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('schedule-send-confirm')));
      await tester.pumpAndSettle();

      expect(chosen, isNull);
      expect(find.text('Choose a time in the future'), findsOneWidget);
    });
  });

  group('the composer', () {
    Widget composer({Future<bool> Function(String, List<MessageMention>)? onScheduleSend, required void Function(String) onSend}) =>
        host(MessageComposer(onSend: onSend, onScheduleSend: onScheduleSend));

    testWidgets('holding Send schedules the typed text (and clears the field only when it was scheduled)', (tester) async {
      final scheduled = <String>[];
      final sent = <String>[];
      var accept = false;
      await tester.pumpWidget(composer(
        onSend: sent.add,
        onScheduleSend: (body, _) async {
          scheduled.add(body);
          return accept;
        },
      ));
      await tester.enterText(find.byType(TextField), '  see you at five ');
      await tester.pump();

      await tester.longPress(find.byKey(const ValueKey('composer-send-later')));
      await tester.pumpAndSettle();
      expect(scheduled, ['see you at five']);
      expect(sent, isEmpty);
      expect(find.text('  see you at five '), findsOneWidget, reason: 'declined: the text stays');

      accept = true;
      await tester.longPress(find.byKey(const ValueKey('composer-send-later')));
      await tester.pumpAndSettle();
      expect(scheduled, hasLength(2));
      expect(find.text('  see you at five '), findsNothing);
      expect(sent, isEmpty);
    });

    testWidgets('a plain tap still sends now', (tester) async {
      final sent = <String>[];
      await tester.pumpWidget(composer(onSend: sent.add, onScheduleSend: (_, _) async => true));
      await tester.enterText(find.byType(TextField), 'now');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
      expect(sent, ['now']);
    });

    testWidgets('without the capability (a parent) there is no "Send later" at all', (tester) async {
      await tester.pumpWidget(composer(onSend: (_) {}));
      await tester.enterText(find.byType(TextField), 'hello');
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-send-later')), findsNothing);
    });
  });

  group('Scheduled messages list', () {
    testWidgets('shows my waiting messages in Cairo time; Send now and Cancel call the server', (tester) async {
      final repo = _FakeRepo([
        ScheduledMessage.tryParse({
          'id': 's1',
          'conversationId': 'c1',
          'body': 'see you at five',
          'attachments': [],
          'sendAt': '2030-03-05T12:00:00.000Z',
          'dueAt': '2030-03-05T12:00:00.000Z',
          'respectQuietHours': false,
          'status': 'pending',
        })!,
        ScheduledMessage.tryParse({
          'id': 's2',
          'conversationId': 'c1',
          'body': 'old',
          'attachments': [],
          'sendAt': '2030-03-05T12:00:00.000Z',
          'dueAt': '2030-03-05T12:00:00.000Z',
          'respectQuietHours': false,
          'status': 'failed',
          'failureCode': 'COMM.CONVERSATION_ARCHIVED',
        })!,
      ]);
      await tester.pumpWidget(host(
        const ScheduledMessagesSheet(conversationId: 'c1'),
        overrides: [scheduledMessageRepositoryProvider.overrideWithValue(repo)],
      ));
      await tester.pumpAndSettle();

      expect(find.text('Scheduled messages'), findsOneWidget);
      expect(find.text('see you at five'), findsOneWidget);
      expect(find.textContaining('Cairo time'), findsWidgets);
      expect(find.textContaining('2:00'), findsWidgets, reason: '12:00 UTC is 14:00 in Cairo');
      // Only the waiting one offers Edit and Send now; the failed one says why and can be dismissed.
      expect(find.text('Send now'), findsOneWidget);
      expect(find.text('Edit'), findsOneWidget);
      expect(find.textContaining('Not sent'), findsOneWidget);
      expect(find.text('Dismiss'), findsOneWidget);

      await tester.tap(find.text('Send now'));
      await tester.pumpAndSettle();
      expect(repo.sentNow, ['s1']);
      await tester.tap(find.text('Cancel message'));
      await tester.pumpAndSettle();
      expect(repo.cancelled, ['s1']);
    });

    testWidgets('Send now on a message the shield holds says "held for review", never "Sent"', (tester) async {
      ScheduledMessage row(String status) => ScheduledMessage.tryParse({
            'id': 's1',
            'conversationId': 'c1',
            'body': 'see you at five',
            'attachments': [],
            'sendAt': '2030-03-05T12:00:00.000Z',
            'dueAt': '2030-03-05T12:00:00.000Z',
            'respectQuietHours': false,
            'status': status,
          })!;
      expect(row('held').status, ScheduledMessageStatus.held);
      final repo = _FakeRepo([row('pending')])..result = row('held');
      await tester.pumpWidget(host(
        const ScheduledMessagesSheet(conversationId: 'c1'),
        overrides: [scheduledMessageRepositoryProvider.overrideWithValue(repo)],
      ));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Send now'));
      await tester.pumpAndSettle();
      expect(find.text('Held for review before it is delivered'), findsOneWidget);
      expect(find.text('Sent'), findsNothing);
    });
  });
}

class _FakeRepo implements ScheduledMessageRepository {
  _FakeRepo(this.items);

  final List<ScheduledMessage> items;
  final sentNow = <String>[];
  final cancelled = <String>[];
  ScheduledMessage? result;

  @override
  bool get isAvailable => true;
  @override
  Future<List<ScheduledMessage>> list(String conversationId) async => items;
  @override
  Future<ScheduledMessage> sendNow(String id) async {
    sentNow.add(id);
    return result ?? items.first;
  }

  @override
  Future<void> cancel(String id) async => cancelled.add(id);
  @override
  noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}
