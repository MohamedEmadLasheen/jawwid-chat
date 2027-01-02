import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_money_repository.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';

import 'package:jawwid_chat/features/students_mgmt/application/students_mgmt_providers.dart';
import 'chat_info_kit.dart';

const _owing = FamilyMoney(
  familyId: 'f1',
  today: '2027-01-02',
  currency: 'AED',
  planMonths: 3,
  canRecord: true,
  totals: [MoneyTotal(currency: 'AED', paidMinor: 100000, outstandingMinor: 50000, overdueMinor: 20000)],
  open: [
    MoneyInstalment(id: 'i1', label: 'Month 1', currency: 'AED', dueDate: '2026-12-28', status: 'overdue', days: 5, remainingMinor: 20000, childId: 'c1'),
    MoneyInstalment(id: 'i2', label: 'Month 2', currency: 'AED', dueDate: '2027-02-01', status: 'upcoming', days: 30, remainingMinor: 30000),
  ],
  openRequests: [MoneyRequest(id: 'r1', label: 'Renewal', currency: 'AED', remainingMinor: 30000)],
  last: MoneyPayment(amountMinor: 10000, currency: 'AED', paidOn: '2026-12-20', recordedAt: '2026-12-20T10:00:00Z', method: 'bank_transfer'),
);

const _notLate = FamilyMoney(
  familyId: 'f1',
  today: '2027-01-02',
  currency: 'AED',
  canRecord: false,
  totals: [MoneyTotal(currency: 'AED', paidMinor: 100000, outstandingMinor: 30000, overdueMinor: 0)],
  open: [MoneyInstalment(id: 'i2', label: 'Month 2', currency: 'AED', dueDate: '2027-02-01', status: 'upcoming', days: 30, remainingMinor: 30000)],
);

final _child = GroupChild(
  id: 'c1',
  name: 'Sara',
  teacherName: 'Mona',
  schedule: [GroupChildSlot(weekday: 2, start: '16:00', durationMinutes: 30, nextStartsAt: DateTime.utc(2027, 1, 5, 13))],
);

Future<void> _open(WidgetTester tester, Widget w) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(w);
  await tester.pumpAndSettle();
}

Widget _screen({FakeMoneyRepo? money, FakeInfoRepo? info, List<GroupChild>? children}) => infoHarness(
      user: operationsManagerUser,
      info: info ?? FakeInfoRepo(),
      money: money ?? FakeMoneyRepo(_owing),
      children: children ?? [_child],
      child: const ChatInfoScreen(conversationId: 'g1'),
    );

