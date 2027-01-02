import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/management/domain/management_home.dart';
import 'package:jawwid_chat/features/management/presentation/management_home_screen.dart';

import 'home_harness.dart';

/// الرئيسية: every number and row opens its own place; the server decides what is drawn; fake data only.
void main() {
  const tile = DashTile.new;
  DashTile n(int count, {bool capped = false}) =>
      DashTile(count: count, capped: capped);

  FakeHome full() => FakeHome(
    payroll: 2,
    hiring: 1,
    sections: {
      'tasks': {'tasks.awaiting_decision': n(5), 'tasks.unmanaged': n(2)},
      'lessons': {
        'lessons.today_upcoming': n(4),
        'lessons.today_unreported': n(1),
        'lessons.today_held': n(3),
        'lessons.today_student_absent': n(0),
        'lessons.today_teacher_absent': n(2),
        'lessons.today_cancelled': n(0),
        'lessons.needs_outcome': n(6),
      },
      'billing': {
        'instalments.overdue': n(7),
        'receipts.pending': n(9, capped: true),
      },
      'structure': {'learners.unsupervised': n(3)},
    },
  );

  final chats = [
    waitingChat(
      'a',
      minutesAgo: 30,
      supervisor: 's1',
      supervisorName: 'Fake Supervisor One',
    ),
    waitingChat(
      'b',
      minutesAgo: 200,
      supervisor: 's1',
      supervisorName: 'Fake Supervisor One',
    ),
    waitingChat(
      'c',
      minutesAgo: 3000,
      supervisor: 's2',
      supervisorName: 'Fake Supervisor Two',
    ),
  ];

  // Each tap and where it must go: the row's own filtered place, never a dead end.
  final targets = <String, String>{
    'home-decision-payroll': '/manage/payroll',
    'home-decision-hiring': '/manage/hiring?stage=management_meeting',
    'home-decision-tasks': '/manage/tasks/list?view=decisions',
    'home-decision-unmanaged': '/manage/tasks/list?view=all&unmanaged=true',
    'home-family-s1': '/chats?view=waiting&supervisor=s1',
    'home-family-s2': '/chats?view=waiting&supervisor=s2',
    'home-families-all': '/chats?view=waiting',
    'home-tile-lessons.today': '/manage/schedule',
    'home-tile-lessons.needs_outcome': '/manage/web/needsAction',
    'home-tile-lessons.today_teacher_absent': '/manage/schedule',
    'home-tile-instalments.overdue': '/manage/payments?tab=instalments',
    'home-tile-receipts.pending': '/manage/payments?tab=receipts',
    'home-tile-learners.unsupervised': '/manage/web/unsupervised',
  };

  for (final entry in targets.entries) {
    testWidgets('${entry.key} opens ${entry.value}', (tester) async {
      tester.view.physicalSize = const Size(1000, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: full(),
        chats: chats,
      );
      final finder = find.byKey(ValueKey(entry.key));
      expect(finder, findsOneWidget);
      await tester.tap(finder);
      await tester.pumpAndSettle();
      expect(find.text('at ${entry.value}'), findsOneWidget);
    });
  }

  testWidgets(
    'numbers are the server\'s: decisions badge, today sum, capped plus sign, per-supervisor waits',
    (tester) async {
      tester.view.physicalSize = const Size(1000, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: full(),
        chats: chats,
        locale: 'en',
      );
      // payroll 2 + hiring 1 + decisions 5 (the 2 only the owner can move are among them).
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('home-decisions')),
          matching: find.text('8'),
        ),
        findsOneWidget,
      );
      // today's lessons: the six outcome tiles add up.
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('home-tile-lessons.today')),
          matching: find.text('10'),
        ),
        findsOneWidget,
      );
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('home-tile-receipts.pending')),
          matching: find.text('9+'),
        ),
        findsOneWidget,
      );
      // Longest wait first: Supervisor Two (two days) above Supervisor One.
      expect(
        tester.getTopLeft(find.text('Fake Supervisor Two')).dy,
        lessThan(tester.getTopLeft(find.text('Fake Supervisor One')).dy),
      );
      expect(find.text('Oldest: 2 days'), findsOneWidget);
      expect(
        find.descendant(
          of: find.byKey(const ValueKey('home-families')),
          matching: find.text('3'),
        ),
        findsWidgets,
      );
    },
  );

  testWidgets(
    'what the server refuses is not drawn, and a number it left out is not a zero',
    (tester) async {
      tester.view.physicalSize = const Size(1000, 2400);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      final repo = FakeHome(
        // no payroll, no hiring (refused); tasks and lessons answer, billing and structure are refused.
        sections: {
          'tasks': {'tasks.awaiting_decision': n(1)},
          'lessons': {'lessons.today_upcoming': n(2)},
        },
      );
      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: repo,
        chats: const [],
      );
      expect(find.byKey(const ValueKey('home-decision-payroll')), findsNothing);
      expect(find.byKey(const ValueKey('home-decision-hiring')), findsNothing);
      expect(
        find.byKey(const ValueKey('home-decision-unmanaged')),
        findsNothing,
      );
      expect(find.byKey(const ValueKey('home-decision-tasks')), findsOneWidget);
      expect(
        find.byKey(const ValueKey('home-tile-lessons.today')),
        findsOneWidget,
      );
      for (final gone in [
        'lessons.needs_outcome',
        'instalments.overdue',
        'receipts.pending',
        'learners.unsupervised',
        'lessons.today_teacher_absent',
      ]) {
        expect(
          find.byKey(ValueKey('home-tile-$gone')),
          findsNothing,
          reason: gone,
        );
      }
      // Nobody waiting: said in words.
      expect(find.byKey(const ValueKey('home-families')), findsOneWidget);
    },
  );

  testWidgets(
    'nothing waiting for a decision says so; a viewer with no decision sources gets no card',
    (tester) async {
      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: FakeHome(
          payroll: 0,
          sections: {
            'tasks': {'tasks.awaiting_decision': n(0)},
          },
        ),
        locale: 'en',
      );
      expect(
        find.text('Nothing is waiting for your decision.'),
        findsOneWidget,
      );
      expect(find.byKey(const ValueKey('home-decision-payroll')), findsNothing);

      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: FakeHome(),
        locale: 'en',
      );
      expect(find.byKey(const ValueKey('home-decisions')), findsNothing);
    },
  );

  testWidgets('a part that fails says so and retries; the other parts stay', (
    tester,
  ) async {
    final repo = FakeHome(
      payroll: 1,
      sections: {
        'tasks': {'tasks.awaiting_decision': n(1)},
      },
      failing: {'lessons'},
    );
    await pumpHome(
      tester,
      const ManagementHomeScreen(),
      repo: repo,
      locale: 'en',
    );
    expect(find.text("Couldn't load this part. Try again."), findsOneWidget);
    expect(find.byKey(const ValueKey('home-decision-payroll')), findsOneWidget);
    final before = repo.calls.where((c) => c == 'dashboard:lessons').length;
    await tester.tap(find.byKey(const ValueKey('home-part-retry')));
    await tester.pumpAndSettle();
    expect(
      repo.calls.where((c) => c == 'dashboard:lessons').length,
      greaterThan(before),
    );
  });

  for (final (name, locale, brightness, scale) in [
    ('Arabic, dark', 'ar', Brightness.dark, 1.0),
    ('English, light, large text', 'en', Brightness.light, 2.0),
    ('Arabic, large text', 'ar', Brightness.light, 2.0),
  ]) {
    testWidgets('draws without overflow: $name', (tester) async {
      tester.view.physicalSize = const Size(390, 844);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await pumpHome(
        tester,
        const ManagementHomeScreen(),
        repo: full(),
        chats: chats,
        locale: locale,
        brightness: brightness,
        textScale: scale,
      );
      expect(tester.takeException(), isNull);
      expect(find.byKey(const ValueKey('management-home')), findsOneWidget);
      // The dashboard tiles arrive by scrolling; the first card is on screen at once.
      expect(find.byKey(const ValueKey('home-decisions')), findsOneWidget);
      await tester.scrollUntilVisible(
        find.byKey(const ValueKey('home-tile-learners.unsupervised')),
        300,
        scrollable: find.byType(Scrollable).first,
      );
      expect(tester.takeException(), isNull);
      expect(tile(count: 1).count, 1);
    });
  }

  testWidgets('RTL: the chevron and the badge follow the reading direction', (
    tester,
  ) async {
    await pumpHome(
      tester,
      const ManagementHomeScreen(),
      repo: full(),
      chats: chats,
    );
    final ctx = tester.element(find.byKey(const ValueKey('home-decisions')));
    expect(Directionality.of(ctx), TextDirection.rtl);
    expect(find.text('محتاج قرارك'), findsOneWidget);
    expect(find.text('عائلات بانتظار الرد'), findsOneWidget);
  });
}
