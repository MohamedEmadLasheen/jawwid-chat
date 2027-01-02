import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../domain/payroll_models.dart';

/// The payroll engine's routes (`/payroll-engine`, PD-82). Every write answers the new slip or list, which the
/// screens draw in place of the old one. The server decides each call; its refusal text is shown as sent.
abstract interface class PayrollRepository {
  Future<PayrollAccess> access();
  Future<DeptList> department(PayDept dept, String month);
  Future<SlipView> slip(PayeeKind kind, String id, String month);

  Future<SlipView> setKpi(PayeeKind kind, String id, String month, bool hit);
  Future<SlipView> addLine(
    PayeeKind kind,
    String id, {
    required String month,
    required String lineKind,
    required String amount,
    String? reason,
    String? name,
    String? currency,
  });
  Future<SlipView> setCount(PayeeKind kind, String id, String month, String itemId, int count);
  Future<SlipView> removeLine(String lineId);
  Future<SlipView> approve(PayeeKind kind, String id, String month);
  Future<SlipView> markPaid(PayeeKind kind, String id, String month);
  Future<SlipView> unapprove(PayeeKind kind, String id, String month, String reason);
  Future<SlipView> returnSlip(PayeeKind kind, String id, String month, String note);

  Future<void> submit(String month, String departmentId);
  Future<void> withdraw(String month, String departmentId);
  Future<ApproveDeptResult> approveDept(PayDept dept, String month, String departmentId);
  Future<void> returnDept(PayDept dept, String month, String departmentId, String note);

  Future<AdvanceList> advances(PayeeKind kind, String id);
  Future<AdvanceList> addAdvance(
    PayeeKind kind,
    String id, {
    required String amount,
    required String currency,
    required String installment,
    required String startMonth,
    String? note,
  });
  Future<AdvanceList> setInstallment(String advanceId, String installment);
  Future<AdvanceList> removeAdvance(String advanceId);

  Future<AcademySummary> academySummary(String month);
  Future<DeptSummary> deptSummary(PayDept dept, String month);
}

/// A build with no server: payroll is simply not available.
class NoPayrollRepository implements PayrollRepository {
  const NoPayrollRepository();

  Never _no() => throw UnsupportedError('payroll needs the server');

  @override
  Future<PayrollAccess> access() async =>
      const PayrollAccess(enabled: false, isOwner: false, canSubmit: false, departments: []);
  @override
  Future<DeptList> department(PayDept dept, String month) async => _no();
  @override
  Future<SlipView> slip(PayeeKind kind, String id, String month) async => _no();
  @override
  Future<SlipView> setKpi(PayeeKind kind, String id, String month, bool hit) async => _no();
  @override
  Future<SlipView> addLine(PayeeKind kind, String id, {required String month, required String lineKind, required String amount, String? reason, String? name, String? currency}) async => _no();
  @override
  Future<SlipView> setCount(PayeeKind kind, String id, String month, String itemId, int count) async => _no();
  @override
  Future<SlipView> removeLine(String lineId) async => _no();
  @override
  Future<SlipView> approve(PayeeKind kind, String id, String month) async => _no();
  @override
  Future<SlipView> markPaid(PayeeKind kind, String id, String month) async => _no();
  @override
  Future<SlipView> unapprove(PayeeKind kind, String id, String month, String reason) async => _no();
  @override
  Future<SlipView> returnSlip(PayeeKind kind, String id, String month, String note) async => _no();
  @override
  Future<void> submit(String month, String departmentId) async => _no();
  @override
  Future<void> withdraw(String month, String departmentId) async => _no();
  @override
  Future<ApproveDeptResult> approveDept(PayDept dept, String month, String departmentId) async => _no();
  @override
  Future<void> returnDept(PayDept dept, String month, String departmentId, String note) async => _no();
  @override
  Future<AdvanceList> advances(PayeeKind kind, String id) async => _no();
  @override
  Future<AdvanceList> addAdvance(PayeeKind kind, String id, {required String amount, required String currency, required String installment, required String startMonth, String? note}) async => _no();
  @override
  Future<AdvanceList> setInstallment(String advanceId, String installment) async => _no();
  @override
  Future<AdvanceList> removeAdvance(String advanceId) async => _no();
  @override
  Future<AcademySummary> academySummary(String month) async => _no();
  @override
  Future<DeptSummary> deptSummary(PayDept dept, String month) async => _no();
}

class HttpPayrollRepository implements PayrollRepository {
  HttpPayrollRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  static const _base = '/payroll-engine';

  Map<String, Object?> _body(Object? data) => data is Map ? Map<String, Object?>.from(data) : const {};

  String _slipPath(PayeeKind kind, String id) => '$_base/slips/${kind.name}/${Uri.encodeComponent(id)}';

  /// A slip write answers `{ month, locked, slip }`.
  SlipView _slip(Object? data) => SlipView.fromJson(_body(_body(data)['slip']));

  @override
  Future<PayrollAccess> access() async =>
      PayrollAccess.fromJson(_body((await _client.get<Object?>('$_base/access')).data));

  @override
  Future<DeptList> department(PayDept dept, String month) async =>
      DeptList.fromJson(_body((await _client.get<Object?>('$_base/departments/${dept.name}', query: {'month': month})).data));