void main() {
  testWidgets('a child row is not a link while the management student page is off', (tester) async {
    await _open(tester, _screen());
    expect(tester.widget<ListTile>(find.byKey(const ValueKey('ci-child-c1'))).onTap, isNull);
  });

  testWidgets('a child row opens the management student page while it is on', (tester) async {
    await _open(
      tester,
      infoHarness(
        user: operationsManagerUser,
        info: FakeInfoRepo(),
        money: FakeMoneyRepo(_owing),
        children: [_child],
        extra: [studentPageEnabledProvider.overrideWithValue(true)],
        child: const ChatInfoScreen(conversationId: 'g1'),
      ),
    );
    expect(tester.widget<ListTile>(find.byKey(const ValueKey('ci-child-c1'))).onTap, isNotNull);
  });

  testWidgets('3.6 family tab: due now, overdue, last payment, package, children with teacher and next lesson', (tester) async {
    await _open(tester, _screen());
    expect(find.byKey(const ValueKey('ci-family-tab')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-due-AED')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-overdue-AED')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-next-due-AED')), findsNothing, reason: 'late money shows how late, not the next due day');
    expect(find.byKey(const ValueKey('ci-last-payment')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-open-request')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-plan')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-child-c1')), findsOneWidget);
    expect(find.textContaining('Mona'), findsOneWidget);
  });

  testWidgets('3.6 family tab: next due day when nothing is late; no money buttons when the server says canRecord is false', (tester) async {
    await _open(tester, _screen(money: FakeMoneyRepo(_notLate)));
    expect(find.byKey(const ValueKey('ci-next-due-AED')), findsOneWidget);
    expect(find.byKey(const ValueKey('ci-overdue-AED')), findsNothing);
    expect(find.byKey(const ValueKey('ci-record-payment')), findsNothing);
    expect(find.byKey(const ValueKey('ci-request-payment')), findsNothing);
  });

  testWidgets('3.6 family tab: the server refusing the family\'s money leaves no Family tab at all', (tester) async {
    final money = FakeMoneyRepo(null, refuse: const AppError(AppErrorKind.forbidden));
    await _open(tester, _screen(money: money));
    expect(find.byKey(const ValueKey('ci-tabs')), findsNothing);
    expect(find.byKey(const ValueKey('ci-family-tab')), findsNothing);
    expect(find.byKey(const ValueKey('ci-conversation-tab')), findsOneWidget);
  });

  testWidgets('3.6 record a payment: one idempotency key, the amount in minor units, the chosen target', (tester) async {
    final money = FakeMoneyRepo(_owing);
    await _open(tester, _screen(money: money));
    await tester.tap(find.byKey(const ValueKey('ci-record-payment')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('ci-record-amount')), '125.50');
    await tester.ensureVisible(find.byKey(const ValueKey('ci-record-save')));
    await tester.tap(find.byKey(const ValueKey('ci-record-save')));
    await tester.pumpAndSettle();
    expect(money.recorded, hasLength(1));
    final sent = money.recorded.single;
    expect(sent.amountMinor, 12550);
    expect(sent.currency, 'AED');
    expect(sent.paidOn, '2027-01-02');
    expect(sent.paymentId, isNotEmpty);
    expect(find.byKey(const ValueKey('ci-record-save')), findsNothing, reason: 'the sheet closes on success');
  });

  testWidgets('3.6 record a payment: a bad amount is refused before sending; the server\'s refusal is shown as it words it', (tester) async {
    final money = FakeMoneyRepo(_owing)..refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'Not your family.');
    await _open(tester, _screen(money: money));
    await tester.tap(find.byKey(const ValueKey('ci-record-payment')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('ci-record-amount')), 'abc');
    await tester.ensureVisible(find.byKey(const ValueKey('ci-record-save')));
    await tester.tap(find.byKey(const ValueKey('ci-record-save')));
    await tester.pumpAndSettle();
    expect(money.recorded, isEmpty);
    await tester.enterText(find.byKey(const ValueKey('ci-record-amount')), '10');
    await tester.tap(find.byKey(const ValueKey('ci-record-save')));
    await tester.pumpAndSettle();
    expect(money.recorded, hasLength(1));
    expect(find.text('Not your family.'), findsOneWidget);
  });

  testWidgets('3.6 request a payment: a subscription needs its period end; then the link is shown', (tester) async {
    final money = FakeMoneyRepo(_owing);
    await _open(tester, _screen(money: money));
    await tester.tap(find.byKey(const ValueKey('ci-request-payment')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('ci-request-label')), 'Renewal Jan');
    await tester.enterText(find.byKey(const ValueKey('ci-request-amount')), '300');
    await tester.ensureVisible(find.byKey(const ValueKey('ci-request-save')));
    await tester.tap(find.byKey(const ValueKey('ci-request-save')));
    await tester.pumpAndSettle();
    expect(money.requested, isEmpty, reason: 'a subscription without its period end is not sent');

    await tester.ensureVisible(find.byKey(const ValueKey('ci-request-period-end')));
    await tester.tap(find.byKey(const ValueKey('ci-request-period-end')));
    await tester.pumpAndSettle();
    await tester.tap(find.descendant(of: find.byType(DatePickerDialog), matching: find.byType(TextButton)).last);
    await tester.pumpAndSettle();
    await tester.ensureVisible(find.byKey(const ValueKey('ci-request-save')));
    await tester.tap(find.byKey(const ValueKey('ci-request-save')));
    await tester.pumpAndSettle();
    expect(money.requested, hasLength(1));
    expect(money.requested.single.amountMinor, 30000);
    expect(money.requested.single.purpose, 'subscription');
    expect(money.requested.single.periodEnd, isNotNull);
    expect(find.byKey(const ValueKey('ci-request-link')), findsOneWidget);
  });

  test('3.6 family money: the last payment is the latest that was not voided', () {
    final m = FamilyMoney.parse({
      'familyId': 'f',
      'canRecord': true,
      'payments': [
        {'paidOn': '2026-12-01', 'amountMinor': 1, 'currency': 'AED', 'recordedAt': 'a'},
        {'paidOn': '2026-12-30', 'amountMinor': 2, 'currency': 'AED', 'recordedAt': 'a', 'voided': {'reason': 'x'}},
        {'paidOn': '2026-12-20', 'amountMinor': 3, 'currency': 'AED', 'recordedAt': 'a'},
      ],
      'requests': [
        {'id': 'r1', 'status': 'open', 'currency': 'AED', 'remainingMinor': 5, 'label': 'L'},
        {'id': 'r2', 'status': 'paid', 'currency': 'AED', 'remainingMinor': 0, 'label': 'M'},
      ],
    });
    expect(m.last!.amountMinor, 3);
    expect(m.openRequests.map((r) => r.id), ['r1']);
  });
}
