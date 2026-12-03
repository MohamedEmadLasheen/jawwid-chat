import '../../../features/lessons/domain/working_hours.dart';
import '../../network/api_client.dart';
import '../repositories.dart';

/// `GET` / `POST /teachers/me/availability`: a teacher reads and replaces their OWN working hours. The server binds the
/// call to the signed-in teacher; this never names one.
class HttpTeacherHoursRepository implements TeacherHoursRepository {
  HttpTeacherHoursRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  @override
  Future<WorkingHours> mine() async {
    final response = await _client.get<Map<String, Object?>>('/teachers/me/availability');
    return _parse(response.data);
  }

  @override
  Future<WorkingHours> save({required String timezone, required List<HoursWindow> windows}) async {
    final response = await _client.post<Map<String, Object?>>(
      '/teachers/me/availability',
      data: {'timezone': timezone, 'windows': windows.map((w) => w.toJson()).toList()},
    );
    return _parse(response.data);
  }

  WorkingHours _parse(Map<String, Object?>? json) {
    final windows = <HoursWindow>[];
    for (final row in (json?['windows'] as List?) ?? const []) {
      if (row is! Map || row['weekday'] is! int || row['start'] is! String || row['end'] is! String) continue;
      windows.add(HoursWindow(weekday: row['weekday'] as int, start: row['start'] as String, end: row['end'] as String));
    }
    return WorkingHours(timezone: json?['timezone'] as String?, windows: windows);
  }
}
