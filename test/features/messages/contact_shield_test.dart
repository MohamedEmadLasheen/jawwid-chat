import 'dart:async';

import 'package:flutter/material.dart' hide Page;
import 'package:flutter/services.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/core/legal/legal_links.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// PD-80 Contact Shield, app side: wire mapping, the sender's held / refused line, the staff
/// decision buttons (incl. the 409), and the pinned lesson link. Every new field is optional:
/// without it the app behaves as before.
void main() {
  const notice = 'رسالتك قيد المراجعة من الإدارة';

  Map<String, Object?> wireMessage({Object? shield, String moderation = 'published'}) => {
        'id': 'm1',
        'type': 'text',
        'body': 'كلمني على 01012345678',
        'createdAt': '2026-12-18T09:00:00Z',
        'moderation': moderation,
        'shield': ?shield,
      };

  group('wire mapping', () {
    test('held shield with notice, holdId and spans', () {
      final m = WireMappers.message(
        wireMessage(shield: {
          'state': 'held',
          'notice': notice,
          'holdId': 'h1',
          'spans': [
            {'kind': 'phone', 'start': 8, 'end': 19},
          ],
        }),
        viewerActorId: 'me',
      );
      expect(m.shield!.state, ShieldState.held);
      expect(m.shield!.notice, notice);
      expect(m.shield!.holdId, 'h1');
      expect(m.shield!.spans.single, const ShieldSpan(kind: 'phone', start: 8, end: 19));
    });

    test('rejected and rejected_warned', () {
      ShieldState? of(String s) =>
          WireMappers.message(wireMessage(shield: {'state': s, 'notice': 'x'}), viewerActorId: 'me').shield?.state;
      expect(of('rejected'), ShieldState.rejected);
      expect(of('rejected_warned'), ShieldState.rejectedWarned);
    });

    test('absent, unknown or malformed shield maps to null (today\'s behaviour)', () {
      expect(WireMappers.message(wireMessage(), viewerActorId: 'me').shield, isNull);
      expect(WireMappers.message(wireMessage(shield: {'state': 'banana'}), viewerActorId: 'me').shield, isNull);
      expect(WireMappers.message(wireMessage(shield: 'held'), viewerActorId: 'me').shield, isNull);
    });

    test('unusable spans are dropped, the rest kept; no holdId for the sender', () {
      final s = WireMappers.shield({
        'state': 'held',
        'spans': [
          {'kind': 'phone', 'start': 5, 'end': 5},
          {'kind': 'phone', 'start': -1, 'end': 3},
          'junk',
          {'kind': 'email', 'start': 0, 'end': 4},
        ],
      })!;
      expect(s.spans, [const ShieldSpan(kind: 'email', start: 0, end: 4)]);
      expect(s.holdId, isNull);
      expect(s.notice, '');
    });

    test('copies keep the shield', () {
      final m = WireMappers.message(wireMessage(shield: {'state': 'held', 'notice': notice}), viewerActorId: 'me');
      expect(m.copyWith(isStarred: true).shield!.notice, notice);
      expect(m.withClientMessageId('c').shield!.notice, notice);
    });

    test('lessonLink maps; null, absent, or without a url is no link', () {
      Conversation conv(Map<String, Object?> extra) => WireMappers.conversation(
            {'id': 'c1', 'type': 'student_group', 'lastActivityAt': '2026-12-18T09:00:00Z', ...extra},
            viewerRole: UserRole.parent,
          );
      final link = conv({
        'lessonLink': {'url': 'https://zoom.us/j/1', 'label': 'رابط الحصة', 'overridden': true},
      }).lessonLink!;
      expect(link.url, 'https://zoom.us/j/1');
      expect(link.label, 'رابط الحصة');
      expect(link.overridden, isTrue);
      expect(conv({'lessonLink': null}).lessonLink, isNull);
      expect(conv({}).lessonLink, isNull);
      expect(conv({'lessonLink': {'label': 'x'}}).lessonLink, isNull);
      // No label: the url stands in.
      expect(conv({'lessonLink': {'url': 'https://zoom.us/j/1'}}).lessonLink!.label, 'https://zoom.us/j/1');
    });
  });

  Widget scope(Widget child, {List<Override> overrides = const [], Locale locale = const Locale('ar')}) => ProviderScope(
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
          home: Scaffold(body: child),
        ),
      );

  Message message({MessageShield? shield, bool mine = true, String body = 'مرحبا'}) => Message(
        id: 'm1',
        clientMessageId: 'c-m1',
        conversationId: 'conv',
        sequence: 1,
        kind: MessageKind.text,
        body: body,
        createdAt: DateTime.utc(2026, 12, 18, 9),
        deliveryState: DeliveryState.sent,
        approvalState: shield == null ? ApprovalState.notRequired : ApprovalState.pending,
        isMine: mine,
        shield: shield,
      );

  group('sender view', () {
    testWidgets('held: a normal bubble with the server\'s notice, a clock and no ticks', (tester) async {
      await tester.pumpWidget(scope(MessageBubble(
        message: message(shield: const MessageShield(state: ShieldState.held, notice: notice)),
        showAuthor: false,
      )));
      expect(find.text(notice), findsOneWidget);
      expect(find.byIcon(Icons.schedule), findsOneWidget);
      expect(find.byIcon(Icons.done), findsNothing);
      expect(find.byIcon(Icons.done_all), findsNothing);
      // The old "pending approval" line is not what the sender reads.
      expect(find.text('في انتظار المراجعة'), findsNothing);
      expect(find.byKey(const ValueKey('shield-release')), findsNothing);
    });

    testWidgets('empty notice falls back to the localized line', (tester) async {
      await tester.pumpWidget(scope(MessageBubble(
        message: message(shield: const MessageShield(state: ShieldState.held)),
        showAuthor: false,
      )));
      expect(find.text('رسالتك قيد المراجعة قبل وصولها'), findsOneWidget);
    });

    testWidgets('rejected_warned: struck, dimmed, with the warning text', (tester) async {
      const warning = 'تنبيه: تبادل وسائل التواصل خارج جَوِّد غير مسموح';
      await tester.pumpWidget(scope(MessageBubble(
        message: message(
          body: 'خلينا نكلم بعض',
          shield: const MessageShield(state: ShieldState.rejectedWarned, notice: warning),
        ),
        showAuthor: false,
      )));
      expect(find.text(warning), findsOneWidget);
      expect(find.byIcon(Icons.block), findsOneWidget);
      final body = tester.widget<Text>(find.text('خلينا نكلم بعض'));
      expect(body.style?.decoration, TextDecoration.lineThrough);
      final opacity = tester.widget<Opacity>(find.ancestor(of: find.text('خلينا نكلم بعض'), matching: find.byType(Opacity)).first);
      expect(opacity.opacity, lessThan(1));
    });

    testWidgets('no shield: today\'s status line (ticks), no notice', (tester) async {
      await tester.pumpWidget(scope(MessageBubble(message: message(), showAuthor: false)));
      expect(find.byKey(const ValueKey('shield-notice')), findsNothing);
      expect(find.byIcon(Icons.done), findsOneWidget);
    });
  });

  group('staff view', () {
    late FakeBackend backend;
    late FakeShieldRepository shield;
    late _HistoryCounting messages;
    late String conversationId;

    const held = MessageShield(
      state: ShieldState.held,
      notice: notice,
      holdId: 'h1',
      spans: [ShieldSpan(kind: 'phone', start: 5, end: 16)],
    );

    setUp(() {
      backend = FakeBackend(role: UserRole.sales);
      conversationId = backend.listConversations().first.id;
      shield = FakeShieldRepository();
      messages = _HistoryCounting(backend, conversationId, held);
    });

    tearDown(() => backend.dispose());

    Widget chat({Locale locale = const Locale('ar')}) => scope(
          ChatScreen(conversationId: conversationId, title: 'Adam', kind: ConversationKind.studentGroup),
          locale: locale,
          overrides: [
            currentRoleProvider.overrideWithValue(UserRole.sales),
            conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
            messageRepositoryProvider.overrideWithValue(messages),
            shieldRepositoryProvider.overrideWithValue(shield),
          ],
        );

    testWidgets('a held message shows the three buttons and the marked span', (tester) async {
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('shield-staff-label')), findsOneWidget);
      expect(find.text('إرسال'), findsOneWidget);
      expect(find.text('رفض'), findsOneWidget);
      expect(find.text('رفض مع تحذير'), findsOneWidget);
      // The detected range is its own marked span inside the body.
      final rich = tester.widgetList<Text>(find.byType(Text)).where((t) => t.textSpan != null);
      final marked = [
        for (final t in rich)
          for (final c in (t.textSpan! as TextSpan).children ?? const <InlineSpan>[])
            if (c is TextSpan && c.style?.backgroundColor != null) c.text,
      ];
      expect(marked, ['01012345678']);
    });

    testWidgets('each button sends its decision once; the status replaces the buttons', (tester) async {
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('shield-reject-warn')));
      await tester.pumpAndSettle();
      expect(shield.decisions.single.decision, ShieldDecision.rejectWarn);
      expect(shield.decisions.single.messageId, 'm1');
      expect(find.byKey(const ValueKey('shield-status')), findsOneWidget);
      expect(find.text('تم الرفض مع تحذير'), findsOneWidget);
      expect(find.byKey(const ValueKey('shield-release')), findsNothing);
    });

    testWidgets('buttons are disabled while the request is in flight', (tester) async {
      final gate = Completer<void>();
      shield.gate = gate.future;
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('shield-release')));
      await tester.pump();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('shield-release'))).onPressed, isNull);
      expect(tester.widget<OutlinedButton>(find.byKey(const ValueKey('shield-reject'))).onPressed, isNull);
      gate.complete();
      await tester.pumpAndSettle();
      expect(shield.decisions, hasLength(1));
      expect(find.text('تم الإرسال'), findsOneWidget);
    });

    testWidgets('409 COMM.SHIELD_DECIDED reloads the thread and says someone decided first', (tester) async {
      shield.alreadyDecided = true;
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      final before = messages.historyCalls;
      await tester.tap(find.byKey(const ValueKey('shield-release')));
      await tester.pumpAndSettle();
      expect(messages.historyCalls, greaterThan(before));
      expect(find.text('سبقك زميل بالقرار في هذه الرسالة'), findsOneWidget);
    });

    testWidgets('no holdId (every non-staff viewer): no buttons', (tester) async {
      await tester.pumpWidget(scope(
        MessageBubble(
          message: message(mine: false, shield: const MessageShield(state: ShieldState.held, notice: notice)),
          showAuthor: false,
        ),
      ));
      expect(find.byKey(const ValueKey('shield-release')), findsNothing);
    });
  });

  group('lesson link bar', () {
    late FakeBackend backend;
    late String conversationId;
    late List<Uri> opened;
    late FakeShieldRepository shield;

    setUp(() {
      backend = FakeBackend(role: UserRole.parent);
      conversationId = backend.listConversations().first.id;
      opened = [];
      shield = FakeShieldRepository();
    });

    tearDown(() => backend.dispose());

    Widget chat({LessonLink? link, UserRole role = UserRole.parent}) => scope(
          ChatScreen(
            conversationId: conversationId,
            title: 'Adam',
            kind: ConversationKind.studentGroup,
            conversation: Conversation(
              id: conversationId,
              kind: ConversationKind.studentGroup,
              title: 'Adam',
              updatedAt: DateTime(2026, 12, 18),
              lessonLink: link,
            ),
          ),
          overrides: [
            currentRoleProvider.overrideWithValue(role),
            conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
            messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
            shieldRepositoryProvider.overrideWithValue(shield),
            legalLinkOpenerProvider.overrideWithValue((uri) async {
              opened.add(uri);
              return true;
            }),
          ],
        );

    const link = LessonLink(url: 'https://zoom.us/j/123', label: 'رابط حصة آدم');

    testWidgets('hidden when the conversation has no link (an older server)', (tester) async {
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('lesson-link-bar')), findsNothing);
    });

    testWidgets('shown with the server label; tap opens the url', (tester) async {
      await tester.pumpWidget(chat(link: link));
      await tester.pumpAndSettle();
      expect(find.text('رابط حصة آدم'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('lesson-link-bar')));
      await tester.pumpAndSettle();
      expect(opened.single.toString(), 'https://zoom.us/j/123');
    });

    testWidgets('long-press copies the url', (tester) async {
      String? copied;
      tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, (call) async {
        if (call.method == 'Clipboard.setData') copied = (call.arguments as Map)['text'] as String?;
        return null;
      });
      addTearDown(() => tester.binding.defaultBinaryMessenger.setMockMethodCallHandler(SystemChannels.platform, null));
      await tester.pumpWidget(chat(link: link));
      await tester.pumpAndSettle();
      await tester.longPress(find.byKey(const ValueKey('lesson-link-bar')));
      await tester.pumpAndSettle();
      expect(copied, 'https://zoom.us/j/123');
      expect(find.text('تم نسخ الرابط'), findsOneWidget);
    });

    testWidgets('staff can override the chat link; a parent has no such entry', (tester) async {
      await tester.pumpWidget(chat(link: link));
      await tester.pumpAndSettle();
      // The menu is there for everyone (Mark as unread, PD-91), but a parent has no lesson-link entry in it.
      await tester.tap(find.byIcon(Icons.more_vert));
      await tester.pumpAndSettle();
      expect(find.text('تغيير رابط الحصة'), findsNothing);
      await tester.tapAt(const Offset(1, 1));
      await tester.pumpAndSettle();

      await tester.pumpWidget(chat(link: link, role: UserRole.sales));
      await tester.pumpAndSettle();
      await tester.tap(find.byIcon(Icons.more_vert));
      await tester.pumpAndSettle();
      await tester.tap(find.text('تغيير رابط الحصة'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('lesson-link-field')), 'https://zoom.us/j/999');
      await tester.tap(find.byKey(const ValueKey('lesson-link-save')));
      await tester.pumpAndSettle();
      expect(shield.lessonLinks.single.url, 'https://zoom.us/j/999');
    });
  });
}

/// A message repository whose thread holds one held message, and which counts reads.
class _HistoryCounting extends FakeMessageRepository {
  _HistoryCounting(super.backend, this.conversationId, this.shield);

  final String conversationId;
  final MessageShield shield;
  int historyCalls = 0;

  Message get _held => Message(
        id: 'm1',
        clientMessageId: 'c-m1',
        conversationId: conversationId,
        sequence: 1,
        kind: MessageKind.text,
        body: 'ابعت 01012345678',
        createdAt: DateTime.utc(2026, 12, 18, 9),
        deliveryState: DeliveryState.sent,
        approvalState: ApprovalState.pending,
        authorId: 'someone',
        shield: shield,
      );

  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) async {
    historyCalls++;
    return Page(items: [_held], nextCursor: null, hasMore: false);
  }

  @override
  Future<List<Message>> since(String conversationId, {required int afterSequence}) async => const [];
}
