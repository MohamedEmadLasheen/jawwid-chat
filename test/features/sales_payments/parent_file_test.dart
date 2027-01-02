import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_money_repository.dart';
import 'package:jawwid_chat/features/sales_payments/data/parent_file_repository.dart';
import 'package:jawwid_chat/features/sales_payments/presentation/parent_file_screen.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import '../chat_info/chat_info_kit.dart';

const _teacher = AuthUser(id: 't1', displayName: 'Teacher', role: UserRole.teacher);

/// Made-up data only.
const _contact = ParentContact(phone: '+10000000001', email: 'p@example.test', locationAr: 'مصر', locationEn: 'Egypt');
const _record = ParentFile(
  id: 'c1',
  name: 'Test Parent',
  familyId: 'f1',
  familyName: 'Test Family',
  contact: _contact,
  adminNote: 'call after five',
  children: [ParentChild(id: 'k1', name: 'Sara')],
  canEdit: true,
);
const _readOnly = ParentFile(id: 'c1', name: 'Test Parent', familyId: 'f1', familyName: 'Test Family', contact: _contact, canEdit: false);

const _money = FamilyMoney(
  familyId: 'f1',
  today: '2027-01-02',
  currency: 'AED',
  canRecord: true,
  totals: [MoneyTotal(currency: 'AED', paidMinor: 0, outstandingMinor: 50000, overdueMinor: 0)],
  open: [MoneyInstalment(id: 'i1', label: 'Month 1', currency: 'AED', dueDate: '2027-02-01', status: 'upcoming', days: 30, remainingMinor: 50000)],
);

class FakeFileRepo implements ParentFileRepository {
  FakeFileRepo(this.record);
  final ParentFile record;
  AppError? refuse;
  AppError? refuseWrite;
  int reads = 0;
  final bodies = <Map<String, String?>>[];

  @override
  Future<ParentFile> file(String contactId) async {
    reads++;
    if (refuse != null) throw refuse!;
    return record;
  }

  @override
  Future<ParentFile> update(String contactId, {String? name, String? phone, String? email, String? adminNote}) async {
    bodies.add({'name': name, 'phone': phone, 'email': email, 'adminNote': adminNote});
    if (refuseWrite != null) throw refuseWrite!;
    return record;
  }
}

Future<void> _open(WidgetTester tester, Widget w) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(w);
  await tester.pumpAndSettle();
}

Widget _screen(AuthUser user, FakeFileRepo repo, {Locale locale = const Locale('ar'), FakeMoneyRepo? money}) => infoHarness(
      user: user,
      locale: locale,
      money: money ?? FakeMoneyRepo(_money),
      extra: [parentFileRepositoryProvider.overrideWithValue(repo)],
      child: const ParentFileScreen(contactId: 'c1'),
    );

