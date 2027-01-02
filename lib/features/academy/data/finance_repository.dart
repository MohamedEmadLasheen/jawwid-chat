import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../domain/finance_models.dart';

/// The three finance summaries the Academy tab shows, READ ONLY: money in, expenses, month result. Recording an
/// expense and closing a month stay on the web, so no write exists here. Each feature has its own `access`
/// (its own server-side list of people): a feature that is off draws nothing.
abstract interface class FinanceRepository {
  Future<FinanceAccess> moneyInAccess();
  Future<FinanceAccess> moneyOutAccess();
  Future<FinanceAccess> monthResultAccess();

  /// `GET /money-in?month=`.
  Future<MoneyInMonth> moneyIn(String month);

  /// `GET /money-out?month=`.
  Future<MoneyOutMonth> moneyOut(String month);

  /// `GET /month-result?month=`.
  Future<MonthResultView> monthResult(String month);
}

class NoFinanceRepository implements FinanceRepository {
  const NoFinanceRepository();

  static const _none = AppError(AppErrorKind.notFound);
  static const _off = FinanceAccess(enabled: false);

  @override
  Future<FinanceAccess> moneyInAccess() async => _off;
  @override
  Future<FinanceAccess> moneyOutAccess() async => _off;
  @override
  Future<FinanceAccess> monthResultAccess() async => _off;
  @override
  Future<MoneyInMonth> moneyIn(String month) async => throw _none;
  @override
  Future<MoneyOutMonth> moneyOut(String month) async => throw _none;
  @override
  Future<MonthResultView> monthResult(String month) async => throw _none;
}

class HttpFinanceRepository implements FinanceRepository {
  HttpFinanceRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<Object?> _get(String path, [Map<String, Object?>? query]) async => (await _client.get<Object?>(path, query: query)).data;

  @override
  Future<FinanceAccess> moneyInAccess() async => FinanceAccess.fromJson(await _get('/money-in/access'));
  @override
  Future<FinanceAccess> moneyOutAccess() async => FinanceAccess.fromJson(await _get('/money-out/access'));
  @override
  Future<FinanceAccess> monthResultAccess() async => FinanceAccess.fromJson(await _get('/month-result/access'));
  @override
  Future<MoneyInMonth> moneyIn(String month) async => MoneyInMonth.fromJson(await _get('/money-in', {'month': month}));
  @override
  Future<MoneyOutMonth> moneyOut(String month) async => MoneyOutMonth.fromJson(await _get('/money-out', {'month': month}));
  @override
  Future<MonthResultView> monthResult(String month) async => MonthResultView.fromJson(await _get('/month-result', {'month': month}));
}

final financeRepositoryProvider = Provider<FinanceRepository>((ref) => const NoFinanceRepository());
