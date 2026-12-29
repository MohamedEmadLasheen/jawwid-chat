import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/core/data/http/http_billing_repository.dart';
import 'package:jawwid_chat/core/data/wire/wire_mappers.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/billing/presentation/subscription_cards.dart';
import 'package:jawwid_chat/features/lessons/presentation/teacher_schedule_screen.dart' show scheduleStatus;
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/my_calendar.dart';
import 'package:jawwid_chat/shared/models/parent_billing.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// PD-97: several subjects per private student, the Flutter side. Everything is additive: an
/// older server's payload (no `packages`, no `subject`) must read exactly as before.
void main() {
  Widget host(Widget child, {Locale locale = const Locale('en')}) => MaterialApp(
        locale: locale,
        theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        home: Scaffold(body: SingleChildScrollView(child: child)),
      );

  Map<String, Object?> billing(List<Object?>? packages) => {
        'subscriptions': [
          {
            'child': {'id': 'k1', 'name': 'Adam'},
            'lessonsLeft': 5,
            'state': 'open',
            'packages': ?packages,
          },
        ],
      };

  group('parse', () {
    test('packages[] per child, a closed subject among them', () {
      final s = parseParentBilling(billing([
        {'subjectId': null, 'subjectName': 'Quran', 'lessonsIncluded': 8, 'lessonsUsed': 3, 'lessonsLeft': 5, 'state': 'open'},
        {'subjectId': 's2', 'subjectName': 'Arabic', 'lessonsIncluded': 8, 'lessonsUsed': 8, 'lessonsLeft': 0, 'state': 'closed'},
      ])).subscriptions.single;
      expect(s.hasSeveralSubjects, isTrue);
      expect(s.packages.map((p) => (p.subjectId, p.subjectName, p.lessonsLeft, p.state)), [
        (null, 'Quran', 5, SubjectPackageState.open),
        ('s2', 'Arabic', 0, SubjectPackageState.closed),
      ]);
    });

    test('an older server sends none: nothing changes', () {
      final s = parseParentBilling(billing(null)).subscriptions.single;
      expect(s.packages, isEmpty);
      expect(s.hasSeveralSubjects, isFalse);
      expect(s.lessonsLeft, 5);
    });

    test('a subject on a lesson, a calendar entry and a ticket; absent reads as null', () {
      expect(subjectNameOf({'id': 's', 'name': 'Arabic'}), 'Arabic');
      expect(subjectNameOf(null), isNull);
      expect(subjectNameOf({'id': 's', 'name': ' '}), isNull);
      final cal = MyCalendar.fromJson({
        'zone': 'Asia/Dubai',
        'from': '2026-12-30',
        'to': '2026-12-30',
        'lessons': [
          {
            'id': 'a',
            'startsAt': '2026-12-30T10:00:00.000Z',
            'endsAt': '2026-12-30T10:30:00.000Z',
            'learner': {'name': 'Adam'},
            'subject': {'id': 's', 'name': 'Arabic'},
          },
        ],
      });
      expect(cal?.lessons.single.subjectName, 'Arabic');
    });

    test('a student chat names its subject', () {
      final c = WireMappers.conversation({
        'id': 'c1',
        'type': 'student_group',
        'title': 'Adam',
        'subject': {'id': 's2', 'name': 'Arabic'},
      }, viewerRole: UserRole.parent);
      expect(c.subjectName, 'Arabic');
      expect(c.copyWith(unreadCount: 1).subjectName, 'Arabic');
      expect(WireMappers.conversation({'id': 'c2', 'type': 'student_group', 'title': 'Adam'}, viewerRole: UserRole.parent).subjectName, isNull);
    });
  });

  group('card', () {
    ChildSubscription child() => const ChildSubscription(
          childId: 'k1',
          childName: 'Adam',
          lessonsLeft: 5,
          packages: [
            SubjectPackage(subjectName: 'Quran', lessonsLeft: 5),
            SubjectPackage(subjectId: 's2', subjectName: 'Arabic', lessonsLeft: 0, state: SubjectPackageState.closed),
          ],
        );

    testWidgets('one row per subject; the stopped one says so and renews only itself', (tester) async {
      final asked = <String?>[];
      await tester.pumpWidget(host(ChildSubscriptionCard(
        subscription: child(),
        onPay: () {},
        onRequestRenewal: () => asked.add('whole'),
        onRequestSubjectRenewal: asked.add,
      )));
      expect(find.text('Quran: 5 lessons left'), findsOneWidget);
      expect(find.text('Arabic: stopped, waiting for the next package'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('subscription-subject-renew-k1-s2')));
      expect(asked, ['s2']);
    });

    testWidgets('Arabic, narrow phone width: no overflow', (tester) async {
      tester.view.physicalSize = const Size(320, 640);
      tester.view.devicePixelRatio = 1;
      addTearDown(tester.view.reset);
      await tester.pumpWidget(host(
        ChildSubscriptionCard(subscription: child(), onPay: () {}, onRequestRenewal: () {}, onRequestSubjectRenewal: (_) {}),
        locale: const Locale('ar'),
      ));
      expect(find.textContaining('Arabic'), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('a single package keeps the old card', (tester) async {
      await tester.pumpWidget(host(ChildSubscriptionCard(
        subscription: const ChildSubscription(childId: 'k1', childName: 'Adam', lessonsLeft: 5, packages: [SubjectPackage(subjectName: 'Quran', lessonsLeft: 5)]),
        onPay: () {},
        onRequestRenewal: () {},
      )));
      expect(find.byKey(const ValueKey('subscription-left-k1')), findsOneWidget);
      expect(find.textContaining('Quran'), findsNothing);
    });
  });

  testWidgets('a stopped lesson names its subject; without one, the old words', (tester) async {
    late L10n l10n;
    await tester.pumpWidget(host(Builder(builder: (c) {
      l10n = L10n.of(c);
      return const SizedBox();
    })));
    ScheduledLesson lesson(String? subject) => ScheduledLesson(
          id: 'l',
          learnerName: 'Adam',
          startsAt: DateTime(2026, 12, 30, 10),
          endsAt: DateTime(2026, 12, 30, 11),
          kind: 'regular',
          phase: 'upcoming',
          packageStopped: true,
          subjectName: subject,
        );
    expect(scheduleStatus(l10n, lesson('Arabic')).$1, 'Arabic: stopped until renewal');
    expect(scheduleStatus(l10n, lesson(null)).$1, 'Stopped until renewal');
  });
}
