import 'dart:typed_data';

import 'package:dio/dio.dart' show Options, ResponseType;
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import 'family_money_repository.dart';

/// The family file's Money tab (the Admin Web's `MoneyTab`): the whole of `GET /families/:id/billing`, and the
/// writes the web page offers on it. Every write answers the family's billing as it now is (as the web's do), so
/// nothing is patched locally. NO AUTHORIZATION LIVES HERE: [FamilyLedger.canRecord] and [FamilyLedger.canVerify]
/// are the server's own answers, and its refusal text reaches the caller intact.
///
/// Nothing here creates a real payment, refund or link by itself: each method is one explicit call the person
/// makes from a sheet.
class LedgerInstalment {
  const LedgerInstalment({
    required this.id,
    required this.label,
    required this.amountMinor,
    required this.currency,
    required this.dueDate,
    required this.status,
    this.childName,
    this.days = 0,
    this.paidMinor = 0,
    this.remainingMinor = 0,
    this.partial = false,
    this.requestId,
    this.voidReason,
  });

  final String id;
  final String label;
  final String? childName;
  final int amountMinor;
  final String currency;
  final String dueDate;

  /// overdue, due, upcoming, paid or voided.
  final String status;
  final int days;
  final int paidMinor;
  final int remainingMinor;
  final bool partial;
  final String? requestId;
  final String? voidReason;

  bool get isOpen => status != 'paid' && status != 'voided';
}

class LedgerRequest {
  const LedgerRequest({required this.id, required this.label, required this.status, required this.currency, required this.remainingMinor, required this.amountMinor, this.childName, this.link});

  final String id;
  final String label;

  /// open, paid, cancelled or expired.
  final String status;
  final String currency;
  final int remainingMinor;
  final int amountMinor;
  final String? childName;

  /// Staff only: the full payment link.
  final String? link;
}

class LedgerPayment {
  const LedgerPayment({
    required this.id,
    required this.amountMinor,
    required this.refundedMinor,
    required this.currency,
    required this.paidOn,
    this.method,
    this.instalmentId,
    this.childName,
    this.reference,
    this.voidReason,
  });

  final String id;
  final int amountMinor;
  final int refundedMinor;
  final String currency;
  final String paidOn;
  final String? method;
  final String? instalmentId;
  final String? childName;
  final String? reference;
  final String? voidReason;

  bool get isVoided => voidReason != null;
  int get refundableMinor => amountMinor - refundedMinor;
}

class LedgerInvoice {
  const LedgerInvoice({required this.id, required this.number, required this.label, required this.status, required this.amountMinor, required this.currency});
  final String id;
  final String number;
  final String label;
  final String status;
  final int amountMinor;
  final String currency;
}

class LedgerReceipt {
  const LedgerReceipt({required this.id, required this.label, required this.status, required this.amountMinor, required this.currency, required this.transferredOn, this.fileUrl, this.mimeType});
  final String id;
  final String label;

  /// pending, approved or rejected.
  final String status;
  final int amountMinor;
  final String currency;
  final String transferredOn;

  /// Signed for this viewer and short-lived: read the ledger again for a fresh one.
  final String? fileUrl;
  final String? mimeType;
}

class FamilyLedger {
  const FamilyLedger({
    required this.familyId,
    required this.money,
    this.paymentMethod,
    this.currency,
    this.planMonths,
    this.settingsVersion,
    this.instalments = const [],
    this.requests = const [],
    this.payments = const [],
    this.invoices = const [],
    this.receipts = const [],
    this.canRecord = false,
    this.canVerify = false,
  });

  final String familyId;

  /// The same body read the way the chat info Family tab reads it: the record / request sheets take this.
  final FamilyMoney money;
  final String? paymentMethod;
  final String? currency;
  final int? planMonths;

