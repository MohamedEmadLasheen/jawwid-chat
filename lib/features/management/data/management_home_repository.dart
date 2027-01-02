import '../../../core/errors/app_error.dart';
import '../../../core/network/api_client.dart';
import '../domain/managed_task.dart';
import '../domain/management_home.dart';

/// What the home and tasks screens read beyond the chat list. Every method is one endpoint; NO AUTHORIZATION LIVES HERE,
/// the server decides and a refusal reaches the caller as an [AppError] (the providers turn 403/404 into "absent").
abstract interface class ManagementHomeRepository {
  /// `GET /dashboard/<section>`: the tiles the server returned, by key.
  Future<Map<String, DashTile>> dashboard(String section);

  /// `GET /payroll-engine/summary/academy`: how many payrolls wait for the owner's approval (`statuses.submitted`).
  Future<int> payrollAwaitingApproval();

  /// `GET /hiring-applications?stage=management_meeting`: applicants waiting for the final acceptance.
  Future<int> hiringAwaitingFinalDecision();

  /// `GET /me/tasks` for `mine`, else `GET /tasks?view=...`; one page after [cursor].
  Future<ManagedTaskPage> tasks(TaskQuery query, {String? cursor});

  /// `GET /tasks/:id`.
  Future<TaskDetail> task(String id);

  /// `GET /tasks/assignees?task=`.
  Future<List<AssigneeOption>> assignees(String taskId);

  /// `POST /tasks/:id/return`.
  Future<void> returnTask(String id, String instructions);

  /// `POST /tasks/:id/remove`.
  Future<void> removeTask(String id, String reason);

  /// `POST /tasks/:id/reassign`.
  Future<void> reassign(String id, AssigneeOption to, {String? instructions});
}

/// The build with no server (fixtures): everything absent.
class NoManagementHomeRepository implements ManagementHomeRepository {
  const NoManagementHomeRepository();

  static const _none = AppError(AppErrorKind.notFound);

  @override
  Future<Map<String, DashTile>> dashboard(String section) async => throw _none;
  @override
  Future<int> payrollAwaitingApproval() async => throw _none;
  @override
  Future<int> hiringAwaitingFinalDecision() async => throw _none;
  @override
  Future<ManagedTaskPage> tasks(TaskQuery query, {String? cursor}) async =>
      throw _none;
  @override
  Future<TaskDetail> task(String id) async => throw _none;
  @override
  Future<List<AssigneeOption>> assignees(String taskId) async => throw _none;
  @override
  Future<void> returnTask(String id, String instructions) async => throw _none;
  @override
  Future<void> removeTask(String id, String reason) async => throw _none;
  @override
  Future<void> reassign(
    String id,
    AssigneeOption to, {
    String? instructions,
  }) async => throw _none;
}

class HttpManagementHomeRepository implements ManagementHomeRepository {
  HttpManagementHomeRepository({required ApiClient client}) : _client = client;

  final ApiClient _client;

  /// Dashboard sections the app reads; a section name never comes from outside.
  static const sections = {
    'chats',
    'lessons',
    'billing',
    'teachers',
    'enrolment',
    'tasks',
  };

  @override
  Future<Map<String, DashTile>> dashboard(String section) async {
    assert(sections.contains(section));
    final response = await _client.get<Map<String, Object?>>(
      '/dashboard/$section',
    );
    return DashTile.parse(response.data);
  }

  @override
  Future<int> payrollAwaitingApproval() async {
    final response = await _client.get<Map<String, Object?>>(
      '/payroll-engine/summary/academy',
    );
    final statuses = response.data?['statuses'];
    final submitted = statuses is Map ? statuses['submitted'] : null;
    final value = submitted is Map ? submitted['value'] : null;
    // Absent or malformed: the server did not say, so nothing is drawn (an AppError the provider reads as "absent").
    if (value is! num) throw const AppError(AppErrorKind.notFound);
    return value.toInt();
  }

  @override
  Future<int> hiringAwaitingFinalDecision() async {
    final response = await _client.get<Map<String, Object?>>(
      '/hiring-applications',
      query: {'stage': 'management_meeting'},
    );
    final counts = response.data?['counts'];
    final value = counts is Map ? counts['management_meeting'] : null;
    if (value is! num) throw const AppError(AppErrorKind.notFound);
    return value.toInt();
  }

  @override
  Future<ManagedTaskPage> tasks(TaskQuery query, {String? cursor}) async {
    final mine = query.view == 'mine';
    final response = await _client.get<Map<String, Object?>>(
      mine ? '/me/tasks' : '/tasks',
      query: {
        if (mine) 'state': 'open' else 'view': query.view,
        if (query.unmanaged) 'unmanaged': 'true',
        if (query.overdue) 'overdue': 'true',
        'cursor': ?cursor,
      },
    );
    return ManagedTaskPage([
      for (final row in (response.data?['items'] as List?) ?? const [])
        ?ManagedTask.fromJson(row),
    ], nextCursor: response.data?['nextCursor'] as String?);
  }

  @override
  Future<TaskDetail> task(String id) async {
    final response = await _client.get<Map<String, Object?>>('/tasks/$id');
    final managed = ManagedTask.fromJson(response.data);
    if (managed == null) throw const FormatException('a task without an id');
    return TaskDetail(
      task: managed.task,
      actions: {
        for (final a in (response.data?['actions'] as List?) ?? const [])
          if (a is String) a,
      },
    );
  }

  @override
  Future<List<AssigneeOption>> assignees(String taskId) async {
    final response = await _client.get<Map<String, Object?>>(
      '/tasks/assignees',
      query: {'task': taskId},
    );
    final out = <AssigneeOption>[];
    for (final p in (response.data?['people'] as List?) ?? const []) {
      if (p is Map &&
          p['kind'] is String &&
          p['id'] is String &&
          p['name'] is String) {
        out.add(
          AssigneeOption(
            kind: p['kind'] as String,
            id: p['id'] as String,
            name: p['name'] as String,
          ),
        );
      }
    }
    for (final d in (response.data?['departments'] as List?) ?? const []) {
      if (d is Map && d['kind'] is String) {
        out.add(
          AssigneeOption(
            kind: 'department',
            id: d['kind'] as String,
            name: d['managerName'] is String ? d['managerName'] as String : '',
          ),
        );
      }
    }
    return out;
  }

  @override
  Future<void> returnTask(String id, String instructions) async {
    await _client.post<Object?>(
      '/tasks/$id/return',
      data: {'instructions': instructions},
    );
  }

  @override
  Future<void> removeTask(String id, String reason) async {
    await _client.post<Object?>('/tasks/$id/remove', data: {'reason': reason});
  }

  @override
  Future<void> reassign(
    String id,
    AssigneeOption to, {
    String? instructions,
  }) async {
    await _client.post<Object?>(
      '/tasks/$id/reassign',
      data: {'to': to.toTarget(), 'instructions': ?instructions},
    );
  }
}
