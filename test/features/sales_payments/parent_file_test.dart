import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_riverpod/misc.dart' show Override;
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/core/errors/app_error.dart';
import 'package:jawwid_chat/features/chat_info/domain/chat_info_models.dart';
import 'package:jawwid_chat/features/chat_info/presentation/chat_info_screen.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_money_repository.dart';
import 'package:jawwid_chat/features/sales_payments/data/parent_file_repository.dart';
import 'package:jawwid_chat/features/sales_payments/presentation/parent_file_screen.dart';
import 'package:jawwid_chat/shared/models/auth.dart';
import 'package:jawwid_chat/shared/models/user_role.dart';

import 'package:jawwid_chat/features/calls/application/call_capability.dart';
import 'package:jawwid_chat/features/conversations/application/conversations_controller.dart';
import 'package:jawwid_chat/features/conversations/domain/conversation_list.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_ledger_repository.dart';
import 'package:jawwid_chat/features/students_mgmt/application/students_mgmt_providers.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_occasion_repository.dart';
import 'package:jawwid_chat/features/sales_payments/data/family_ownership_repository.dart';
import 'package:jawwid_chat/features/whiteboards/application/board_export.dart' show ExportOutcome, exportSaverProvider;
import 'package:jawwid_chat/shared/location/location.dart';
import 'package:jawwid_chat/shared/location/location_repository.dart';
import 'package:jawwid_chat/shared/models/conversation.dart';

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

FamilyLedger _ledger({bool canRecord = true, bool canVerify = true}) => FamilyLedger.parse({
      'familyId': 'f1',
      'currency': 'AED',
      'planMonths': 3,
      'paymentMethod': 'bank_transfer',
      'settingsVersion': 'v1',
      'canRecord': canRecord,
      'canVerify': canVerify,
      'totals': [{'currency': 'AED', 'paidMinor': 0, 'outstandingMinor': 50000, 'overdueMinor': 0}],
      'instalments': [
        {'id': 'i1', 'label': 'Month 1', 'amountMinor': 50000, 'currency': 'AED', 'dueDate': '2027-02-01', 'status': 'upcoming', 'days': 30, 'remainingMinor': 50000},
        {'id': 'i2', 'label': 'Month 0', 'amountMinor': 20000, 'currency': 'AED', 'dueDate': '2026-12-01', 'status': 'paid', 'days': 0, 'remainingMinor': 0},
      ],
      'requests': [
        {'id': 'r1', 'label': 'Renewal', 'status': 'open', 'amountMinor': 1000, 'remainingMinor': 1000, 'currency': 'AED', 'link': 'https://pay.example.test/r1'},
      ],
      'payments': [
        {'id': 'p1', 'amountMinor': 20000, 'refundedMinor': 0, 'currency': 'AED', 'paidOn': '2026-12-02', 'method': 'bank_transfer', 'instalmentId': 'i2'},
        {'id': 'p2', 'amountMinor': 10000, 'refundedMinor': 0, 'currency': 'AED', 'paidOn': '2026-12-05', 'method': 'bank_transfer'},
      ],
      'invoices': [
        {'id': 'v1', 'number': 'INV-1', 'label': 'Month 0', 'status': 'issued', 'amountMinor': 20000, 'currency': 'AED'},
      ],
      'receipts': [
        {'id': 'x1', 'label': 'Receipt', 'status': 'pending', 'amountMinor': 5000, 'currency': 'AED', 'transferredOn': '2026-12-20', 'fileUrl': 'https://files.example.test/x1', 'mimeType': 'application/pdf'},
      ],
    });

class FakeLedgerRepo implements FamilyLedgerRepository {
  FakeLedgerRepo(this.ledgerValue);
  FamilyLedger ledgerValue;
  AppError? refuse;
  AppError? refuseRead;
  final calls = <String>[];
  Object? last;

  Future<FamilyLedger> _w(String call, [Object? body]) async {
    calls.add(call);
    last = body;
    if (refuse != null) throw refuse!;
    return ledgerValue;
  }

  final standings = <String, ChildStanding?>{};
  Object? invoiceError;
  final fileCalls = <String>[];

