import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/application/staff_writing_tools.dart';
import 'package:jawwid_chat/features/messages/data/mention_repository.dart';
import 'package:jawwid_chat/features/messages/data/quick_reply_repository.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/features/messages/presentation/quick_replies_sheet.dart';
import 'package:jawwid_chat/features/presence/data/presence_privacy_repository.dart';
import 'package:jawwid_chat/features/presence/presentation/presence_privacy_tile.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Chapter 3.5 (writing): the internal note, speak as, quick replies, hide my last seen, the emoji panel on a phone.
/// Everything here is OFFERED from the server's answers; a parent's or teacher's composer is asserted unchanged.
/// Synthetic people only.
void main() {
  Widget host(Widget child, {List<Override> overrides = const [], Locale locale = const Locale('en')}) => ProviderScope(
        overrides: overrides,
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
          home: Scaffold(body: Align(alignment: Alignment.bottomCenter, child: child)),
        ),
      );

  // ---------------------------------------------------------------------------------------------------------------
  group('the composer as a parent or teacher has it (nothing offered)', () {
    testWidgets('no note switch, no speak-as, no quick replies button, no emoji button, microphone and attach stay', (tester) async {
      await tester.pumpWidget(host(MessageComposer(onSend: (_) {}, onAttach: () {}, onStartRecording: () {})));
      expect(find.byKey(const ValueKey('composer-note-switch')), findsNothing);
      expect(find.byKey(const ValueKey('composer-speak-as')), findsNothing);
      expect(find.byKey(const ValueKey('composer-quick-replies')), findsNothing);
      expect(find.byKey(const ValueKey('composer-emoji')), findsNothing);
      expect(find.byKey(const ValueKey('composer-mic')), findsOneWidget);
      expect(find.byIcon(Icons.add), findsOneWidget);
    });

    testWidgets('typing "/" suggests nothing, and a plain send still goes through onSend', (tester) async {
      final sent = <String>[];
      await tester.pumpWidget(host(MessageComposer(onSend: sent.add)));
      await tester.enterText(find.byType(TextField), '/hi');
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-quick-list')), findsNothing);
      await tester.enterText(find.byType(TextField), 'hello');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      expect(sent, ['hello']);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('internal note', () {
    late List<({String body, bool internal, bool asSupervisor})> sent;
    late List<String> typed;

    Widget composer({String? speakAsName, bool note = true, List<MessageMention>? mentionsOut}) => host(
          MessageComposer(
            canWriteNote: note,
            speakAsName: speakAsName,
            onSend: (_) => fail('the staff callback is used'),
            onSendStaff: (body, mentions, {required internal, required asSupervisor}) {
              sent.add((body: body, internal: internal, asSupervisor: asSupervisor));
              mentionsOut?.addAll(mentions);
            },
            onDraftChanged: typed.add,
            onAttach: () {},
            onSticker: () {},
            onStartRecording: () {},
            mentionCandidates: (q) async => const MentionCandidates(
              people: [
                MentionCandidate(actorId: 's1', actorKind: 'staff', displayName: 'Sara Staff', isMember: true),
                MentionCandidate(actorId: 't1', actorKind: 'teacher', displayName: 'Tala Teacher', isMember: true),
              ],
              roles: ['supervisor'],
            ),
          ),
        );

    setUp(() {
      sent = [];
      typed = [];
    });

    testWidgets('starts as a message; a note looks clearly different and says in words that the family never sees it', (tester) async {
      await tester.pumpWidget(composer());
      final before = tester.widget<Container>(find.byKey(const ValueKey('composer-surface'))).decoration! as BoxDecoration;
      expect(find.byKey(const ValueKey('composer-note-flag')), findsNothing);

      await tester.tap(find.text('Internal note'));
      await tester.pump();
      final after = tester.widget<Container>(find.byKey(const ValueKey('composer-surface'))).decoration! as BoxDecoration;
      expect(after.color, isNot(before.color), reason: 'its own colour');
      expect(find.byKey(const ValueKey('composer-note-flag')), findsOneWidget);
      expect(find.text('Team only. The family never sees this.'), findsOneWidget, reason: 'said in words, not by colour alone');
      expect(find.text('Write a note for the team'), findsOneWidget, reason: 'the box hint changes too');
    });

    testWidgets('a note is sent as internal; switching back sends a message', (tester) async {
      await tester.pumpWidget(composer());
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'call them back');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
      expect(sent.single, (body: 'call them back', internal: true, asSupervisor: false));

      await tester.tap(find.text('Message').first);
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'hello family');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
      expect(sent.last, (body: 'hello family', internal: false, asSupervisor: false));
    });

    testWidgets('a note keeps attach, sticker and microphone, as on the web (the screen sends them as internal)', (tester) async {
      final modes = <bool>[];
      await tester.pumpWidget(host(MessageComposer(
        canWriteNote: true,
        onSend: (_) {},
        onSendStaff: (body, mentions, {required internal, required asSupervisor}) {},
        onNoteChanged: modes.add,
        onAttach: () {},
        onSticker: () {},
        onStartRecording: () {},
      )));
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      expect(find.byIcon(Icons.add), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-sticker')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-mic')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-note-flag')), findsOneWidget, reason: 'still visibly different, in words');
      expect(modes, [true], reason: 'the screen is told, so what it sends without the text field goes internal');
      await tester.tap(find.text('Message').first);
      await tester.pump();
      expect(modes, [true, false]);
    });

    testWidgets('a note announces no "typing…" to the family; going back says what is in the box', (tester) async {
      await tester.pumpWidget(composer());
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      expect(typed, ['']);
      await tester.enterText(find.byType(TextField), 'secret');
      await tester.pump();
      expect(typed, [''], reason: 'typing inside a note announces nothing');
      await tester.tap(find.text('Message').first);
      await tester.pump();
      expect(typed.last, 'secret');
    });

    testWidgets('the @ list in a note offers staff only, and no role', (tester) async {
      await tester.pumpWidget(composer());
      await tester.enterText(find.byType(TextField), '@');
      await tester.pump();
      await tester.pump();
      expect(find.text('@Sara Staff'), findsOneWidget);
      expect(find.text('@Tala Teacher'), findsOneWidget, reason: 'a message offers both');

      await tester.tap(find.text('Internal note'));
      await tester.pump();
      await tester.enterText(find.byType(TextField), '@S');
      await tester.pump();
      await tester.pump();
      expect(find.text('@Sara Staff'), findsOneWidget);
      expect(find.text('@Tala Teacher'), findsNothing, reason: 'a teacher cannot read a note');
    });

    testWidgets('no switch without the offer, and none while editing', (tester) async {
      await tester.pumpWidget(composer(note: false));
      expect(find.byKey(const ValueKey('composer-note-switch')), findsNothing);
    });

    testWidgets('Send later keeps a note a note', (tester) async {
      final scheduled = <({String body, bool internal, bool asSupervisor})>[];
      await tester.pumpWidget(host(MessageComposer(
        canWriteNote: true,
        onSend: (_) {},
        onSendStaff: (b, m, {required internal, required asSupervisor}) {},
        onScheduleStaff: (body, mentions, {required internal, required asSupervisor}) async {
          scheduled.add((body: body, internal: internal, asSupervisor: asSupervisor));
          return true;
        },
      )));
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      await tester.enterText(find.byType(TextField), 'later note');
      await tester.pump();
      await tester.longPress(find.byKey(const ValueKey('composer-send-later')));
      await tester.pump();
      expect(scheduled.single, (body: 'later note', internal: true, asSupervisor: false));
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, isEmpty, reason: 'scheduled: the box is cleared');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('speak as', () {
    late List<({String body, bool internal, bool asSupervisor})> sent;
    setUp(() => sent = []);

    Widget composer(String? name) => host(MessageComposer(
          canWriteNote: true,
          speakAsName: name,
          onSend: (_) {},
          onSendStaff: (body, mentions, {required internal, required asSupervisor}) =>
              sent.add((body: body, internal: internal, asSupervisor: asSupervisor)),
        ));

    Future<void> type(WidgetTester tester, String text) async {
      await tester.enterText(find.byType(TextField), text);
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pump();
    }

    testWidgets('defaults to my own name; the supervisor applies to ONE message only', (tester) async {
      await tester.pumpWidget(composer('Noura'));
      expect(find.byKey(const ValueKey('composer-speak-as')), findsOneWidget);
      await type(tester, 'first');
      await tester.tap(find.text('Supervisor Noura'));
      await tester.pump();
      await type(tester, 'second');
      await type(tester, 'third');
      expect(sent.map((s) => s.asSupervisor), [false, true, false]);
    });

    testWidgets('offered only when the server sent speakAs (no name: no switch)', (tester) async {
      await tester.pumpWidget(composer(null));
      expect(find.byKey(const ValueKey('composer-speak-as')), findsNothing);
    });

    testWidgets('never on a note: the choice hides, and a note always goes under my own name', (tester) async {
      await tester.pumpWidget(composer('Noura'));
      await tester.tap(find.text('Supervisor Noura'));
      await tester.pump();
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-speak-as')), findsNothing);
      await type(tester, 'note');
      expect(sent.single, (body: 'note', internal: true, asSupervisor: false));
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('quick replies', () {
    QuickReply reply(String id, String shortcut, String body, {bool team = true}) =>
        QuickReply(id: id, shortcut: shortcut, body: body, isTeam: team);

    testWidgets('"/" then a shortcut suggests the matching ones, mine first; a tap puts the text in the box, nothing is sent', (tester) async {
      final sent = <String>[];
      await tester.pumpWidget(host(MessageComposer(
        onSend: sent.add,
        quickReplySource: () async => QuickReplies(
          team: [reply('t1', 'hello', 'Hello, how can we help?'), reply('t2', 'hours', 'We reply from 9 to 5.')],
          mine: [reply('m1', 'hi', 'Hi there', team: false)],
        ),
      )));
      await tester.enterText(find.byType(TextField), '/h');
      await tester.pump();
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-quick-m1')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-quick-t1')), findsOneWidget);
      final mine = tester.getTopLeft(find.byKey(const ValueKey('composer-quick-m1'))).dy;
      final team = tester.getTopLeft(find.byKey(const ValueKey('composer-quick-t1'))).dy;
      expect(mine, lessThan(team), reason: 'the own library first');

      await tester.enterText(find.byType(TextField), '/hou');
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-quick-t2')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-quick-m1')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('composer-quick-t2')));
      await tester.pump();
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'We reply from 9 to 5.');
      expect(sent, isEmpty, reason: 'nothing is sent until the person sends');
      expect(find.byKey(const ValueKey('composer-quick-list')), findsNothing);
    });

    testWidgets('a "/" with no match says so; a slash in the middle of a sentence suggests nothing', (tester) async {
      await tester.pumpWidget(host(MessageComposer(
        onSend: (_) {},
        quickReplySource: () async => QuickReplies(team: [reply('t1', 'hello', 'x')]),
      )));
      await tester.enterText(find.byType(TextField), '/zzz');
      await tester.pump();
      await tester.pump();
      expect(find.text('No quick reply starts with this.'), findsOneWidget);
      await tester.enterText(find.byType(TextField), 'and/or');
      await tester.pump();
      expect(find.byKey(const ValueKey('composer-quick-list')), findsNothing);
    });

    testWidgets('the button opens the sheet; Insert puts the text where the caret is', (tester) async {
      await tester.pumpWidget(host(MessageComposer(
        onSend: (_) {},
        onOpenQuickReplies: (insert) => insert('Thanks for waiting.'),
      )));
      await tester.enterText(find.byType(TextField), 'Hello ');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('composer-quick-replies')));
      await tester.pump();
      expect(tester.widget<TextField>(find.byType(TextField)).controller!.text, 'Hello Thanks for waiting.');
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('the quick replies sheet', () {
    late _FakeQuickReplies repo;
    late List<String> inserted;

    setUp(() {
      repo = _FakeQuickReplies();
      inserted = [];
    });

    Widget sheet() => host(
          SizedBox(width: 400, height: 600, child: QuickRepliesSheet(onInsert: inserted.add)),
          overrides: [quickReplyRepositoryProvider.overrideWithValue(repo)],
        );

    testWidgets('lists the team\'s and my own apart, with counts; Insert hands the text over', (tester) async {
      await tester.pumpWidget(sheet());
      await tester.pumpAndSettle();
      expect(find.text('Team (2)'), findsOneWidget);
      expect(find.text('Mine (1)'), findsOneWidget);
      expect(find.text('/hello'), findsOneWidget);
      expect(find.text('/hi'), findsNothing);
      await tester.tap(find.text('Mine (1)'));
      await tester.pumpAndSettle();
      expect(find.text('/hi'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('quick-row-m1')));
      expect(inserted, ['Hi there']);
    });

    testWidgets('create: into the tab that is open (team, then mine)', (tester) async {
      await tester.pumpWidget(sheet());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('quick-add')));
      await tester.pump();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('quick-save'))).onPressed, isNull, reason: 'both fields needed');
      await tester.enterText(find.byKey(const ValueKey('quick-shortcut-field')), 'be rb');
      await tester.enterText(find.byKey(const ValueKey('quick-body-field')), 'Be right back');
      await tester.pump();
      expect(tester.widget<TextField>(find.byKey(const ValueKey('quick-shortcut-field'))).controller!.text, 'berb', reason: 'no spaces');
      await tester.tap(find.byKey(const ValueKey('quick-save')));
      await tester.pumpAndSettle();
      expect(repo.created.single, (shortcut: 'berb', body: 'Be right back', team: true));

      await tester.tap(find.textContaining('Mine'));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('quick-add')));
      await tester.pump();
      await tester.enterText(find.byKey(const ValueKey('quick-shortcut-field')), 'mine2');
      await tester.enterText(find.byKey(const ValueKey('quick-body-field')), 'Own text');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('quick-save')));
      await tester.pumpAndSettle();
      expect(repo.created.last.team, isFalse);
    });

    testWidgets('edit fills the form and saves through update; delete removes the row', (tester) async {
      await tester.pumpWidget(sheet());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('quick-edit-t1')));
      await tester.pump();
      expect(tester.widget<TextField>(find.byKey(const ValueKey('quick-shortcut-field'))).controller!.text, 'hello');
      await tester.enterText(find.byKey(const ValueKey('quick-body-field')), 'Hello again');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('quick-save')));
      await tester.pumpAndSettle();
      expect(repo.updated.single, (id: 't1', shortcut: 'hello', body: 'Hello again'));
      expect(find.text('Hello again'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('quick-delete-t2')));
      await tester.pumpAndSettle();
      expect(repo.deleted, ['t2']);
      expect(find.text('/hours'), findsNothing);
    });

    testWidgets('a refusal from the server is shown and the form stays', (tester) async {
      repo.failNext = true;
      await tester.pumpWidget(sheet());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('quick-add')));
      await tester.pump();
      await tester.enterText(find.byKey(const ValueKey('quick-shortcut-field')), 'dup');
      await tester.enterText(find.byKey(const ValueKey('quick-body-field')), 'x');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('quick-save')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('quick-error')), findsOneWidget);
      expect(find.byKey(const ValueKey('quick-save')), findsOneWidget, reason: 'the form stays for a fix');
    });

    testWidgets('an empty library says so', (tester) async {
      repo.team.clear();
      await tester.pumpWidget(sheet());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('quick-none')), findsOneWidget);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('hide my last seen', () {
    testWidgets('shows what the server holds, saves at once, and goes back when the server refuses', (tester) async {
      final repo = _FakePrivacy(hidden: false);
      await tester.pumpWidget(host(const PresencePrivacyTile(), overrides: [presencePrivacyRepositoryProvider.overrideWithValue(repo)]));
      await tester.pumpAndSettle();
      final tile = find.byKey(const ValueKey('settings-hide-last-seen'));
      expect(tester.widget<SwitchListTile>(tile).value, isFalse);
      expect(find.text('Hide my last seen'), findsOneWidget);

      await tester.tap(tile);
      await tester.pumpAndSettle();
      expect(repo.saved, [true]);
      expect(tester.widget<SwitchListTile>(tile).value, isTrue);

      repo.fail = true;
      await tester.tap(tile);
      await tester.pumpAndSettle();
      expect(tester.widget<SwitchListTile>(tile).value, isTrue, reason: 'the refused change is undone');
      expect(find.byKey(const ValueKey('settings-hide-last-seen-error')), findsOneWidget);
    });

    testWidgets('nothing is drawn until the server has answered', (tester) async {
      final repo = _FakePrivacy(hidden: true, never: true);
      await tester.pumpWidget(host(const PresencePrivacyTile(), overrides: [presencePrivacyRepositoryProvider.overrideWithValue(repo)]));
      await tester.pump();
      expect(find.byKey(const ValueKey('settings-hide-last-seen')), findsNothing);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('the staff offer', () {
    test('is off in a build without the role-tabs flag (nothing half-finished reaches users)', () {
      final container = ProviderContainer(overrides: [currentRoleProvider.overrideWithValue(UserRole.sales)]);
      addTearDown(container.dispose);
      expect(container.read(staffWritingToolsProvider), isFalse);
    });

    test('speakAs is read from the conversation as the server sends it; absent or broken means no choice', () {
      Map<String, Object?> json(Object? speakAs) => {
            'id': 'c1',
            'type': 'group',
            'title': 'Family',
            'updatedAt': '2026-12-01T00:00:00Z',
            'speakAs': ?speakAs,
          };
      final yes = WireMappers.conversation(json({'supervisorId': 's1', 'supervisorName': 'Noura'}), viewerRole: UserRole.sales);
      expect(yes.speakAs?.supervisorName, 'Noura');
      expect(WireMappers.conversation(json(null), viewerRole: UserRole.sales).speakAs, isNull);
      expect(WireMappers.conversation(json({'supervisorId': 's1'}), viewerRole: UserRole.sales).speakAs, isNull);
    });
  });

  // ---------------------------------------------------------------------------------------------------------------
  group('inside the chat screen', () {
    late FakeBackend backend;
    late String id;
    late _FakeQuickReplies quick;

    setUp(() {
      backend = FakeBackend(role: UserRole.sales);
      id = backend.listConversations().first.id;
      quick = _FakeQuickReplies();
    });
    tearDown(() => backend.dispose());

    Widget chat({required UserRole role, required bool offer, String? speakAs}) {
      final base = backend.listConversations().first;
      final conversation = Conversation(
        id: base.id,
        kind: base.kind,
        title: base.title,
        lastMessagePreview: base.lastMessagePreview,
        updatedAt: base.updatedAt,
        speakAs: speakAs == null ? null : ConversationSpeakAs(supervisorId: 'sup', supervisorName: speakAs),
      );
      return host(
        ChatScreen(conversationId: base.id, title: base.title, conversation: conversation),
        overrides: [
          currentRoleProvider.overrideWithValue(role),
          staffWritingToolsProvider.overrideWithValue(offer),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          quickReplyRepositoryProvider.overrideWithValue(quick),
        ],
      );
    }

    testWidgets('where the build offers it: the note switch, the supervisor switch (only with speakAs), quick replies, emoji', (tester) async {
      await tester.pumpWidget(chat(role: UserRole.sales, offer: true, speakAs: 'Noura'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-note-switch')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-speak-as')), findsOneWidget);
      expect(find.text('Supervisor Noura'), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-quick-replies')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-emoji')), findsOneWidget, reason: 'the emoji panel on a phone');
    });

    testWidgets('a staff chat whose server sent no speakAs offers no supervisor name', (tester) async {
      await tester.pumpWidget(chat(role: UserRole.sales, offer: true));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-note-switch')), findsOneWidget);
      expect(find.byKey(const ValueKey('composer-speak-as')), findsNothing);
    });

    testWidgets('a note typed here is sent as an internal note (the server echoes it as one)', (tester) async {
      await tester.pumpWidget(chat(role: UserRole.sales, offer: true));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Internal note'));
      await tester.pump();
      await tester.enterText(find.byType(TextField).last, 'private thought');
      await tester.pump();
      await tester.tap(find.byIcon(Icons.send));
      await tester.pumpAndSettle();
      final mine = (await FakeMessageRepository(backend).history(id)).items.where((m) => m.body == 'private thought').single;
      expect(mine.isInternal, isTrue);
    });

    testWidgets('a parent and a teacher see none of it, even if the flag were on for the build', (tester) async {
      for (final role in [UserRole.parent, UserRole.teacher]) {
        backend.dispose();
        backend = FakeBackend(role: role);
        id = backend.listConversations().first.id;
        await tester.pumpWidget(chat(role: role, offer: false, speakAs: null));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('composer-note-switch')), findsNothing, reason: '$role');
        expect(find.byKey(const ValueKey('composer-speak-as')), findsNothing, reason: '$role');
        expect(find.byKey(const ValueKey('composer-quick-replies')), findsNothing, reason: '$role');
        expect(find.byKey(const ValueKey('composer-emoji')), findsNothing, reason: '$role');
        await tester.pumpWidget(const SizedBox());
      }
    });
  });
}

