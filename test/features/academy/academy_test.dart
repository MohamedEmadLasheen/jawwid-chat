import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/app/retry_policy.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/academy/data/finance_repository.dart';
import 'package:jawwid_chat/features/academy/data/supervisor_month_repository.dart';
import 'package:jawwid_chat/features/academy/domain/finance_models.dart';
import 'package:jawwid_chat/features/academy/domain/supervisor_month_models.dart';
import 'package:jawwid_chat/features/academy/presentation/academy_routes.dart';
import 'package:jawwid_chat/features/academy/presentation/academy_screen.dart';
import 'package:jawwid_chat/features/academy/presentation/finance_screens.dart';
import 'package:jawwid_chat/features/academy/presentation/supervisor_month_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

/// الأكاديمية + حصيلة المشرفات + the finance summaries. FAKE data only (invented names and numbers). The server's
/// answers are stubbed by fake repositories: the client is held to drawing exactly what it is told (each
/// feature's `access`, the rate), never a role name, and to showing a refusal in the server's own words.
const month = '2027-01';

/// A Text showing exactly [s] (the money format joins code and number with a no-break space).
Finder amt(String s) => find.byWidgetPredicate((w) => w is Text && w.data?.replaceAll('\u00a0', ' ') == s);

/// Any drawn pound amount ("EGP 1,250.00"); the WORD "EGP" in a note is not one.
Finder anyEgp() => find.byWidgetPredicate((w) => w is Text && RegExp(r'EGP\s[\d,]').hasMatch(w.data ?? ''));

Map<String, Object?> _money(Map<String, int> by, {int? egp}) => {'byCurrency': by, 'egpMinor': egp};

Map<String, Object?> _row(String id, String name, {String kind = 'operations', Map<String, int> by = const {'AED': 1800000}, int? egp, int n = 2, int r = 1, int ret = 0, int add = 0}) => {
  'staffId': id,
  'name': name,
  'department': {'id': 'd-$kind', 'kind': kind, 'name': kind == 'sales' ? 'المبيعات' : 'العمليات'},
  'total': _money(by, egp: egp),
  'new': n,
  'renewal': r,
  'returning': ret,
  'added': add,
};

Map<String, Object?> _listJson({bool rate = true}) => {
  'month': month,
  'rate': rate ? {'egpPerUsd': 50, 'date': '2027-01-01', 'source': 'payroll'} : null,
  'rows': [
    _row('s1', 'مشرفة تجريبية ١', egp: rate ? 9000000 : null),
    _row('s2', 'مشرفة تجريبية ٢', kind: 'sales', by: {'USD': 50000}, egp: rate ? 2500000 : null, n: 3, r: 0),
  ],
  'total': {'money': _money({'AED': 1800000, 'USD': 50000}, egp: rate ? 11500000 : null), 'new': 5, 'renewal': 1, 'returning': 0, 'added': 0},
  'undecided': {
    'money': _money({'USD': 2000}),
    'items': [
      {'paymentId': 'p1', 'source': 'payment', 'reason': 'no_supervisor', 'name': 'طالب غير محسوب', 'familyName': null, 'paidOn': '2027-01-05', 'amountMinor': 2000, 'currency': 'USD', 'department': 'sales', 'supervisorName': null},
    ],
  },
  'paidByCurrency': {'AED': 1800000, 'USD': 52000},
};

Map<String, Object?> _line(String name, String type, {String subject = 'قرآن', int? plan = 3, bool counted = true}) => {
  'learnerId': 'l-$name',
  'name': name,
  'familyName': 'عائلة تجريبية',
  'type': type,
  'subject': subject,
  'planMonths': plan,
  'lessonsIncluded': null,
  'length': plan == 3 ? '3' : 'other',
  'commission': 'commission',
  'amountMinor': 300000,
  'currency': 'AED',
  'paidOn': '2027-01-09',
  'counted': counted,
  'instalment': !counted,
};

