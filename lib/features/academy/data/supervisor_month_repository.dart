import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../domain/supervisor_month_models.dart';

/// `/supervisor-month` (PD-103). READ ONLY. No authorization lives here: the server decides who sees which
/// supervisors (the super admin everyone, a department manager their own) and the app draws what comes back.
abstract interface class SupervisorMonthRepository {
  /// `GET /supervisor-month/access`: whether the page is drawn at all.
  Future<bool> access();

  /// `GET /supervisor-month?month=YYYY-MM`.
  Future<SvmMonthList> list(String month);

  /// `GET /supervisor-month/:staffId?month=YYYY-MM`.
  Future<SvmMonthDetail> detail(String staffId, String month);
}

/// A build with no server: the page is simply not available.
class NoSupervisorMonthRepository implements SupervisorMonthRepository {
  const NoSupervisorMonthRepository();

  static const _none = AppError(AppErrorKind.notFound);

  @override
  Future<bool> access() async => false;
  @override
  Future<SvmMonthList> list(String month) async => throw _none;
  @override
  Future<SvmMonthDetail> detail(String staffId, String month) async => throw _none;
}

class HttpSupervisorMonthRepository implements SupervisorMonthRepository {
  HttpSupervisorMonthRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<bool> access() async {
    final data = (await _client.get<Object?>('/supervisor-month/access')).data;
    return data is Map && data['enabled'] == true;
  }

  @override
  Future<SvmMonthList> list(String month) async =>
      SvmMonthList.fromJson((await _client.get<Object?>('/supervisor-month', query: {'month': month})).data);

  @override
  Future<SvmMonthDetail> detail(String staffId, String month) async => SvmMonthDetail.fromJson(
    (await _client.get<Object?>('/supervisor-month/${Uri.encodeComponent(staffId)}', query: {'month': month})).data,
  );
}

final supervisorMonthRepositoryProvider = Provider<SupervisorMonthRepository>((ref) => const NoSupervisorMonthRepository());