  /// The version of the three settings, sent back with an edit of them (a stale one is refused).
  final String? settingsVersion;
  final List<LedgerInstalment> instalments;
  final List<LedgerRequest> requests;
  final List<LedgerPayment> payments;
  final List<LedgerInvoice> invoices;
  final List<LedgerReceipt> receipts;
  final bool canRecord;

  /// Approve receipts, record bank transfers, void, refund: the server's answer.
  final bool canVerify;

  static FamilyLedger parse(Map<String, Object?> d, {String fallbackFamilyId = ''}) {
    String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
    int whole(Object? v) => v is num ? v.toInt() : 0;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    List<Map<String, Object?>> list(Object? v) => [
          if (v is List)
            for (final e in v)
              if (e is Map) Map<String, Object?>.from(e),
        ];
    String? childName(Map<String, Object?> m) => text(map(m['child'])['name']);

    return FamilyLedger(
      familyId: text(d['familyId']) ?? fallbackFamilyId,
      money: FamilyMoney.parse(d, fallbackFamilyId: fallbackFamilyId),
      paymentMethod: text(d['paymentMethod']),
      currency: text(d['currency']),
      planMonths: d['planMonths'] is num ? (d['planMonths'] as num).toInt() : null,
      settingsVersion: text(d['settingsVersion']),
      canRecord: d['canRecord'] == true,
      canVerify: d['canVerify'] == true,
      instalments: [
        for (final i in list(d['instalments']))
          if (text(i['id']) != null && text(i['currency']) != null)
            LedgerInstalment(
              id: i['id'] as String,
              label: text(i['label']) ?? '',
              childName: childName(i),
              amountMinor: whole(i['amountMinor']),
              currency: i['currency'] as String,
              dueDate: text(i['dueDate']) ?? '',
              status: text(i['status']) ?? 'upcoming',
              days: whole(i['days']),
              paidMinor: whole(i['paidMinor']),
              remainingMinor: i['remainingMinor'] is num ? whole(i['remainingMinor']) : whole(i['amountMinor']),
              partial: i['partial'] == true,
              requestId: text(i['requestId']),
              voidReason: text(map(i['void'])['reason']),
            ),
      ],
      requests: [
        for (final r in list(d['requests']))
          if (text(r['id']) != null && text(r['currency']) != null)
            LedgerRequest(
              id: r['id'] as String,
              label: text(r['label']) ?? '',
              status: text(r['status']) ?? 'open',
              currency: r['currency'] as String,
              amountMinor: whole(r['amountMinor']),
              remainingMinor: whole(r['remainingMinor']),
              childName: childName(r),
              link: text(r['link']),
            ),
      ],
      payments: [
        for (final p in list(d['payments']))
          if (text(p['id']) != null && text(p['currency']) != null)
            LedgerPayment(
              id: p['id'] as String,
              amountMinor: whole(p['amountMinor']),
              refundedMinor: whole(p['refundedMinor']),
              currency: p['currency'] as String,
              paidOn: text(p['paidOn']) ?? '',
              method: text(p['method']),
              instalmentId: text(p['instalmentId']),
              childName: childName(p),
              reference: text(p['reference']),
              voidReason: p['voided'] is Map ? (text(map(p['voided'])['reason']) ?? '') : null,
            ),
      ],
      invoices: [
        for (final i in list(d['invoices']))
          if (text(i['id']) != null && text(i['currency']) != null)
            LedgerInvoice(
              id: i['id'] as String,
              number: text(i['number']) ?? '',
              label: text(i['label']) ?? '',
              status: text(i['status']) ?? '',
              amountMinor: whole(i['amountMinor']),
              currency: i['currency'] as String,
            ),
      ],
      receipts: [
        for (final r in list(d['receipts']))
          if (text(r['id']) != null && text(r['currency']) != null)
            LedgerReceipt(
              id: r['id'] as String,
              label: text(r['label']) ?? '',
              status: text(r['status']) ?? '',
              amountMinor: whole(r['amountMinor']),
              currency: r['currency'] as String,
              transferredOn: text(r['transferredOn']) ?? '',
              fileUrl: text(r['fileUrl']),
              mimeType: text(r['mimeType']),
            ),
      ],
    );
  }
}

