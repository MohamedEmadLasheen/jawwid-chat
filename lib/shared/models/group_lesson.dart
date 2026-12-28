/// PD-94: a group lesson (جروب / كورس) as the app reads it. ONE lesson, many students; the teacher writes ONE report.
///
/// NO AUTHORIZATION AND NO MONEY LIVE HERE. The server decides who reads what (`GET /lessons/:id/group`): staff and the teacher
/// get every student; a family gets its own child's line only. This model has no field for a price, a grant or an offer, so
/// nothing of the kind can reach a screen through it. Unknown fields are ignored.
library;

/// One student's line in a group lesson.
class GroupLessonStudent {
  const GroupLessonStudent({required this.learnerId, required this.name, this.present = true, this.privateNote});

  final String learnerId;
  final String name;

  /// Attendance. Everyone is present until the teacher unticks them.
  final bool present;

  /// The teacher's private note for this student (read only by this student's family and the staff who see their reports).
  final String? privateNote;

  static GroupLessonStudent? parse(Object? raw) {
    if (raw is! Map) return null;
    final learner = raw['learner'] is Map ? raw['learner'] as Map : const {};
    final id = raw['learnerId'] ?? raw['id'] ?? learner['id'];
    if (id is! String || id.isEmpty) return null;
    final name = raw['name'] ?? learner['name'];
    final note = raw['privateNote'] ?? raw['note'];
    return GroupLessonStudent(
      learnerId: id,
      name: name is String ? name : '',
      present: raw['present'] != false,
      privateNote: note is String && note.trim().isNotEmpty ? note : null,
    );
  }
}

/// `GET /lessons/:id/group`.
class GroupLessonView {
  const GroupLessonView({required this.lessonId, required this.groupName, required this.studentCount, this.students = const [], this.reported = false});

  final String lessonId;
  final String groupName;
  final int studentCount;

  /// Teacher / staff: every student. A family: its own child's line only.
  final List<GroupLessonStudent> students;

  /// The group's one report was already submitted.
  final bool reported;

  static GroupLessonView? parse(String lessonId, Object? raw) {
    if (raw is! Map) return null;
    final group = raw['group'] is Map ? raw['group'] as Map : const {};
    final list = [for (final s in (raw['students'] as List?) ?? const []) ?GroupLessonStudent.parse(s)];
    final count = group['studentCount'] ?? raw['studentCount'];
    final name = group['name'] ?? raw['groupName'] ?? raw['name'];
    return GroupLessonView(
      lessonId: lessonId,
      groupName: name is String ? name : '',
      studentCount: count is num ? count.toInt() : list.length,
      students: list,
      reported: raw['reported'] == true || raw['report'] is Map,
    );
  }
}

/// `POST /lessons/:id/group-report`: ONE report for the whole group.
class GroupReportDraft {
  const GroupReportDraft({required this.covered, this.homework, this.absentLearnerIds = const [], this.notes = const {}});

  final String covered;
  final String? homework;

  /// Students the teacher unticked. Everyone else is present.
  final List<String> absentLearnerIds;

  /// learnerId -> private note. Only students with a typed note are here.
  final Map<String, String> notes;

  Map<String, Object?> toJson() => {
    'covered': covered,
    if (homework != null) 'homework': homework,
    'absentLearnerIds': absentLearnerIds,
    'notes': [for (final e in notes.entries) {'learnerId': e.key, 'note': e.value}],
  };
}