Map<String, Object?> _detailJson({bool rate = true}) => {
  'month': month,
  'rate': rate ? {'egpPerUsd': 50} : null,
  'detail': {
    'staffId': 's1',
    'name': 'مشرفة تجريبية ١',
    'department': {'id': 'd-operations', 'kind': 'operations', 'name': 'العمليات'},
    'total': _money({'AED': 1800000}, egp: rate ? 9000000 : null),
    'families': 4,
    'students': 6,
    'byType': {
      'new': {'students': 2, 'money': _money({'AED': 600000})},
      'renewal': {'students': 3, 'money': _money({'AED': 900000})},
      'returning': {'students': 0, 'money': _money({})},
      'added': {'students': 1, 'money': _money({'AED': 300000})},
    },
    'bySubject': [
      {'subject': 'قرآن', 'students': 3, 'lengths': {'1': 0, '2': 0, '3': 2, '6': 1, '12': 0, 'other': 0}},
    ],
    'instalments': {
      'collected': {'byCurrency': {'AED': 100000}, 'egpMinor': null, 'payments': 1},
      'overdue': {
        'money': _money({'AED': 150000}),
        'students': [
          {'learnerId': 'l9', 'name': 'طالب متأخر', 'amountMinor': 150000, 'currency': 'AED', 'dueOn': '2027-01-03'},
        ],
      },
    },
    'added': [_line('طالبة إضافية', 'added', subject: 'تجويد')],
    'studentLines': [_line('طالب أول', 'new'), _line('طالبة ثانية', 'renewal'), _line('طالب قسط', 'renewal', counted: false)],
  },
};

Map<String, Object?> _inJson({bool started = true}) => {
  'month': month,
  'booksStarted': started,
  'rows': [
    {'source': 'payment', 'id': 'm1', 'familyName': 'عائلة تجريبية', 'method': 'bank_transfer', 'amountMinor': 1800000, 'currency': 'AED', 'usdMinor': 490000, 'paidOn': '2027-01-05', 'department': 'sales', 'voided': false},
  ],
  'totals': {'usdMinor': 490000, 'count': 1, 'sales': {'usdMinor': 490000, 'count': 1}, 'operations': {'usdMinor': 0, 'count': 0}},
};

Map<String, Object?> _outJson({bool started = true}) => {
  'month': month,
  'booksStarted': started,
  'rows': [
    {'id': 'o1', 'kind': 'expense', 'date': '2027-01-08', 'department': {'key': 'sales', 'nameAr': 'المبيعات', 'nameEn': 'Sales'}, 'account': {'key': 'tools', 'nameAr': 'أدوات', 'nameEn': 'Tools'}, 'currency': 'USD', 'amountMinor': 12000, 'usdMinor': 12000, 'note': 'اشتراك', 'reversed': false},
  ],
  'totals': {'usdMinor': 12000, 'count': 1},
  'egpPerUsd': 50,
};

Map<String, Object?> _resultJson({String state = 'ready', bool locked = false}) {
  Map<String, Object?> f(String k, int inn, int out) => {'key': k, 'nameAr': 'قسم $k', 'nameEn': 'Dept $k', 'moneyInUsd': inn, 'adsUsd': 1000, 'toolsUsd': 2000, 'otherUsd': 0, 'salariesUsd': out - 3000, 'outUsd': out, 'resultUsd': inn - out};
  return {
    'month': month,
    'state': state,
    'locked': locked,
    'lockedAt': locked ? '2027-02-01' : null,
    'departments': [f('sales', 490000, 100000)],
    'total': state == 'ready' ? {'moneyInUsd': 490000, 'adsUsd': 1000, 'toolsUsd': 2000, 'otherUsd': 0, 'salariesUsd': 97000, 'outUsd': 100000, 'resultUsd': 390000} : null,
    'costPerStudent': {'salesOutUsd': 100000, 'families': 3, 'students': 4, 'perStudentUsd': 25000},
  };
}