/// One child's lessons and lock, read from the child's own subscription (`GET /learners/:id/subscription`).
class ChildStanding {
  const ChildStanding({required this.state, this.lessonsIncluded, this.lessonsUsed, this.lessonsLeft});

  /// open, grace or locked.
  final String state;
  final int? lessonsIncluded;
  final int? lessonsUsed;
  final int? lessonsLeft;
}

/// One instalment of a new schedule, in minor units.
class NewInstalmentRow {
  const NewInstalmentRow({required this.amountMinor, required this.dueDate});
  final int amountMinor;
  final String dueDate;
}

abstract interface class FamilyLedgerRepository {
  /// `GET /learners/:id/subscription`: where the server does not answer for this viewer it throws and nothing is drawn.
  Future<ChildStanding?> standing(String learnerId);

  /// `POST /families/:id/instalments`, equal: [count] instalments of [amountMinor] every [everyMonths] from [firstDueDate].
  Future<FamilyLedger> createEqual(String familyId,
      {required String label, required int amountMinor, required String currency, required String firstDueDate, required int count, required int everyMonths, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths});

  /// `POST /families/:id/instalments`, custom: 1 to 24 rows.
  Future<FamilyLedger> createCustom(String familyId, {required String label, required String currency, required List<NewInstalmentRow> rows, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths});

  /// `GET /invoices/:id/link` then the signed file's bytes (the web opens the same link).
  Future<Uint8List> invoiceBytes(String invoiceId);

  /// The signed file of a receipt, read with the link the billing answer carried.
  Future<Uint8List> fileBytes(String signedUrl);

  /// `GET /families/:id/billing`.
  Future<FamilyLedger> ledger(String familyId);

  /// `POST /families/:id/billing`: only the fields that changed; [version] is the `settingsVersion` read with them.
  Future<FamilyLedger> updateTerms(String familyId, {required String? version, bool setMethod = false, String? method, bool setCurrency = false, String? currency, bool setPlan = false, int? planMonths});

  /// `POST /instalments/:id/payment`: the whole remaining amount. [paymentId] is the form's idempotency key.
  Future<FamilyLedger> recordInstalment(String familyId, String instalmentId, {required String paidOn, required String method, required String paymentId, String? reference});

  /// `POST /instalments/:id/void`.
  Future<FamilyLedger> voidInstalment(String familyId, String instalmentId, String reason);

  /// `POST /payments/:id/void`.
  Future<FamilyLedger> voidPayment(String familyId, String paymentId, String reason);

  /// `POST /payments/:id/refunds`; [refundId] is the form's idempotency key.
  Future<FamilyLedger> refund(String familyId, String paymentId, {required int amountMinor, required String reason, required String refundId});

  /// `POST /payment-requests/:id/cancel`.
  Future<FamilyLedger> cancelRequest(String familyId, String requestId, String reason);

  /// `POST /families/:id/payment-requests` for one instalment; answers the new request (with its link).
  Future<LedgerRequest?> instalmentLink(String familyId, {required String instalmentId, required String label, required int expiresInDays});
}

class NoFamilyLedgerRepository implements FamilyLedgerRepository {
  const NoFamilyLedgerRepository();

  static Never _none() => throw UnsupportedError('no payments server in this build');