  @override
  Future<SlipView> slip(PayeeKind kind, String id, String month) async =>
      _slip((await _client.get<Object?>(_slipPath(kind, id), query: {'month': month})).data);

  @override
  Future<SlipView> setKpi(PayeeKind kind, String id, String month, bool hit) async =>
      _slip((await _client.put<Object?>('${_slipPath(kind, id)}/kpi', data: {'month': month, 'kpiHit': hit})).data);

  @override
  Future<SlipView> addLine(
    PayeeKind kind,
    String id, {
    required String month,
    required String lineKind,
    required String amount,
    String? reason,
    String? name,
    String? currency,
  }) async => _slip(
    (await _client.post<Object?>('${_slipPath(kind, id)}/lines', data: {
      'month': month,
      'kind': lineKind,
      'amount': amount,
      if (reason != null && reason.isNotEmpty) 'reason': reason,
      if (name != null && name.isNotEmpty) 'name': name,
      'currency': ?currency,
    })).data,
  );

  @override
  Future<SlipView> setCount(PayeeKind kind, String id, String month, String itemId, int count) async => _slip(
    (await _client.put<Object?>('${_slipPath(kind, id)}/counts', data: {
      'month': month,
      'counts': [
        {'itemId': itemId, 'count': count},
      ],
    })).data,
  );

  @override
  Future<SlipView> removeLine(String lineId) async =>
      _slip((await _client.delete<Object?>('$_base/lines/${Uri.encodeComponent(lineId)}')).data);

  @override
  Future<SlipView> approve(PayeeKind kind, String id, String month) async =>
      _slip((await _client.post<Object?>('${_slipPath(kind, id)}/approve', data: {'month': month})).data);

  @override
  Future<SlipView> markPaid(PayeeKind kind, String id, String month) async =>
      _slip((await _client.post<Object?>('${_slipPath(kind, id)}/paid', data: {'month': month})).data);

  @override
  Future<SlipView> unapprove(PayeeKind kind, String id, String month, String reason) async =>
      _slip((await _client.post<Object?>('${_slipPath(kind, id)}/unapprove', data: {'month': month, 'reason': reason})).data);

  @override
  Future<SlipView> returnSlip(PayeeKind kind, String id, String month, String note) async =>
      _slip((await _client.post<Object?>('${_slipPath(kind, id)}/return', data: {'month': month, 'note': note})).data);

  @override
  Future<void> submit(String month, String departmentId) async {
    await _client.post<Object?>('$_base/submissions', data: {'month': month, 'departmentId': departmentId});
  }

  @override
  Future<void> withdraw(String month, String departmentId) async {
    await _client.delete<Object?>('$_base/submissions/${Uri.encodeComponent(departmentId)}', query: {'month': month});
  }

  @override
  Future<ApproveDeptResult> approveDept(PayDept dept, String month, String departmentId) async => ApproveDeptResult.fromJson(
    _body((await _client.post<Object?>('$_base/departments/${dept.name}/approve', data: {'month': month, 'departmentId': departmentId})).data),
  );

  @override
  Future<void> returnDept(PayDept dept, String month, String departmentId, String note) async {
    await _client.post<Object?>('$_base/departments/${dept.name}/return', data: {'month': month, 'departmentId': departmentId, 'note': note});
  }

  @override
  Future<AdvanceList> advances(PayeeKind kind, String id) async =>
      AdvanceList.fromJson(_body((await _client.get<Object?>('$_base/advances', query: {'kind': kind.name, 'id': id})).data));

  @override
  Future<AdvanceList> addAdvance(
    PayeeKind kind,
    String id, {
    required String amount,
    required String currency,
    required String installment,
    required String startMonth,
    String? note,
  }) async => AdvanceList.fromJson(
    _body((await _client.post<Object?>('$_base/advances', data: {
      'kind': kind.name,
      'id': id,
      'amount': amount,
      'currency': currency,
      'installment': installment,
      'startMonth': startMonth,
      if (note != null && note.isNotEmpty) 'note': note,
    })).data),
  );

  @override
  Future<AdvanceList> setInstallment(String advanceId, String installment) async => AdvanceList.fromJson(
    _body((await _client.patch<Object?>('$_base/advances/${Uri.encodeComponent(advanceId)}', data: {'installment': installment})).data),
  );

  @override
  Future<AdvanceList> removeAdvance(String advanceId) async =>
      AdvanceList.fromJson(_body((await _client.delete<Object?>('$_base/advances/${Uri.encodeComponent(advanceId)}')).data));

  @override
  Future<AcademySummary> academySummary(String month) async =>
      AcademySummary.fromJson(_body((await _client.get<Object?>('$_base/summary/academy', query: {'month': month})).data));

  @override
  Future<DeptSummary> deptSummary(PayDept dept, String month) async =>
      DeptSummary.fromJson(_body((await _client.get<Object?>('$_base/summary/${dept.name}', query: {'month': month})).data));
}

/// Overridden at startup with [HttpPayrollRepository].
final payrollRepositoryProvider = Provider<PayrollRepository>((ref) => const NoPayrollRepository());