  @override
  Future<ChildStanding?> standing(String learnerId) async => standings[learnerId];
  @override
  Future<FamilyLedger> createEqual(String familyId,
          {required String label, required int amountMinor, required String currency, required String firstDueDate, required int count, required int everyMonths, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) =>
      _w('equal', {'label': label, 'amount': amountMinor, 'currency': currency, 'first': firstDueDate, 'count': count, 'every': everyMonths, 'learner': learnerId, 'lessons': lessonsIncluded, 'plan': lessonPlanMonths});
  @override
  Future<FamilyLedger> createCustom(String familyId, {required String label, required String currency, required List<NewInstalmentRow> rows, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) =>
      _w('custom', {'label': label, 'rows': [for (final r in rows) '${r.amountMinor}@${r.dueDate}'], 'learner': learnerId});
  @override
  Future<Uint8List> invoiceBytes(String invoiceId) async {
    fileCalls.add('invoice:$invoiceId');
    if (invoiceError != null) throw invoiceError!;
    return Uint8List.fromList([1, 2, 3]);
  }

  @override
  Future<Uint8List> fileBytes(String signedUrl) async {
    fileCalls.add('file:$signedUrl');
    return Uint8List.fromList([4, 5]);
  }

  @override
  Future<FamilyLedger> ledger(String familyId) async {
    if (refuseRead != null) throw refuseRead!;
    return ledgerValue;
  }
  @override
  Future<FamilyLedger> updateTerms(String familyId, {required String? version, bool setMethod = false, String? method, bool setCurrency = false, String? currency, bool setPlan = false, int? planMonths}) =>
      _w('terms', {'version': version, 'plan': setPlan ? planMonths : 'keep', 'method': setMethod ? method : 'keep', 'currency': setCurrency ? currency : 'keep'});
  @override
  Future<FamilyLedger> recordInstalment(String familyId, String instalmentId, {required String paidOn, required String method, required String paymentId, String? reference}) =>
      _w('pay:$instalmentId', {'method': method, 'paymentId': paymentId});
  @override
  Future<FamilyLedger> voidInstalment(String familyId, String instalmentId, String reason) => _w('void:$instalmentId', reason);
  @override
  Future<FamilyLedger> voidPayment(String familyId, String paymentId, String reason) => _w('voidPayment:$paymentId', reason);
  @override
  Future<FamilyLedger> refund(String familyId, String paymentId, {required int amountMinor, required String reason, required String refundId}) =>
      _w('refund:$paymentId', {'amount': amountMinor, 'reason': reason, 'refundId': refundId});
  @override
  Future<FamilyLedger> cancelRequest(String familyId, String requestId, String reason) => _w('cancel:$requestId', reason);
  @override
  Future<LedgerRequest?> instalmentLink(String familyId, {required String instalmentId, required String label, required int expiresInDays}) async {
    await _w('link:$instalmentId', expiresInDays);
    return const LedgerRequest(id: 'r9', label: 'x', status: 'open', currency: 'AED', remainingMinor: 1, amountMinor: 1, link: 'https://pay.example.test/fake');
  }
}

class FakeOwnershipRepo implements FamilyOwnershipRepository {
  FakeOwnershipRepo({this.own, this.hist = const [], this.fb = const [], this.refuseHistory = false, this.refuseFeedback = false, this.refuseOwnership = false});
  FamilyOwnership? own;
  List<HistoryEntry> hist;
  List<FeedbackEntry> fb;
  bool refuseHistory;
  bool refuseFeedback;
  bool refuseOwnership;
  AppError? refuseWrite;
  final calls = <String>[];

  IntakeOptions options = const IntakeOptions(ready: true, manager: true, teachers: [StaffChoice(id: 't1', name: 'Teacher One')]);
  Object? added;
  AppError? refuseAdd;

  @override
  Future<IntakeOptions> intakeOptions() async => options;

  @override
  Future<AddChildrenResult> addChildren(String familyId, {required String intakeId, required List<IntakeChild> children, bool confirmDuplicate = false, bool confirmOver = false}) async {
    if (refuseAdd != null) throw refuseAdd!;
    added = {'intakeId': intakeId, 'children': [for (final c in children) c.toJson()], 'twin': confirmDuplicate, 'over': confirmOver};
    return const AddChildrenResult(needsSupervisor: true);
  }

  @override
  Future<FamilyOwnership> ownership(String familyId) async {
    if (refuseOwnership || own == null) throw const AppError(AppErrorKind.forbidden);
    return own!;
  }

  @override
  Future<List<HistoryEntry>> history(String familyId) async {
    if (refuseHistory) throw const AppError(AppErrorKind.forbidden);
    return hist;
  }

  @override
  Future<List<FeedbackEntry>> feedback(String familyId) async {
    if (refuseFeedback) throw const AppError(AppErrorKind.forbidden);
    return fb;
  }

  Future<void> _w(String c) async {
    calls.add(c);
    if (refuseWrite != null) throw refuseWrite!;
  }

  @override
  Future<void> assignSupervisor(String familyId, String supervisorId) => _w('assign:$supervisorId');
  @override
  Future<void> suggestSupervisor(String familyId, String supervisorId) => _w('suggest:$supervisorId');
  @override
  Future<void> changeSalesOwner(String familyId, {required String staffId, required String reason}) => _w('owner:$staffId:$reason');
}

class FakeOccasionRepo implements FamilyOccasionRepository {
  FakeOccasionRepo({this.refuse});
  AppError? refuse;
  final updates = <Map<String, Object?>>[];

  @override
  Future<OccasionDates> dates(String contactId) async {
    if (refuse != null) throw refuse!;
    return const OccasionDates(birth: '1990-05-06');
  }

  @override
  Future<void> update(String contactId, {bool setBirth = false, String? birth, bool setJoined = false, String? joinedOn}) async {
    updates.add({'setBirth': setBirth, 'birth': birth, 'setJoined': setJoined, 'joined': joinedOn});
  }
}

class FakeLocationRepo implements LocationRepository {
  @override
  Future<GeoCountries> countries() async => const GeoCountries(
        defaultLabel: BilingualName(ar: 'المنطقة', en: 'Region'),
        countries: [
          GeoCountry(code: 'EG', name: BilingualName(ar: 'مصر', en: 'Egypt'), label: BilingualName(ar: 'المحافظة', en: 'Governorate'), hasSubdivisions: true),
          GeoCountry(code: 'QA', name: BilingualName(ar: 'قطر', en: 'Qatar'), label: BilingualName(ar: 'المنطقة', en: 'Region'), hasSubdivisions: false),
        ],
      );

  @override
  Future<List<GeoSubdivision>> subdivisions(String countryCode) async =>
      const [GeoSubdivision(code: 'GZ', name: BilingualName(ar: 'الجيزة', en: 'Giza')), GeoSubdivision(code: 'CA', name: BilingualName(ar: 'القاهرة', en: 'Cairo'))];

  @override
  Future<MyLocation> mine() => throw UnimplementedError();
  @override
  Future<MyLocation> save({required String countryCode, String? subdivisionCode}) => throw UnimplementedError();
  @override
  Future<void> later() => throw UnimplementedError();
}

class _FixedChats extends ConversationsController {
  _FixedChats(this.sections);
  final List<ConversationSection> sections;
  @override
  Future<List<ConversationSection>> build() async => sections;
}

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

  final locations = <Map<String, Object?>>[];
  final signIns = <String>[];

  @override
  Future<ParentFile> update(String contactId,
      {String? name, String? phone, String? email, String? adminNote, bool location = false, String? countryCode, String? subdivisionCode}) async {
    bodies.add({'name': name, 'phone': phone, 'email': email, 'adminNote': adminNote});
    if (location) locations.add({'country': countryCode, 'subdivision': subdivisionCode});
    if (refuseWrite != null) throw refuseWrite!;
    return record;
  }

  @override
  Future<void> setSignInLogin(String familyId, String login) async {
    signIns.add('$familyId:$login');
    if (refuseWrite != null) throw refuseWrite!;
  }
}

Finder _inTabs(String label) => find.descendant(of: find.byKey(const ValueKey('pf-tabs')), matching: find.text(label));

Future<void> _tapTab(WidgetTester tester, String label) async {
  await tester.ensureVisible(_inTabs(label));
  await tester.tap(_inTabs(label));
  await tester.pumpAndSettle();
}

Future<void> _open(WidgetTester tester, Widget w) async {
  tester.view.physicalSize = const Size(390 * 3, 2600 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  // A fresh tree, so a second screen in one test starts with fresh providers.
  await tester.pumpWidget(const SizedBox());
  await tester.pumpWidget(w);
  await tester.pumpAndSettle();
}

Widget _screen(AuthUser user, FakeFileRepo repo,
        {Locale locale = const Locale('ar'), FakeMoneyRepo? money, FakeLedgerRepo? ledger, FakeOwnershipRepo? own, FakeLocationRepo? geo, FakeOccasionRepo? occasion, List<Override> more = const []}) =>
    infoHarness(
      user: user,
      locale: locale,
      money: money ?? FakeMoneyRepo(_money),
      extra: [
        parentFileRepositoryProvider.overrideWithValue(repo),
        familyLedgerRepositoryProvider.overrideWithValue(ledger ?? FakeLedgerRepo(_ledger())),
        familyOwnershipRepositoryProvider.overrideWithValue(own ?? FakeOwnershipRepo()),
        locationRepositoryProvider.overrideWithValue(geo ?? FakeLocationRepo()),
        familyOccasionRepositoryProvider.overrideWithValue(occasion ?? FakeOccasionRepo(refuse: const AppError(AppErrorKind.forbidden))),
        ...more,
      ],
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
      await _tapTab(tester, 'المال');
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pf-due-AED')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-instalment-i1')), findsOneWidget);
      await _tapTab(tester, 'الأبناء');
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
    final ledger = FakeLedgerRepo(_ledger())..refuseRead = const AppError(AppErrorKind.forbidden, serverMessage: 'No money for you.');
    await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
    expect(find.byKey(const ValueKey('pf-phone')), findsOneWidget);
    await _tapTab(tester, 'المال');
    await tester.pumpAndSettle();
    expect(find.text('No money for you.'), findsOneWidget);
  });

  testWidgets('large text in English: nothing overflows', (tester) async {
    tester.platformDispatcher.textScaleFactorTestValue = 2.0;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
    expect(tester.takeException(), isNull);
    expect(find.byKey(const ValueKey('pf-name')), findsOneWidget);
    for (final tab in ['Money', 'Children']) {
      await _tapTab(tester, tab);
      await tester.pumpAndSettle();
      expect(tester.takeException(), isNull, reason: tab);
    }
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

  group('the rest of the web page', () {
    Future<void> tabTo(WidgetTester tester, String label) async {
      await _tapTab(tester, label);
      await tester.pumpAndSettle();
    }

    testWidgets('country and city: searchable pickers over the /geo lists; sends both codes', (tester) async {
      final repo = FakeFileRepo(_record);
      await _open(tester, _screen(supervisorUser, repo));
      await tester.tap(find.byKey(const ValueKey('pf-edit-contact')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-country-pick')));
      await tester.pumpAndSettle();
      expect(find.byType(TextField), findsWidgets, reason: 'the picker has a search field');
      await tester.tap(find.text('مصر').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-subdivision-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('الجيزة').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-save')));
      await tester.pumpAndSettle();
      expect(repo.locations.single, {'country': 'EG', 'subdivision': 'GZ'});
    });

    testWidgets('a country with no subdivisions offers no city field; an untouched location is not sent', (tester) async {
      final repo = FakeFileRepo(_record);
      await _open(tester, _screen(supervisorUser, repo));
      await tester.tap(find.byKey(const ValueKey('pf-edit-contact')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-country-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('قطر').last);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pf-subdivision-pick')), findsNothing);
      await tester.tap(find.byKey(const ValueKey('pf-save')));
      await tester.pumpAndSettle();
      expect(repo.locations.single, {'country': 'QA', 'subdivision': null});

      final other = FakeFileRepo(_record);
      await _open(tester, _screen(supervisorUser, other));
      await tester.tap(find.byKey(const ValueKey('pf-edit-contact')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-save')));
      await tester.pumpAndSettle();
      expect(other.locations, isEmpty);
    });

    testWidgets('ownership: each button follows the server\'s can answers; none without them', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: FakeOwnershipRepo(own: const FamilyOwnership(familyId: 'f1', supervisorName: 'Layla'))));
      expect(find.byKey(const ValueKey('pf-ownership')), findsOneWidget);
      expect(find.text('Layla · '), findsNothing);
      for (final k in ['pf-own-set-signin', 'pf-own-assign', 'pf-own-suggest', 'pf-own-change-owner']) {
        expect(find.byKey(ValueKey(k)), findsNothing, reason: k);
      }
    });

    testWidgets('ownership refused by the server: no section at all', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: FakeOwnershipRepo(refuseOwnership: true)));
      expect(find.byKey(const ValueKey('pf-ownership')), findsNothing);
    });

    testWidgets('ownership: assign a supervisor and change the Sales owner with a reason; sign-in login; refusal text shown', (tester) async {
      final own = FakeOwnershipRepo(
        own: const FamilyOwnership(
          familyId: 'f1',
          canSetSignIn: true,
          canAssignSupervisor: true,
          canChangeSalesOwner: true,
          needsSupervisor: true,
          supervisorChoices: [StaffChoice(id: 's1', name: 'Sup One')],
          salesOwnerChoices: [StaffChoice(id: 'o1', name: 'Owner One')],
        ),
      );
      final repo = FakeFileRepo(_record);
      await _open(tester, _screen(supervisorUser, repo, own: own));
      await tester.ensureVisible(find.byKey(const ValueKey('pf-own-assign')));
      await tester.tap(find.byKey(const ValueKey('pf-own-assign')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-own-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Sup One').last);
      await tester.pumpAndSettle();
      own.refuseWrite = const AppError(AppErrorKind.forbidden, serverMessage: 'Not for you.');
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('Not for you.'), findsOneWidget);
      own.refuseWrite = null;
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(own.calls, ['assign:s1', 'assign:s1']);

      await tester.ensureVisible(find.byKey(const ValueKey('pf-own-change-owner')));
      await tester.tap(find.byKey(const ValueKey('pf-own-change-owner')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-own-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Owner One').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(find.text('اكتب السبب.'), findsOneWidget, reason: 'the web requires a reason for an owner change');
      await tester.enterText(find.byKey(const ValueKey('pf-reason-field')), 'moved');
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(own.calls.last, 'owner:o1:moved');

      await tester.ensureVisible(find.byKey(const ValueKey('pf-own-set-signin')));
      await tester.tap(find.byKey(const ValueKey('pf-own-set-signin')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pf-signin-field')), 'login@example.test');
      await tester.tap(find.byKey(const ValueKey('pf-signin-save')));
      await tester.pumpAndSettle();
      expect(repo.signIns, ['f1:login@example.test']);
    });

    testWidgets('History tab only when the server answers a read; lists history and feedback', (tester) async {
      final own = FakeOwnershipRepo(
        hist: [HistoryEntry(id: 'h1', action: 'family.entered', at: DateTime.utc(2026, 12, 1), actorName: 'Staff One')],
        fb: [const FeedbackEntry(id: 'f1', category: 'praise', body: 'Lovely teacher', status: 'received', teacherName: 'Mona')],
      );
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: own));
      await tabTo(tester, 'السجل');
      expect(find.byKey(const ValueKey('pf-history-h1')), findsOneWidget);
      expect(find.text('Lovely teacher'), findsOneWidget);

      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: FakeOwnershipRepo(refuseHistory: true, refuseFeedback: true)));
      expect(find.text('السجل'), findsNothing);
    });

    testWidgets('Money: buttons follow canRecord/canVerify; a viewer with neither sees the ledgers and no actions', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: FakeLedgerRepo(_ledger(canRecord: false, canVerify: false))));
      await tabTo(tester, 'المال');
      expect(find.byKey(const ValueKey('pf-instalment-i1')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-payment-p2')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-invoice-v1'), skipOffstage: false), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-receipt-x1'), skipOffstage: false), findsOneWidget);
      for (final k in ['pf-edit-terms', 'pf-record-payment', 'pf-request-payment', 'pf-instalment-menu-i1', 'pf-cancel-request-r1']) {
        expect(find.byKey(ValueKey(k)), findsNothing, reason: k);
      }
      // A payment menu with no void and no refund right is an empty menu: it is not drawn as an action.
      expect(find.byKey(const ValueKey('pf-request-link-r1')), findsOneWidget);
    });

    testWidgets('Money: edit terms sends only what changed with the settings version', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-edit-terms')));
      await tester.tap(find.byKey(const ValueKey('pf-edit-terms')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-terms-currency-pick')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('SAR').last);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-terms-save')));
      await tester.pumpAndSettle();
      expect(ledger.last, {'version': 'v1', 'plan': 'keep', 'method': 'keep', 'currency': 'SAR'});
    });

    testWidgets('Money: void an instalment needs a reason; the server refusal is shown; fake ledger only', (tester) async {
      final ledger = FakeLedgerRepo(_ledger())..refuse = const AppError(AppErrorKind.forbidden, serverMessage: 'Cannot void.');
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.tap(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-void-i1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(ledger.calls, isEmpty, reason: 'no reason, nothing sent');
      await tester.enterText(find.byKey(const ValueKey('pf-reason-field')), 'mistake');
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(ledger.calls, ['void:i1']);
      expect(find.text('Cannot void.'), findsOneWidget);
    });

    testWidgets('Money: a payment link is created for the fake ledger and shown as text', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.tap(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-link-i1')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pf-link-days')), '0');
      await tester.tap(find.byKey(const ValueKey('pf-link-create')));
      await tester.pumpAndSettle();
      expect(ledger.calls, isEmpty);
      await tester.enterText(find.byKey(const ValueKey('pf-link-days')), '7');
      await tester.tap(find.byKey(const ValueKey('pf-link-create')));
      await tester.pumpAndSettle();
      expect(ledger.last, 7);
      expect(find.text('https://pay.example.test/fake'), findsOneWidget);
    });

    testWidgets('Money: refund only when the server says canVerify; amount capped; one refund key', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-payment-menu-p2')));
      await tester.tap(find.byKey(const ValueKey('pf-payment-menu-p2')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-refund-p2')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pf-refund-amount')), '999');
      await tester.enterText(find.byKey(const ValueKey('pf-reason-field')), 'duplicate');
      await tester.tap(find.byKey(const ValueKey('pf-refund-confirm')));
      await tester.pumpAndSettle();
      expect(ledger.calls, isEmpty);
      expect(find.text('أكثر من المبلغ القابل للاسترداد.'), findsOneWidget);
      await tester.enterText(find.byKey(const ValueKey('pf-refund-amount')), '25.50');
      await tester.tap(find.byKey(const ValueKey('pf-refund-confirm')));
      await tester.pumpAndSettle();
      final sent = ledger.last! as Map;
      expect(sent['amount'], 2550);
      expect(sent['refundId'], isNotEmpty);
    });

    testWidgets('Money: a payment whose instalment is fully paid has no void (the web rule); no refund without canVerify', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: FakeLedgerRepo(_ledger(canVerify: false))));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-payment-menu-p1')));
      await tester.tap(find.byKey(const ValueKey('pf-payment-menu-p1')));
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('pf-void-payment-p1')), findsNothing);
      expect(find.byKey(const ValueKey('pf-refund-p1')), findsNothing);
    });

    testWidgets('Money: cancel an open request and record an instalment payment', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger));
      await tabTo(tester, 'المال');
      await tester.ensureVisible(find.byKey(const ValueKey('pf-cancel-request-r1')));
      await tester.tap(find.byKey(const ValueKey('pf-cancel-request-r1')));
      await tester.pumpAndSettle();
      await tester.enterText(find.byKey(const ValueKey('pf-reason-field')), 'wrong');
      await tester.tap(find.byKey(const ValueKey('pf-sheet-confirm')));
      await tester.pumpAndSettle();
      expect(ledger.calls, ['cancel:r1']);

      await tester.ensureVisible(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.tap(find.byKey(const ValueKey('pf-instalment-menu-i1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-pay-i1')));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('pf-pay-confirm')));
      await tester.pumpAndSettle();
      expect(ledger.calls.last, 'pay:i1');
      expect((ledger.last! as Map)['paymentId'], isNotEmpty);
    });

    testWidgets('chat and call buttons: only when the viewer has a direct chat with this parent and the server allows a call', (tester) async {
      final direct = Conversation(
        id: 'd1',
        kind: ConversationKind.adminDirect,
        title: 'Test Parent',
        updatedAt: DateTime.utc(2027, 1, 1),
        members: const [ConversationMemberRef(actorId: 'c1', displayName: 'Test Parent', actorKind: 'contact')],
      );
      final chats = [ConversationSection(key: 'all', conversations: [direct])];
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), more: [conversationsControllerProvider.overrideWith(() => _FixedChats(chats)), canCallProvider('d1').overrideWithValue(true)]));
      expect(find.byKey(const ValueKey('pf-chat')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-call')), findsOneWidget);

      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), more: [conversationsControllerProvider.overrideWith(() => _FixedChats(chats)), canCallProvider('d1').overrideWithValue(false)]));
      expect(find.byKey(const ValueKey('pf-chat')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-call')), findsNothing);

      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), more: [conversationsControllerProvider.overrideWith(() => _FixedChats(const []))]));
      expect(find.byKey(const ValueKey('pf-chat')), findsNothing);
    });

    testWidgets('chat info: the members list opens the family file only for a parent', (tester) async {
      final info = FakeInfoRepo(
        convo: const InfoConversation(
          id: 'g1',
          type: 'student_group',
          familyId: 'f1',
          members: [InfoMember(actorId: 'c1', actorKind: 'contact', displayName: 'Test Parent'), InfoMember(actorId: 't9', actorKind: 'staff', displayName: 'Teacher Nine')],
        ),
      );
      await _open(
        tester,
        infoHarness(user: operationsManagerUser, info: info, money: FakeMoneyRepo(null, refuse: const AppError(AppErrorKind.forbidden)), child: const ChatInfoScreen(conversationId: 'g1')),
      );
      final parent = tester.widget<ListTile>(find.byKey(const ValueKey('ci-member-c1')));
      final staff = tester.widget<ListTile>(find.byKey(const ValueKey('ci-member-t9')));
      expect(parent.onTap, isNotNull);
      expect(staff.onTap, isNull);
    });
  });

  group('the rest of the web page, second batch', () {
    final saved = <String>[];
    final saver = exportSaverProvider.overrideWithValue((bytes, name, mime) async {
      saved.add('$name|$mime|${bytes.length}');
      return ExportOutcome.saved;
    });
    setUp(saved.clear);

    Future<void> ensureTap(WidgetTester tester, String key) async {
      await tester.ensureVisible(find.byKey(ValueKey(key)));
      await tester.tap(find.byKey(ValueKey(key)));
      await tester.pumpAndSettle();
    }

    testWidgets('each child shows lessons used and left and the subscription state, from the server only', (tester) async {
      final ledger = FakeLedgerRepo(_ledger())..standings['k1'] = const ChildStanding(state: 'locked', lessonsIncluded: 8, lessonsUsed: 8, lessonsLeft: 0);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger, locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      expect(find.byKey(const ValueKey('pf-child-lessons-k1')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-child-state-k1')), findsOneWidget);
      expect(find.text('Locked subscription'), findsWidgets);
    });

    testWidgets('with the management student page on, a child row opens it (the row is a link); the server still decides what it shows', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en'), more: [studentPageEnabledProvider.overrideWithValue(true)]));
      await _tapTab(tester, 'Children');
      expect(tester.widget<ListTile>(find.byKey(const ValueKey('pf-child-k1'))).onTap, isNotNull);
    });

    testWidgets('a child with no standing answer shows no lessons or state; the row is not a link to a student page', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      expect(find.byKey(const ValueKey('pf-child-k1')), findsOneWidget);
      expect(find.byKey(const ValueKey('pf-child-lessons-k1')), findsNothing);
      expect(find.byKey(const ValueKey('pf-child-state-k1')), findsNothing);
      expect(tester.widget<ListTile>(find.byKey(const ValueKey('pf-child-k1'))).onTap, isNull);
    });

    testWidgets('time zone hint: read only, shown for an estimate or a mismatch, nothing otherwise', (tester) async {
      const est = ParentFile(
        id: 'c1', name: 'Test Parent', familyId: 'f1', familyName: 'Test Family', canEdit: true,
        contact: ParentContact(phone: '+10000000001', locationEn: 'Egypt', countryEn: 'Egypt', estimatedZone: 'Africa/Cairo'),
      );
      await _open(tester, _screen(supervisorUser, FakeFileRepo(est), locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-timezone')), findsOneWidget);
      expect(find.textContaining('Cairo'), findsOneWidget);
      const mismatch = ParentFile(
        id: 'c1', name: 'Test Parent', familyId: 'f1', familyName: 'Test Family', canEdit: true,
        contact: ParentContact(phone: '+10000000001', countryEn: 'Egypt', appZone: 'Asia/Dubai', zoneMismatch: true),
      );
      await _open(tester, _screen(supervisorUser, FakeFileRepo(mismatch), locale: const Locale('en')));
      expect(find.textContaining('Dubai'), findsOneWidget);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-timezone')), findsNothing);
    });

    testWidgets('occasion dates: no button unless the server answers the read; only changed fields are sent', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-edit-dates')), findsNothing);
      final occ = FakeOccasionRepo();
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), occasion: occ, locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-birth')), findsOneWidget);
      await ensureTap(tester, 'pf-edit-dates');
      expect(find.byKey(const ValueKey('pf-dates-save')), findsOneWidget);
      await tester.tap(find.byKey(const ValueKey('pf-dates-save')));
      await tester.pumpAndSettle();
      expect(occ.updates.where((u) => u['setBirth'] == true || u['setJoined'] == true), isEmpty);
    });

    testWidgets('invoice download and receipt file use the chat export saver; the server refusal is shown', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger, locale: const Locale('en'), more: [saver]));
      await _tapTab(tester, 'Money');
      await ensureTap(tester, 'pf-invoice-download-v1');
      expect(ledger.fileCalls, ['invoice:v1']);
      expect(saved.single, startsWith('invoice-INV-1.pdf|application/pdf|3'));
      await ensureTap(tester, 'pf-receipt-file-x1');
      expect(ledger.fileCalls.last, 'file:https://files.example.test/x1');
      expect(saved.last, 'receipt-x1.pdf|application/pdf|2');

      ledger.invoiceError = const AppError(AppErrorKind.forbidden, serverMessage: 'Not your invoice.');
      await ensureTap(tester, 'pf-invoice-download-v1');
      expect(find.text('Not your invoice.'), findsOneWidget);
      expect(saved.length, 2);
    });

    testWidgets('review receipts: only with canRecord and a pending receipt', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
      await _tapTab(tester, 'Money');
      expect(find.byKey(const ValueKey('pf-review-receipts')), findsOneWidget);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: FakeLedgerRepo(_ledger(canRecord: false)), locale: const Locale('en')));
      await _tapTab(tester, 'Money');
      expect(find.byKey(const ValueKey('pf-review-receipts')), findsNothing);
    });

    testWidgets('new instalments: the form opens from the Money tab and sends nothing while it is incomplete', (tester) async {
      final ledger = FakeLedgerRepo(_ledger());
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: ledger, locale: const Locale('en')));
      await _tapTab(tester, 'Money');
      await ensureTap(tester, 'pf-add-instalments');
      expect(find.byKey(const ValueKey('pf-new-confirm')), findsOneWidget);
      await ensureTap(tester, 'pf-new-confirm');
      expect(ledger.calls, isEmpty);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), ledger: FakeLedgerRepo(_ledger(canRecord: false)), locale: const Locale('en')));
      await _tapTab(tester, 'Money');
      expect(find.byKey(const ValueKey('pf-add-instalments')), findsNothing);
    });

    testWidgets('add child: only when the intake is ready and the family says canAddChild', (tester) async {
      const can = FamilyOwnership(familyId: 'f1', canAddChild: true);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: FakeOwnershipRepo(own: can), locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      expect(find.byKey(const ValueKey('pf-add-child')), findsOneWidget);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: FakeOwnershipRepo(own: const FamilyOwnership(familyId: 'f1')), locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      expect(find.byKey(const ValueKey('pf-add-child')), findsNothing);
      final notReady = FakeOwnershipRepo(own: can)..options = const IntakeOptions(ready: false, manager: false, teachers: []);
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: notReady, locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      expect(find.byKey(const ValueKey('pf-add-child')), findsNothing);
    });

    testWidgets('add child: an empty form is not sent', (tester) async {
      final own = FakeOwnershipRepo(own: const FamilyOwnership(familyId: 'f1', canAddChild: true));
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), own: own, locale: const Locale('en')));
      await _tapTab(tester, 'Children');
      await ensureTap(tester, 'pf-add-child');
      await ensureTap(tester, 'pf-ac-save');
      expect(own.added, isNull);
    });

    testWidgets('overview panels draw for management and show the calm state when nothing needs attention', (tester) async {
      await _open(tester, _screen(supervisorUser, FakeFileRepo(_record), locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-highlights')), findsOneWidget);
      await _open(tester, _screen(_teacher, FakeFileRepo(_record), locale: const Locale('en')));
      expect(find.byKey(const ValueKey('pf-highlights')), findsNothing);
      expect(find.byKey(const ValueKey('pf-add-child')), findsNothing);
    });
  });
}
