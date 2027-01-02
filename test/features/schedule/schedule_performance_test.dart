import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_board_model.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_issues.dart';
import 'package:jawwid_chat/features/schedule/presentation/schedule_screen.dart';

import 'schedule_fixtures.dart';
import 'schedule_screen_test.dart';

/// A synthetic large academy (fake data): [n] teachers with a lesson every hour from 13:00 to 21:00.
FakeScheduleRepo big(int n, {int days = 1}) {
  final teachers = [for (var i = 0; i < n; i++) teacher('t$i', 'Teacher $i', i % 3 == 0 ? 'full_shift' : i % 3 == 1 ? 'part_shift' : 'hourly')];
  final lessons = [
    for (var d = 0; d < days; d++)
      for (var i = 0; i < n; i++)
        for (var h = 13; h < 21; h++) lesson('t$i', '$h:00', '$h:45', d: 28 + d),
  ];
  return FakeScheduleRepo(data: windowOf(teachers: teachers, days: [for (var i = 0; i < n; i++) dayOf('t$i')], lessons: lessons, to: '2026-12-05'));
}

void main() {
  testWidgets('performance: 120 teachers x 8 lessons (960 lessons) on one day', (tester) async {
    tester.view.physicalSize = const Size(390, 844) * 3;
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final repo = big(120);
    final data = repo.data;
    final sw = Stopwatch()..start();
    findIssues(data);
    final issuesMs = sw.elapsedMilliseconds;

    sw..reset()..start();
    await tester.pumpWidget(harness(repo));
    await tester.pumpAndSettle();
    final firstMs = sw.elapsedMilliseconds;

    // Scroll the teachers down and the hours across: every frame is timed.
    final frames = <int>[];
    final board = find.byType(ScheduleScreen);
    for (var i = 0; i < 30; i++) {
      sw..reset()..start();
      await tester.drag(board, const Offset(-60, -260));
      await tester.pump();
      frames.add(sw.elapsedMicroseconds);
      await tester.drag(board, const Offset(120, 200));
      await tester.pump();
      frames.add(sw.elapsedMicroseconds);
    }
    frames.sort();
    final median = frames[frames.length ~/ 2] / 1000;
    final worst = frames.last / 1000;
    // ignore: avoid_print
    print('PERF day 120x8: findIssues ${issuesMs}ms, first build+settle ${firstMs}ms, scroll frame median ${median.toStringAsFixed(1)}ms worst ${worst.toStringAsFixed(1)}ms (headless test timing, not a phone)');
    expect(tester.takeException(), isNull);
    expect(firstMs, lessThan(8000));
    expect(median, lessThan(200));
  });

  test('performance: board arithmetic on a synthetic week (120 teachers x 7 days x 8 lessons)', () {
    final repo = big(120, days: 7);
    final sw = Stopwatch()..start();
    final f = findIssues(repo.data);
    // ignore: avoid_print
    print('PERF week findIssues on ${repo.data.lessons.length} lessons: ${sw.elapsedMilliseconds}ms, ${f.issues.length} issues');
    expect(sw.elapsedMilliseconds, lessThan(3000));
    final sw2 = Stopwatch()..start();
    for (final tch in repo.data.teachers) {
      layLanes(repo.data.lessons.where((l) => l.teacherId == tch.id).toList());
    }
    // ignore: avoid_print
    print('PERF lane layout for all teachers: ${sw2.elapsedMilliseconds}ms');
  });
}
