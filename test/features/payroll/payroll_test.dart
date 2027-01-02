import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/payroll/data/payroll_repository.dart';
import 'package:jawwid_chat/features/payroll/domain/payroll_models.dart';
import 'package:jawwid_chat/features/payroll/presentation/payroll_advances_sheet.dart';
import 'package:jawwid_chat/features/payroll/presentation/payroll_format.dart';
import 'package:jawwid_chat/features/payroll/presentation/payroll_line_text.dart';
import 'package:jawwid_chat/features/payroll/presentation/payroll_screen.dart';
import 'package:jawwid_chat/features/payroll/presentation/payroll_slip_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

/// المرتبات on the client. Fake data only (made-up names and numbers). The server's answers are stubbed by a recording
/// repository: the client is held to drawing exactly what it is told (flags, not role names), sending exactly what
/// was entered, and showing the server's refusal in its own words. No amount appears in any log or notification here.
void main() {
  const month = '2027-01';

  SlipView slip({
    String id = 's1',
    String name = 'موظف تجريبي',
    PayeeKind kind = PayeeKind.staff,
    PayDept dept = PayDept.operations,
    SlipStatus status = SlipStatus.draft,
    bool canInput = false,
    bool canApprove = false,
    bool canUnapprove = false,
    bool canMarkPaid = false,
    bool canReturn = false,
    int net = 500000,
    List<Map<String, Object?>> lines = const [],
    List<Map<String, Object?>> items = const [],
    Map<String, Object?>? returnNote,
    String? teacherType,
    String? sentAt,
    List<String> blockers = const [],
    Map<String, Object?>? stats,
  }) => SlipView.fromJson({
    'key': 'k-$id',
    'month': month,
    'status': status.name,
    'payee': {'kind': kind.name, 'id': id, 'name': name, 'dept': dept.name, 'teacherType': teacherType},
    'currency': 'EGP',
    'lines': lines.isEmpty
        ? [
            {'key': 'base', 'sign': 1, 'amountMinor': 400000, 'detail': {}},
            {'key': 'item', 'sign': 1, 'amountMinor': 100000, 'detail': {'name': 'حصة إضافية', 'count': 2, 'unitMinor': 50000, 'currency': 'EGP'}},
          ]
        : lines,
    'earningsMinor': net,
    'deductionsMinor': 0,
    'netMinor': net,
    'blockers': blockers,
    'warnings': <Object?>[],
    'kpiHit': false,
    'canInput': canInput,
    'canApprove': canApprove,
    'canUnapprove': canUnapprove,
    'canMarkPaid': canMarkPaid,
    'canReturn': canReturn,
    'unapprovals': <Object?>[],
    'items': items,
    'returnNote': returnNote,
    'sentAt': sentAt,
    'stats': stats,
  });

  DeptList list(PayDept dept, List<SlipView> slips, {List<DeptSubmission> subs = const [], bool locked = false}) => DeptList(
    month: month,
    dept: dept,
    locked: locked,
    slips: slips,
    departments: subs,
    totals: DeptTotals(
      draft: slips.where((s) => s.status == SlipStatus.draft).length,
      submitted: slips.where((s) => s.status == SlipStatus.submitted).length,
      approved: slips.where((s) => s.status == SlipStatus.approved).length,
      paid: slips.where((s) => s.status == SlipStatus.paid).length,
    ),
  );

  DeptSubmission sub({String status = 'open', bool canSubmit = false, bool canWithdraw = false, Map<String, Object?>? note}) =>
      DeptSubmission.fromJson({'id': 'd1', 'name': 'قسم العمليات', 'status': status, 'people': 2, 'canSubmit': canSubmit, 'canWithdraw': canWithdraw, 'returnNote': note, 'submittedByName': 'مدير تجريبي'});

  PayrollAccess access({bool enabled = true, bool owner = false, bool canSubmit = false, List<PayDept> depts = const [PayDept.operations]}) => PayrollAccess(
    enabled: enabled,
    isOwner: owner,
    canSubmit: canSubmit,
    departments: [for (final d in depts) PayrollDeptAccess(dept: d, canInput: true, canApprove: owner)],
  );

  Widget app(Widget home, _Fake repo, {Locale locale = const Locale('en'), ThemeData? theme, double textScale = 1}) => ProviderScope(
    retry: JawwidRetryPolicy.policy,
    overrides: [payrollRepositoryProvider.overrideWithValue(repo), principalIdProvider.overrideWithValue('u1')],
    child: MaterialApp(
      locale: locale,
      theme: theme ?? JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
      supportedLocales: JawwidApp.supportedLocales,
      localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
      builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: child!),
      home: home,
    ),
  );

  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(1000, 4000);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  }

  group('models and line text', () {
    test('a slip is read with the server flags and lines', () {
      final s = slip(canApprove: true, returnNote: {'note': 'راجع الأرقام', 'byName': 'المالك'});
      expect(s.canApprove, isTrue);
      expect(s.canUnapprove, isFalse);
      expect(s.lines, hasLength(2));
      expect(s.returnNote!.note, 'راجع الأرقام');
    });

    test('an unknown payee kind or status never throws', () {
      final s = SlipView.fromJson({'payee': {'kind': 'martian'}, 'status': 'odd'});
      expect(s.payeeKind, PayeeKind.teacher);
      expect(s.status, SlipStatus.draft);
    });

    test('month arithmetic crosses the year', () {
      expect(shiftMonth('2027-01', -1), '2026-12');
      expect(shiftMonth('2026-12', 1), '2027-01');
      expect(isMonthKey('2027-13'), isFalse);
    });

    test('an amount is sent as the server reads it', () {
      expect(apiAmount('1250.5'), '1250.50');
      expect(apiAmount('١٢٥٠٫٥٠'), '1250.50');
      expect(apiAmount('0'), isNull);
      expect(apiAmount('12.345'), isNull);
    });

    testWidgets('lines read as words with their arithmetic; a manual line can be removed', (tester) async {
      late L10n en;
      late L10n ar;
      await tester.pumpWidget(MaterialApp(
        locale: const Locale('en'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        home: Builder(builder: (c) {
          en = L10n.of(c);
          return const SizedBox();
        }),
      ));
      await tester.pumpWidget(MaterialApp(
        locale: const Locale('ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        home: Builder(builder: (c) {
          ar = L10n.of(c);
          return const SizedBox();
        }),
      ));
      const hours = SlipLine(key: 'hours', sign: 1, amountMinor: 30000, detail: {'hourlyMinor': 10000, 'minutes': 90, 'lessons': 3, 'trialLessons': 1});
      final r = describeLine(hours, 'EGP', en, 'en');
      expect(r.label, 'Lessons with a written report');
      expect(r.calc, contains('1.5 hours'));
      expect(r.calc, contains('3 lessons, 1 subscribed trial'));
      expect(describeLine(hours, 'EGP', ar, 'ar').label, 'الحصص التي لها تقرير مكتوب');
      const two = SlipLine(key: 'hours', sign: 1, amountMinor: 1, detail: {'hourlyMinor': 100, 'minutes': 60, 'lessons': 2});
      expect(describeLine(two, 'EGP', ar, 'ar').calc, contains('حصتان'), reason: 'a counted noun goes through the Arabic plural');

      const manual = SlipLine(key: 'bonus', sign: 1, amountMinor: 5000, detail: {'reason': 'عمل إضافي', 'source': 'manual', 'id': 'line-9'});
      expect(describeLine(manual, 'EGP', en, 'en').removableId, 'line-9');
      const auto = SlipLine(key: 'bonus', sign: 1, amountMinor: 5000, detail: {'reason': 'x', 'source': 'discipline', 'id': 'line-1'});
      expect(describeLine(auto, 'EGP', en, 'en').removableId, isNull, reason: 'only a manual line may be removed');

      const adhoc = SlipLine(key: 'deduction', sign: -1, amountMinor: 1000, detail: {'name': 'غرامة', 'reason': 'غرامة', 'id': 'line-3', 'currency': 'EGP'});
      final d = describeLine(adhoc, 'EGP', en, 'en');
      expect(d.label, 'غرامة');
      expect(d.sign, -1);
      expect(d.removableId, 'line-3');

      const adv = SlipLine(key: 'advance', sign: -1, amountMinor: 10000, detail: {'advanceMinor': 50000, 'takenMinor': 10000, 'remainingMinor': 40000});
      expect(describeLine(adv, 'EGP', en, 'en').calc, startsWith('Advance '));

      const unknown = SlipLine(key: 'from_the_future', sign: 1, amountMinor: 1, detail: {});
      expect(describeLine(unknown, 'EGP', en, 'en').label, 'from_the_future', reason: 'a newer server line is shown, never hidden');
    });
  });

  group('the payroll tab follows the server', () {
    testWidgets('super admin: all five departments, the academy total, submitted department can be approved or returned with a note', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(owner: true, depts: PayDept.values)
        ..departments[PayDept.operations] = list(PayDept.operations, [slip(status: SlipStatus.submitted, canApprove: true, canReturn: true)], subs: [sub(status: 'submitted')]);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();

      for (final d in PayDept.values) {
        expect(find.byKey(ValueKey('pr-chip-$d')), findsOneWidget, reason: '$d');
      }
      expect(find.byKey(const ValueKey('pr-academy-total')), findsOneWidget);
      expect(find.text('January 2027'), findsOneWidget);
      await tester.tap(find.byKey(ValueKey('pr-chip-${PayDept.operations}')));
      await tester.pumpAndSettle();
      expect(find.text('Submitted by مدير تجريبي. Approve the department, or return it.'), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-submit-d1')), findsNothing, reason: 'the owner approves, only the manager submits');

      // Return needs a note, then sends it.
      await tester.tap(find.byKey(const ValueKey('pr-return-dept-d1')));
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('pr-note-confirm'))).onPressed, isNull, reason: 'no note, no return');
      await tester.enterText(find.byKey(const ValueKey('pr-note-field')), 'راجع الأرقام');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-note-confirm')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('returnDept operations $month d1 راجع الأرقام'));

      // Approve the department.
      await tester.tap(find.byKey(const ValueKey('pr-approve-dept-d1')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('approveDept operations $month d1'));
      expect(find.byKey(const ValueKey('pr-dept-approved')), findsOneWidget);
    });

    testWidgets('super admin: the summary view shows the department summary (read only)', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(owner: true, depts: [PayDept.operations, PayDept.sales])
        ..departments[PayDept.operations] = list(PayDept.operations, const []);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pr-chip-_View.summary')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-dept-summary')), findsOneWidget);
      expect(repo.calls, contains('deptSummary operations $month'));
    });

    testWidgets('a manager: own department only, submit to the super admin; a returned month shows his note on top; no academy total is asked for', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(canSubmit: true)
        ..departments[PayDept.operations] = list(
          PayDept.operations,
          [slip(canInput: true)],
          subs: [sub(canSubmit: true, note: {'note': 'الرقم الثاني ناقص', 'byName': 'المالك', 'scope': 'department'})],
        );
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();

      expect(find.byKey(const ValueKey('pr-academy-total')), findsNothing);
      expect(find.byKey(ValueKey('pr-chip-${PayDept.sales}')), findsNothing);
      expect(repo.calls.where((c) => c.startsWith('academySummary') || c.startsWith('deptSummary')), isEmpty, reason: 'summaries are the super admin\'s; the app never asks');
      final note = find.byKey(const ValueKey('pr-return-note'));
      expect(note, findsOneWidget);
      expect(find.descendant(of: note, matching: find.textContaining('الرقم الثاني ناقص')), findsOneWidget);
      // The note sits above the counts line.
      expect(tester.getTopLeft(note).dy, lessThan(tester.getTopLeft(find.byKey(const ValueKey('pr-counts'))).dy));
      expect(find.byKey(const ValueKey('pr-approve-dept-d1')), findsNothing);
      expect(find.byKey(const ValueKey('pr-return-dept-d1')), findsNothing);

      await tester.tap(find.byKey(const ValueKey('pr-submit-d1')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('submit $month d1'));
    });

    testWidgets('a submitted month cannot be submitted again; the manager may take it back', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(canSubmit: true)
        ..departments[PayDept.operations] = list(PayDept.operations, [slip(status: SlipStatus.submitted)], subs: [sub(status: 'submitted', canWithdraw: true)]);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-submit-d1')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('pr-withdraw-d1')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('withdraw $month d1'));
    });

    testWidgets('a teachers supervisor sees the teachers\' pay but has no submit and no approve', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(depts: [PayDept.teaching])
        ..departments[PayDept.teaching] = list(
          PayDept.teaching,
          [slip(kind: PayeeKind.teacher, dept: PayDept.teaching, teacherType: 'hourly', name: 'معلمة تجريبية', canInput: true)],
          subs: [sub()],
        );
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      expect(find.text('معلمة تجريبية'), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-submit-d1')), findsNothing);
      expect(find.byKey(const ValueKey('pr-approve-dept-d1')), findsNothing);
      expect(find.byKey(const ValueKey('pr-academy-total')), findsNothing);
    });

    testWidgets('someone with no payroll gets no list, no number and never asks for one', (tester) async {
      tall(tester);
      final repo = _Fake()..accessAnswer = access(enabled: false, depts: const []);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-unavailable')), findsOneWidget);
      expect(find.text('Payroll is not available to you.'), findsOneWidget);
      expect(repo.calls, ['access']);
    });

    testWidgets('a refused read shows the server\'s own words', (tester) async {
      tall(tester);
      final repo = _Fake()..accessError = const AppError(AppErrorKind.forbidden, serverMessage: 'the payroll feature is not open for your account');
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      expect(find.text('the payroll feature is not open for your account'), findsOneWidget);
    });

    testWidgets('a refused submit shows the server\'s refusal, not a generic error', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(canSubmit: true)
        ..departments[PayDept.operations] = list(PayDept.operations, [slip()], subs: [sub(canSubmit: true)])
        ..writeError = const AppError(AppErrorKind.forbidden, serverMessage: 'that month is locked: it cannot change');
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pr-submit-d1')));
      await tester.pumpAndSettle();
      expect(find.text('that month is locked: it cannot change'), findsOneWidget);
    });

    testWidgets('the month arrows move by a month and ask for it', (tester) async {
      tall(tester);
      final repo = _Fake()..accessAnswer = access()..departments[PayDept.operations] = list(PayDept.operations, const []);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pr-month-prev')));
      await tester.pumpAndSettle();
      expect(find.text('December 2026'), findsOneWidget);
      expect(repo.calls, contains('department operations 2026-12'));
    });

    testWidgets('Arabic, RTL, dark and large text lay out without overflow', (tester) async {
      tall(tester);
      final repo = _Fake()
        ..accessAnswer = access(owner: true, depts: [PayDept.operations, PayDept.sales])
        ..departments[PayDept.operations] = list(PayDept.operations, [slip(status: SlipStatus.submitted, blockers: ['no_base'])], subs: [sub(status: 'submitted')]);
      await tester.pumpWidget(app(const PayrollScreen(initialMonth: month), repo, locale: const Locale('ar'), theme: JawwidTheme.dark(isArabic: true), textScale: 2));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('المرتبات'), findsWidgets);
      expect(find.text('يناير 2027'), findsOneWidget);
      expect(Directionality.of(tester.element(find.byKey(const ValueKey('pr-month')))), TextDirection.rtl);
    });
  });

  group('one payslip', () {
    Future<void> open(WidgetTester tester, _Fake repo, {PayeeKind kind = PayeeKind.staff, Locale locale = const Locale('en'), double scale = 1}) async {
      tall(tester);
      await tester.pumpWidget(app(PayrollSlipScreen(kind: kind, id: 's1', month: month), repo, locale: locale, textScale: scale));
      await tester.pumpAndSettle();
    }

    testWidgets('the super admin approves, marks paid and undoes an approval, each only when the server said so', (tester) async {
      final repo = _Fake()..slipAnswer = slip(status: SlipStatus.submitted, canApprove: true, canReturn: true);
      await open(tester, repo);
      expect(find.byKey(const ValueKey('pr-lines')), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-paid')), findsNothing);
      expect(find.byKey(const ValueKey('pr-unapprove')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('pr-approve')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('approve staff s1 $month'));

      // The server answers an approved slip that may be paid or taken back.
      repo.slipAnswer = slip(status: SlipStatus.approved, canMarkPaid: true, canUnapprove: true);
      repo.nextWrite = repo.slipAnswer;
      await tester.tap(find.byKey(const ValueKey('pr-approve')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-approve')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('pr-paid')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('markPaid staff s1 $month'));

      await tester.tap(find.byKey(const ValueKey('pr-unapprove')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pr-note-field')), 'خطأ في الحساب');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-note-confirm')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('unapprove staff s1 $month خطأ في الحساب'));
    });

    testWidgets('return with a note', (tester) async {
      final repo = _Fake()..slipAnswer = slip(status: SlipStatus.submitted, canReturn: true);
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('pr-return')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pr-note-field')), 'أعد المراجعة');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-note-confirm')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('returnSlip staff s1 $month أعد المراجعة'));
    });

    testWidgets('a supervisor-style view: flags off means no buttons, no inputs', (tester) async {
      final repo = _Fake()..slipAnswer = slip(status: SlipStatus.submitted);
      await open(tester, repo);
      for (final k in ['pr-approve', 'pr-paid', 'pr-return', 'pr-unapprove', 'pr-add-line', 'pr-advances']) {
        expect(find.byKey(ValueKey(k)), findsNothing, reason: k);
      }
    });

    testWidgets('a manager enters counts and a line for one person; advances open', (tester) async {
      final repo = _Fake()
        ..slipAnswer = slip(
          canInput: true,
          items: [
            {'id': 'i1', 'name': 'مكافأة حضور', 'kind': 'bonus', 'unitMinor': 25000, 'currency': 'EGP', 'count': 1},
          ],
        );
      await open(tester, repo);
      await tester.tap(find.byTooltip('One more: مكافأة حضور'));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('setCount staff s1 $month i1 2'));

      await tester.tap(find.byKey(const ValueKey('pr-add-line')));
      await tester.pumpAndSettle();
      expect(tester.widget<FilledButton>(find.byKey(const ValueKey('pr-line-save'))).onPressed, isNull);
      await tester.enterText(find.byKey(const ValueKey('pr-line-name')), 'حافز');
      await tester.enterText(find.byKey(const ValueKey('pr-line-amount')), '150.5');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-line-save')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('addLine staff s1 $month bonus 150.50 حافز EGP'));
    });

    testWidgets('a teacher\'s slip: KPI, bonus and deduction for the teacher, with the month\'s stats', (tester) async {
      final repo = _Fake()
        ..slipAnswer = slip(
          kind: PayeeKind.teacher,
          dept: PayDept.teaching,
          canInput: true,
          stats: {'lessonsWithReport': 12, 'minutesWithReport': 600, 'trialsSubscribed': 1, 'trialsNotSubscribed': 2, 'absences': 0, 'lateness': 1, 'apologies': 0, 'disciplineDeductions': 0, 'disciplineDeductionMinor': 0},
        );
      await open(tester, repo, kind: PayeeKind.teacher);
      expect(find.byKey(const ValueKey('pr-stats')), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-kpi-switch')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('pr-kpi-switch')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('setKpi teacher s1 $month true'));
      await tester.tap(find.byKey(const ValueKey('pr-add-deduction')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pr-line-amount')), '20');
      await tester.enterText(find.byKey(const ValueKey('pr-line-reason')), 'تأخير');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-line-save')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('addLine teacher s1 $month deduction 20.00 تأخير null'));
    });

    testWidgets('a refused write shows the server\'s words and keeps the slip', (tester) async {
      final repo = _Fake()
        ..slipAnswer = slip(status: SlipStatus.submitted, canApprove: true)
        ..writeError = const AppError(AppErrorKind.forbidden, serverMessage: 'only the owner approves a payslip');
      await open(tester, repo);
      await tester.tap(find.byKey(const ValueKey('pr-approve')));
      await tester.pumpAndSettle();
      expect(find.text('only the owner approves a payslip'), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-lines')), findsOneWidget);
    });

    testWidgets('a returned payslip shows the note; Arabic large text has no overflow', (tester) async {
      final repo = _Fake()..slipAnswer = slip(canInput: true, returnNote: {'note': 'الكمية ناقصة'});
      await open(tester, repo, locale: const Locale('ar'), scale: 2);
      expect(find.byKey(const ValueKey('pr-slip-return-note')), findsOneWidget);
      expect(tester.takeException(), isNull);
    });

    testWidgets('advances: add, delete, and the server\'s refusal in its words; no add without canInput', (tester) async {
      final repo = _Fake()
        ..slipAnswer = slip(canInput: true)
        ..advancesAnswer = AdvanceList.fromJson({
          'canInput': true,
          'canSetInstallment': true,
          'remainingMinor': 40000,
          'advances': [
            {'id': 'a1', 'currency': 'EGP', 'amountMinor': 50000, 'installmentMinor': 10000, 'startMonth': '2027-01', 'takenMinor': 10000, 'remainingMinor': 40000, 'canDelete': true, 'installments': <Object?>[]},
          ],
        });
      await open(tester, repo);
      await tester.ensureVisible(find.byKey(const ValueKey('pr-advances')));
      await tester.tap(find.byKey(const ValueKey('pr-advances')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-adv-a1')), findsOneWidget);
      expect(find.byKey(const ValueKey('pr-adv-inst-a1')), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('pr-adv-add')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pr-adv-amount')), '1000');
      await tester.enterText(find.byKey(const ValueKey('pr-adv-installment')), '250');
      await tester.enterText(find.byKey(const ValueKey('pr-adv-month')), '2027-02');
      await tester.pump();
      await tester.tap(find.byKey(const ValueKey('pr-adv-save')));
      await tester.pumpAndSettle();
      expect(repo.calls, contains('addAdvance staff s1 1000.00 EGP 250.00 2027-02'));

      repo.writeError = const AppError(AppErrorKind.forbidden, serverMessage: 'an advance needs a salary file first');
      await tester.tap(find.byKey(const ValueKey('pr-adv-del-a1')));
      await tester.pumpAndSettle();
      expect(find.text('an advance needs a salary file first'), findsOneWidget);
    });

    testWidgets('advances without canInput or canSetInstallment draw neither', (tester) async {
      final repo = _Fake()
        ..slipAnswer = slip(canApprove: true)
        ..advancesAnswer = AdvanceList.fromJson({
          'canInput': false,
          'canSetInstallment': false,
          'remainingMinor': 40000,
          'advances': [
            {'id': 'a1', 'currency': 'EGP', 'amountMinor': 50000, 'installmentMinor': 10000, 'startMonth': '2027-01', 'takenMinor': 10000, 'remainingMinor': 40000, 'canDelete': false, 'installments': <Object?>[]},
          ],
        });
      await open(tester, repo);
      await tester.ensureVisible(find.byKey(const ValueKey('pr-advances')));
      await tester.tap(find.byKey(const ValueKey('pr-advances')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pr-adv-add')), findsNothing);
      expect(find.byKey(const ValueKey('pr-adv-inst-a1')), findsNothing);
      expect(find.byKey(const ValueKey('pr-adv-del-a1')), findsNothing);
    });
  });

  test('showPayrollAdvances is exported for the slip', () {
    expect(showPayrollAdvances, isA<Function>());
  });
}

/// A recording repository: each call is logged as text, answers are set per test.
class _Fake implements PayrollRepository {
  PayrollAccess? accessAnswer;
  Object? accessError;
  Object? writeError;
  SlipView? slipAnswer;
  SlipView? nextWrite;
  AdvanceList? advancesAnswer;
  final departments = <PayDept, DeptList>{};
  final calls = <String>[];

  Future<T> _w<T>(String call, T Function() answer) async {
    calls.add(call);
    final e = writeError;
    if (e != null) throw e;
    return answer();
  }

  SlipView get _slip => nextWrite ?? slipAnswer!;

  @override
  Future<PayrollAccess> access() async {
    calls.add('access');
    if (accessError != null) throw accessError!;
    return accessAnswer!;
  }

  @override
  Future<DeptList> department(PayDept dept, String month) async {
    calls.add('department ${dept.name} $month');
    return departments[dept] ?? DeptList(month: month, dept: dept, locked: false, slips: const [], departments: const [], totals: const DeptTotals(draft: 0, submitted: 0, approved: 0, paid: 0));
  }

  @override
  Future<SlipView> slip(PayeeKind kind, String id, String month) async {
    calls.add('slip ${kind.name} $id $month');
    return slipAnswer!;
  }

  @override
  Future<SlipView> setKpi(PayeeKind kind, String id, String month, bool hit) => _w('setKpi ${kind.name} $id $month $hit', () => _slip);
  @override
  Future<SlipView> addLine(PayeeKind kind, String id, {required String month, required String lineKind, required String amount, String? reason, String? name, String? currency}) =>
      _w('addLine ${kind.name} $id $month $lineKind $amount ${name ?? reason} $currency', () => _slip);
  @override
  Future<SlipView> setCount(PayeeKind kind, String id, String month, String itemId, int count) => _w('setCount ${kind.name} $id $month $itemId $count', () => _slip);
  @override
  Future<SlipView> removeLine(String lineId) => _w('removeLine $lineId', () => _slip);
  @override
  Future<SlipView> approve(PayeeKind kind, String id, String month) => _w('approve ${kind.name} $id $month', () => _slip);
  @override
  Future<SlipView> markPaid(PayeeKind kind, String id, String month) => _w('markPaid ${kind.name} $id $month', () => _slip);
  @override
  Future<SlipView> unapprove(PayeeKind kind, String id, String month, String reason) => _w('unapprove ${kind.name} $id $month $reason', () => _slip);
  @override
  Future<SlipView> returnSlip(PayeeKind kind, String id, String month, String note) => _w('returnSlip ${kind.name} $id $month $note', () => _slip);
  @override
  Future<void> submit(String month, String departmentId) => _w('submit $month $departmentId', () {});
  @override
  Future<void> withdraw(String month, String departmentId) => _w('withdraw $month $departmentId', () {});
  @override
  Future<ApproveDeptResult> approveDept(PayDept dept, String month, String departmentId) =>
      _w('approveDept ${dept.name} $month $departmentId', () => const ApproveDeptResult(approved: 2, skippedNames: []));
  @override
  Future<void> returnDept(PayDept dept, String month, String departmentId, String note) => _w('returnDept ${dept.name} $month $departmentId $note', () {});

  @override
  Future<AdvanceList> advances(PayeeKind kind, String id) async {
    calls.add('advances ${kind.name} $id');
    return advancesAnswer!;
  }

  @override
  Future<AdvanceList> addAdvance(PayeeKind kind, String id, {required String amount, required String currency, required String installment, required String startMonth, String? note}) =>
      _w('addAdvance ${kind.name} $id $amount $currency $installment $startMonth', () => advancesAnswer!);
  @override
  Future<AdvanceList> setInstallment(String advanceId, String installment) => _w('setInstallment $advanceId $installment', () => advancesAnswer!);
  @override
  Future<AdvanceList> removeAdvance(String advanceId) => _w('removeAdvance $advanceId', () => advancesAnswer!);

  @override
  Future<AcademySummary> academySummary(String month) async {
    calls.add('academySummary $month');
    return AcademySummary.fromJson({
      'people': {'value': 2},
      'total': {'value': 900000},
      'statuses': {'draft': {'value': 1}, 'submitted': {'value': 1}, 'approved': {'value': 0}, 'paid': {'value': 0}},
      'noRate': 0,
      'departments': <Object?>[],
    });
  }

  @override
  Future<DeptSummary> deptSummary(PayDept dept, String month) async {
    calls.add('deptSummary ${dept.name} $month');
    return DeptSummary.fromJson({
      'people': {'value': 2},
      'total': {'value': 900000},
      'base': {'value': 800000},
      'itemsTotal': {'value': 100000},
      'other': {'value': 0},
      'statuses': {'draft': {'value': 1}, 'submitted': {'value': 1}, 'approved': {'value': 0}, 'paid': {'value': 0}},
      'noRate': 0,
      'items': [
        {'key': 'i1', 'name': 'مكافأة حضور', 'kind': 'bonus', 'source': 'item', 'count': {'value': 4}, 'amount': {'value': 100000}},
      ],
    });
  }
}
