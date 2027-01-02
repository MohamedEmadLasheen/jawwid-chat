import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:go_router/go_router.dart';
import 'package:jawwid_chat/app/app.dart';
import 'package:jawwid_chat/app/providers.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/design/theme.dart';
import 'package:jawwid_chat/features/management/presentation/admin_web_screen.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_ledger_repository.dart';
import 'package:jawwid_chat/features/sales_payments/data/payments_desk_repository.dart';
import 'package:jawwid_chat/features/sales_payments/data/sales_payments_repository.dart';
import 'package:jawwid_chat/features/sales_payments/domain/sales_billing.dart';
import 'package:jawwid_chat/features/sales_payments/presentation/payments_desk_screen.dart';
import 'package:jawwid_chat/features/sales_payments/presentation/sales_payments_screen.dart';
import 'package:jawwid_chat/l10n/app_localizations.dart';

/// The management Payments desk: receipts (accept, reject with a reason), late instalments and the family search.
/// The server's answers are stubbed by a recording repository; fake data only, nothing real is created.
Map<String, Object?> _receipt(String id, {String status = 'pending', String? note, String mime = 'application/pdf', String family = 'آل تجريبي'}) => {
      'id': id,
      'status': status,
      'label': 'Autumn term $id',
      'amountMinor': 125050,
      'currency': 'AED',
      'transferredOn': '2027-01-01',
      'uploadedAt': '2027-01-02T08:00:00Z',
      'note': note,
      'fileUrl': 'https://files.example.test/$id',
      'mimeType': mime,
      'rejectReason': status == 'rejected' ? 'unreadable' : null,
      'family': {'id': 'f-$id', 'name': family},
      'uploadedBy': {'id': 'p1', 'name': 'Fake Parent'},
      'reviewedBy': status == 'pending' ? null : {'id': 's1', 'name': 'Fake Reviewer'},
      'reviewedAt': status == 'pending' ? null : '2027-01-02T09:00:00Z',
    };

class _Desk implements PaymentsDeskRepository {
  bool canDecide = true;
  AppError? refuseRead;
  AppError? refuseWrite;
  final calls = <String>[];
  int reads = 0;
  Map<String, Object?> bodies = {
    'pending': {'items': [_receipt('r1', note: 'sent from my brother account')], 'counts': {'pending': 1, 'approved': 1, 'rejected': 0}},
    'approved': {'items': [_receipt('r2', status: 'approved')], 'counts': {'pending': 1, 'approved': 1, 'rejected': 0}},
    'rejected': {'items': <Object?>[], 'counts': {'pending': 1, 'approved': 1, 'rejected': 0}},
  };
  Map<String, Object?> instalmentBody = {
    'counts': {'overdue': 1, 'due': 1, 'upcoming': 0, 'unassigned': 0},
    'items': [
      {'id': 'i1', 'family': {'id': 'f1', 'name': 'آل تجريبي'}, 'child': {'id': 'k1', 'name': 'Sara', 'known': true}, 'amountMinor': 50000, 'currency': 'AED', 'dueDate': '2026-12-01', 'status': 'overdue', 'days': 32, 'label': 'Month 1', 'responsibleSupervisor': {'id': 's1', 'name': 'Fake Supervisor'}},
      {'id': 'i2', 'family': {'id': 'f2', 'name': 'Other Family'}, 'amountMinor': 1000, 'currency': 'AED', 'dueDate': '2027-01-02', 'status': 'due', 'days': 0},
    ],
  };
  String? lastResponsible;

  @override
  Future<ReceiptQueue> receipts(String status) async {
    reads++;
    if (refuseRead != null) throw refuseRead!;
    final body = Map<String, Object?>.from(bodies[status]! as Map)..['canDecide'] = canDecide;
    return ReceiptQueue.parse(body);
  }

  @override
  Future<void> approve(String receiptId, {int? amountMinor, String? paidOn}) async {
    calls.add('approve:$receiptId:$amountMinor:$paidOn');
    if (refuseWrite != null) throw refuseWrite!;
  }

  @override
  Future<void> reject(String receiptId, String reason) async {
    calls.add('reject:$receiptId:${reason.trim()}');
    if (refuseWrite != null) throw refuseWrite!;
  }

  @override
  Future<InstalmentQueue> instalments({String responsible = 'all'}) async {
    lastResponsible = responsible;
    if (refuseRead != null) throw refuseRead!;
    return InstalmentQueue.parse(instalmentBody);
  }
}

