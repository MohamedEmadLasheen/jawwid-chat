import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// A family's money as the chat information screen shows it (the Admin Web's `FamilyContext`): what is due,
/// what is late, the next due day, the last payment, and the open payment request. Read by hand from
/// `GET /families/:id/billing` (the same body as every write answers); a parent's phone or e-mail is never
/// part of it, and is never asked for.
///
/// Lives in the sales-payments feature because the administration money paths may be named only there
/// (`student_profile_privacy_guard_test`). NO AUTHORIZATION LIVES HERE: the server refuses a viewer it does not
/// offer the money to, and [FamilyMoney.canRecord] is its own answer about who may write.
class FamilyMoney {
  const FamilyMoney({
    required this.familyId,
    this.today,
    this.currency,
    this.planMonths,
    this.canRecord = false,
    this.totals = const [],
    this.open = const [],
    this.openRequests = const [],
    this.last,
  });

  final String familyId;

  /// The academy's calendar day, `YYYY-MM-DD`.
  final String? today;
  final String? currency;
  final int? planMonths;

  /// The server's own answer: may this viewer record a payment or ask for one.
  final bool canRecord;
  final List<MoneyTotal> totals;

  /// Instalments still owed (overdue, due or upcoming), in the server's order.
  final List<MoneyInstalment> open;
  final List<MoneyRequest> openRequests;

  /// The latest payment that was not voided.
  final MoneyPayment? last;

  /// The overdue instalment that has waited longest, per currency (`days` is the server's count).
  MoneyInstalment? oldestOverdue(String currency) {
    MoneyInstalment? oldest;
    for (final i in open) {
      if (i.status == 'overdue' && i.currency == currency && (oldest == null || i.days > oldest.days)) oldest = i;
    }
    return oldest;
  }

  /// The soonest instalment that is not yet late, per currency.
  MoneyInstalment? nextDue(String currency) {
    MoneyInstalment? next;
    for (final i in open) {
      if (i.status != 'overdue' && i.currency == currency && (next == null || i.dueDate.compareTo(next.dueDate) < 0)) next = i;
    }
    return next;
  }

  static FamilyMoney parse(Map<String, Object?> d, {String fallbackFamilyId = ''}) {
    String? text(Object? v) => v is String && v.isNotEmpty ? v : null;
    int? whole(Object? v) => v is num ? v.toInt() : null;
    Map<String, Object?> map(Object? v) => v is Map ? Map<String, Object?>.from(v) : const {};
    List<Map<String, Object?>> list(Object? v) => [
          if (v is List)
            for (final e in v)
              if (e is Map) Map<String, Object?>.from(e),
        ];

    final totals = [
      for (final t in list(d['totals']))
        if (text(t['currency']) != null)
          MoneyTotal(
            currency: t['currency'] as String,
            paidMinor: whole(t['paidMinor']) ?? 0,
            outstandingMinor: whole(t['outstandingMinor']) ?? 0,
            overdueMinor: whole(t['overdueMinor']) ?? 0,
          ),
    ];
    final open = [
      for (final i in list(d['instalments']))
        if (text(i['id']) != null &&
            text(i['currency']) != null &&
            text(i['dueDate']) != null &&
            (i['status'] == 'overdue' || i['status'] == 'due' || i['status'] == 'upcoming'))
          MoneyInstalment(
            id: i['id'] as String,
            label: text(i['label']) ?? '',
            currency: i['currency'] as String,
            dueDate: i['dueDate'] as String,
            status: i['status'] as String,
            days: whole(i['days']) ?? 0,
            remainingMinor: whole(i['remainingMinor']) ?? whole(i['amountMinor']) ?? 0,
            childId: text(map(i['child'])['id']),
          ),
    ];
    final requests = [
      for (final r in list(d['requests']))
        if (r['status'] == 'open' && text(r['id']) != null && text(r['currency']) != null)
          MoneyRequest(
            id: r['id'] as String,
            label: text(r['label']) ?? '',
            currency: r['currency'] as String,
            remainingMinor: whole(r['remainingMinor']) ?? 0,
            childId: text(map(r['child'])['id']),
          ),
    ];
    MoneyPayment? last;
    for (final p in list(d['payments'])) {
      if (p['voided'] != null || text(p['paidOn']) == null || text(p['currency']) == null) continue;
      final candidate = MoneyPayment(
        amountMinor: whole(p['amountMinor']) ?? 0,
        currency: p['currency'] as String,
        paidOn: p['paidOn'] as String,
        recordedAt: text(p['recordedAt']) ?? '',
        method: text(p['method']),
      );
      if (last == null || candidate.paidOn.compareTo(last.paidOn) > 0 || (candidate.paidOn == last.paidOn && candidate.recordedAt.compareTo(last.recordedAt) > 0)) {
        last = candidate;
      }
    }
    return FamilyMoney(
      familyId: text(d['familyId']) ?? fallbackFamilyId,
      today: text(d['today']),
      currency: text(d['currency']),
      planMonths: whole(d['planMonths']),
      canRecord: d['canRecord'] == true,
      totals: totals,
      open: open,
      openRequests: requests,
      last: last,
    );
  }
}

class MoneyTotal {
  const MoneyTotal({required this.currency, required this.paidMinor, required this.outstandingMinor, required this.overdueMinor});

  final String currency;
  final int paidMinor;
  final int outstandingMinor;
  final int overdueMinor;
}

class MoneyInstalment {
  const MoneyInstalment({
    required this.id,
    required this.label,
    required this.currency,
    required this.dueDate,
    required this.status,
    required this.days,
    required this.remainingMinor,
    this.childId,
  });

  final String id;
  final String label;
  final String currency;
  final String dueDate;

