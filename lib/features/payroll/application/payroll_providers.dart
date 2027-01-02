import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/payroll_repository.dart';
import '../domain/payroll_models.dart';

/// `GET /payroll-engine/access`: what is drawn at all. Session-bound so one account's answer never shows for the next.
final payrollAccessProvider = FutureProvider.autoDispose<PayrollAccess>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).access();
});

typedef DeptKey = ({PayDept dept, String month});

final payrollDeptProvider = FutureProvider.autoDispose.family<DeptList, DeptKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).department(key.dept, key.month);
});

typedef SlipKey = ({PayeeKind kind, String id, String month});

final payrollSlipProvider = FutureProvider.autoDispose.family<SlipView, SlipKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).slip(key.kind, key.id, key.month);
});

typedef AdvanceKey = ({PayeeKind kind, String id});

final payrollAdvancesProvider = FutureProvider.autoDispose.family<AdvanceList, AdvanceKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).advances(key.kind, key.id);
});

final payrollAcademySummaryProvider = FutureProvider.autoDispose.family<AcademySummary, String>((ref, month) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).academySummary(month);
});

final payrollDeptSummaryProvider = FutureProvider.autoDispose.family<DeptSummary, DeptKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(payrollRepositoryProvider).deptSummary(key.dept, key.month);
});
