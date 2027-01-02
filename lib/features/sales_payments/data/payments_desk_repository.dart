import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';

/// The management Payments desk (المدفوعات): the receipts parents reported and the instalments that are late, read and
/// decided exactly as the Admin Web's `ReceiptsDesk` and `InstalmentsPage` do (`GET /payment-receipts`, its approve and
/// reject, `GET /instalments`). NO AUTHORIZATION LIVES HERE: [ReceiptQueue.canDecide] is the server's own answer and a
/// refusal reaches the caller with the server's wording. Nothing is created until a person confirms a sheet.
class DeskReceipt {
  const DeskReceipt({
    required this.id,
    required this.status,
    required this.label,
    required this.amountMinor,
    required this.currency,
    required this.transferredOn,
    required this.uploadedAt,
    this.note,
    this.fileUrl,
    this.mimeType,
    this.rejectReason,
    this.familyId,
    this.familyName,
    this.uploadedBy,
    this.reviewedBy,
    this.reviewedAt,
  });

  final String id;

  /// pending, approved or rejected.
  final String status;
  final String label;

  /// What the parent says they sent.
  final int amountMinor;
  final String currency;
  final String transferredOn;
  final String uploadedAt;
  final String? note;

  /// Signed for this viewer and short-lived: read the list again for a fresh one.
  final String? fileUrl;
  final String? mimeType;
  final String? rejectReason;
  final String? familyId;
  final String? familyName;
  final String? uploadedBy;
  final String? reviewedBy;
  final String? reviewedAt;

  bool get isPending => status == 'pending';
  bool get isImage => (mimeType ?? '').startsWith('image/');
}

class ReceiptQueue {
  const ReceiptQueue({this.items = const [], this.counts = const {}, this.canDecide = false});

  final List<DeskReceipt> items;

  /// pending / approved / rejected, as the server counts them.
  final Map<String, int> counts;

  /// This viewer approves and rejects receipts (the payment recorders).
  final bool canDecide;

  static ReceiptQueue parse(Object? data) {
    final d = data is Map ? Map<String, Object?>.from(data) : const <String, Object?>{};
    final raw = d['counts'];
    return ReceiptQueue(
      canDecide: d['canDecide'] == true,
      counts: {
        if (raw is Map)
          for (final e in raw.entries)
            if (e.key is String && e.value is num) e.key as String: (e.value as num).toInt(),
      },
      items: [
        if (d['items'] is List)
          for (final r in d['items'] as List)
            if (r is Map) ?_receipt(Map<String, Object?>.from(r)),
      ],
    );
  }
}

String? _text(Object? v) => v is String && v.isNotEmpty ? v : null;
String? _name(Object? v) => v is Map ? _text(v['name']) : null;

DeskReceipt? _receipt(Map<String, Object?> r) {
  final id = _text(r['id']);
  final currency = _text(r['currency']);
  if (id == null || currency == null) return null;
  final family = r['family'];
  return DeskReceipt(
    id: id,
    status: _text(r['status']) ?? 'pending',
    label: _text(r['label']) ?? '',
    amountMinor: r['amountMinor'] is num ? (r['amountMinor'] as num).toInt() : 0,
    currency: currency,
    transferredOn: _text(r['transferredOn']) ?? '',
    uploadedAt: _text(r['uploadedAt']) ?? '',
    note: _text(r['note']),
    fileUrl: _text(r['fileUrl']),
    mimeType: _text(r['mimeType']),
    rejectReason: _text(r['rejectReason']),
    familyId: family is Map ? _text(family['id']) : null,
    familyName: _name(family),
    uploadedBy: _name(r['uploadedBy']),
    reviewedBy: _name(r['reviewedBy']),
    reviewedAt: _text(r['reviewedAt']),
  );
}

/// One instalment of the list, with the supervisor the server holds responsible.
class DeskInstalment {
  const DeskInstalment({
    required this.id,
    required this.familyId,
    required this.familyName,
    required this.amountMinor,
    required this.currency,
    required this.dueDate,
    required this.status,
    this.days = 0,
    this.label,
    this.childName,
    this.supervisorName,
  });

  final String id;
  final String familyId;
  final String familyName;
  final int amountMinor;
  final String currency;
  final String dueDate;

