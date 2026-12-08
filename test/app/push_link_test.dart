// A tapped notification must land in the right chat -- cold start, background, open -- and never on the
// router's error page. The real Android payload is `jawwid-push://open/chat%3A<conversation id>`; an unknown
// or stale id goes home with a message; a stale tap is not replayed.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/app/router.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/core/network/api_client.dart';
import 'package:jawwid_chat/core/push/push_opens.dart';
import 'package:jawwid_chat/core/realtime/realtime_socket.dart';
import 'package:jawwid_chat/core/storage/secure_token_store.dart';
import 'package:jawwid_chat/features/auth/application/auth_controller.dart';
import 'package:jawwid_chat/features/auth/domain/auth_state.dart';
import 'package:jawwid_chat/features/conversations/application/chat_realtime.dart';
import 'package:jawwid_chat/features/conversations/application/realtime_keeper.dart';
import 'package:jawwid_chat/features/notifications/application/push_open_coordinator.dart';
import 'package:jawwid_chat/features/notifications/data/notifications_repository.dart';
import 'package:jawwid_chat/features/notifications/domain/inbox.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../features/calls/calls_page_fakes.dart' show ListConversations, conv;

class _NoTokens implements TokenProvider {
  @override
  Future<String?> accessToken() async => null;

  @override
  Future<String?> refresh() async => null;

  @override
  Future<void> onSessionEnded(AppError error) async {}
}

class _Taps implements PushOpens {
  final _c = StreamController<PushOpen>.broadcast();

  void tap(Map<String, Object?> payload) {
    final open = PushOpen.fromPlatform(payload);
    if (open != null) _c.add(open);
  }

  @override
  Future<void> start() async {}

  @override
  Future<void> clearDelivered() async {}

  @override
  Stream<PushOpen> opens() => _c.stream;
}

/// A server that answers 404 for a chat it does not have (a deleted or someone else's), as the real one does.
class _Chats extends ListConversations {
  _Chats(super.items);

  @override
  Future<Conversation> byId(String conversationId) async {
    for (final c in items) {
      if (c.id == conversationId) return c;
    }
    throw const AppError(AppErrorKind.notFound, code: 'conversation_not_found');
  }
}

/// The id of the push in the report: a real chat id has this shape.
const realId = 'e52d7fcc-fda7-44e7-9711-97680d4bf16b';

