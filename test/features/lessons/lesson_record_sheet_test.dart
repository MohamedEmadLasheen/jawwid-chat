// PD-15, management app: the full lesson record from a lesson card (web LessonRecordDialog): correct the outcome, delete a
// report and resend it, history, ask the teacher. The server decides each action; its refusal is shown. Teacher and
// parent apps are unchanged.
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/application/lesson_record_providers.dart';
import 'package:jawwid_chat/features/lessons/data/lesson_record_repository.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_card_view.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_record_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

void main() {
  final started = DateTime.utc(2026, 10, 31, 19);

  LessonRecord held({
    bool report = true,
    String? outcome = 'held',
    bool deleted = false,
  }) => LessonRecord(
    id: 'l1',
    learnerName: 'Child One',
    subjectName: 'Quran',
    teacherName: 'Teacher One',
    startsAt: started,
    outcome: outcome,
    report: report
        ? LessonRecordReport(
            version: 2,
            deletedAt: deleted ? started : null,
            draft: const LessonReportDraft(
              lessonNumber: 5,
              coveredTopics: ['revision'],
              covered: 'Al-Fatiha',
              rating: 4,
              nextTasks: ['nothing'],
              note: 'private line',
            ),
          )
        : null,
  );

  Widget app(
    Widget child,
    FakeLessonRecordRepository repo, {
    Locale locale = const Locale('en'),
    bool dark = false,
    double textScale = 1,
    UserRole role = UserRole.sales,
    bool offered = true,
  }) {
    return ProviderScope(
      overrides: [
        lessonRecordRepositoryProvider.overrideWithValue(repo),
        currentRoleProvider.overrideWithValue(role),
        lessonRecordOfferedProvider.overrideWithValue(offered),
      ],
      child: MaterialApp(
        locale: locale,
        theme: dark
            ? JawwidTheme.dark(isArabic: locale.languageCode == 'ar')
            : JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        builder: (context, c) => MediaQuery(
          data: MediaQuery.of(context)
              .copyWith(textScaler: TextScaler.linear(textScale)),
          child: c!,
        ),
        home: Scaffold(body: child),
      ),
    );
  }

  Future<void> open(
    WidgetTester tester,
    FakeLessonRecordRepository repo, {
    Locale locale = const Locale('en'),
    bool dark = false,
    double textScale = 1,
  }) async {
    await tester.binding.setSurfaceSize(const Size(400, 800));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    await tester.pumpWidget(
      app(
        Builder(
          builder: (c) => TextButton(
            onPressed: () => showLessonRecordSheet(c, 'l1'),
            child: const Text('open'),
          ),
        ),
        repo,
        locale: locale,
        dark: dark,
        textScale: textScale,
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();
  }

  Future<void> tapKey(WidgetTester tester, String key) async {
    await tester.ensureVisible(find.byKey(ValueKey(key)));
    await tester.tap(find.byKey(ValueKey(key)));
    await tester.pumpAndSettle();
  }

  Future<void> typeReason(WidgetTester tester, String text) async {
    await tester.ensureVisible(find.byKey(const ValueKey('lr-reason')));
    await tester.enterText(find.byKey(const ValueKey('lr-reason')), text);
    await tester.pump();
  }

  group('the record', () {
    testWidgets(
      'shows the lesson, the outcome and the report, with every action a held lesson with a report has',
      (tester) async {
        await open(tester, FakeLessonRecordRepository(record: held()));
        expect(find.text('Lesson record — Child One · Quran'), findsOneWidget);
        expect(find.text('Student attended'), findsOneWidget);
        expect(find.textContaining('Teacher One'), findsOneWidget);
        expect(find.text('Revision · Al-Fatiha'), findsOneWidget);
        expect(find.text('private line'), findsOneWidget);
        for (final k in [
          'lr-edit',
          'lr-request',
          'lr-delete',
          'lr-correct',
          'lr-history',
        ]) {
          expect(find.byKey(ValueKey(k)), findsWidgets, reason: k);
        }
      },
    );

    testWidgets(
      'a lesson that started with no report offers to ask the teacher for it',
      (tester) async {
        final repo = FakeLessonRecordRepository(
          record: held(report: false, outcome: null),
        );
        await open(tester, repo);
        expect(find.text('No outcome yet'), findsOneWidget);
        expect(find.byKey(const ValueKey('lr-edit')), findsNothing);
        expect(find.byKey(const ValueKey('lr-delete')), findsNothing);
        await tapKey(tester, 'lr-request');
        expect(find.text('Ask for the report — Child One'), findsOneWidget);
        // A reason is required.
        await tapKey(tester, 'lr-save');
        expect(repo.calls, isEmpty);
        expect(find.text('Required'), findsOneWidget);
        await typeReason(tester, 'Please file it');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, ['request']);
        expect(repo.bodies.single, {
          'reason': 'Please file it',
          'missing': true,
        });
        expect(find.text('Request sent to the teacher.'), findsOneWidget);
      },
    );

    testWidgets(
      'asking for a correction on a live report says so ("correction", not "missing")',
      (tester) async {
        final repo = FakeLessonRecordRepository(record: held());
        await open(tester, repo);
        await tapKey(tester, 'lr-request');
        await typeReason(tester, 'Wrong level');
        await tapKey(tester, 'lr-save');
        expect(repo.bodies.single, {'reason': 'Wrong level', 'missing': false});
      },
    );

    testWidgets('a voided or moved lesson cannot be corrected', (tester) async {
      await open(
        tester,
        FakeLessonRecordRepository(
          record: held(report: false, outcome: 'voided'),
        ),
      );
      expect(find.byKey(const ValueKey('lr-correct')), findsNothing);
    });

    testWidgets(
      'a record the reader may not open shows the server\'s refusal',
      (tester) async {
        await open(
          tester,
          FakeLessonRecordRepository(
            record: held(),
            refusal: const AppError(
              AppErrorKind.forbidden,
              serverMessage: 'This lesson is not in your department.',
            ),
          ),
        );
        expect(
          find.text('This lesson is not in your department.'),
          findsOneWidget,
        );
      },
    );
  });

  group('correct the outcome', () {
    testWidgets(
      'needs a result and a reason, then sends both; an excuse is stamped before the start',
      (tester) async {
        final repo = FakeLessonRecordRepository(record: held());
        await open(tester, repo);
        await tapKey(tester, 'lr-correct');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, isEmpty);
        expect(find.text('Required'), findsNWidgets(2));
        await tester.tap(find.byKey(const ValueKey('lr-correct-to')));
        await tester.pumpAndSettle();
        // The current outcome is not offered, and a searchable list is used.
        expect(find.text('Student attended'), findsNothing);
        await tester.tap(find.text('Student excuse').last);
        await tester.pumpAndSettle();
        await typeReason(tester, 'Parent called before');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, ['correct']);
        expect(repo.bodies.single['outcome'], 'student_apology');
        expect(repo.bodies.single['apologyTiming'], 'before_start');
        expect(repo.bodies.single['report'], isNull);
        expect(find.text('Outcome corrected.'), findsOneWidget);
      },
    );

    testWidgets(
      'correcting to "held" with no report asks for one, and sends it',
      (tester) async {
        final repo = FakeLessonRecordRepository(
          record: held(report: false, outcome: 'student_no_show'),
        );
        await open(tester, repo);
        await tapKey(tester, 'lr-correct');
        await tester.tap(find.byKey(const ValueKey('lr-correct-to')));
        await tester.pumpAndSettle();
        await tester.tap(find.text('Student attended').last);
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('lr-report-fields')), findsOneWidget);
        await typeReason(tester, 'It was held');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, isEmpty, reason: 'a held lesson stands on a report');
        await tapKey(tester, 'lr-topic-revision');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, ['correct']);
        expect((repo.bodies.single['report'] as Map)['coveredTopics'], [
          'revision',
        ]);
      },
    );
  });

  group('delete the report', () {
    testWidgets('choose resend or leave unsent first, then give a reason', (
      tester,
    ) async {
      final repo = FakeLessonRecordRepository(record: held());
      await open(tester, repo);
      await tapKey(tester, 'lr-delete');
      await typeReason(tester, 'Wrong child');
      await tapKey(tester, 'lr-save');
      expect(repo.calls, isEmpty);
      await tapKey(tester, 'lr-leave');
      await tapKey(tester, 'lr-save');
      expect(repo.calls, ['delete']);
      expect(repo.bodies.single, {
        'reason': 'Wrong child',
        'resend': false,
        'report': null,
      });
      expect(find.text('Report deleted.'), findsOneWidget);
    });

    testWidgets(
      'resend starts from the old report and sends the corrected one',
      (tester) async {
        final repo = FakeLessonRecordRepository(record: held());
        await open(tester, repo);
        await tapKey(tester, 'lr-delete');
        await tapKey(tester, 'lr-resend');
        // The old report fills the form; change the level.
        expect(find.byKey(const ValueKey('lr-report-fields')), findsOneWidget);
        await tapKey(tester, 'lr-level-5');
        await typeReason(tester, 'Level was wrong');
        await tapKey(tester, 'lr-save');
        expect(repo.calls, ['delete']);
        final body = repo.bodies.single;
        expect(body['resend'], true);
        expect((body['report'] as Map)['rating'], 5);
        expect((body['report'] as Map)['coveredTopics'], ['revision']);
        expect((body['report'] as Map)['covered'], 'Al-Fatiha');
      },
    );

    testWidgets(
      'a refusal stays on screen in the server\'s words and nothing closes',
      (tester) async {
        final repo = _RefusesWrites(
          record: held(),
          words: 'Only the Teachers department may delete a report.',
        );
        await open(tester, repo);
        await tapKey(tester, 'lr-delete');
        await tapKey(tester, 'lr-leave');
        await typeReason(tester, 'x');
        await tapKey(tester, 'lr-save');
        expect(
          find.text('Only the Teachers department may delete a report.'),
          findsOneWidget,
        );
        expect(
          find.byKey(const ValueKey('lr-save')),
          findsOneWidget,
          reason: 'the form is still open, save is available again',
        );
        expect(
          tester
              .widget<FilledButton>(find.byKey(const ValueKey('lr-save')))
              .onPressed,
          isNotNull,
        );
      },
    );
  });

  group('history', () {
    testWidgets(
      'lists corrections and report revisions with their reasons and a counted heading',
      (tester) async {
        final repo = FakeLessonRecordRepository(
          record: held(),
          historyEntries: [
            LessonHistoryEntry(
              at: DateTime.utc(2026, 11, 2),
              revision: 'resend',
              reason: 'Fixed level',
            ),
            LessonHistoryEntry(
              at: DateTime.utc(2026, 11, 3),
              from: 'student_no_show',
              to: 'held',
              reason: 'It was held',
            ),
          ],
        );
        await open(tester, repo);
        await tapKey(tester, 'lr-history');
        expect(find.text('2 changes'), findsOneWidget);
        expect(find.text('Report deleted and resent'), findsOneWidget);
        expect(
          find.text('Student did not attend → Student attended'),
          findsOneWidget,
        );
        expect(find.text('Fixed level'), findsOneWidget);
      },
    );

    testWidgets('none recorded says so', (tester) async {
      await open(tester, FakeLessonRecordRepository(record: held()));
      await tapKey(tester, 'lr-history');
      expect(find.byKey(const ValueKey('lr-no-history')), findsOneWidget);
    });

    testWidgets('Arabic: RTL, the dual plural and the Arabic outcome words', (
      tester,
    ) async {
      final repo = FakeLessonRecordRepository(
        record: held(),
        historyEntries: [
          LessonHistoryEntry(at: DateTime.utc(2026, 11, 2), revision: 'edit'),
          LessonHistoryEntry(
            at: DateTime.utc(2026, 11, 3),
            from: 'student_no_show',
            to: 'held',
          ),
        ],
      );
      await open(tester, repo, locale: const Locale('ar'));
      expect(
        Directionality.of(
          tester.element(find.byKey(const ValueKey('lr-history')).first),
        ),
        TextDirection.rtl,
      );
      expect(find.text('حضر الطالب'), findsOneWidget);
      await tapKey(tester, 'lr-history');
      expect(find.text('تغييران'), findsOneWidget);
      expect(
        find.text('لم يحضر الطالب ← حضر الطالب'.replaceAll('←', '→')),
        findsOneWidget,
      );
    });
  });

  group('looks', () {
    for (final (name, locale, dark, scale) in [
      ('Arabic, dark, large text', const Locale('ar'), true, 2.0),
      ('English, light, large text', const Locale('en'), false, 2.0),
    ]) {
      testWidgets(
        '$name: the record, correct and delete forms lay out without overflow',
        (tester) async {
          final repo = FakeLessonRecordRepository(record: held());
          await open(
            tester,
            repo,
            locale: locale,
            dark: dark,
            textScale: scale,
          );
          final ex = tester.takeException();
          expect(ex, isNull);
          await tapKey(tester, 'lr-correct');
          expect(tester.takeException(), isNull);
          await tapKey(tester, 'lr-back');
          await tapKey(tester, 'lr-delete');
          await tapKey(tester, 'lr-resend');
          expect(tester.takeException(), isNull);
        },
      );
    }
  });

  group('the lesson card', () {
    const reportCard = MessageCard(
      kind: 'lesson_report',
      lessonId: 'l1',
      payload: {
        'lessonId': 'l1',
        'startsAt': '2026-10-31T19:00:00.000Z',
        'covered': 'Al-Fatiha',
      },
    );

    Future<void> card(
      WidgetTester tester, {
      required UserRole role,
      required bool offered,
      MessageCard c = reportCard,
    }) async {
      await tester.pumpWidget(
        app(
          SingleChildScrollView(
            child: Builder(
              builder: (context) => lessonCardView(
                context,
                c,
                Colors.black,
                conversationId: 'c1',
              )!,
            ),
          ),
          FakeLessonRecordRepository(record: held()),
          role: role,
          offered: offered,
        ),
      );
      await tester.pumpAndSettle();
    }

    testWidgets(
      'a management account sees "Lesson record" on the card and it opens the sheet',
      (tester) async {
        await card(tester, role: UserRole.sales, offered: true);
        expect(find.byKey(const ValueKey('lesson-record-l1')), findsOneWidget);
        await tester.tap(find.byKey(const ValueKey('lesson-record-l1')));
        await tester.pumpAndSettle();
        expect(find.text('Lesson record — Child One · Quran'), findsOneWidget);
      },
    );

    testWidgets(
      'a teacher\'s card is unchanged: their own Edit report, no lesson record',
      (tester) async {
        await card(tester, role: UserRole.teacher, offered: false);
        expect(find.byKey(const ValueKey('lesson-record-l1')), findsNothing);
        expect(find.byKey(const ValueKey('report-edit-l1')), findsOneWidget);
      },
    );

    testWidgets('a parent\'s card is unchanged: neither button', (
      tester,
    ) async {
      await card(tester, role: UserRole.parent, offered: false);
      expect(find.byKey(const ValueKey('lesson-record-l1')), findsNothing);
      expect(find.byKey(const ValueKey('report-edit-l1')), findsNothing);
    });

    testWidgets('a card that is not about one lesson offers none', (
      tester,
    ) async {
      await card(
        tester,
        role: UserRole.sales,
        offered: true,
        c: const MessageCard(
          kind: 'lesson_scheduled',
          lessonId: 'l1',
          payload: {'lessonId': 'l1', 'startsAt': '2026-10-31T19:00:00.000Z'},
        ),
      );
      expect(find.byKey(const ValueKey('lesson-record-l1')), findsNothing);
    });
  });

  test('the offer is management-only and follows the role-tabs flag and the repository', () {
    ProviderContainer c(UserRole role, LessonRecordRepository repo) =>
        ProviderContainer(
          overrides: [
            currentRoleProvider.overrideWithValue(role),
            lessonRecordRepositoryProvider.overrideWithValue(repo),
          ],
        );
    // kRoleTabs is a compile-time flag and is off in tests: nothing is offered to anyone until the role tabs ship.
    for (final role in UserRole.values) {
      final container = c(role, FakeLessonRecordRepository(record: held()));
      addTearDown(container.dispose);
      expect(
        container.read(lessonRecordOfferedProvider),
        isFalse,
        reason: '$role',
      );
    }
  });
}

/// Reads fine, refuses every write in the server's words.
class _RefusesWrites extends FakeLessonRecordRepository {
  _RefusesWrites({required super.record, required this.words});
  final String words;

  @override
  Future<void> deleteReport(
    String lessonId, {
    required String reason,
    required bool resend,
    LessonReportDraft? report,
  }) async => throw AppError(AppErrorKind.forbidden, serverMessage: words);
}
