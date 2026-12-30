import 'package:cross_file/cross_file.dart';

import '../../../shared/models/parent_billing.dart';
import '../../errors/app_error.dart';
import '../../network/api_client.dart';
import '../repositories.dart';
import 'attachment_uploader.dart';

/// `BillingRepository` over `/me/billing` (PD-17, PD-27).
///
/// Parsed by hand, reading only the fields the parent's screen shows. A row the server
/// sends malformed (no id, no amount, no due date) is dropped rather than shown with an
/// invented value; a refusal reaches the caller with its code intact (via [ApiClient]):
/// `COMM.BILLING_DENIED`, `COMM.BILLING_STATE`, `COMM.PAYMENTS_UNAVAILABLE`.
///
/// A receipt's bytes go to the signed upload URL through [AttachmentUploader], never
/// through the authenticated client: the URL carries its own authorization.
class HttpBillingRepository implements BillingRepository {
  HttpBillingRepository({required ApiClient client, AttachmentUploader? uploads})
      : _client = client,
        _uploads = uploads ?? DioAttachmentUploader();

  final ApiClient _client;
  final AttachmentUploader _uploads;

  @override
  Future<ParentBilling> myBilling() async =>
      parseParentBilling((await _client.get<Map<String, Object?>>('/me/billing')).data ?? const {});

  @override
  Future<String> checkout({String? requestId, String? instalmentId}) async {
    final d = (await _client.post<Map<String, Object?>>(
      '/me/billing/checkout',
      data: requestId != null ? {'requestId': requestId} : {'instalmentId': instalmentId},
    )).data;
    return _url(d, 'checkout');
  }

  @override
  Future<ParentBilling> submitReceipt(ReceiptDraft draft) async {
    final file = draft.file;
    final authorized = await _client.post<Map<String, Object?>>(
      '/me/billing/receipts/upload',
      data: {'mimeType': file.mimeType, 'byteSize': file.byteSize},
    );
    final grant = authorized.data;
    final objectKey = grant?['objectKey'];
    final uploadUrl = grant?['uploadUrl'];
    if (objectKey is! String || uploadUrl is! String) {
      throw const AppError(
        AppErrorKind.server,
        code: 'malformed_upload_authorization',
        debugDetail: 'receipt upload authorization carried no objectKey or uploadUrl',
      );
    }

    final bytes = await XFile(file.filePath).readAsBytes();
    // Storage signed this exact length; a different one would be an opaque 403.
    if (bytes.length != file.byteSize) {
      throw const AppError(
        AppErrorKind.server,
        code: 'receipt_size_changed',
        debugDetail: 'the file changed size between authorization and upload',
      );
    }
    final headers = <String, String>{};
    final raw = grant?['headers'];
    if (raw is Map) {
      raw.forEach((k, v) {
        if (k is String && v is String) headers[k] = v;
      });
    }
    await _uploads.put(uploadUrl, bytes: bytes, headers: headers);

    final note = draft.note?.trim();
    final committed = await _client.post<Map<String, Object?>>('/me/billing/receipts', data: {
      'objectKey': objectKey,
      if (draft.requestId != null) 'requestId': draft.requestId else 'instalmentId': draft.instalmentId,
      'amountMinor': draft.amountMinor,
      'transferredOn': _day(draft.transferredOn),
      if (note != null && note.isNotEmpty) 'note': note,
    });
    return parseParentBilling(committed.data ?? const {});
  }

  @override
  Future<void> requestRenewal(String learnerId, {String? subjectId}) async {
    await _client.post<Object?>(
      '/me/subscriptions/${Uri.encodeComponent(learnerId)}/renewal-request',
      // PD-97: a renewal for one subject only; without it the old meaning.
      data: subjectId == null ? null : {'subjectId': subjectId},
    );
  }

  @override
  Future<String> invoiceLink(String invoiceId) async =>
      _url((await _client.get<Map<String, Object?>>('/me/billing/invoices/${Uri.encodeComponent(invoiceId)}/link')).data, 'invoice link');

  static String _url(Map<String, Object?>? d, String what) {
    final url = d?['url'];
    if (url is String && url.isNotEmpty) return url;
    throw AppError(AppErrorKind.server, code: 'malformed_billing_url', debugDetail: '$what answered no url');
  }

