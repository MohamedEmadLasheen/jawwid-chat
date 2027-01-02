import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/domain/students_board_model.dart';

import 'schedule_fixtures.dart';

CalendarLesson named(
  String teacher,
  String from,
  String to,
  String learnerId,
  String name, {
  String? id,
  bool anonymous = false,
  Map<String, Object?> extra = const {},
  String status = 'active',
}) {
  final base = lessonWire(teacher, from, to, id: id, anonymous: anonymous, extra: extra, status: status);
  if (!anonymous) base['learner'] = {'id': learnerId, 'name': name};
  return CalendarLesson.fromWire(base)!;
}

CalendarLesson group(String teacher, String from, String to, String gid, String name, {int n = 4}) => CalendarLesson.fromWire(
  lessonWire(
    teacher,
    from,
    to,
    kind: 'group',
    extra: {
      'group': {'id': gid, 'name': name, 'studentCount': n},
      'learner': null,
    },
  ),
)!;

void main() {
  test('a true grid by student: one row per student, in name order, each with its own lessons', () {
    final rows = buildStudentRows(
      lessons: [named('t1', '14:00', '14:30', 's2', 'Zed'), named('t1', '15:00', '15:30', 's1', 'Amal'), named('t2', '16:00', '16:30', 's2', 'Zed')],
      day: day,
    );
    expect(rows.map((r) => r.kind), [StudentRowKind.student, StudentRowKind.student]);
    expect(rows.map((r) => r.name), ['Amal', 'Zed']);
    expect(rows[1].lessons.length, 2);
  });

  test('a student the server lists with no lesson that day has an empty row, unless hide-empty', () {
    final lessons = [named('t1', '14:00', '14:30', 's1', 'Amal')];
    const learners = [OptionLearner(id: 's1', name: 'Amal'), OptionLearner(id: 's9', name: 'Basma')];
    expect(buildStudentRows(lessons: lessons, day: day, learners: learners).map((r) => r.name), ['Amal', 'Basma']);
    expect(buildStudentRows(lessons: lessons, day: day, learners: learners, hideEmpty: true).map((r) => r.name), ['Amal']);
  });

  test('another supervisor\'s lessons carry no name: they share rows only where they do not overlap, after the students', () {
    final rows = buildStudentRows(
      lessons: [
        named('t1', '14:00', '15:00', 's1', 'Amal'),
        lesson('t1', '14:00', '14:30', anonymous: true, id: 'a1'),
        lesson('t2', '14:15', '14:45', anonymous: true, id: 'a2'),
        lesson('t2', '15:00', '15:30', anonymous: true, id: 'a3'),
      ],
      day: day,
    );
    expect(rows.map((r) => r.kind), [StudentRowKind.student, StudentRowKind.other, StudentRowKind.other]);
    expect(rows[1].lessons.map((l) => l.id), ['a1', 'a3']);
    expect(rows[2].lessons.map((l) => l.id), ['a2']);
    expect(rows.every((r) => r.kind != StudentRowKind.other || r.name.isEmpty), isTrue);
  });

  test('a group lesson is ONE block on its group\'s row (never a row per student), after the students and before others', () {
    final rows = buildStudentRows(
      lessons: [
        lesson('t1', '14:00', '14:30', anonymous: true, id: 'a1'),
        group('t1', '15:00', '16:00', 'g1', 'Circle'),
        named('t1', '14:00', '14:30', 's1', 'Amal'),
      ],
      day: day,
    );
    expect(rows.map((r) => r.kind), [StudentRowKind.student, StudentRowKind.group, StudentRowKind.other]);
    expect(rows[1].name, 'Circle');
    expect(rows[1].lessons.single.studentCount, 4);
  });

  test('a student\'s overlapping lessons share the row in lanes (a clash is seen, not hidden)', () {
    final rows = buildStudentRows(
      lessons: [
        named('t1', '14:00', '15:00', 's1', 'Amal', id: 'x'),
        named('t2', '14:30', '15:30', 's1', 'Amal', id: 'y'),
      ],
      day: day,
    );
    expect(rows.single.laneCount, 2);
    expect(rows.single.lanes['x']!.lane, isNot(rows.single.lanes['y']!.lane));
  });

  test('only the chosen day is drawn', () {
    final rows = buildStudentRows(lessons: [lesson('t1', '14:00', '14:30', d: 29), named('t1', '14:00', '14:30', 's1', 'Amal')], day: day);
    expect(rows.length, 1);
  });

  test('the head count: students, groups, and others are counted apart', () {
    final rows = buildStudentRows(
      lessons: [named('t1', '14:00', '14:30', 's1', 'Amal'), group('t1', '15:00', '16:00', 'g1', 'Circle'), lesson('t1', '17:00', '17:30', anonymous: true)],
      day: day,
    );
    final c = StudentCounts.of(rows);
    expect((c.students, c.groups, c.others), (1, 1, 1));
  });
}
