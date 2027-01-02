import '../../../shared/models/work_task.dart';

/// A task as a manager reads it in a list (`GET /tasks?view=...`): the teacher's [WorkTask] plus whose it is and the two
/// facts only a manager's list carries. Every flag is the server's.
class ManagedTask {
  const ManagedTask({
    required this.task,
    required this.assigneeName,
    this.unmanaged = false,
    this.needsReassignment = false,
  });

  final WorkTask task;
  final String assigneeName;

  /// No live manager stands to it: only the super admin can move it.
  final bool unmanaged;

  /// Its assignee is gone.
  final bool needsReassignment;

  static ManagedTask? fromJson(Object? raw) {
    final task = WorkTask.fromJson(raw);
    if (task == null || raw is! Map) return null;
    return ManagedTask(
      task: task,
      assigneeName: raw['assigneeName'] is String
          ? raw['assigneeName'] as String
          : '',
      unmanaged: raw['unmanaged'] == true,
      needsReassignment: raw['needsReassignment'] == true,
    );
  }
}

class ManagedTaskPage {
  const ManagedTaskPage(this.items, {this.nextCursor});
  final List<ManagedTask> items;

  /// Null on the last page.
  final String? nextCursor;
  bool get more => nextCursor != null;
}

/// Which list `GET /tasks` (or `/me/tasks`) is asked for. Plain value, so a provider can key on it.
class TaskQuery {
  const TaskQuery({
    required this.view,
    this.unmanaged = false,
    this.overdue = false,
  });

  /// `mine`, `decisions`, `team` or `all`.
  final String view;
  final bool unmanaged;
  final bool overdue;

  static const views = {'mine', 'decisions', 'team', 'all'};

  static TaskQuery fromParameters(Map<String, String> q) => TaskQuery(
    view: views.contains(q['view']) ? q['view']! : 'decisions',
    unmanaged: q['unmanaged'] == 'true',
    overdue: q['overdue'] == 'true',
  );

  @override
  bool operator ==(Object other) =>
      other is TaskQuery &&
      other.view == view &&
      other.unmanaged == unmanaged &&
      other.overdue == overdue;

  @override
  int get hashCode => Object.hash(view, unmanaged, overdue);
}

/// Whom a task may be handed to (`GET /tasks/assignees`): a person, or a department (its manager takes it).
class AssigneeOption {
  const AssigneeOption({
    required this.kind,
    required this.id,
    required this.name,
  });

  /// `staff`, `teacher` or `department` (then [id] is the department's key, [name] its manager's).
  final String kind;
  final String id;
  final String name;

  Map<String, Object?> toTarget() =>
      kind == 'department' ? {'department': id} : {'kind': kind, 'id': id};
}

/// What the viewer may do with one task, as the server listed it (`actions`), strings kept as sent.
class TaskDetail {
  const TaskDetail({required this.task, required this.actions});
  final WorkTask task;
  final Set<String> actions;
}