void main() {
  group('models', () {
    test('the pound total is read only when the rate is set', () {
      final withRate = SvmMonthList.fromJson(_listJson());
      expect(withRate.egpTotal, 11500000);
      final noRate = SvmMonthList.fromJson(_listJson(rate: false));
      expect(noRate.egpTotal, isNull);
      // even if a stale egpMinor came without a rate, it is not drawn
      final odd = SvmMonthList.fromJson({..._listJson(rate: false), 'total': {'money': _money({'AED': 5}, egp: 99)}});
      expect(odd.egpTotal, isNull);
    });

    test('unknown or missing fields never throw', () {
      expect(SvmMonthList.fromJson(null).rows, isEmpty);
      expect(SvmMonthDetail.fromJson({'detail': 5}).detail.studentLines, isEmpty);
      expect(MonthResultView.fromJson({'state': 'odd'}).state, MonthState.ready);
      expect(MoneyInMonth.fromJson('x').rows, isEmpty);
      expect(SvmType.parse('martian'), SvmType.unknown);
    });
  });

  Widget app(Widget home, {SupervisorMonthRepository? svm, FinanceRepository? fin, Locale locale = const Locale('en'), ThemeData? theme, double textScale = 1, List<String>? opened}) {
    final router = GoRouter(
      routes: [
        GoRoute(path: '/', builder: (c, s) => home),
        GoRoute(
          path: '/:rest(.*)',
          builder: (c, s) {
            opened?.add(s.uri.toString());
            return Scaffold(body: Text('went:${s.uri}'));
          },
        ),
      ],
    );
    return ProviderScope(
      retry: JawwidRetryPolicy.policy,
      overrides: [
        supervisorMonthRepositoryProvider.overrideWithValue(svm ?? _Svm()),
        financeRepositoryProvider.overrideWithValue(fin ?? _Fin()),
        principalIdProvider.overrideWithValue('u1'),
      ],
      child: MaterialApp.router(
        routerConfig: router,
        locale: locale,
        theme: theme ?? JawwidTheme.light(isArabic: locale.languageCode == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [L10n.delegate, GlobalMaterialLocalizations.delegate, GlobalWidgetsLocalizations.delegate, GlobalCupertinoLocalizations.delegate],
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: child!),
      ),
    );
  }

  void tall(WidgetTester tester) {
    tester.view.physicalSize = const Size(1000, 6000);
    tester.view.devicePixelRatio = 2;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
  }

  group('الأكاديمية tab', () {
    testWidgets('draws the entries, the supervisor total and the three finance figures from the server answers', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ac-people')), findsOneWidget);
      expect(find.byKey(const ValueKey('ac-new-teachers')), findsOneWidget);
      expect(find.byKey(const ValueKey('ac-new-staff')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-entry')), findsOneWidget);
      // rate set: the pound total, not the currencies alone
      expect(amt('EGP 115,000.00'), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-money-in')), findsOneWidget);
      expect(amt('USD 4,900.00'), findsOneWidget);
      expect(amt('USD 120.00'), findsOneWidget);
      expect(amt('USD 3,900.00'), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-web-note')), findsOneWidget);
    });

    testWidgets('no dollar rate: each currency alone, never a pound total', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), svm: _Svm(noRate: true)));
      await tester.pumpAndSettle();
      expect(amt('AED 18,000.00 + USD 500.00'), findsOneWidget);
      expect(anyEgp(), findsNothing);
    });

    testWidgets('a finance feature that is off draws nothing, the others still show', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), fin: _Fin(moneyOut: false, result: false)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-money-in')), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-expenses')), findsNothing);
      expect(find.byKey(const ValueKey('fin-month-result')), findsNothing);
    });

    testWidgets('every finance feature off: no finance card and no note, no error', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), fin: _Fin(moneyIn: false, moneyOut: false, result: false), svm: _Svm(enabled: false)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-money-in')), findsNothing);
      expect(find.byKey(const ValueKey('fin-web-note')), findsNothing);
      expect(find.byKey(const ValueKey('fin-refusal')), findsNothing);
      // the supervisor month entry follows ITS server answer too
      expect(find.byKey(const ValueKey('svm-entry')), findsNothing);
      expect(find.byKey(const ValueKey('ac-people')), findsOneWidget);
    });

    testWidgets('a refusal is shown in the server\'s own words, and no figure is drawn', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), fin: _Fin(figureError: const AppError(AppErrorKind.forbidden, serverMessage: 'Only the finance owner may read this.'))));
      await tester.pumpAndSettle();
      expect(find.text('Only the finance owner may read this.'), findsNWidgets(3));
      expect(amt('USD 4,900.00'), findsNothing);
    });

    testWidgets('the books not started: the server\'s state is worded, no figure', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), fin: _Fin(started: false, state: 'books_not_started')));
      await tester.pumpAndSettle();
      expect(find.text('The books have not started yet, so this month has no figures.'), findsNWidgets(3));
    });

    testWidgets('each row and card opens its own place', (tester) async {
      tall(tester);
      final opened = <String>[];
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), opened: opened));
      await tester.pumpAndSettle();
      Future<void> tapKey(String k) async {
        await tester.tap(find.byKey(ValueKey(k)));
        await tester.pumpAndSettle();
        // back to the tab
        final router = GoRouter.of(tester.element(find.textContaining('went:')));
        router.go('/');
        await tester.pumpAndSettle();
      }

      await tapKey('ac-people');
      await tapKey('ac-new-teachers');
      await tapKey('ac-new-staff');
      await tapKey('svm-entry');
      await tapKey('fin-money-in');
      await tapKey('fin-expenses');
      await tapKey('fin-month-result');
      expect(opened, [
        AcademyRoutes.people,
        AcademyRoutes.newTeachers,
        AcademyRoutes.newStaff,
        AcademyRoutes.supervisorMonthAt(month),
        AcademyRoutes.moneyInAt(month),
        AcademyRoutes.moneyOutAt(month),
        AcademyRoutes.monthResultAt(month),
      ]);
    });

    testWidgets('the month bar moves the figures to the other month', (tester) async {
      tall(tester);
      final fin = _Fin();
      await tester.pumpWidget(app(const AcademyScreen(initialMonth: month), fin: fin));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('ac-month-next')));
      await tester.pumpAndSettle();
      expect(fin.askedMonths, containsAll(<String>['2027-01', '2027-02']));
    });
  });

  group('SupervisorMonthEntryCard (for the manager tabs)', () {
    testWidgets('drawn only when the server says the page is available', (tester) async {
      await tester.pumpWidget(app(const Scaffold(body: SupervisorMonthEntryCard(month: month)), svm: _Svm(enabled: false)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('svm-entry')), findsNothing);
      await tester.pumpWidget(app(const Scaffold(body: SupervisorMonthEntryCard(month: month)), svm: _Svm()));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('svm-entry')), findsOneWidget);
    });
  });

  group('حصيلة المشرفات', () {
    testWidgets('lists the supervisors the server returned with the counts, and the pound total', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('svm-row-s1')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-row-s2')), findsOneWidget);
      expect(find.text('مشرفة تجريبية ١'), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-total-egp')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-no-rate')), findsNothing);
      // the undecided money is named, not guessed
      expect(find.byKey(const ValueKey('svm-undecided')), findsOneWidget);
      expect(find.text('طالب غير محسوب'), findsOneWidget);
    });

    testWidgets('without the dollar rate: no pound total anywhere, each currency alone, and the words say why', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month), svm: _Svm(noRate: true)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('svm-total-egp')), findsNothing);
      expect(find.byKey(const ValueKey('svm-total-AED')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-total-USD')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-no-rate')), findsOneWidget);
      expect(anyEgp(), findsNothing);
    });

    testWidgets('read only: no button but the month arrows and the rows that open a supervisor', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      expect(find.byType(FilledButton), findsNothing);
      expect(find.byType(ElevatedButton), findsNothing);
      expect(find.byType(TextField), findsNothing);
    });

    testWidgets('a Sales supervisor shows new students only (no empty renewal, returning, added)', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      final sales = find.descendant(of: find.byKey(const ValueKey('svm-row-s2')), matching: find.textContaining('Renewal'));
      expect(sales, findsNothing);
      final ops = find.descendant(of: find.byKey(const ValueKey('svm-row-s1')), matching: find.textContaining('Renewal'));
      expect(ops, findsOneWidget);
    });

    testWidgets('tapping a supervisor opens that supervisor\'s month', (tester) async {
      tall(tester);
      final opened = <String>[];
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month), opened: opened));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('svm-row-s1')));
      await tester.pumpAndSettle();
      expect(opened, [AcademyRoutes.supervisorMonthOf('s1', month)]);
    });

    testWidgets('the page is not available: the wording, nothing else', (tester) async {
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month), svm: _Svm(enabled: false)));
      await tester.pumpAndSettle();
      expect(find.text('The supervisor month is not available to you.'), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-total')), findsNothing);
    });

    testWidgets('a refused list shows the server\'s words', (tester) async {
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month), svm: _Svm(listError: const AppError(AppErrorKind.notFound, serverMessage: 'not found'))));
      await tester.pumpAndSettle();
      expect(find.text('not found'), findsOneWidget);
    });

    testWidgets('the month cannot go before the first month', (tester) async {
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: '2026-11')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('ac-month')), findsOneWidget);
      final prev = tester.widget<IconButton>(find.byKey(const ValueKey('ac-month-prev')));
      expect(prev.onPressed, isNull);
    });

    testWidgets('one supervisor: new, renewals, added subjects, instalments and each student by name', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthDetailScreen(staffId: 's1', month: month)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('svm-head')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-by-type')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-by-subject')), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-instalments')), findsOneWidget);
      expect(find.text('طالب متأخر'), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-added')), findsOneWidget);
      expect(find.text('طالبة إضافية'), findsWidgets);
      expect(find.text('طالب أول'), findsOneWidget);
      expect(find.text('طالبة ثانية'), findsOneWidget);
      // an instalment of an earlier month is said to be one
      expect(find.text('Instalment of an earlier month'), findsOneWidget);
      expect(find.byKey(const ValueKey('svm-head-total')), findsOneWidget);
      expect(amt('EGP 90,000.00'), findsWidgets);
    });

    testWidgets('one supervisor without the rate: currencies alone', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthDetailScreen(staffId: 's1', month: month), svm: _Svm(noRate: true)));
      await tester.pumpAndSettle();
      expect(amt('AED 18,000.00'), findsWidgets);
      expect(anyEgp(), findsNothing);
      expect(find.byKey(const ValueKey('svm-no-rate')), findsOneWidget);
    });

    testWidgets('Arabic, RTL, dark and very large text: no overflow', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthDetailScreen(staffId: 's1', month: month),
          locale: const Locale('ar'), theme: JawwidTheme.dark(isArabic: true), textScale: 2));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('طالب أول'), findsOneWidget);
      expect(find.text('حصيلة المشرفات'), findsNothing);
    });

    testWidgets('the list in Arabic, dark, large text', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const SupervisorMonthScreen(initialMonth: month),
          locale: const Locale('ar'), theme: JawwidTheme.dark(isArabic: true), textScale: 2));
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull);
      expect(find.text('حصيلة المشرفات'), findsOneWidget);
    });
  });

  group('the finance screens (read only)', () {
    testWidgets('money in: the total, the split and each payment', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const MoneyInScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-total')), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-in-payment:m1')), findsOneWidget);
      expect(find.text('Bank transfer · Sales'), findsOneWidget);
      expect(find.byType(FilledButton), findsNothing);
      expect(find.text('Recording expenses and closing the month are done on the web.'), findsOneWidget);
    });

    testWidgets('expenses: the total and each expense; no add button', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const MoneyOutScreen(initialMonth: month)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-out-o1')), findsOneWidget);
      expect(find.text('Tools'), findsOneWidget);
      expect(find.byType(FloatingActionButton), findsNothing);
      expect(find.byType(FilledButton), findsNothing);
    });

    testWidgets('month result: the result, the closed mark and the departments; no close button', (tester) async {
      tall(tester);
      await tester.pumpWidget(app(const MonthResultScreen(initialMonth: month), fin: _Fin(locked: true)));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-locked')), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-dept-sales')), findsOneWidget);
      expect(find.byType(FilledButton), findsNothing);
      expect(find.textContaining('Close month'), findsNothing);
    });

    testWidgets('off: the screen says it is not available and draws no figure', (tester) async {
      await tester.pumpWidget(app(const MoneyOutScreen(initialMonth: month), fin: _Fin(moneyOut: false)));
      await tester.pumpAndSettle();
      expect(find.text('This is not available to you.'), findsOneWidget);
      expect(find.byKey(const ValueKey('fin-total')), findsNothing);
    });

    testWidgets('a refused month shows the server\'s words', (tester) async {
      await tester.pumpWidget(app(const MonthResultScreen(initialMonth: month), fin: _Fin(figureError: const AppError(AppErrorKind.notFound, serverMessage: 'not found'))));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('fin-refusal')), findsOneWidget);
      expect(find.text('not found'), findsOneWidget);
    });

    testWidgets('Arabic, dark, large text: no overflow', (tester) async {
      tall(tester);
      for (final w in const <Widget>[MoneyInScreen(initialMonth: month), MoneyOutScreen(initialMonth: month), MonthResultScreen(initialMonth: month)]) {
        await tester.pumpWidget(app(w, locale: const Locale('ar'), theme: JawwidTheme.dark(isArabic: true), textScale: 2));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
      }
    });
  });
}