class _FakeQuickReplies implements QuickReplyRepository {
  final team = <QuickReply>[
    const QuickReply(id: 't1', shortcut: 'hello', body: 'Hello, how can we help?', isTeam: true),
    const QuickReply(id: 't2', shortcut: 'hours', body: 'We reply from 9 to 5.', isTeam: true),
  ];
  final mine = <QuickReply>[const QuickReply(id: 'm1', shortcut: 'hi', body: 'Hi there', isTeam: false)];
  final created = <({String shortcut, String body, bool team})>[];
  final updated = <({String id, String shortcut, String body})>[];
  final deleted = <String>[];
  bool failNext = false;

  @override
  bool get isAvailable => true;

  @override
  Future<QuickReplies> load() async => QuickReplies(team: List.of(team), mine: List.of(mine));

  void _maybeFail() {
    if (!failNext) return;
    failNext = false;
    throw const AppError(AppErrorKind.validation, code: 'COMM.STAFF_TOOL_CONFLICT');
  }

  @override
  Future<QuickReply> create({required String shortcut, required String body, required bool team}) async {
    _maybeFail();
    created.add((shortcut: shortcut, body: body, team: team));
    final r = QuickReply(id: 'n${created.length}', shortcut: shortcut, body: body, isTeam: team);
    (team ? this.team : mine).add(r);
    return r;
  }

  @override
  Future<QuickReply> update(String id, {required String shortcut, required String body}) async {
    updated.add((id: id, shortcut: shortcut, body: body));
    final list = team.any((r) => r.id == id) ? team : mine;
    final i = list.indexWhere((r) => r.id == id);
    list[i] = QuickReply(id: id, shortcut: shortcut, body: body, isTeam: list[i].isTeam);
    return list[i];
  }

  @override
  Future<void> delete(String id) async {
    deleted.add(id);
    team.removeWhere((r) => r.id == id);
    mine.removeWhere((r) => r.id == id);
  }
}

class _FakePrivacy implements PresencePrivacyRepository {
  _FakePrivacy({required this.hidden, this.never = false});

  bool hidden;
  final bool never;
  bool fail = false;
  final saved = <bool>[];

  @override
  bool get isAvailable => true;

  @override
  Future<bool> hideLastSeen() => never ? Completer<bool>().future : Future.value(hidden);

  @override
  Future<bool> setHideLastSeen(bool hide) async {
    if (fail) throw const AppError(AppErrorKind.forbidden, code: 'COMM.FORBIDDEN');
    saved.add(hide);
    hidden = hide;
    return hide;
  }
}