  /// overdue, due, upcoming or paid.
  final String status;
  final int days;
  final String? label;
  final String? childName;
  final String? supervisorName;
}

class InstalmentQueue {
  const InstalmentQueue({this.items = const [], this.counts = const {}});

  final List<DeskInstalment> items;
  final Map<String, int> counts;

  static InstalmentQueue parse(Object? data) {
    final d = data is Map ? Map<String, Object?>.from(data) : const <String, Object?>{};
    final raw = d['counts'];
    DeskInstalment? one(Map<String, Object?> i) {
      final id = _text(i['id']);
      final currency = _text(i['currency']);
      final family = i['family'];
      final familyId = family is Map ? _text(family['id']) : null;
      if (id == null || currency == null || familyId == null) return null;
      return DeskInstalment(
        id: id,
        familyId: familyId,
        familyName: _name(family) ?? '',
        amountMinor: i['amountMinor'] is num ? (i['amountMinor'] as num).toInt() : 0,
        currency: currency,
        dueDate: _text(i['dueDate']) ?? '',
        status: _text(i['status']) ?? 'upcoming',
        days: i['days'] is num ? (i['days'] as num).toInt() : 0,
        label: _text(i['label']),
        childName: _name(i['child']),
        supervisorName: _name(i['responsibleSupervisor']),
      );
    }

    return InstalmentQueue(
      counts: {
        if (raw is Map)
          for (final e in raw.entries)
            if (e.key is String && e.value is num) e.key as String: (e.value as num).toInt(),
      },
      items: [
        if (d['items'] is List)
          for (final i in d['items'] as List)
            if (i is Map) ?one(Map<String, Object?>.from(i)),
      ],
    );
  }
}

abstract interface class PaymentsDeskRepository {
  /// `GET /payment-receipts?status=`: pending, approved or rejected; within the viewer's reach.
  Future<ReceiptQueue> receipts(String status);

  /// `POST /payment-receipts/:id/approve`. [amountMinor] and [paidOn] (YYYY-MM-DD) are sent only when they differ.
  Future<void> approve(String receiptId, {int? amountMinor, String? paidOn});

  /// `POST /payment-receipts/:id/reject`: the reason is shown to the parent.
  Future<void> reject(String receiptId, String reason);

  /// `GET /instalments?responsible=all|me|none`: the open ones, within the viewer's reach.
  Future<InstalmentQueue> instalments({String responsible = 'all'});
}

/// The build with no payments server: refuses rather than answering "nothing waits".
class NoPaymentsDeskRepository implements PaymentsDeskRepository {
  const NoPaymentsDeskRepository();

  static Never _none() => throw UnsupportedError('no payments server in this build');

  @override
  Future<ReceiptQueue> receipts(String status) async => _none();
  @override
  Future<void> approve(String receiptId, {int? amountMinor, String? paidOn}) async => _none();
  @override
  Future<void> reject(String receiptId, String reason) async => _none();
  @override
  Future<InstalmentQueue> instalments({String responsible = 'all'}) async => _none();
}

final paymentsDeskRepositoryProvider = Provider<PaymentsDeskRepository>((ref) => const NoPaymentsDeskRepository());

class HttpPaymentsDeskRepository implements PaymentsDeskRepository {
  HttpPaymentsDeskRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  String _e(String id) => Uri.encodeComponent(id);

  @override
  Future<ReceiptQueue> receipts(String status) async =>
      ReceiptQueue.parse((await _client.get<Object?>('/payment-receipts', query: {'status': status})).data);

  @override
  Future<void> approve(String receiptId, {int? amountMinor, String? paidOn}) async {
    await _client.post<Object?>('/payment-receipts/${_e(receiptId)}/approve', data: {
      'amountMinor': ?amountMinor,
      if (paidOn != null && paidOn.isNotEmpty) 'paidOn': paidOn,
    });
  }

  @override
  Future<void> reject(String receiptId, String reason) async {
    await _client.post<Object?>('/payment-receipts/${_e(receiptId)}/reject', data: {'reason': reason.trim()});
  }

  @override
  Future<InstalmentQueue> instalments({String responsible = 'all'}) async =>
      InstalmentQueue.parse((await _client.get<Object?>('/instalments', query: {'responsible': responsible})).data);
}
