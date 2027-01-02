import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../app/providers.dart';
import '../data/finance_repository.dart';
import '../data/supervisor_month_repository.dart';
import '../domain/finance_models.dart';
import '../domain/supervisor_month_models.dart';

// Every provider is bound to the signed-in principal, so one account's answer never shows for the next.

final supervisorMonthAccessProvider = FutureProvider.autoDispose<bool>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(supervisorMonthRepositoryProvider).access();
});

final supervisorMonthListProvider = FutureProvider.autoDispose.family<SvmMonthList, String>((ref, month) {
  ref.watch(principalIdProvider);
  return ref.watch(supervisorMonthRepositoryProvider).list(month);
});

typedef SvmDetailKey = ({String staffId, String month});

final supervisorMonthDetailProvider = FutureProvider.autoDispose.family<SvmMonthDetail, SvmDetailKey>((ref, key) {
  ref.watch(principalIdProvider);
  return ref.watch(supervisorMonthRepositoryProvider).detail(key.staffId, key.month);
});

final moneyInAccessProvider = FutureProvider.autoDispose<FinanceAccess>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).moneyInAccess();
});

final moneyOutAccessProvider = FutureProvider.autoDispose<FinanceAccess>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).moneyOutAccess();
});

final monthResultAccessProvider = FutureProvider.autoDispose<FinanceAccess>((ref) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).monthResultAccess();
});

final moneyInMonthProvider = FutureProvider.autoDispose.family<MoneyInMonth, String>((ref, month) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).moneyIn(month);
});

final moneyOutMonthProvider = FutureProvider.autoDispose.family<MoneyOutMonth, String>((ref, month) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).moneyOut(month);
});

final monthResultProvider = FutureProvider.autoDispose.family<MonthResultView, String>((ref, month) {
  ref.watch(principalIdProvider);
  return ref.watch(financeRepositoryProvider).monthResult(month);
});
