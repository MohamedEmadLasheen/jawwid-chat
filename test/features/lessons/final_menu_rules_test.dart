import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_menu.dart';
import 'package:jawwid_chat/features/lessons/presentation/child_schedule_screen.dart';
import 'package:jawwid_chat/features/messages/presentation/message_composer.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';

/// Owner decisions, 2026-12-13 (final): a parent's or a teacher's app offers NO "Change lesson time" (not in the "+" menu,
/// not on the child's Schedule) and NO make-up booking (not in the menu, not behind "Other lessons"). Those stay with
/// the supervisor, the manager and staff, who use the Admin Web. The server still offers the tickets; this build does
/// not know them, so it never draws them.
void main() {
  final base = DateTime(2026, 12, 13, 17);

  /// What the server sends for a parent in one group chat with two siblings: both kinds the owner removed, and apologies.
  List<LessonTicket> serverAnswer() {
    final rows = <(String, String, String, int)>[
      ('apology', 'adam-14', 'adam', 1),
      ('apology', 'adam-20', 'adam', 7),
      ('apology', 'huda-15', 'huda', 2),
      ('book_makeup', 'adam-old', 'adam', -5),
      ('book_makeup', 'huda-old', 'huda', -4),
      ('change_lesson_time', '', 'adam', 0),
      ('change_lesson_time', '', 'huda', 0),
    ];
    return [
      for (final (wire, id, learner, days) in rows)
        if (LessonTicketKind.parse(wire) case final kind?)
          LessonTicket(
            kind: kind,
            lessonId: id.isEmpty ? null : id,
            learnerId: learner,
            learnerName: learner,
            startsAt: id.isEmpty ? null : base.add(Duration(days: days)),
            endsAt: id.isEmpty ? null : base.add(Duration(days: days, minutes: 30)),
          ),
    ];
  }

  Widget app(Widget home, {Locale locale = const Locale('en'), LessonRepository? lessons}) => ProviderScope(
        overrides: [if (lessons != null) lessonRepositoryProvider.overrideWithValue(lessons)],
        child: MaterialApp(
          locale: locale,
          theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
          home: Scaffold(body: home),
        ),
      );

  test('this build does not know "Change lesson time" or "Book the make-up lesson": the server\'s tickets for them are not offered', () {
    expect(LessonTicketKind.parse('change_lesson_time'), isNull);
    expect(LessonTicketKind.parse('book_makeup'), isNull);
    expect(LessonTicketKind.parse('apology'), LessonTicketKind.apology);
  });

  test('the menu built from the server\'s answer holds apologies only: no make-up, no change-time', () {
    final menu = lessonMenu(serverAnswer());
    expect(menu.tickets.map((t) => t.kind.name).toSet(), {'apology'});
    expect(menu.tickets, hasLength(1));
  });

  for (final (locale, apology, changeTime, makeup, other) in [
    (const Locale('en'), 'Apologise for the lesson', 'Change lesson time', 'Book the make-up lesson', 'Other lessons'),
    (const Locale('ar'), 'اعتذار عن الحصة', 'تغيير موعد الحصة', 'حجز حصة التعويض', 'أخرى'),
  ]) {
    testWidgets('${locale.languageCode}: the "+" menu shows one apology and no change-time, make-up or "Other lessons" entry', (tester) async {
      final menu = lessonMenu(serverAnswer());
      await tester.pumpWidget(app(
        locale: locale,
        Builder(builder: (context) => TextButton(onPressed: () => showComposerMenu(context, tickets: menu.tickets), child: const Text('+'))),
      ));
      await tester.tap(find.text('+'));
      await tester.pumpAndSettle();
      expect(find.text(apology), findsOneWidget);
      expect(find.text(changeTime), findsNothing);
      expect(find.text(makeup), findsNothing);
      expect(find.textContaining(other), findsNothing);
      expect(find.byKey(const ValueKey('ticket-more-lessons')), findsNothing);
    });
  }

  testWidgets('the child\'s Schedule has no "Change lesson time" button, in English or Arabic', (tester) async {
    tester.view.physicalSize = const Size(1170, 4000);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    for (final (locale, label) in [(const Locale('en'), 'Change lesson time'), (const Locale('ar'), 'تغيير موعد الحصة')]) {
      await tester.pumpWidget(app(
        locale: locale,
        lessons: _Schedule(),
        const ChildScheduleScreen(learnerId: 'k1', childName: 'learner_k'),
      ));
      await tester.pumpAndSettle();
      expect(find.byType(ChildScheduleScreen), findsOneWidget);
      expect(find.byKey(const ValueKey('child-schedule-change')), findsNothing);
      expect(find.text(label), findsNothing);
      expect(find.byType(FilledButton), findsNothing);
    }
  });
}

class _Schedule extends NoLessonRepository {
  @override
  Future<ChildSchedule> childSchedule(String learnerId) async =>
      ChildSchedule(slots: [GroupChildSlot(weekday: 1, start: '17:00', durationMinutes: 30, nextStartsAt: DateTime(2026, 12, 14, 17))]);

  @override
  Future<List<ScheduledLesson>> learnerLessons(String learnerId, DateTime from, DateTime to) async => const [];
}
