/// The students view's rows: the day's grid turned around, students by time instead of teachers by time.
/// Only what the server sent is placed: a named student's lessons on the student's row, a group's ONE block on the
/// group's row (PD-94: never a row per student), and a lesson of another supervisor's student, which the server sends
/// without a name, on an unnamed row. Nothing here guesses who an anonymous lesson belongs to.
library;

import 'calendar_models.dart';
import 'schedule_board_model.dart';

enum StudentRowKind { student, group, other }

class StudentRow {
  StudentRow({required this.kind, required this.id, required this.name, required this.lessons, required this.lanes, required this.laneCount});
  final StudentRowKind kind;

  /// `learner id`, `group id` or a running number for the unnamed rows.
  final String id;

  /// Empty for [StudentRowKind.other]: the screen says "another supervisor's student".
  final String name;
  final List<CalendarLesson> lessons;
  final Map<String, Lane> lanes;
  final int laneCount;
}

StudentRow _row(StudentRowKind kind, String id, String name, List<CalendarLesson> lessons) {
  final sorted = [...lessons]..sort((a, b) => a.startsAt.compareTo(b.startsAt));
  final lanes = laneMap(sorted);
  final n = lanes.isEmpty ? 1 : lanes.values.map((l) => l.of).reduce((a, b) => a > b ? a : b);
  return StudentRow(kind: kind, id: id, name: name, lessons: sorted, lanes: lanes, laneCount: n);
}

/// Students (by name), then groups (by name), then the unnamed rows. [learners] are the students the server lists for
/// this viewer: with no lesson that day they keep an empty row unless [hideEmpty].
List<StudentRow> buildStudentRows({
  required List<CalendarLesson> lessons,
  required String day,
  List<OptionLearner> learners = const [],
  bool hideEmpty = false,
}) {
  final byStudent = <String, List<CalendarLesson>>{};
  final names = <String, String>{for (final l in learners) l.id: l.name};
  final byGroup = <String, List<CalendarLesson>>{};
  final groupNames = <String, String>{};
  final others = <CalendarLesson>[];
  for (final l in lessons) {
    if (l.day != day) continue;
    if (l.anonymous) {
      others.add(l);
    } else if (l.isGroup) {
      final id = l.groupId ?? l.id;
      (byGroup[id] ??= []).add(l);
      groupNames[id] = l.groupName ?? l.title ?? groupNames[id] ?? '';
    } else if (l.learnerId != null) {
      (byStudent[l.learnerId!] ??= []).add(l);
      names[l.learnerId!] = l.learnerName ?? names[l.learnerId!] ?? '';
    }
    // A trial of a prospect has no student yet: it belongs to a teacher's row, not a student's.
  }
  if (!hideEmpty) {
    for (final id in names.keys) {
      byStudent.putIfAbsent(id, () => []);
    }
  }
  int byName(String a, String b) => a.compareTo(b);
  final studentIds = byStudent.keys.toList()
    ..sort((a, b) => byName(names[a] ?? '', names[b] ?? '') != 0 ? byName(names[a] ?? '', names[b] ?? '') : a.compareTo(b));
  final groupIds = byGroup.keys.toList()
    ..sort((a, b) => byName(groupNames[a] ?? '', groupNames[b] ?? '') != 0 ? byName(groupNames[a] ?? '', groupNames[b] ?? '') : a.compareTo(b));

  // Unnamed lessons: greedy packing into rows where nothing overlaps, so no row claims two lessons are one student's.
  others.sort((a, b) => a.startsAt.compareTo(b.startsAt));
  final packed = <List<CalendarLesson>>[];
  for (final l in others) {
    final row = packed.indexWhere((r) => r.last.endsAt.compareTo(l.startsAt) <= 0);
    if (row == -1) {
      packed.add([l]);
    } else {
      packed[row].add(l);
    }
  }

  return [
    for (final id in studentIds) _row(StudentRowKind.student, id, names[id] ?? '', byStudent[id]!),
    for (final id in groupIds) _row(StudentRowKind.group, id, groupNames[id] ?? '', byGroup[id]!),
    for (var i = 0; i < packed.length; i++) _row(StudentRowKind.other, 'other-$i', '', packed[i]),
  ];
}

/// The counts the board's caption states.
class StudentCounts {
  const StudentCounts(this.students, this.groups, this.others);
  final int students;
  final int groups;
  final int others;

  factory StudentCounts.of(List<StudentRow> rows) => StudentCounts(
    rows.where((r) => r.kind == StudentRowKind.student).length,
    rows.where((r) => r.kind == StudentRowKind.group).length,
    rows.where((r) => r.kind == StudentRowKind.other).fold(0, (n, r) => n + r.lessons.length),
  );
}
