import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/data/repositories.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_reason.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_card_view.dart';
import 'package:jawwid_chat/features/lessons/presentation/lesson_ticket_sheet.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';
import 'package:jawwid_chat/shared/utils/app_clock.dart';

/// PD-70 on the client: a parent's or a teacher's apology is a REQUEST (the sheet says so, and repeats the warning once it is
/// sent); the request card shows where it stands and gives supervision its two answers; and every apology card is drawn in
/// Arabic, with the make-up line wherever the apology leads to a make-up lesson.
void main() {
  const missed = '2026-10-27T14:00:00.000Z';

  setUp(() => AppClock.useZone('Africa/Cairo'));
  tearDown(() => AppClock.useZone(null));

  Widget app(Widget home, {required UserRole role, required _Lessons lessons, Locale locale = const Locale('en')}) => ProviderScope(
        overrides: [
          lessonRepositoryProvider.overrideWithValue(lessons),
          lessonReasonRepositoryProvider.overrideWithValue(const _Reasons()),
          currentRoleProvider.overrideWithValue(role),
        ],
        child: MaterialApp(
          locale: locale,
          theme: JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
          supportedLocales: JawwidApp.supportedLocales,
          localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
          home: Scaffold(body: SingleChildScrollView(child: home)),
        ),
      );

  Widget card(MessageCard c) => Builder(builder: (context) => lessonCardView(context, c, Colors.black)!);

  LessonTicket ticket(LessonTicketKind kind, [ApologyOutlook? outlook]) => LessonTicket(
        kind: kind,
        lessonId: 'l1',
        startsAt: DateTime(2026, 10, 27, 17),
        endsAt: DateTime(2026, 10, 27, 17, 30),
        apologyOutlook: outlook,
      );

  Future<void> send(WidgetTester tester, {String? category}) async {
    if (category != null) {
      await tester.tap(find.byKey(ValueKey('excuse-category-$category')));
      await tester.pump();
    }
    await tester.tap(find.byKey(const ValueKey('lesson-ticket-submit')));
    await tester.pumpAndSettle();
  }

  group('the sheet: sending is asking', () {
    testWidgets('a parent\'s apology is sent, and the sheet says it is a request that counts for nothing yet', (tester) async {
      final repo = _Lessons();
      await tester.pumpWidget(app(LessonTicketForm(ticket: ticket(LessonTicketKind.apology, const ApologyOutlook(used: 0, allowance: 2, willCount: false))), role: UserRole.parent, lessons: repo));
      await tester.pumpAndSettle();
      expect(find.text('This is a request. Nothing is counted until supervision approves it.'), findsOneWidget);
      await send(tester, category: 'travel');
      expect(repo.apologies.single, (LessonTicketKind.apology, null, 'travel'));
      expect(find.byKey(const ValueKey('apology-request-sent')), findsOneWidget);
      expect(find.text('Request sent'), findsOneWidget);
      expect(find.byKey(const ValueKey('apology-request-warning')), findsNothing);
    });

    testWidgets('the third apology: the warning is on the sheet before it is sent, and again once it is sent', (tester) async {
      final repo = _Lessons();
      await tester.pumpWidget(app(LessonTicketForm(ticket: ticket(LessonTicketKind.apology, const ApologyOutlook(used: 2, allowance: 2, willCount: true))), role: UserRole.parent, lessons: repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('apology-outlook-warning')), findsOneWidget);
      expect(find.textContaining('If supervision approves this request'), findsOneWidget);
      await send(tester, category: 'illness');
      expect(find.byKey(const ValueKey('apology-request-warning')), findsOneWidget);
      expect(find.textContaining('all 2 apologies this month are used'), findsOneWidget);
    });

    testWidgets('a teacher\'s apology is a request too -- and it never carries a counting warning', (tester) async {
      final repo = _Lessons();
      await tester.pumpWidget(app(LessonTicketForm(ticket: ticket(LessonTicketKind.teacherApology)), role: UserRole.teacher, lessons: repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('excuse-category-illness')));
      await tester.enterText(find.byKey(const ValueKey('lesson-ticket-main')), 'a fever');
      await tester.pump();
      await send(tester);
      expect(repo.apologies.single.$1, LessonTicketKind.teacherApology);
      expect(find.byKey(const ValueKey('apology-request-sent')), findsOneWidget);
      expect(find.byKey(const ValueKey('apology-request-warning')), findsNothing);
    });

    testWidgets('a supervisor recording the apology herself is not a request: the sheet closes as before', (tester) async {
      final repo = _Lessons();
      await tester.pumpWidget(app(
        Builder(builder: (context) => TextButton(onPressed: () => showModalBottomSheet<bool>(context: context, builder: (_) => LessonTicketForm(ticket: ticket(LessonTicketKind.apology))), child: const Text('open'))),
        role: UserRole.sales, lessons: repo,
      ));
      await tester.tap(find.text('open'));
      await tester.pumpAndSettle();
      await send(tester, category: 'illness');
      expect(repo.apologies, hasLength(1));
      expect(find.byKey(const ValueKey('apology-request-sent')), findsNothing);
    });
  });

  group('the request card', () {
    const request = MessageCard(kind: 'lesson_apology_requested', lessonId: 'l1', payload: {
      'lessonId': 'l1', 'learnerName': 'يوسف', 'teacherName': 'الأستاذة هدى', 'startsAt': missed, 'endsAt': '2026-10-27T14:30:00.000Z',
      'durationMinutes': 30, 'requestId': 'r1', 'side': 'student', 'status': 'pending', 'reasonCategory': 'travel', 'reasonLabelAr': 'سفر', 'reasonLabelEn': 'Travel',
    });

    testWidgets('its status is read from the lesson: pending, then approved, then not accepted', (tester) async {
      for (final (status, text) in [
        (ApologyRequestStatus.pending, 'Waiting for supervision'),
        (ApologyRequestStatus.approved, 'Approved'),
        (ApologyRequestStatus.rejected, 'Not accepted'),
      ]) {
        final repo = _Lessons()..view = ApologyRequestView(id: 'r1', status: status, side: 'student');
        await tester.pumpWidget(app(card(request), role: UserRole.parent, lessons: repo));
        await tester.pumpAndSettle();
        expect(find.text(text), findsWidgets, reason: '$status');
        expect(find.byKey(const ValueKey('apology-request-approve')), findsNothing, reason: 'a parent never decides');
      }
    });

    testWidgets('supervision sees both answers, the warning before approving the third, and the choice reaches the server', (tester) async {
      final repo = _Lessons()
        ..view = const ApologyRequestView(
          id: 'r1', status: ApologyRequestStatus.pending, side: 'student', canDecide: true,
          warning: ApologyOutlook(used: 2, allowance: 2, willCount: true),
        );
      await tester.pumpWidget(app(card(request), role: UserRole.sales, lessons: repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('apology-request-approve-warning')), findsOneWidget);
      expect(find.textContaining('apology 3 of 2'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('apology-request-approve')));
      await tester.pumpAndSettle();
      expect(repo.decisions, [('r1', true)]);
      await tester.tap(find.byKey(const ValueKey('apology-request-reject')));
      await tester.pumpAndSettle();
      expect(repo.decisions.last, ('r1', false));
    });

    testWidgets('a request that would not count shows no warning to supervision', (tester) async {
      final repo = _Lessons()
        ..view = const ApologyRequestView(id: 'r1', status: ApologyRequestStatus.pending, side: 'student', canDecide: true, warning: ApologyOutlook(used: 0, allowance: 2, willCount: false));
      await tester.pumpWidget(app(card(request), role: UserRole.sales, lessons: repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('apology-request-approve-warning')), findsNothing);
      expect(find.byKey(const ValueKey('apology-request-approve')), findsOneWidget);
    });
  });

  group('every apology card is Arabic, and every one that leads to a make-up says so', () {
    Map<String, Object?> base(Map<String, Object?> more) => {
          'lessonId': 'l1', 'learnerName': 'يوسف', 'teacherName': 'الأستاذة هدى',
          'startsAt': missed, 'endsAt': '2026-10-27T14:30:00.000Z', 'durationMinutes': 30, ...more,
        };
    const travel = {'reasonCategory': 'travel', 'reasonLabelAr': 'سفر', 'reasonLabelEn': 'Travel'};

    final cards = <String, (MessageCard, bool, bool)>{
      // (card, carries the make-up line, carries the counted line)
      'the family\'s apology, travel, made up': (MessageCard(kind: 'lesson_apology', lessonId: 'l1', payload: base({'timing': 'before_start', 'makeupOwed': true, 'madeUp': true, ...travel})), true, false),
      'the family\'s apology, travel, past the allowance': (MessageCard(kind: 'lesson_apology', lessonId: 'l1', payload: base({'timing': 'before_start', 'makeupOwed': false, 'madeUp': false, ...travel})), false, true),
      'a supervisor\'s excuse after the start': (MessageCard(kind: 'lesson_apology', lessonId: 'l1', payload: base({'timing': 'after_start', 'makeupOwed': true, 'madeUp': true, ...travel})), true, false),
      'the teacher\'s apology': (MessageCard(kind: 'lesson_teacher_apology', lessonId: 'l1', payload: base({'makeupOwed': true})), true, false),
      'a late apology': (MessageCard(kind: 'lesson_late_apology', lessonId: 'l1', payload: base(travel)), false, false),
      'a late apology accepted, travel, made up': (MessageCard(kind: 'lesson_ruling', lessonId: 'l1', payload: base({'decision': 'excused', 'madeUp': true, ...travel})), true, false),
      'a late apology accepted, past the allowance': (MessageCard(kind: 'lesson_ruling', lessonId: 'l1', payload: base({'decision': 'excused', 'madeUp': false, ...travel})), false, true),
      'a request, student': (MessageCard(kind: 'lesson_apology_requested', lessonId: 'l1', payload: base({'side': 'student', 'requestId': 'r1', ...travel})), false, false),
      'a request, teacher': (MessageCard(kind: 'lesson_apology_requested', lessonId: 'l1', payload: base({'side': 'teacher', 'requestId': 'r1'})), false, false),
      'a request turned down': (MessageCard(kind: 'lesson_apology_rejected', lessonId: 'l1', payload: base({'side': 'student', 'requestId': 'r1', 'note': 'الحصة باقية'})), false, false),
    };

    for (final role in [UserRole.parent, UserRole.teacher, UserRole.sales]) {
      for (final e in cards.entries) {
        testWidgets('${e.key} -- read by a ${role.name}', (tester) async {
          final repo = _Lessons();
          await tester.pumpWidget(app(card(e.value.$1), role: role, lessons: repo, locale: const Locale('ar')));
          await tester.pumpAndSettle();
          final texts = [
            for (final t in tester.widgetList<Text>(find.byType(Text))) ...[t.data ?? t.textSpan?.toPlainText() ?? ''],
          ];
          for (final t in texts) {
            expect(RegExp('[A-Za-z]').hasMatch(t), isFalse, reason: '"$t" is not Arabic');
          }
          expect(find.text('سيتم ترتيب حصة تعويضية.'), e.value.$2 ? findsOneWidget : findsNothing);
          expect(find.text('احتُسبت هذه الحصة من الباقة ولن تُعوَّض.'), e.value.$3 ? findsOneWidget : findsNothing);
          if (e.key.contains('travel') || e.key.contains('Travel')) expect(find.text('سفر'), findsOneWidget);
        });
      }
    }
  });
}

class _Lessons implements LessonRepository {
  final apologies = <(LessonTicketKind, String?, String?)>[];
  final decisions = <(String, bool)>[];
  ApologyRequestView? view;

  @override
  Future<void> apologise(String lessonId, LessonTicketKind kind, {String? reason, String? category}) async => apologies.add((kind, reason, category));

  @override
  Future<ApologyRequestView?> apologyRequest(String lessonId) async => view;

  @override
  Future<void> decideApologyRequest(String requestId, {required bool approve, String? note}) async => decisions.add((requestId, approve));

  @override
  Future<LessonStaffDetails> staffDetails(String lessonId) async => const LessonStaffDetails();

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Reasons implements LessonReasonRepository {
  const _Reasons();

  @override
  Future<List<LessonReason>> reasons(LessonReasonSide side) async => const [
        LessonReason(code: 'illness', labelAr: 'مرض', labelEn: 'Illness', requiresText: false),
        LessonReason(code: 'travel', labelAr: 'سفر', labelEn: 'Travel', requiresText: false),
        LessonReason(code: 'other', labelAr: 'أخرى', labelEn: 'Other', requiresText: true),
      ];
}