void main() {
  group('a stray jawwid-push location is never a page', () {
    test('every shape of it goes to the start page (home), and none is turned into a route', () {
      for (final link in [
        'jawwid-push://open/chat%3A$realId', // the payload from the report
        'jawwid-push://open/chat:$realId',
        'jawwid-push://open/n%3A$realId',
        'jawwid-push://open/chat%3A../settings/delete-account',
        'jawwid-push://open/%E0%A4%A',
        'jawwid-push://open/',
      ]) {
        expect(pushLinkLocation(Uri.parse(link)), Routes.splash, reason: link);
      }
    });
  });

  group('in the real app', () {
    late FakeBackend backend;
    late ProviderContainer container;
    late _Taps taps;
    late DateTime now;

    setUp(() {
      backend = FakeBackend(role: UserRole.parent);
      taps = _Taps();
      now = DateTime.utc(2026, 12, 4, 10);
      final tokens = InMemoryTokenStore();
      final auth = FakeAuthRepository(backend: backend, tokens: tokens);
      container = ProviderContainer(
        retry: JawwidRetryPolicy.policy,
        overrides: [
          tokenStoreProvider.overrideWithValue(tokens),
          authRepositoryProvider.overrideWithValue(auth),
          conversationRepositoryProvider.overrideWithValue(_Chats([conv('c-support', 'Support')])),
          messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
          groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
          callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
          realtimeSocketProvider.overrideWithValue(SilentRealtimeSocket()),
          realtimeTokenProvider.overrideWithValue(_NoTokens()),
          chatRealtimeProvider.overrideWithValue(null),
          realtimeKeeperProvider.overrideWithValue(null),
          notificationsRepositoryProvider.overrideWithValue(FakeNotificationsRepository(entries: const [], tabs: const [InboxTab.all])),
          pushOpensProvider.overrideWithValue(taps),
          authControllerProvider.overrideWith(
            () => AuthController(repository: auth, tokens: tokens, clearLocalData: () async {}),
          ),
        ],
      );
    });

    tearDown(() {
      container.dispose();
      backend.dispose();
    });

    GoRouter router() => container.read(routerProvider);
    String location() => router().routerDelegate.currentConfiguration.last.matchedLocation;

    Future<void> settle(WidgetTester tester) async {
      for (var i = 0; i < 12; i++) {
        await tester.pump(const Duration(milliseconds: 30));
      }
    }

    Future<void> pumpApp(WidgetTester tester) async {
      await tester.pumpWidget(
        UncontrolledProviderScope(
          container: container,
          child: MaterialApp.router(
            routerConfig: router(),
            locale: const Locale('en'),
            supportedLocales: JawwidApp.supportedLocales,
            localizationsDelegates: const [
              L10n.delegate,
              GlobalMaterialLocalizations.delegate,
              GlobalWidgetsLocalizations.delegate,
              GlobalCupertinoLocalizations.delegate,
            ],
          ),
        ),
      );
      await settle(tester);
    }

    Future<void> signIn() => container.read(authControllerProvider.notifier).signIn(username: 'parent', password: 'secret');

    Map<String, Object?> chatPush(String id) => {'eventType': 'message_published', 'notificationId': 'n-1', 'conversationId': id};

    testWidgets('the raw link from the report, handed to the router, is not the error page: it lands home', (tester) async {
      await signIn();
      await pumpApp(tester);
      router().go('jawwid-push://open/chat%3A$realId');
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('GoException'), findsNothing);
      expect(find.textContaining('Page Not Found'), findsNothing);
    });

    testWidgets('an unknown chat id (a stale notification) goes back with a clear message, not an error page', (tester) async {
      final coordinator = startPushOpens(container);
      addTearDown(coordinator.dispose);
      await signIn();
      await pumpApp(tester);
      router().go(Routes.chats);
      await settle(tester);

      taps.tap(chatPush(realId));
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(location(), Routes.chats);
      expect(find.text('That chat is no longer available.'), findsOneWidget);
      expect(find.textContaining('GoException'), findsNothing);
    });

    testWidgets('a person with no chat to go back to lands on the chat list, with the same message', (tester) async {
      final coordinator = startPushOpens(container);
      addTearDown(coordinator.dispose);
      await signIn();
      container.invalidate(authControllerProvider);
      taps.tap(chatPush(realId));
      await pumpApp(tester);
      await container.read(authControllerProvider.notifier).restore();
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(location(), Routes.chats);
      expect(find.text('That chat is no longer available.'), findsOneWidget);
    });

    testWidgets('warm start: a tap while the app is in the background opens that chat, once', (tester) async {
      final coordinator = startPushOpens(container);
      addTearDown(coordinator.dispose);
      await signIn();
      await pumpApp(tester);
      router().go(Routes.chats);
      await settle(tester);

      taps.tap(chatPush('c-support'));
      await settle(tester);
      expect(location(), Routes.conversation('c-support'));
      // The same place delivered twice (the system re-sends the intent) is not stacked.
      taps.tap(chatPush('c-support'));
      await settle(tester);
      expect(location(), Routes.conversation('c-support'));
      router().pop();
      await settle(tester);
      expect(location(), Routes.chats, reason: 'one page was pushed, not two');
    });

    testWidgets('cold start: a tap that launched the app waits for the stored session, then opens that chat', (tester) async {
      await signIn();
      container.invalidate(authControllerProvider);
      expect(container.read(authControllerProvider), isA<AuthUnknown>());
      final coordinator = startPushOpens(container);
      addTearDown(coordinator.dispose);
      taps.tap(chatPush('c-support'));
      await pumpApp(tester);

      await container.read(authControllerProvider.notifier).restore();
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(location(), Routes.conversation('c-support'));
    });

    testWidgets('a tap that waited longer than two minutes is stale and is NOT replayed when the app is reopened', (tester) async {
      await signIn();
      container.invalidate(authControllerProvider);
      final coordinator = PushOpenCoordinator(container, clock: () => now)..start();
      addTearDown(coordinator.dispose);
      taps.tap(chatPush('c-support'));
      await pumpApp(tester);

      now = now.add(PushOpenCoordinator.staleAfter + const Duration(seconds: 1));
      await container.read(authControllerProvider.notifier).restore();
      await settle(tester);
      expect(location(), isNot(Routes.conversation('c-support')));
    });

    testWidgets('a notification entry that is not a chat (n:<id>) goes home, not to an error', (tester) async {
      await signIn();
      await pumpApp(tester);
      router().go('jawwid-push://open/n%3A$realId');
      await settle(tester);
      expect(tester.takeException(), isNull);
      expect(find.textContaining('GoException'), findsNothing);
    });
  });
}