  static String _day(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
}

/// `GET /me/billing`'s shape, which `POST /me/billing/receipts` answers too.
ParentBilling parseParentBilling(Map<String, Object?> d) {
  String? text(Object? v) => v is String && v.trim().isNotEmpty ? v : null;
  int? whole(Object? v) => v is num ? v.toInt() : null;
  DateTime? instant(Object? v) => v is String ? DateTime.tryParse(v)?.toLocal() : null;
  String? childName(Object? v) => v is Map ? text(v['name']) : null;
  int? months(Object? v) {
    final m = whole(v);
    return m != null && m > 0 ? m : null;
  }

  Iterable<Map<Object?, Object?>> rows(Object? v) => v is List ? v.whereType<Map<Object?, Object?>>() : const [];

  // PD-27 completion. Both are absent from an older server, and read as null.
  CardFailure? cardFailure(Object? v) {
    if (v is! Map) return null;
    final code = text(v['code']);
    return code == null ? null : CardFailure(code: code.trim(), at: instant(v['at']));
  }

  PaymentCard? card(Object? v) {
    if (v is! Map) return null;
    final last4 = text(v['last4']);
    final c = PaymentCard(
      brand: text(v['brand'])?.trim().toLowerCase(),
      last4: last4 != null && RegExp(r'^\d{4}$').hasMatch(last4) ? last4 : null,
      wallet: text(v['wallet'])?.trim().toLowerCase(),
    );
    return c.brand == null && c.last4 == null && c.wallet == null ? null : c;
  }

  final instalments = <BillingInstalment>[];
  for (final raw in rows(d['instalments'])) {
    final id = text(raw['id']);
    final amount = whole(raw['amountMinor']);
    final currency = text(raw['currency']);
    final due = parseCalendarDay(raw['dueDate']);
    if (id == null || amount == null || currency == null || due == null) continue;
    final payment = raw['payment'] is Map ? raw['payment'] as Map : null;
    final paidOn = parseCalendarDay(payment?['paidOn']);
    instalments.add(BillingInstalment(
      id: id,
      label: text(raw['label']) ?? '',
      childName: childName(raw['child']),
      amountMinor: amount,
      currency: currency,
      dueDate: due,
      status: InstalmentStatus.tryParse(raw['status']),
      days: whole(raw['days']),
      payment: paidOn == null
          ? null
          : BillingPayment(
              paidOn: paidOn,
              method: BillingMethod.tryParse(payment?['method']),
              reference: text(payment?['reference']),
            ),
      paidMinor: whole(raw['paidMinor']),
      remainingMinor: whole(raw['remainingMinor']),
      partial: raw['partial'] == true,
      requestId: text(raw['requestId']),
      payableInApp: raw['payableInApp'] == true,
    ));
  }

  final requests = <PaymentRequest>[];
  for (final raw in rows(d['requests'])) {
    final id = text(raw['id']);
    final amount = whole(raw['amountMinor']);
    final currency = text(raw['currency']);
    if (id == null || amount == null || currency == null) continue;
    final paid = whole(raw['paidMinor']) ?? 0;
    final remaining = whole(raw['remainingMinor']) ?? (amount - paid);
    requests.add(PaymentRequest(
      id: id,
      purpose: RequestPurpose.tryParse(raw['purpose']),
      payableInApp: raw['payableInApp'] == true,
      label: text(raw['label']) ?? '',
      status: RequestStatus.tryParse(raw['status']),
      amountMinor: amount,
      paidMinor: paid,
      remainingMinor: remaining < 0 ? 0 : remaining,
      currency: currency,
      childName: childName(raw['child']),
      instalmentId: text(raw['instalmentId']),
      planMonths: months(raw['planMonths']),
      lessonsIncluded: months(raw['lessonsIncluded']),
      periodStart: parseCalendarDay(raw['periodStart']),
      periodEnd: parseCalendarDay(raw['periodEnd']),
      expiresAt: instant(raw['expiresAt']),
      createdAt: instant(raw['createdAt']),
      lastCardFailure: cardFailure(raw['lastCardFailure']),
    ));
  }

  final invoices = <BillingInvoice>[];
  for (final raw in rows(d['invoices'])) {
    final id = text(raw['id']);
    final number = text(raw['number']);
    final amount = whole(raw['amountMinor']);
    final currency = text(raw['currency']);
    if (id == null || number == null || amount == null || currency == null) continue;
    final status = InvoiceStatus.tryParse(raw['status']);
    // The parent's list never carries a voided invoice; one that slips through is not
    // something to download as proof of payment.
    if (status == InvoiceStatus.voided) continue;
    invoices.add(BillingInvoice(
      id: id,
      number: number,
      issuedAt: instant(raw['issuedAt']),
      status: status,
      amountMinor: amount,
      refundedMinor: whole(raw['refundedMinor']) ?? 0,
      currency: currency,
      method: BillingMethod.tryParse(raw['method']),
      paidOn: parseCalendarDay(raw['paidOn']),
      label: text(raw['label']) ?? '',
      childName: childName(raw['child']),
      planMonths: months(raw['planMonths']),
      lessonsIncluded: months(raw['lessonsIncluded']),
      periodStart: parseCalendarDay(raw['periodStart']),
      periodEnd: parseCalendarDay(raw['periodEnd']),
      card: card(raw['card']),
    ));
  }

  final receipts = <PaymentReceipt>[];
  for (final raw in rows(d['receipts'])) {
    final id = text(raw['id']);
    final amount = whole(raw['amountMinor']);
    final currency = text(raw['currency']);
    if (id == null || amount == null || currency == null) continue;
    receipts.add(PaymentReceipt(
      id: id,
      status: ReceiptStatus.tryParse(raw['status']),
      requestId: text(raw['requestId']),
      label: text(raw['label']) ?? '',
      amountMinor: amount,
      currency: currency,
      transferredOn: parseCalendarDay(raw['transferredOn']),
      note: text(raw['note']),
      uploadedAt: instant(raw['uploadedAt']),
      fileUrl: text(raw['fileUrl']),
      mimeType: text(raw['mimeType']),
      rejectReason: text(raw['rejectReason']),
    ));
  }

  // PD-30: each child's subscription. A row without its child is dropped; every other
  // field may be absent (an older server) and reads as unknown, never as zero.
  final subscriptions = <ChildSubscription>[];
  for (final raw in rows(d['subscriptions'])) {
    final child = raw['child'] is Map ? raw['child'] as Map : null;
    final childId = text(child?['id']);
    if (childId == null) continue;
    final current = raw['current'] is Map ? raw['current'] as Map : null;
    final currentLessons = whole(current?['lessonsIncluded']);
    final overdue = raw['overdue'] is Map ? raw['overdue'] as Map : null;
    final overdueDue = parseCalendarDay(overdue?['dueDate']);
    subscriptions.add(ChildSubscription(
      childId: childId,
      childName: text(child?['name']) ?? '',
      current: currentLessons == null
          ? null
          : CurrentSubscription(
              planMonths: months(current?['planMonths']),
              lessonsIncluded: currentLessons,
              startsOn: parseCalendarDay(current?['startsOn']),
            ),
      lessonsIncluded: whole(raw['lessonsIncluded']),
      lessonsUsed: whole(raw['lessonsUsed']),
      lessonsLeft: whole(raw['lessonsLeft']),
      graceLeft: whole(raw['graceLeft']),
      state: SubscriptionState.tryParse(raw['state']) ?? SubscriptionState.open,
      lockReasons: [
        if (raw['lockReasons'] is List)
          for (final r in raw['lockReasons'] as List) ?LockReason.tryParse(r),
      ],
      overdue: overdueDue == null
          ? null
          : OverdueInstalment(
              instalmentId: text(overdue?['instalmentId']),
              label: text(overdue?['label']) ?? '',
              dueDate: overdueDue,
            ),
      hasOpenPayment: raw['hasOpenPayment'] == true,
      renewalRequestedToday: raw['renewalRequestedToday'] == true,
      // PD-97: per-subject packages; an older server sends none.
      packages: [
        if (raw['packages'] is List)
          for (final p in raw['packages'] as List)
            if (p is Map)
              SubjectPackage(
                subjectId: text(p['subjectId']),
                subjectName: text(p['subjectName']) ?? '',
                lessonsIncluded: whole(p['lessonsIncluded']),
                lessonsUsed: whole(p['lessonsUsed']),
                lessonsLeft: whole(p['lessonsLeft']),
                state: SubjectPackageState.tryParse(p['state']),
              ),
      ],
    ));
  }

  final bank = d['bankAccount'] is Map ? d['bankAccount'] as Map : null;
  final accountName = text(bank?['accountName']);

  return ParentBilling(
    today: parseCalendarDay(d['today']),
    paymentMethod: BillingMethod.tryParse(d['paymentMethod']),
    currency: text(d['currency']),
    planMonths: whole(d['planMonths']),
    instalments: instalments,
    totals: [
      for (final t in rows(d['totals']))
        if (text(t['currency']) != null)
          BillingTotal(
            currency: t['currency'] as String,
            paidMinor: whole(t['paidMinor']) ?? 0,
            outstandingMinor: whole(t['outstandingMinor']) ?? 0,
            overdueMinor: whole(t['overdueMinor']) ?? 0,
          ),
    ],
    requests: requests,
    invoices: invoices,
    receipts: receipts,
    bankAccount: accountName == null
        ? null
        : BankAccount(
            accountName: accountName,
            bankName: text(bank?['bankName']),
            iban: text(bank?['iban']),
            accountNumber: text(bank?['accountNumber']),
            swift: text(bank?['swift']),
            note: text(bank?['note']),
          ),
    cardAvailable: d['cardAvailable'] == true,
    // OA-12: only an explicit `true` is review mode; absent (every public family) is not.
    reviewMode: d['reviewMode'] == true,
    subscriptions: subscriptions,
  );
}
