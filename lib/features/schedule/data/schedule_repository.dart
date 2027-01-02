import '../../../core/network/api_client.dart';
import '../domain/calendar_models.dart';

/// PD-38 `GET /calendar/*`: the academy's schedule. Read-only; who may read what is decided by the server, which
/// answers 403 to anyone without a calendar. Every number is the server's.
abstract interface class ScheduleRepository {
  Future<CalendarOptions> options();

  /// Day and week views.
  Future<CalendarWindow> window(Map<String, String> query);

  /// Month view: per teacher and day, minutes and counts only.
  Future<CalendarSummary> summary(Map<String, String> query);

  Future<CalendarStats> stats(Map<String, String> query);

  Future<FindFreeResult> findFree(Map<String, String> query);
}

/// Before a real backend is wired in (the fixture build, most tests): no schedule.
class NoScheduleRepository implements ScheduleRepository {
  const NoScheduleRepository();

  static Never _none() => throw UnsupportedError('no schedule server in this build');

  @override
  Future<CalendarOptions> options() async => _none();
  @override
  Future<CalendarWindow> window(Map<String, String> query) async => _none();
  @override
  Future<CalendarSummary> summary(Map<String, String> query) async => _none();
  @override
  Future<CalendarStats> stats(Map<String, String> query) async => _none();
  @override
  Future<FindFreeResult> findFree(Map<String, String> query) async => _none();
}

class HttpScheduleRepository implements ScheduleRepository {
  HttpScheduleRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  Future<Object?> _get(String path, [Map<String, String>? query]) async =>
      (await _client.get<Object?>(path, query: query == null ? null : {...query})).data;

  @override
  Future<CalendarOptions> options() async => CalendarOptions.fromWire(await _get('/calendar/options'));

  @override
  Future<CalendarWindow> window(Map<String, String> query) async => CalendarWindow.fromWire(await _get('/calendar', query));

  @override
  Future<CalendarSummary> summary(Map<String, String> query) async => CalendarSummary.fromWire(await _get('/calendar/summary', query));

  @override
  Future<CalendarStats> stats(Map<String, String> query) async => CalendarStats.fromWire(await _get('/calendar/stats', query));

  @override
  Future<FindFreeResult> findFree(Map<String, String> query) async => FindFreeResult.fromWire(await _get('/calendar/find-free', query));
}