  /// `overdue`, `due` or `upcoming`.
  final String status;
  final int days;
  final int remainingMinor;
  final String? childId;
}

class MoneyRequest {
  const MoneyRequest({required this.id, required this.label, required this.currency, required this.remainingMinor, this.childId});

  final String id;
  final String label;
  final String currency;
  final int remainingMinor;
  final String? childId;
}

class MoneyPayment {
  const MoneyPayment({required this.amountMinor, required this.currency, required this.paidOn, required this.recordedAt, this.method});

  final int amountMinor;
  final String currency;
  final String paidOn;
  final String recordedAt;
  final String? method;
}

/// A payment the family made by bank transfer, recorded by staff (`POST /families/:id/payments`).
class NewFamilyPaymentInput {
  const NewFamilyPaymentInput({
    required this.amountMinor,
    required this.currency,
    required this.paidOn,
    required this.paymentId,
    this.requestId,
    this.instalmentId,
    this.learnerId,
    this.reference,
  });

  final int amountMinor;
  final String currency;

  /// `YYYY-MM-DD`.
  final String paidOn;

  /// The form's idempotency key: one per opened form, sent again on every retry of it, so the money is recorded once.
  final String paymentId;
  final String? requestId;
  final String? instalmentId;
  final String? learnerId;
  final String? reference;
}

/// A payment request with its own link (`POST /families/:id/payment-requests`).
class NewPaymentRequestInput {
  const NewPaymentRequestInput({
    required this.purpose,
    required this.label,
    required this.amountMinor,
    required this.currency,
    required this.expiresInDays,
    this.learnerId,
    this.planMonths,
    this.lessonsIncluded,
    this.periodStart,
    this.periodEnd,
  });

  /// `subscription`, `renewal`, `instalment`, `balance` or `other`.
  final String purpose;
  final String label;
  final int amountMinor;
  final String currency;
  final int expiresInDays;
  final String? learnerId;
  final int? planMonths;
  final int? lessonsIncluded;
  final String? periodStart;
  final String? periodEnd;

  /// A subscription or a renewal buys a package: it needs its period.
  bool get takesPackage => purpose == 'subscription' || purpose == 'renewal';
}

abstract interface class FamilyMoneyRepository {
  /// `GET /families/:id/billing`. A 403 or 404 means the viewer is not offered the family's money: nothing is shown.
  Future<FamilyMoney> money(String familyId);

  /// Records a bank-transfer payment; answers the family's money as it now is.
  Future<FamilyMoney> recordPayment(String familyId, NewFamilyPaymentInput input);

  /// Creates a payment request; answers its link (staff only) and the family's money as it now is.
  Future<({String? link, FamilyMoney money})> requestPayment(String familyId, NewPaymentRequestInput input);
}

class NoFamilyMoneyRepository implements FamilyMoneyRepository {
  const NoFamilyMoneyRepository();

  static Never _none() => throw UnsupportedError('no payments server in this build');

  @override
  Future<FamilyMoney> money(String familyId) async => _none();
  @override
  Future<FamilyMoney> recordPayment(String familyId, NewFamilyPaymentInput input) async => _none();
  @override
  Future<({String? link, FamilyMoney money})> requestPayment(String familyId, NewPaymentRequestInput input) async => _none();
}

/// Overridden with [HttpFamilyMoneyRepository] by the real composition root.
final familyMoneyRepositoryProvider = Provider<FamilyMoneyRepository>((ref) => const NoFamilyMoneyRepository());

class HttpFamilyMoneyRepository implements FamilyMoneyRepository {
  HttpFamilyMoneyRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Map<String, Object?> _body(Object? data) => data is Map ? Map<String, Object?>.from(data) : const {};

  @override
  Future<FamilyMoney> money(String familyId) async =>
      FamilyMoney.parse(_body((await _client.get<Object?>('/families/$familyId/billing')).data), fallbackFamilyId: familyId);

  @override
  Future<FamilyMoney> recordPayment(String familyId, NewFamilyPaymentInput input) async {
    final d = _body((await _client.post<Object?>('/families/$familyId/payments', data: {
      'method': 'bank_transfer',
      'amountMinor': input.amountMinor,
      'currency': input.currency,
      'paidOn': input.paidOn,
      'paymentId': input.paymentId,
      if (input.requestId != null) 'requestId': input.requestId,
      if (input.instalmentId != null) 'instalmentId': input.instalmentId,
      if (input.learnerId != null) 'learnerId': input.learnerId,
      if (input.reference != null && input.reference!.trim().isNotEmpty) 'reference': input.reference!.trim(),
    })).data);
    return FamilyMoney.parse(d, fallbackFamilyId: familyId);
  }

  @override
  Future<({String? link, FamilyMoney money})> requestPayment(String familyId, NewPaymentRequestInput input) async {
    final d = _body((await _client.post<Object?>('/families/$familyId/payment-requests', data: {
      'purpose': input.purpose,
      'label': input.label.trim(),
      'amountMinor': input.amountMinor,
      'currency': input.currency,
      'expiresInDays': input.expiresInDays,
      if (input.learnerId != null) 'learnerId': input.learnerId,
      if (input.takesPackage && input.planMonths != null) 'planMonths': input.planMonths,
      if (input.takesPackage && input.lessonsIncluded != null) 'lessonsIncluded': input.lessonsIncluded,
      if (input.takesPackage && input.periodStart != null) 'periodStart': input.periodStart,
      if (input.takesPackage && input.periodEnd != null) 'periodEnd': input.periodEnd,
    })).data);
    final request = _body(d['request']);
    final link = request['link'];
    return (link: link is String && link.isNotEmpty ? link : null, money: FamilyMoney.parse(_body(d['billing']), fallbackFamilyId: familyId));
  }
}