void main() {
  test('parse: contact, note, children and the server\'s canEdit; a record without an id is refused', () {
    final f = ParentFile.parse({
      'id': 'c1',
      'name': 'Test Parent',
      'family': {'id': 'f1', 'name': 'Test Family'},
      'contact': {'phone': '+10000000001', 'email': 'p@example.test', 'location': {'country': {'ar': 'مصر', 'en': 'Egypt'}, 'subdivision': null}},
      'adminNote': 'n',
      'children': [{'id': 'k1', 'name': 'Sara'}],
      'access': {'canEdit': true},
    })!;
    expect(f.canEdit, isTrue);
    expect(f.contact.locationEn, 'Egypt');
    expect(f.children.single.name, 'Sara');
    expect(ParentFile.parse({'name': 'x'}), isNull);
    expect(ParentFile.parse({'id': 'c', 'access': {}})!.canEdit, isFalse);
  });

  test('phone and e-mail never appear in a stringified contact', () {
    expect('${_record.contact}', isNot(contains('10000000001')));
    expect('${_record.contact}', isNot(contains('example.test')));
  });

  for (final user in [superAdminUser, operationsManagerUser, supervisorUser, salesMemberUser]) {
    testWidgets('management kind ${user.managementKind} opens the whole file: contact, note, money, children', (tester) async {
      await _open(tester, _screen(user, FakeFileRepo(_record)));
      expect(find.byKey(const ValueKey('pf-name')), findsOneWidget);
      expect(find.text('+10000000001'), findsOneWidget);
      expect(find.text('p@example.test'), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-note')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-location')), findsOneWidget);
      await tester.tap(find.text('المال'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pf-due-AED')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-instalment-i1')), findsOneWidget);
      await tester.tap(find.text('الأبناء'));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pf-child-k1')), findsOneWidget);
    });
  }

  testWidgets('a teacher and a parent get nothing drawn, and the server is never asked', (tester) async {
    for (final user in [_teacher, parentUser]) {
      final repo = FakeFileRepo(_record);
      await _open(tester, _screen(user, repo));
      expect(find.byKey(const ValueKey('pf-name')), findsNothing);
      expect(find.text('+10000000001'), findsNothing);
      expect(find.byType(AppBar), findsNothing);
      expect(repo.reads, 0);
    }
  });

  testWidgets('edit buttons follow the server\'s canEdit: none when it says no', (tester) async {
    await _open(tester, _screen(supervisorUser, FakeFileRepo(_readOnly)));
    expect(find.byKey(const ValueKey('pf-phone')), findsOneWidget);
    expect(find.byKey(const ValueKey('pf-edit-contact')), findsNothing);
    expect(find.byKey(const ValueKey('pf-edit-note')), findsNothing);
  });

  testWidgets('edit the contact: sends the fields; the server\'s refusal is shown as it worded it', (tester) async {
    final repo = FakeFileRepo(_record)..refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'Not your family.');
    await _open(tester, _screen(supervisorUser, repo));
    await tester.tap(find.byKey(const ValueKey('pf-edit-contact')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pf-phone-field')), '+10000000002');
    await tester.tap(find.byKey(const ValueKey('pf-save')));
    await tester.pumpAndSettle();
    expect(repo.bodies.single['phone'], '+10000000002');
    expect(find.text('Not your family.'), findsOneWidget);
    repo.refuseWrite = null;
    await tester.tap(find.byKey(const ValueKey('pf-save')));
    await tester.pumpAndSettle();
    expect(find.byKey(const ValueKey('pf-save')), findsNothing, reason: 'the sheet closes on success');
  });

  testWidgets('edit the note sends only the note', (tester) async {
    final repo = FakeFileRepo(_record);
    await _open(tester, _screen(supervisorUser, repo));
    await tester.tap(find.byKey(const ValueKey('pf-edit-note')));
    await tester.pumpAndSettle();
    await tester.enterText(find.byKey(const ValueKey('pf-note-field')), 'new');
    await tester.tap(find.byKey(const ValueKey('pf-save')));
    await tester.pumpAndSettle();
    expect(repo.bodies.single, {'name': null, 'phone': null, 'email': null, 'adminNote': 'new'});
  });

  testWidgets('the server refusing the file shows its own text and nothing of the record', (tester) async {
    final repo = FakeFileRepo(_record)..refuse = const AppError(AppErrorKind.forbidden, serverMessage: 'This family is not yours.');
    await _open(tester, _screen(supervisorUser, repo));
    expect(find.text('This family is not yours.'), findsOneWidget);
    expect(find.byKey(const ValueKey('pf-phone')), findsNothing);
  });

  testWidgets('the server refusing the money shows its text on the Money tab only', (tester) async {
    final money = FakeMoneyRepo(null, refuse: const AppError(AppErrorKind.forbidden, serverMessage: 'No money for you.'));
    await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), money: money));
    expect(find.byKey(const ValueKey('pf-phone')), findsOneWidget);
    await tester.tap(find.text('المال'));
    await tester.pumpAndSettle();
    expect(find.text('No money for you.'), findsOneWidget);
  });

  testWidgets('large text in English: nothing overflows', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
    expect(tester.takeException(), isNull);
    expect(find.byKey(const ValueKey('pf-name')), findsOneWidget);
  });

  testWidgets('chat info family tab: the parent row offers the family file', (tester) async {
    final info = FakeInfoRepo(
      convo: const InfoConversation(
        id: 'g1',
        type: 'student_group',
        familyId: 'f1',
        members: [InfoMember(actorId: 'c1', actorKind: 'contact', displayName: 'Test Parent')],
      ),
    );
    await _open(
      tester,
      infoHarness(
        user: operationsManagerUser,
        info: info,
        money: FakeMoneyRepo(_money),
        extra: [parentFileRepositoryProvider.overrideWithValue(FakeFileRepo(_record))],
        child: const ChatInfoScreen(conversationId: 'g1'),
      ),
    );
    expect(find.byKey(const ValueKey('ci-open-file-c1')), findsOneWidget);
  });
}
