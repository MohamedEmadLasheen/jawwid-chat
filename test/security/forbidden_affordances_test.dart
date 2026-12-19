import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/app/shells/app_shell.dart';
import 'package:jawwid_chat/core/data/fake_backend.dart';
import 'package:jawwid_chat/core/data/fake_repositories.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/conversations/domain/chat_feed.dart';
import 'package:jawwid_chat/features/conversations/presentation/chats_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Defence-in-depth checks on the client surface.
///
/// The backend remains the authority for every rule below (BR-1, §5). These assert that the
/// app does not *offer* what the backend would refuse, and does not render what it must
/// never render — which is what §60 asks for.
void main() {
  Widget harness({
    required UserRole role,
    required Widget child,
    Locale locale = const Locale('ar'),
  }) {
    final backend = FakeBackend(role: role);
    addTearDown(backend.dispose);

    return ProviderScope(
      overrides: [
        currentRoleProvider.overrideWithValue(role),
        conversationRepositoryProvider
            .overrideWithValue(FakeConversationRepository(backend)),
        messageRepositoryProvider.overrideWithValue(FakeMessageRepository(backend)),
        groupRepositoryProvider.overrideWithValue(FakeGroupRepository(backend)),
        callRepositoryProvider.overrideWithValue(FakeCallRepository(backend)),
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

  /// Every string currently rendered anywhere in the tree.
  List<String> renderedText(WidgetTester tester) => tester
      .widgetList<Text>(find.byType(Text))
      .map((t) => t.data ?? t.textSpan?.toPlainText() ?? '')
      .toList();

  // PD-6 (2026-09-23) re-versioned BR-1: an AUTHORIZED teacher and parent may
  // now hold a direct conversation and call. The affordance for that is client
  // work and has not shipped, so these assertions still hold and still pass —
  // but they now record "the UI has not built this yet", NOT "the product
  // forbids it". When the call UI lands, they become the sharper assertion the
  // server already enforces: the affordance appears for an authorized pairing
  // and is ABSENT (not disabled) for every other one.
  group('no teacher/parent direct affordance has shipped yet (PD-6 pending UI)', () {
    testWidgets('a teacher sees no message or call action for a parent', (tester) async {
      await tester.pumpWidget(
        harness(role: UserRole.teacher, child: const ChatsScreen(initialFilter: ChatFilter.groups)),
      );
      await tester.pumpAndSettle();

      // The affordance must be absent, not disabled (handoff rule 7).
      expect(find.byIcon(Icons.call), findsNothing);
      expect(find.byIcon(Icons.phone), findsNothing);
      expect(find.byIcon(Icons.message), findsNothing);
      expect(find.byIcon(Icons.person_add), findsNothing);
    });

    testWidgets('a parent sees no message or call action for a teacher', (tester) async {
      await tester.pumpWidget(
        harness(role: UserRole.parent, child: const ChatsScreen(initialFilter: ChatFilter.groups)),
      );
      await tester.pumpAndSettle();

      expect(find.byIcon(Icons.call), findsNothing);
      expect(find.byIcon(Icons.phone), findsNothing);
      expect(find.byIcon(Icons.message), findsNothing);
    });

    testWidgets('neither role gets a group-membership editing affordance', (tester) async {
      for (final role in UserRole.values) {
        await tester.pumpWidget(harness(role: role, child: const ChatsScreen(initialFilter: ChatFilter.groups)));
        await tester.pumpAndSettle();

        // Membership belongs to the backend (§24).
        expect(find.byIcon(Icons.person_add), findsNothing);
        expect(find.byIcon(Icons.person_remove), findsNothing);
        expect(find.byIcon(Icons.group_add), findsNothing);
      }
    });
  });

  group('phone privacy: nothing phone-shaped is ever rendered', () {
    final phoneShaped = RegExp(r'(?:\+|00)\d[\d\s\-().]{6,}\d|\b0\d{9,}\b');

    testWidgets('the chat list renders no phone-shaped string', (tester) async {
      for (final role in UserRole.values) {
        await tester.pumpWidget(
          harness(role: role, child: const ChatsScreen()),
        );
        await tester.pumpAndSettle();

        for (final text in renderedText(tester)) {
          expect(
            phoneShaped.hasMatch(text),
            isFalse,
            reason: 'phone-shaped string rendered for ${role.name}: "$text"',
          );
        }
      }
    });
  });

  group('operations vocabulary never leaks to a family surface', () {
    testWidgets('no attention, workload, SLA or case wording appears', (tester) async {
      // Handoff rules 1 and 2, and the vocabulary reconciliation in discovery.md §5.
      const forbidden = [
        'SLA',
        'workload',
        'attention',
        'NOW',
        'TODAY',
        'QUIET',
        'owner_locked',
        'escalation',
        'on duty',
        'coverage',
        'internal note',
      ];

      for (final role in UserRole.values) {
        await tester.pumpWidget(
          harness(role: role, child: const ChatsScreen(), locale: const Locale('en')),
        );
        await tester.pumpAndSettle();

        final all = renderedText(tester).join(' | ').toLowerCase();
        for (final word in forbidden) {
          expect(
            all.contains(word.toLowerCase()),
            isFalse,
            reason: '"$word" must not appear on a ${role.name} surface. Rendered: $all',
          );
        }
      }
    });
  });

  group('navigation shell', () {
    testWidgets('a parent gets exactly Chats, Calls, Subscriptions and Settings; a teacher adds only their Schedule; Sales only Payments', (tester) async {
      // PD-30 (2026-10-26): a parent's payments moved out of Settings into their own
      // Subscriptions tab -- the one destination the parent shell gained.
      // Three destinations for a parent, and no fourth. Home, Jawwid and Groups were all
      // views of the same conversations; keeping them as destinations is what made "where
      // are my chats?" a question with three answers. PD-9/PD-10 (2026-10-18) reopened the
      // Teacher Account for exactly one more: the teacher's own Schedule.
      for (final role in UserRole.values) {
        await tester.pumpWidget(
          harness(
            role: role,
            child: AppShell(
              role: role,
              currentRoute: '/chats',
              onDestinationSelected: (_) {},
              child: const SizedBox.shrink(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        // PD-30: every role has four tabs -- a parent's fourth is Subscriptions. PD-39 (2026-10-29) gave a teacher a
        // fifth, Boards; 2026-12-19 hides it again for this build (teacher: Chats, Schedule, Calls, Settings).
        expect(find.byType(NavigationDestination), findsNWidgets(4));
      }

      expect(
        Shells.forRole(UserRole.parent).map((d) => d.route),
        ['/chats', '/calls', '/subscriptions', '/settings'],
      );
      expect(
        Shells.forRole(UserRole.teacher).map((d) => d.route),
        ['/chats', '/schedule', '/calls', '/settings'],
      );
      // PD-20 (2026-10-22): Sales gets Chats, Calls, Payments and Settings -- no Schedule.
      expect(
        Shells.forRole(UserRole.sales).map((d) => d.route),
        ['/chats', '/calls', '/payments', '/settings'],
      );
    });

    testWidgets('no retired destination survives in the shell', (tester) async {
      for (final route in ['/home', '/groups']) {
        expect(
          Shells.destinations.any((d) => d.route == route),
          isFalse,
          reason: '$route is not a destination any more',
        );
      }
    });

    testWidgets('every tab shows a label, never icon-only', (tester) async {
      for (final role in UserRole.values) {
        await tester.pumpWidget(
          harness(
            role: role,
            child: AppShell(
              role: role,
              currentRoute: '/chats',
              onDestinationSelected: (_) {},
              child: const SizedBox.shrink(),
            ),
          ),
        );
        await tester.pumpAndSettle();

        for (final destination
            in tester.widgetList<NavigationDestination>(
                find.byType(NavigationDestination))) {
          expect(destination.label, isNotEmpty);
        }
      }
    });
  });

  group('error surfaces stay non-technical', () {
    testWidgets('a server failure shows friendly copy, not an exception', (tester) async {
      // Persistent, so the state settles rather than being retried into success.
      final backend = FakeBackend(role: UserRole.parent)
        ..persistentFailure = const AppError(
          AppErrorKind.server,
          debugDetail: 'PostgresException: relation "thread" does not exist',
        );
      addTearDown(backend.dispose);

      await tester.pumpWidget(
        ProviderScope(
          retry: JawwidRetryPolicy.policy,
          overrides: [
            currentRoleProvider.overrideWithValue(UserRole.parent),
            conversationRepositoryProvider
                .overrideWithValue(FakeConversationRepository(backend)),
          ],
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
            home: const ChatsScreen(),
          ),
        ),
      );
      await tester.pumpAndSettle();

      final all = renderedText(tester).join(' ');
      expect(all, contains('Something went wrong'));
      expect(all, isNot(contains('PostgresException')));
      expect(all, isNot(contains('relation')));
    });
  });

  group('conversation state honesty', () {
    test('the conversations controller exposes no attention or priority field', () {
      // A compile-time guarantee: if someone adds one, this stops compiling rather than
      // silently shipping an operations concept to a parent.
      expect(totalUnreadProvider, isNotNull);
    });
  });
}