class _Files implements FamilyLedgerRepository {
  final fetched = <String>[];
  @override
  Future<Uint8List> fileBytes(String signedUrl) async {
    fetched.add(signedUrl);
    throw StateError('no bytes in a test');
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

class _Search implements SalesPaymentsRepository {
  @override
  Future<ParentSearchResult> searchParents(String query) async => const ParentSearchResult(items: [], truncated: false);
  @override
  dynamic noSuchMethod(Invocation invocation) => super.noSuchMethod(invocation);
}

void main() {
  late _Desk desk;
  late _Files files;

  setUp(() {
    desk = _Desk();
    files = _Files();
  });

  Future<GoRouter> pump(
    WidgetTester tester,
    Widget home, {
    String locale = 'en',
    Brightness brightness = Brightness.light,
    double textScale = 1,
    Size size = const Size(390, 844),
  }) async {
    tester.view.physicalSize = size;
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final router = GoRouter(
      routes: [GoRoute(path: '/', builder: (_, _) => home)],
      errorBuilder: (_, state) => Scaffold(body: Center(child: Text('at ${state.uri}'))),
    );
    addTearDown(router.dispose);
    await tester.pumpWidget(ProviderScope(
      overrides: [
        paymentsDeskRepositoryProvider.overrideWithValue(desk),
        familyLedgerRepositoryProvider.overrideWithValue(files),
        salesPaymentsRepositoryProvider.overrideWithValue(_Search()),
        principalIdProvider.overrideWithValue('me'),
      ],
      child: MaterialApp.router(
        routerConfig: router,
        locale: Locale(locale),
        theme: brightness == Brightness.light ? JawwidTheme.light(isArabic: locale == 'ar') : JawwidTheme.dark(isArabic: locale == 'ar'),
        supportedLocales: JawwidApp.supportedLocales,
        localizationsDelegates: const [
          L10n.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        builder: (context, child) => MediaQuery(data: MediaQuery.of(context).copyWith(textScaler: TextScaler.linear(textScale)), child: child!),
      ),
    ));
    await tester.pumpAndSettle();
    return router;
  }

  const desktop = PaymentsDeskScreen();

  group('reading', () {
    test('the queue is the server\'s answer: counts, canDecide, and a row without an id or currency is dropped', () {
      final q = ReceiptQueue.parse({
        'canDecide': true,
        'counts': {'pending': 2},
        'items': [_receipt('a'), {'id': 'b'}, 'junk'],
      });
      expect(q.canDecide, isTrue);
      expect(q.counts['pending'], 2);
      expect(q.items.map((r) => r.id), ['a']);
      expect(q.items.single.familyId, 'f-a');
      expect(ReceiptQueue.parse(null).canDecide, isFalse, reason: 'no answer is no right');
    });

    testWidgets('the receipts tab lists what waits, with the family, the amount and the counts on the filters', (tester) async {
      await pump(tester, desktop);
      expect(find.byKey(const ValueKey('desk-receipt-r1')), findsOneWidget);
      expect(find.text('آل تجريبي'), findsOneWidget);
      expect(find.textContaining('AED'), findsOneWidget);
      expect(find.text('Waiting for review (1)'), findsOneWidget);
      expect(find.text('Approved (1)'), findsOneWidget);
      expect(find.text('Has a note', skipOffstage: false), findsNothing, reason: 'the note marker rides in the row line');
      expect(find.textContaining('Has a note'), findsOneWidget);
    });

    testWidgets('an empty list says so', (tester) async {
      desk.bodies['pending'] = {'items': <Object?>[], 'counts': {'pending': 0}};
      await pump(tester, desktop);
      expect(find.text('No receipts are waiting.'), findsOneWidget);
    });

    testWidgets('a refused read shows the server\'s own words and can retry', (tester) async {
      desk.refuseRead = const AppError(AppErrorKind.forbidden, serverMessage: 'this account reads no family money');
      await pump(tester, desktop);
      expect(find.text('this account reads no family money'), findsWidgets);
      expect(find.byKey(const ValueKey('desk-refused')), findsWidgets);
    });
  });

  group('deciding', () {
    testWidgets('a reviewer the server allows sees Approve and Reject; the note and the file are there to read', (tester) async {
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('receipt-approve')), findsOneWidget);
      expect(find.byKey(const ValueKey('receipt-reject')), findsOneWidget);
      expect(find.text('sent from my brother account'), findsOneWidget);
      expect(find.byKey(const ValueKey('receipt-open-file')), findsOneWidget);
      expect(find.byKey(const ValueKey('receipt-open-family')), findsOneWidget);
    });

    testWidgets('canDecide false: no buttons at all, and the list says who decides', (tester) async {
      desk.canDecide = false;
      await pump(tester, desktop);
      expect(find.byKey(const ValueKey('receipts-decide-only')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('receipt-approve')), findsNothing);
      expect(find.byKey(const ValueKey('receipt-reject')), findsNothing);
      expect(find.byKey(const ValueKey('receipt-amount')), findsOneWidget);
    });

    testWidgets('an already decided receipt offers no decision even to a recorder, and says who decided', (tester) async {
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('receipts-status-approved')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r2')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('receipt-approve')), findsNothing);
      expect(find.byKey(const ValueKey('receipt-reviewed')), findsOneWidget);
      expect(find.textContaining('Fake Reviewer'), findsOneWidget);
    });

    testWidgets('approve as sent: the server is asked with no correction, then the queue is read again', (tester) async {
      await pump(tester, desktop);
      final before = desk.reads;
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-approve')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('approve-confirm')));
      await tester.pumpAndSettle();
      expect(desk.calls, ['approve:r1:null:null']);
      expect(desk.reads, greaterThan(before), reason: 'the decision moves the receipt between lists');
      expect(find.text('The receipt was approved.'), findsOneWidget);
      expect(find.byKey(const ValueKey('receipt-approve')), findsNothing, reason: 'the sheets closed');
    });

    testWidgets('approve with a corrected amount sends it in minor units; a non-number is refused on the spot', (tester) async {
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-approve')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('approve-amount')), 'abc');
      await tester.tap(find.byKey(const ValueKey('approve-confirm')));
      await tester.pumpAndSettle();
      expect(desk.calls, isEmpty);
      expect(find.text('Write a valid amount.'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('approve-amount')), '1200.50');
      await tester.tap(find.byKey(const ValueKey('approve-confirm')));
      await tester.pumpAndSettle();
      expect(desk.calls, ['approve:r1:120050:null']);
    });

    testWidgets('a refusal of the server stays in the sheet in its own words; nothing is closed', (tester) async {
      desk.refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'this receipt is already decided');
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-approve')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('approve-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('this receipt is already decided'), findsOneWidget);
      expect(find.byKey(const ValueKey('approve-confirm')), findsOneWidget);
    });

    testWidgets('reject needs a reason: empty sends nothing; a reason is sent trimmed', (tester) async {
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-reject')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('reject-confirm')));
      await tester.pumpAndSettle();
      expect(desk.calls, isEmpty);
      expect(find.text('Write a reason.'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('reject-reason')), '  photo is cut off  ');
      await tester.tap(find.byKey(const ValueKey('reject-confirm')));
      await tester.pumpAndSettle();
      expect(desk.calls, ['reject:r1:photo is cut off']);
      expect(find.text('The receipt was rejected.'), findsOneWidget);
    });

    testWidgets('a refused reject shows the server\'s words in the sheet', (tester) async {
      desk.refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'only payment recorders may decide');
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-reject')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('reject-reason')), 'wrong account');
      await tester.tap(find.byKey(const ValueKey('reject-confirm')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('decision-error')), findsOneWidget);
      expect(find.text('only payment recorders may decide'), findsOneWidget);
    });