class _Svm implements SupervisorMonthRepository {
  _Svm({this.enabled = true, this.noRate = false, this.listError});
  final bool enabled;
  final bool noRate;
  final Object? listError;

  @override
  Future<bool> access() async => enabled;

  @override
  Future<SvmMonthList> list(String month) async {
    if (listError != null) throw listError!;
    return SvmMonthList.fromJson(_listJson(rate: !noRate));
  }

  @override
  Future<SvmMonthDetail> detail(String staffId, String month) async => SvmMonthDetail.fromJson(_detailJson(rate: !noRate));
}

class _Fin implements FinanceRepository {
  _Fin({bool moneyIn = true, bool moneyOut = true, bool result = true, this.figureError, this.started = true, this.state = 'ready', this.locked = false})
    : _in = moneyIn,
      _out = moneyOut,
      _res = result;
  final bool _in;
  final bool _out;
  final bool _res;
  final Object? figureError;
  final bool started;
  final String state;
  final bool locked;
  final askedMonths = <String>[];

  @override
  Future<FinanceAccess> moneyInAccess() async => FinanceAccess(enabled: _in);
  @override
  Future<FinanceAccess> moneyOutAccess() async => FinanceAccess(enabled: _out);
  @override
  Future<FinanceAccess> monthResultAccess() async => FinanceAccess(enabled: _res);

  @override
  Future<MoneyInMonth> moneyIn(String m) async {
    askedMonths.add(m);
    if (figureError != null) throw figureError!;
    return MoneyInMonth.fromJson(_inJson(started: started));
  }

  @override
  Future<MoneyOutMonth> moneyOut(String m) async {
    askedMonths.add(m);
    if (figureError != null) throw figureError!;
    return MoneyOutMonth.fromJson(_outJson(started: started));
  }

  @override
  Future<MonthResultView> monthResult(String m) async {
    if (figureError != null) throw figureError!;
    return MonthResultView.fromJson(_resultJson(state: state, locked: locked));
  }
}