  @override
  Future<ChildStanding?> standing(String learnerId) async => _none();
  @override
  Future<FamilyLedger> createEqual(String familyId,
          {required String label, required int amountMinor, required String currency, required String firstDueDate, required int count, required int everyMonths, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) async =>
      _none();
  @override
  Future<FamilyLedger> createCustom(String familyId, {required String label, required String currency, required List<NewInstalmentRow> rows, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) async => _none();
  @override
  Future<Uint8List> invoiceBytes(String invoiceId) async => _none();
  @override
  Future<Uint8List> fileBytes(String signedUrl) async => _none();

  @override
  Future<FamilyLedger> ledger(String familyId) async => _none();
  @override
  Future<FamilyLedger> updateTerms(String familyId, {required String? version, bool setMethod = false, String? method, bool setCurrency = false, String? currency, bool setPlan = false, int? planMonths}) async => _none();
  @override
  Future<FamilyLedger> recordInstalment(String familyId, String instalmentId, {required String paidOn, required String method, required String paymentId, String? reference}) async => _none();
  @override
  Future<FamilyLedger> voidInstalment(String familyId, String instalmentId, String reason) async => _none();
  @override
  Future<FamilyLedger> voidPayment(String familyId, String paymentId, String reason) async => _none();
  @override
  Future<FamilyLedger> refund(String familyId, String paymentId, {required int amountMinor, required String reason, required String refundId}) async => _none();
  @override
  Future<FamilyLedger> cancelRequest(String familyId, String requestId, String reason) async => _none();
  @override
  Future<LedgerRequest?> instalmentLink(String familyId, {required String instalmentId, required String label, required int expiresInDays}) async => _none();
}

/// Overridden with [HttpFamilyLedgerRepository] by the real composition root.
final familyLedgerRepositoryProvider = Provider<FamilyLedgerRepository>((ref) => const NoFamilyLedgerRepository());

class HttpFamilyLedgerRepository implements FamilyLedgerRepository {
  HttpFamilyLedgerRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Map<String, Object?> _body(Object? data) => data is Map ? Map<String, Object?>.from(data) : const {};
  FamilyLedger _ledger(Object? data, String familyId) => FamilyLedger.parse(_body(data), fallbackFamilyId: familyId);
  String _e(String id) => Uri.encodeComponent(id);

  @override
  Future<FamilyLedger> ledger(String familyId) async => _ledger((await _client.get<Object?>('/families/${_e(familyId)}/billing')).data, familyId);

  @override
  Future<FamilyLedger> updateTerms(String familyId, {required String? version, bool setMethod = false, String? method, bool setCurrency = false, String? currency, bool setPlan = false, int? planMonths}) async =>
      _ledger((await _client.post<Object?>('/families/${_e(familyId)}/billing', data: {
        if (setPlan) 'planMonths': planMonths,
        if (setMethod) 'paymentMethod': method,
        if (setCurrency) 'currency': currency,
        'version': ?version,
      })).data, familyId);

  @override
  Future<FamilyLedger> recordInstalment(String familyId, String instalmentId, {required String paidOn, required String method, required String paymentId, String? reference}) async =>
      _ledger((await _client.post<Object?>('/instalments/${_e(instalmentId)}/payment', data: {
        'paidOn': paidOn,
        'method': method,
        'paymentId': paymentId,
        if (reference != null && reference.trim().isNotEmpty) 'reference': reference.trim(),
      })).data, familyId);

  @override
  Future<FamilyLedger> voidInstalment(String familyId, String instalmentId, String reason) async =>
      _ledger((await _client.post<Object?>('/instalments/${_e(instalmentId)}/void', data: {'reason': reason.trim()})).data, familyId);

  @override
  Future<FamilyLedger> voidPayment(String familyId, String paymentId, String reason) async =>
      _ledger((await _client.post<Object?>('/payments/${_e(paymentId)}/void', data: {'reason': reason.trim()})).data, familyId);

  @override
  Future<FamilyLedger> refund(String familyId, String paymentId, {required int amountMinor, required String reason, required String refundId}) async =>
      _ledger((await _client.post<Object?>('/payments/${_e(paymentId)}/refunds', data: {'amountMinor': amountMinor, 'reason': reason.trim(), 'refundId': refundId})).data, familyId);

  @override
  Future<FamilyLedger> cancelRequest(String familyId, String requestId, String reason) async =>
      _ledger((await _client.post<Object?>('/payment-requests/${_e(requestId)}/cancel', data: {'reason': reason.trim()})).data, familyId);

  @override
  Future<LedgerRequest?> instalmentLink(String familyId, {required String instalmentId, required String label, required int expiresInDays}) async {
    final d = _body((await _client.post<Object?>('/families/${_e(familyId)}/payment-requests', data: {
      'purpose': 'instalment',
      'label': label,
      'instalmentId': instalmentId,
      'expiresInDays': expiresInDays,
    })).data);
    final r = _body(d['request']);
    final link = r['link'];
    final id = r['id'];
    if (id is! String) return null;
    return LedgerRequest(
      id: id,
      label: r['label'] is String ? r['label'] as String : label,
      status: 'open',
      currency: r['currency'] is String ? r['currency'] as String : '',
      amountMinor: r['amountMinor'] is num ? (r['amountMinor'] as num).toInt() : 0,
      remainingMinor: r['remainingMinor'] is num ? (r['remainingMinor'] as num).toInt() : 0,
      link: link is String && link.isNotEmpty ? link : null,
    );
  }

  @override
  Future<ChildStanding?> standing(String learnerId) async {
    final d = _body((await _client.get<Object?>('/learners/${_e(learnerId)}/subscription')).data);
    final st = d['standing'];
    if (st is! Map) return null;
    int? n(Object? v) => v is num ? v.toInt() : null;
    return ChildStanding(state: st['state'] is String ? st['state'] as String : 'open', lessonsIncluded: n(st['lessonsIncluded']), lessonsUsed: n(st['lessonsUsed']), lessonsLeft: n(st['lessonsLeft']));
  }

  Map<String, Object?> _lessons(String? learnerId, int? lessonsIncluded, int? lessonPlanMonths) => {
        'learnerId': learnerId,
        if (learnerId != null && lessonsIncluded != null) ...{'lessonsIncluded': lessonsIncluded, 'planMonths': ?lessonPlanMonths},
      };

  @override
  Future<FamilyLedger> createEqual(String familyId,
          {required String label, required int amountMinor, required String currency, required String firstDueDate, required int count, required int everyMonths, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) async =>
      _ledger((await _client.post<Object?>('/families/${_e(familyId)}/instalments', data: {
        'label': label.trim(),
        'amountMinor': amountMinor,
        'currency': currency,
        'firstDueDate': firstDueDate,
        'count': count,
        'everyMonths': everyMonths,
        ..._lessons(learnerId, lessonsIncluded, lessonPlanMonths),
      })).data, familyId);

  @override
  Future<FamilyLedger> createCustom(String familyId, {required String label, required String currency, required List<NewInstalmentRow> rows, String? learnerId, int? lessonsIncluded, int? lessonPlanMonths}) async =>
      _ledger((await _client.post<Object?>('/families/${_e(familyId)}/instalments', data: {
        'label': label.trim(),
        'currency': currency,
        'items': [for (final r in rows) {'amountMinor': r.amountMinor, 'dueDate': r.dueDate}],
        ..._lessons(learnerId, lessonsIncluded, lessonPlanMonths),
      })).data, familyId);

  Future<Uint8List> _bytes(String url) async {
    final r = await _client.get<List<int>>(url, options: Options(responseType: ResponseType.bytes, receiveTimeout: const Duration(minutes: 2)));
    return Uint8List.fromList(r.data ?? const []);
  }

  @override
  Future<Uint8List> invoiceBytes(String invoiceId) async {
    final link = _body((await _client.get<Object?>('/invoices/${_e(invoiceId)}/link')).data)['url'];
    if (link is! String || link.isEmpty) throw StateError('the server gave no invoice link');
    return _bytes(link);
  }

  @override
  Future<Uint8List> fileBytes(String signedUrl) => _bytes(signedUrl);
}