    testWidgets('an image receipt is fetched for reading; a failed fetch says so instead of a blank', (tester) async {
      desk.bodies['pending'] = {'items': [_receipt('r1', mime: 'image/jpeg')], 'counts': {'pending': 1}};
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      expect(files.fetched, ['https://files.example.test/r1']);
      expect(find.byKey(const ValueKey('receipt-image-failed')), findsOneWidget);
    });

    testWidgets('the receipt opens its family\'s payments page', (tester) async {
      await pump(tester, desktop);
      await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('receipt-open-family')));
      await tester.pumpAndSettle();
      expect(find.text('at /payments/families/f-r1'), findsOneWidget);
    });
  });

  group('instalments', () {
    testWidgets('the late ones show first with how late and who is responsible; a row opens its family', (tester) async {
      await pump(tester, desktop, size: const Size(390, 844));
      await tester.tap(find.text('Instalments'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('desk-instalment-i1')), findsOneWidget);
      expect(find.byKey(const ValueKey('desk-instalment-i2')), findsNothing, reason: 'the due one is under its own filter');
      expect(find.textContaining('32 days late'), findsOneWidget);
      expect(find.textContaining('Fake Supervisor'), findsOneWidget);
      expect(find.text('Late (1)'), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('instalments-status-due')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('desk-instalment-i2')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('desk-instalment-i2')));
      await tester.pumpAndSettle();
      expect(find.text('at /payments/families/f2'), findsOneWidget);
    });

    testWidgets('the responsible filter is sent to the server as it is', (tester) async {
      await pump(tester, const PaymentsDeskScreen(initialTab: 'instalments'));
      await tester.tap(find.byKey(const ValueKey('instalments-responsible-me')));
      await tester.pumpAndSettle();
      expect(desk.lastResponsible, 'me');
    });

    testWidgets('a refused read shows the server\'s words', (tester) async {
      desk.refuseRead = const AppError(AppErrorKind.forbidden, serverMessage: 'no access to instalments');
      await pump(tester, const PaymentsDeskScreen(initialTab: 'instalments'));
      expect(find.text('no access to instalments'), findsOneWidget);
    });
  });

  group('the tab opens where the caller pointed', () {
    testWidgets('tab=instalments opens the instalments; an unknown tab opens the receipts', (tester) async {
      await pump(tester, const PaymentsDeskScreen(initialTab: 'instalments'));
      expect(find.byKey(const ValueKey('desk-instalment-i1')), findsOneWidget);
      await pump(tester, const PaymentsDeskScreen(initialTab: 'nonsense'));
      expect(find.byKey(const ValueKey('desk-receipt-r1')), findsOneWidget);
    });

    testWidgets('families: the existing family search, not a copy', (tester) async {
      await pump(tester, const PaymentsDeskScreen(initialTab: 'families'));
      expect(find.byKey(const ValueKey('sales-payments-search')), findsOneWidget);
      expect(find.byType(SalesFamilySearch), findsOneWidget);
    });
  });

  group('the flag off changes nothing', () {
    testWidgets('the management tab is Admin Web\'s page and the Sales tab the same search screen as before', (tester) async {
      await pump(tester, const SalesPaymentsEntry(roleTabs: false));
      expect(find.byType(SalesPaymentsScreen), findsOneWidget);
      expect(find.byType(PaymentsDeskScreen), findsNothing);
    });

    testWidgets('the management entry with the flag off is Admin Web\'s page, with it on the desk', (tester) async {
      await pump(tester, const ManagePaymentsEntry(roleTabs: true));
      expect(find.byType(PaymentsDeskScreen), findsOneWidget);
      await pump(tester, const ManagePaymentsEntry(roleTabs: false));
      expect(find.byType(AdminWebScreen), findsOneWidget);
      expect(find.byType(PaymentsDeskScreen), findsNothing);
    });
  });

  group('looks', () {
    for (final (name, locale, brightness, scale) in [
      ('Arabic light', 'ar', Brightness.light, 1.0),
      ('Arabic dark, large text', 'ar', Brightness.dark, 2.0),
      ('English dark, large text', 'en', Brightness.dark, 2.0),
    ]) {
      testWidgets('$name: receipts, a receipt and instalments draw without overflow on a phone', (tester) async {
        await pump(tester, desktop, locale: locale, brightness: brightness, textScale: scale, size: const Size(360, 740));
        expect(tester.takeException(), isNull);
        await tester.tap(find.byKey(const ValueKey('desk-receipt-r1')));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        // At large text the sheet scrolls; the decision is one scroll away, never cut off.
        await tester.ensureVisible(find.byKey(const ValueKey('receipt-approve')));
        await tester.pumpAndSettle();
        expect(find.byKey(const ValueKey('receipt-approve')).hitTestable(), findsOneWidget);
        Navigator.of(tester.element(find.byKey(const ValueKey('receipt-approve')))).pop();
        await tester.pumpAndSettle();
        await tester.tap(find.byType(Tab).at(1));
        await tester.pumpAndSettle();
        expect(tester.takeException(), isNull);
        expect(find.byKey(const ValueKey('desk-instalment-i1')), findsOneWidget);
      });
    }
  });
}
