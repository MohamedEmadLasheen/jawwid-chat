import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_issues.dart';
import 'package:jawwid_chat/features/schedule/domain/students_board_model.dart';
import 'package:jawwid_chat/features/schedule/presentation/students_board.dart';

import 'schedule_fixtures.dart';

import 'package:jawwid_chat/features/schedule/presentation/lesson_block.dart';

import 'students_board_test.dart' show directBoard;

/// Synthetic academy (fake data only): [n] students, each with 2 lessons on the day, spread over 40 teachers.
CalendarWindow academy(int n) {
  final teachers = [for (var i = 0; i < 40; i++) teacher('t$i', 'Teacher $i', 'full_shift')];
  final lessons = <CalendarLesson>[];
  for (var i = 0; i < n; i++) {
    for (var k = 0; k < 2; k++) {
      final h = 13 + (i + k * 3) % 8;
      final w = lessonWire('t${(i + k) % 40}', '$h:00', '$h:45', id: 'l$i-$k');
      w['learner'] = {'id': 's$i', 'name': 'Student ${i.toString().padLeft(4, '0')}'};
      lessons.add(CalendarLesson.fromWire(w)!);
    }
  }
  return windowOf(teachers: teachers, days: [for (var i = 0; i < 40; i++) dayOf('t$i')], lessons: lessons);
}

void main() {
  test('performance: rows for 2,000 students (4,000 lessons) and the issue pass', () {
    final data = academy(2000);
    final sw = Stopwatch()..start();
    final rows = buildStudentRows(lessons: data.lessons, day: day);
    final rowsMs = sw.elapsedMilliseconds;
    sw
      ..reset()
      ..start();
    findIssues(data);
    final issuesMs = sw.elapsedMilliseconds;
    // ignore: avoid_print
    print(
      'PERF students rows: ${rows.length} rows from ${data.lessons.length} lessons in ${rowsMs}ms; findIssues ${issuesMs}ms (Dart VM, debug-free unit timing)',
    );
    expect(rows.length, 2000);
    expect(rowsMs, lessThan(1500));
  });

  testWidgets('performance: 2,000 students x 2 lessons scrolled on a phone-size screen (virtualised)', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final data = academy(2000);
    final sw = Stopwatch()..start();
    await tester.pumpWidget(directBoard(data, onLesson: (_) {}));
    await tester.pumpAndSettle();
    final firstMs = sw.elapsedMilliseconds;
    // Only what is on screen is built: a few dozen rows, never 2,000.
    final built = tester.widgetList(find.byType(LessonBlock)).length;
    expect(built, lessThan(200));

    final frames = <int>[];
    for (var i = 0; i < 30; i++) {
      sw
        ..reset()
        ..start();
      await tester.drag(find.byType(StudentsBoard), const Offset(-60, -400));
      await tester.pump();
      frames.add(sw.elapsedMicroseconds);
      await tester.drag(find.byType(StudentsBoard), const Offset(120, 300));
      await tester.pump();
      frames.add(sw.elapsedMicroseconds);
    }
    frames.sort();
    final median = frames[frames.length ~/ 2] / 1000;
    final worst = frames.last / 1000;
    // ignore: avoid_print
    print(
      'PERF students 2000x2: first build+settle ${firstMs}ms, $built lesson blocks built, scroll frame median ${median.toStringAsFixed(1)}ms worst ${worst.toStringAsFixed(1)}ms (headless test timing, not a phone)',
    );
    expect(tester.takeException(), isNull);
    expect(firstMs, lessThan(8000));
    expect(median, lessThan(200));
  });
}
