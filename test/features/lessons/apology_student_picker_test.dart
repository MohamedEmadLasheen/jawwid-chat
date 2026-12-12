import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_menu.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_reason.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_ticket_sheet.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

/// Owner decisions, 2026-12-13 (final): the "+" menu has ONE apology entry per group. In a group with more than one child
/// that entry opens a student picker inside the sheet -- one student, one request, to THAT child's next upcoming lesson;
/// in a group with one child the sheet opens straight in. There is no "both at once": each lesson is decided on its own.
void main() {
  final base = DateTime(2026, 12, 13, 17);
  LessonTicket ticket(LessonTicketKind kind, String lesson, String learner, int days) => LessonTicket(
        kind: kind,
        lessonId: lesson,
        learnerId: learner,
        learnerName: learner,
        startsAt: base.add(Duration(days: days)),
        endsAt: base.add(Duration(days: days, minutes: 30)),
      );

  // The server's answer for one group of two siblings: each child has several lessons in the window.
  List<LessonTicket> siblings(LessonTicketKind kind) => [
        ticket(kind, 'adam-14', 'Adam', 1),
        ticket(kind, 'adam-20', 'Adam', 7),
        ticket(kind, 'huda-15', 'Huda', 2),
        ticket(kind, 'huda-22', 'Huda', 9),
      ];

  late _Recording repo;

  Widget app(Widget home, {Locale locale = const Locale('en'), UserRole role = UserRole.parent}) => ProviderScope(
        overrides: [
          lessonRepositoryProvider.overrideWithValue(repo),
          lessonReasonRepositoryProvider.overrideWithValue(const _Reasons()),
          currentRoleProvider.overrideWithValue(role),
        ],
        child: MaterialApp(
          locale: locale,
          theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
          home: Scaffold(body: home),
        ),
      );

  /// The chat's "+": the menu the phone builds from [tickets], then what a tap on the entry opens -- as chat_screen does it.
  Widget plus(List<LessonTicket> tickets) {
    final menu = lessonMenu(tickets);
    return Builder(
      builder: (context) => TextButton(
        onPressed: () async {
          final choice = await showComposerMenu(context, tickets: menu.tickets);
          if (choice case TicketChoice(:final ticket) when context.mounted) {
            await openLessonTicket(context, ticket, choices: menu.apologyChoices);
          }
        },
        child: const Text('+'),
      ),
    );
  }

  Future<void> openEntry(WidgetTester tester, String label) async {
    await tester.tap(find.text('+'));
    await tester.pumpAndSettle();
    expect(find.text(label), findsOneWidget, reason: 'one apology entry in the group');
    await tester.tap(find.text(label));
    await tester.pumpAndSettle();
  }

  setUp(() => repo = _Recording());

  testWidgets('two siblings: ONE entry; the sheet asks which student; each request goes to that child\'s next lesson, on its own', (tester) async {
    tester.view.physicalSize = const Size(1170, 3000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(plus(siblings(LessonTicketKind.apology))));

    await openEntry(tester, 'Apologise for the lesson');
    expect(find.byKey(const ValueKey('apology-student-picker')), findsOneWidget);
    expect(find.text('Choose the student'), findsOneWidget);
    expect(find.byKey(const ValueKey('apology-student-Adam')), findsOneWidget);
    expect(find.byKey(const ValueKey('apology-student-Huda')), findsOneWidget);
    // Nothing can be sent before a student is chosen.
    await tester.tap(find.text('Travel'));
    await tester.pump();
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('lesson-ticket-submit'))).onPressed, isNull);

    // Huda: her next lesson is the one asked for -- not Adam's, not her later one.
    await tester.tap(find.byKey(const ValueKey('apology-student-Huda')));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('lesson-ticket-submit')));
    await tester.pumpAndSettle();
    expect(repo.requests, [('huda-15', LessonTicketKind.apology, 'travel')]);
    expect(find.text('Request sent'), findsOneWidget);
    await tester.tap(find.text('Done'));
    await tester.pumpAndSettle();

    // Adam is a second, separate request -- for his own next lesson.
    await openEntry(tester, 'Apologise for the lesson');
    await tester.tap(find.byKey(const ValueKey('apology-student-Adam')));
    await tester.pump();
    await tester.tap(find.text('Illness'));
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('lesson-ticket-submit')));
    await tester.pumpAndSettle();
    expect(repo.requests, [('huda-15', LessonTicketKind.apology, 'travel'), ('adam-14', LessonTicketKind.apology, 'illness')]);
  });

  testWidgets('one child in the group: the sheet opens straight in, with no picker', (tester) async {
    await tester.pumpWidget(app(plus([ticket(LessonTicketKind.apology, 'adam-14', 'Adam', 1), ticket(LessonTicketKind.apology, 'adam-20', 'Adam', 7)])));
    await openEntry(tester, 'Apologise for the lesson');
    expect(find.byKey(const ValueKey('apology-student-picker')), findsNothing);
    expect(find.text('Choose the student'), findsNothing);
    await tester.tap(find.text('Travel'));
    await tester.pump();
    expect(tester.widget<FilledButton>(find.byKey(const ValueKey('lesson-ticket-submit'))).onPressed, isNotNull);
    await tester.tap(find.byKey(const ValueKey('lesson-ticket-submit')));
    await tester.pumpAndSettle();
    expect(repo.requests, [('adam-14', LessonTicketKind.apology, 'travel')]);
  });

  testWidgets('a teacher with two children in the group is asked which student, too', (tester) async {
    tester.view.physicalSize = const Size(1170, 3000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(plus(siblings(LessonTicketKind.teacherApology)), role: UserRole.teacher));
    await openEntry(tester, "I can't teach this lesson");
    expect(find.byKey(const ValueKey('apology-student-picker')), findsOneWidget);
    await tester.tap(find.byKey(const ValueKey('apology-student-Adam')));
    await tester.pump();
    await tester.tap(find.text('Illness'));
    await tester.enterText(find.byKey(const ValueKey('lesson-ticket-main')), 'a fever');
    await tester.pump();
    await tester.tap(find.byKey(const ValueKey('lesson-ticket-submit')));
    await tester.pumpAndSettle();
    expect(repo.requests, [('adam-14', LessonTicketKind.teacherApology, 'illness')]);
  });

  testWidgets('Arabic: the picker reads naturally', (tester) async {
    tester.view.physicalSize = const Size(1170, 3000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    await tester.pumpWidget(app(plus(siblings(LessonTicketKind.apology)), locale: const Locale('ar')));
    await openEntry(tester, 'اعتذار عن الحصة');
    expect(find.text('اختر الطالب'), findsOneWidget);
    expect(find.byKey(const ValueKey('apology-student-picker')), findsOneWidget);
  });

  test('the menu keeps ONE entry and remembers each child\'s next lesson for the picker', () {
    final menu = lessonMenu(siblings(LessonTicketKind.apology));
    expect(menu.tickets.map((t) => t.lessonId), ['adam-14']);
    expect(menu.apologyChoices.map((t) => t.lessonId), ['adam-14', 'huda-15']);
    expect(lessonMenu([ticket(LessonTicketKind.apology, 'a', 'Adam', 1)]).apologyChoices, hasLength(1));
    expect(lessonMenu(const []).apologyChoices, isEmpty);
  });
}

const _reasons = <LessonReason>[
  LessonReason(code: 'illness', labelAr: 'مرض', labelEn: 'Illness', requiresText: false),
  LessonReason(code: 'travel', labelAr: 'سفر', labelEn: 'Travel', requiresText: false),
];

class _Reasons implements LessonReasonRepository {
  const _Reasons();

  @override
  Future<List<LessonReason>> reasons(LessonReasonSide side) async => _reasons;
}

class _Recording extends NoLessonRepository {
  final requests = <(String, LessonTicketKind, String?)>[];

  @override
  Future<void> apologise(String lessonId, LessonTicketKind kind, {String? reason, String? category}) async {
    requests.add((lessonId, kind, category));
  }
}
