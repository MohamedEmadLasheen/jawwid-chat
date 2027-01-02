import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/presentation/chat_archive_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/features/conversations/presentation/conversation_tile.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/archived_conversation.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

class _Archive implements ConversationArchiveRepository {
  _Archive(this.rows, {this.failWith});

  List<ArchivedConversation> rows;
  final AppError? failWith;
  final deleted = <String>[];

  @override
  Future<List<ArchivedConversation>> list() async => rows;

  @override
  Future<void> deletePermanently(String conversationId) async {
    if (failWith != null) throw failWith!;
    deleted.add(conversationId);
  }
}

void main() {
  final now = DateTime.utc(2026, 12, 1, 12);

  ArchivedConversation row(String id, ArchiveKind kind, {bool mayDelete = false}) => ArchivedConversation(
        conversation: Conversation(
          id: id,
          kind: ConversationKind.adminDirect,
          title: 'Chat $id',
          updatedAt: now,
          lastMessageAt: now,
        ),
        kind: kind,
        mayDelete: mayDelete,
      );

  Widget harness(
    Widget child, {
    required ConversationArchiveRepository archive,
    UserRole role = UserRole.sales,
    Locale locale = const Locale('ar'),
  }) {
    final backend = FakeBackend(role: role);
    addTearDown(backend.dispose);
    return ProviderScope(
      overrides: [
        currentRoleProvider.overrideWithValue(role),
        conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
        conversationArchiveRepositoryProvider.overrideWithValue(archive),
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
        home: child,
      ),
    );
  }

  testWidgets(
    'two tabs side by side with their counts, each holding only its own rows',
    (tester) async {
      final archive = _Archive([
        row('d1', ArchiveKind.dead),
        row('i1', ArchiveKind.idle),
        row('i2', ArchiveKind.idle),
      ]);
      await tester.pumpWidget(
        harness(const ChatArchiveScreen(), archive: archive),
      );
      await tester.pumpAndSettle();

      // Both tabs are there at once, with their counts; never two lists stacked one under the other.
      expect(find.byKey(const ValueKey('archive-tabs')), findsOneWidget);
      expect(find.text('لا أحد متاح للرد 1'), findsOneWidget);
      expect(find.text('بلا رسائل منذ 30 يومًا 2'), findsOneWidget);
      expect(find.byKey(const ValueKey('archive-section-idle')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('archive-section-dead')),
          matching: find.byType(ConversationTile),
        ),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey('archive-tab-idle')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('archive-section-dead')), findsNothing);
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('archive-section-idle')),
          matching: find.byType(ConversationTile),
        ),
        findsNWidgets(2),
      );
    },
  );

  testWidgets('a row opens the chat', (tester) async {
    String? opened;
    await tester.pumpWidget(harness(
      ChatArchiveScreen(onOpenConversation: (id) => opened = id),
      archive: _Archive([row('d1', ArchiveKind.dead)]),
    ));
    await tester.pumpAndSettle();

    await tester.tap(find.byType(ConversationTile));
    expect(opened, 'd1');
  });

  testWidgets('no row carries a delete button, even where the server allows deleting', (tester) async {
    final archive = _Archive([row('d1', ArchiveKind.dead, mayDelete: true), row('i1', ArchiveKind.idle, mayDelete: true)]);
    await tester.pumpWidget(harness(const ChatArchiveScreen(), archive: archive));
    await tester.pumpAndSettle();
    expect(find.text('حذف نهائي'), findsNothing);
    expect(find.byKey(const ValueKey('archive-delete-d1')), findsNothing);
  });

  testWidgets('both tabs show with their counts when one or both are empty', (
    tester,
  ) async {
    await tester.pumpWidget(
      harness(
        const ChatArchiveScreen(),
        archive: _Archive([row('d1', ArchiveKind.dead)]),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('لا أحد متاح للرد 1'), findsOneWidget);
    expect(find.text('بلا رسائل منذ 30 يومًا 0'), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('archive-tab-idle')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('archive-section-empty')), findsOneWidget);
  });

  testWidgets('both tabs show even when the whole archive is empty', (
    tester,
  ) async {
    await tester.pumpWidget(
      harness(const ChatArchiveScreen(), archive: _Archive([])),
    );
    await tester.pumpAndSettle();
    expect(find.text('لا أحد متاح للرد 0'), findsOneWidget);
    expect(find.text('بلا رسائل منذ 30 يومًا 0'), findsOneWidget);
    expect(find.byKey(const ValueKey('archive-section-empty')), findsOneWidget);
  });

  group('Delete permanently from inside the open chat', () {
    Widget opener(Conversation c, _Archive archive, {void Function(bool)? onResult}) => harness(
          Scaffold(
            body: Consumer(
              builder: (context, ref, _) => TextButton(
                key: const ValueKey('go'),
                onPressed: () async => onResult?.call(await confirmAndDeleteArchivedChat(context, ref, c)),
                child: const Text('go'),
              ),
            ),
          ),
          archive: archive,
        );
    final chat = Conversation(
      id: 'd1',
      kind: ConversationKind.adminDirect,
      title: 'Chat d1',
      updatedAt: now,
      mayDeleteArchived: true,
    );

    testWidgets('confirmation names the chat; cancel deletes nothing', (tester) async {
      final archive = _Archive([row('d1', ArchiveKind.dead, mayDelete: true)]);
      bool? result;
      await tester.pumpWidget(opener(chat, archive, onResult: (r) => result = r));
      await tester.tap(find.byKey(const ValueKey('go')));
      await tester.pumpAndSettle();
      expect(find.textContaining('Chat d1'), findsWidgets);
      expect(find.textContaining('لا يمكن التراجع'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('archive-delete-cancel')));
      await tester.pumpAndSettle();
      expect(archive.deleted, isEmpty);
      expect(result, false);
    });

    testWidgets('confirming deletes through the server', (tester) async {
      final archive = _Archive([row('d1', ArchiveKind.dead, mayDelete: true)]);
      bool? result;
      await tester.pumpWidget(opener(chat, archive, onResult: (r) => result = r));
      await tester.tap(find.byKey(const ValueKey('go')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('archive-delete-confirm')));
      await tester.pumpAndSettle();
      expect(archive.deleted, ['d1']);
      expect(result, true);
    });

    testWidgets('a 409 shows the server message and the chat stays', (tester) async {
      const message = 'this conversation holds a record (lesson) that must be handled first';
      final archive = _Archive(
        [row('d1', ArchiveKind.dead, mayDelete: true)],
        failWith: const AppError(AppErrorKind.unknown, code: 'COMM.ARCHIVE_DELETE_BLOCKED', serverMessage: message),
      );
      bool? result;
      await tester.pumpWidget(opener(chat, archive, onResult: (r) => result = r));
      await tester.tap(find.byKey(const ValueKey('go')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('archive-delete-confirm')));
      await tester.pumpAndSettle();
      expect(find.text(message), findsOneWidget);
      expect(result, false);
    });
  });

  group('the entry on the chats screen', () {
    testWidgets('staff see it', (tester) async {
      await tester.pumpWidget(harness(const ChatsScreen(), archive: _Archive([])));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('open-chat-archive')), findsOneWidget);
    });

    for (final role in [UserRole.parent, UserRole.teacher]) {
      testWidgets('$role does not', (tester) async {
        await tester.pumpWidget(harness(const ChatsScreen(), archive: _Archive([]), role: role));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('open-chat-archive')), findsNothing);
      });
    }
  });
}
