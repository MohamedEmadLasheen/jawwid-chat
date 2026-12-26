import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart' hide Page;
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/messages/presentation/chat_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_actions.dart';
import 'package:jawwid_chat/features/messages/presentation/message_bubble.dart';
import 'package:jawwid_chat/features/stickers/data/sticker_repository.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_icon.dart';
import 'package:jawwid_chat/features/stickers/presentation/sticker_picture.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/message.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

const _words = 'جَوِّد كلمات الستيكر';

Message sticker({
  bool mine = false,
  bool isSticker = true,
  MessageShield? shield,
  String conversationId = 'conv',
  String id = 'm1',
  DeliveryState state = DeliveryState.sent,
}) =>
    Message(
      id: id,
      clientMessageId: 'c-$id',
      conversationId: conversationId,
      sequence: 1,
      kind: MessageKind.image,
      body: _words,
      attachments: const [Attachment(id: 'a1', kind: MessageKind.image, mimeType: 'image/webp')],
      createdAt: DateTime.utc(2026, 12, 24, 9),
      deliveryState: state,
      isMine: mine,
      authorId: mine ? 'me' : 'someone',
      isSticker: isSticker,
      shield: shield,
    );

Widget scope(Widget child, {List<Override> overrides = const [], Locale locale = const Locale('ar'), Brightness brightness = Brightness.light}) =>
    ProviderScope(
      overrides: overrides,
      child: MaterialApp(
        locale: locale,
        theme: brightness == Brightness.dark
            ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar')
            : JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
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

class _History extends FakeMessageRepository {
  _History(super.backend, this.items);
  final List<Message> items;

  @override
  Future<Page<Message>> history(String conversationId, {String? beforeCursor, int limit = 30}) async =>
      Page(items: items, nextCursor: null, hasMore: false);

  @override
  Future<List<Message>> since(String conversationId, {required int afterSequence}) async => const [];
}

void main() {
  group('a sticker in the message list', () {
    testWidgets('no bubble, no caption, about 150 wide, time and ticks underneath', (tester) async {
      await tester.pumpWidget(scope(MessageBubble(message: sticker(mine: true), showAuthor: false)));
      await tester.pumpAndSettle();

      expect(find.byType(StickerPicture), findsOneWidget);
      final size = tester.getSize(find.byKey(const ValueKey('sticker-picture')));
      expect(size.width, inInclusiveRange(140, 160));
      expect(size.height, inInclusiveRange(140, 160));

      // No caption: the words are on the picture, never written under it.
      expect(find.text(_words), findsNothing);

      // No bubble: the box has no fill and no border.
      final box = tester.widget<AnimatedContainer>(find.byType(AnimatedContainer)).decoration! as BoxDecoration;
      expect(box.color, isNull);
      expect(box.border, isNull);

      // The ordinary status line (one tick for a sent message of mine) is still there.
      expect(find.byIcon(Icons.done), findsOneWidget);
    });

    testWidgets('light and dark: still no bubble', (tester) async {
      await tester.pumpWidget(scope(
        MessageBubble(message: sticker(), showAuthor: false),
        brightness: Brightness.dark,
      ));
      await tester.pumpAndSettle();
      final box = tester.widget<AnimatedContainer>(find.byType(AnimatedContainer)).decoration! as BoxDecoration;
      expect(box.color, isNull);
      expect(find.byType(StickerPicture), findsOneWidget);
    });

    testWidgets('OLDER APP: the same picture message without the sticker flag is an ordinary photo with its words', (tester) async {
      await tester.pumpWidget(scope(MessageBubble(message: sticker(isSticker: false), showAuthor: false)));
      await tester.pumpAndSettle();

      expect(find.byType(StickerPicture), findsNothing);
      // An ordinary bubble: filled, with the body as its caption.
      final box = tester.widget<AnimatedContainer>(find.byType(AnimatedContainer)).decoration! as BoxDecoration;
      expect(box.border, isNotNull);
      expect(find.text(_words), findsOneWidget);
    });

    testWidgets('a sticker the contact shield holds shows the same held notice as a message', (tester) async {
      const notice = 'رسالتك قيد المراجعة من الإدارة';
      await tester.pumpWidget(scope(MessageBubble(
        message: sticker(mine: true, shield: const MessageShield(state: ShieldState.held, notice: notice)),
        showAuthor: false,
      )));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('shield-notice')), findsOneWidget);
      expect(find.text(notice), findsOneWidget);
    });

    testWidgets('a deleted sticker is the ordinary "deleted" line', (tester) async {
      final deleted = Message(
        id: 'm1',
        clientMessageId: 'c',
        conversationId: 'conv',
        kind: MessageKind.image,
        attachments: const [Attachment(id: 'a1', kind: MessageKind.image)],
        createdAt: DateTime.utc(2026, 12, 24, 9),
        deliveryState: DeliveryState.sent,
        isDeleted: true,
        isSticker: true,
      );
      await tester.pumpWidget(scope(MessageBubble(message: deleted, showAuthor: false)));
      await tester.pumpAndSettle();
      expect(find.byType(StickerPicture), findsNothing);
      expect(find.text('تم حذف هذه الرسالة'), findsOneWidget);
    });
  });

  group('the long-press menu', () {
    test('"حفظ الستيكر" only on a received, published, unheld sticker', () {
      expect(actionsFor(sticker()), contains(MessageAction.saveSticker));
      expect(actionsFor(sticker(mine: true)), isNot(contains(MessageAction.saveSticker)));
      expect(actionsFor(sticker(isSticker: false)), isNot(contains(MessageAction.saveSticker)));
      expect(
        actionsFor(sticker(shield: const MessageShield(state: ShieldState.held))),
        isNot(contains(MessageAction.saveSticker)),
      );
    });

    test('reply and delete work like any message; no copy of the words, no full-screen open', () {
      final actions = actionsFor(sticker(mine: true));
      expect(actions, containsAll([MessageAction.reply, MessageAction.deleteForMe, MessageAction.deleteForEveryone]));
      expect(actions, isNot(contains(MessageAction.copy)));
      expect(actions, isNot(contains(MessageAction.open)));
    });
  });

  group('in the chat screen', () {
    late FakeBackend backend;
    late String conversationId;
    late FakeStickerRepository stickers;

    setUp(() {
      backend = FakeBackend(role: UserRole.parent);
      conversationId = backend.listConversations().first.id;
      stickers = FakeStickerRepository();
    });

    tearDown(() => backend.dispose());

    Widget chat({bool enabled = true, List<Message>? history}) {
      stickers.enabled = enabled;
      return scope(
        ChatScreen(conversationId: conversationId, title: 'Adam', kind: ConversationKind.studentGroup),
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.parent),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(
            history == null ? FakeMessageRepository(backend) : _History(backend, history),
          ),
          stickerRepositoryProvider.overrideWithValue(stickers),
        ],
      );
    }

    void iosTest(String name, Future<void> Function(WidgetTester) body) {
      testWidgets(name, (tester) async {
        debugDefaultTargetPlatformOverride = TargetPlatform.iOS;
        try {
          await body(tester);
        } finally {
          debugDefaultTargetPlatformOverride = null;
        }
      });
    }

    testWidgets('the sticker button shows beside the message box when the server flag is on', (tester) async {
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-sticker')), findsOneWidget);
      // Beside the message box: before the text field, on the same row.
      final button = tester.getCenter(find.byKey(const ValueKey('composer-sticker')));
      final field = tester.getCenter(find.byKey(const ValueKey('composer-input')));
      expect((button.dy - field.dy).abs(), lessThan(40));
    });

    testWidgets('the button is the sticker mark (square with a folded corner), not the emoji smiley', (tester) async {
      await tester.pumpWidget(chat());
      await tester.pumpAndSettle();
      expect(find.descendant(of: find.byKey(const ValueKey('composer-sticker')), matching: find.byType(StickerIcon)), findsOneWidget);
      expect(find.byIcon(Icons.emoji_emotions_outlined), findsNothing);
      expect(find.byIcon(Icons.emoji_emotions), findsNothing);
    });

    testWidgets('the button is HIDDEN when the flag is off for this account', (tester) async {
      await tester.pumpWidget(chat(enabled: false));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-sticker')), findsNothing);
    });

    testWidgets('the button is hidden when the server cannot be asked (no routes in this build)', (tester) async {
      await tester.pumpWidget(scope(
        ChatScreen(conversationId: conversationId, title: 'Adam', kind: ConversationKind.studentGroup),
        overrides: [
          currentRoleProvider.overrideWithValue(UserRole.parent),
          conversationRepositoryProvider.overrideWithValue(FakeConversationRepository(backend)),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        ],
      ));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('composer-sticker')), findsNothing);
    });

    iosTest('long press on a received sticker -> "حفظ الستيكر" calls the repository with the message id', (tester) async {
      await tester.pumpWidget(chat(history: [sticker(conversationId: conversationId)]));
      await tester.pumpAndSettle();

      await tester.longPress(find.byType(StickerPicture), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(find.text('حفظ الستيكر'), findsOneWidget);

      await tester.tap(find.text('حفظ الستيكر'));
      await tester.pumpAndSettle();
      expect(stickers.saved, ['m1']);
      expect(find.text('تم حفظ الستيكر في ستيكراتي'), findsOneWidget);
    });

    iosTest('own sticker: no "حفظ الستيكر" entry', (tester) async {
      await tester.pumpWidget(chat(history: [sticker(conversationId: conversationId, mine: true)]));
      await tester.pumpAndSettle();
      await tester.longPress(find.byType(StickerPicture), warnIfMissed: false);
      await tester.pumpAndSettle();
      expect(find.text('حفظ الستيكر'), findsNothing);
    });

    iosTest('a refused save says so and does not claim success', (tester) async {
      await tester.pumpWidget(chat(history: [sticker(conversationId: conversationId)]));
      await tester.pumpAndSettle();
      stickers.failNext = StateError('404');
      await tester.longPress(find.byType(StickerPicture), warnIfMissed: false);
      await tester.pumpAndSettle();
      await tester.tap(find.text('حفظ الستيكر'));
      await tester.pumpAndSettle();
      expect(find.text('تعذّر حفظ الستيكر. حاول مرة أخرى.'), findsOneWidget);
      expect(find.text('تم حفظ الستيكر في ستيكراتي'), findsNothing);
    });

    iosTest('a reply quotes a sticker as "ستيكر", not by the words on it', (tester) async {
      await tester.pumpWidget(chat(history: [sticker(conversationId: conversationId)]));
      await tester.pumpAndSettle();
      await tester.longPress(find.byType(StickerPicture), warnIfMissed: false);
      await tester.pumpAndSettle();
      await tester.tap(find.text('رد'));
      await tester.pumpAndSettle();
      expect(find.text('ستيكر'), findsWidgets);
      expect(find.text(_words), findsNothing);
    });
  });
}
