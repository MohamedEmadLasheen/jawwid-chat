import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'fake_voice_devices.dart';

/// PD-63 stage 4: a finished package in the chat. The parent reads the group; a renewal screen replaces the composer.
/// The harness is the one of pd030_payment_lock_test.dart.
void main() {
  late FakeBackend backend;
  late FakeVoiceRecorder recorder;
  late FakeVoicePlayer player;

  setUp(() {
    backend = FakeBackend(role: UserRole.parent);
    recorder = FakeVoiceRecorder();
    player = FakeVoicePlayer();
  });

  tearDown(() {
    recorder.dispose();
    player.dispose();
    backend.dispose();
  });

  String id() => backend.listConversations().first.id;

  Widget harness({
    required UserRole role,
    Conversation? conversation,
    ValueChanged<String>? onOpenSubscriptions,
    MessageRepository? messages,
    ConversationRepository? conversations,
    Locale locale = const Locale('en'),
  }) {
    return ProviderScope(
      overrides: [
        currentRoleProvider.overrideWithValue(role),
        voiceRecorderProvider.overrideWithValue(recorder),
        voicePlayerProvider.overrideWithValue(player),
        conversationRepositoryProvider.overrideWithValue(conversations ?? FakeConversationRepository(backend)),
        messageRepositoryProvider.overrideWithValue(messages ?? FakeMessageRepository(backend)),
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
        home: ChatScreen(
          conversationId: id(),
          title: 'Adam',
          kind: ConversationKind.studentGroup,
          conversation: conversation,
          onOpenSubscriptions: onOpenSubscriptions,
        ),
      ),
    );
  }

  const closed = PackageClosure(canWrite: false, canRenew: true, children: [
    ClosedPackage(id: 'k1', name: 'Adam', lessonsIncluded: 8, startsOn: null, endsOn: null),
  ]);

  testWidgets('a finished package: the composer is replaced by the renewal screen, in plain words', (tester) async {
    await tester.pumpWidget(harness(
      role: UserRole.parent,
      conversation: Conversation(
        id: id(), kind: ConversationKind.studentGroup, title: 'Adam', updatedAt: DateTime(2026, 12, 10), packageClosure: closed,
      ),
      onOpenSubscriptions: (_) {},
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('package-closed-panel')), findsOneWidget);
    expect(find.byType(MessageComposer), findsNothing);
    expect(find.text('This package is finished'), findsOneWidget);
    expect(find.text('Adam: 8 lessons'), findsOneWidget);
    expect(find.byKey(const ValueKey('package-closed-open')), findsOneWidget);
    // Nothing internal reaches the screen.
    for (final w in tester.widgetList<Text>(find.byType(Text))) {
      expect(w.data ?? '', isNot(matches(RegExp(r'SUBSCRIPTION|ENFORCED|COMM\.|locked|grace', caseSensitive: false))));
    }
  });

  testWidgets('the same in Arabic', (tester) async {
    await tester.pumpWidget(harness(
      role: UserRole.parent,
      locale: const Locale('ar'),
      conversation: Conversation(
        id: id(), kind: ConversationKind.studentGroup, title: 'Adam', updatedAt: DateTime(2026, 12, 10), packageClosure: closed,
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('انتهت هذه الباقة'), findsOneWidget);
    expect(find.text('Adam: 8 حصص'), findsOneWidget);
  });

  testWidgets('a viewer who can still write (the teacher, staff) keeps the composer', (tester) async {
    await tester.pumpWidget(harness(
      role: UserRole.teacher,
      conversation: Conversation(
        id: id(), kind: ConversationKind.studentGroup, title: 'Adam', updatedAt: DateTime(2026, 12, 10),
        packageClosure: const PackageClosure(canWrite: true, canRenew: false, children: [ClosedPackage(id: 'k1', name: 'Adam')]),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('package-closed-panel')), findsNothing);
    expect(find.byType(MessageComposer), findsOneWidget);
  });

  test('packageClosure is read as sent; open, absent or malformed reads as open', () {
    final c = WireMappers.packageClosure({
      'closed': true, 'canWrite': false, 'canRenew': true,
      'children': [{'id': 'k1', 'name': 'Adam', 'lessonsIncluded': 8, 'startsOn': '2026-11-01', 'endsOn': '2026-11-30'}, {'name': 'no id'}],
    })!;
    expect(c.canWrite, isFalse);
    expect(c.canRenew, isTrue);
    expect(c.children.single.lessonsIncluded, 8);
    expect(c.children.single.endsOn, DateTime(2026, 11, 30));
    expect(WireMappers.packageClosure(null), isNull);
    expect(WireMappers.packageClosure({'closed': false}), isNull);
    expect(WireMappers.packageClosure('x'), isNull);
  });

  const parentNotice = 'انتهت باقتك. تواصل مع المشرفة للتجديد أو لتفعيل حصص مرة أخرى.';

  testWidgets('group package lock: the parent sees ONLY the server notice (no composer, no extra text)', (tester) async {
    await tester.pumpWidget(harness(
      role: UserRole.parent,
      locale: const Locale('ar'),
      conversation: Conversation(
        id: id(), kind: ConversationKind.studentGroup, title: 'Adam', updatedAt: DateTime(2026, 12, 20),
        packageClosure: const PackageClosure(canWrite: false, canRenew: true, noticeAr: parentNotice, noticeEn: 'x'),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('package-closed-notice')), findsOneWidget);
    expect(find.text(parentNotice), findsOneWidget);
    expect(find.byType(MessageComposer), findsNothing);
    expect(find.byKey(const ValueKey('package-closed-open')), findsNothing);
  });

  testWidgets('group package lock: the teacher reads the group as locked, with the student named', (tester) async {
    await tester.pumpWidget(harness(
      role: UserRole.teacher,
      locale: const Locale('ar'),
      conversation: Conversation(
        id: id(), kind: ConversationKind.studentGroup, title: 'Adam', updatedAt: DateTime(2026, 12, 20),
        packageClosure: const PackageClosure(
          canWrite: false, canRenew: false, noticeAr: 'آدم متوقف لحين التجديد', noticeEn: 'Adam is stopped until renewal',
          children: [ClosedPackage(id: 'k1', name: 'آدم')],
        ),
      ),
    ));
    await tester.pumpAndSettle();
    expect(find.text('آدم متوقف لحين التجديد'), findsOneWidget);
    expect(find.byType(MessageComposer), findsNothing);
  });

  test('the notice and a stopped lesson are read as sent', () {
    final c = WireMappers.packageClosure({
      'closed': true, 'canWrite': false, 'canRenew': true, 'notice': {'ar': 'a', 'en': 'e'}, 'children': [],
    })!;
    expect(c.noticeFor('ar'), 'a');
    expect(c.noticeFor('en'), 'e');
    expect(WireMappers.packageClosure({'closed': true, 'children': []})!.noticeFor('ar'), isNull);
  });
}
