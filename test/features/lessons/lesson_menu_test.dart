import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/lessons/domain/lesson_menu.dart';
import 'package:jawwid_chat/shared/models/lesson.dart';

/// Owner 2026-10-24: the chat's "+" Lesson section offers THE relevant lesson of each child: the most recent one still owed a
/// report, else one make-up. Owner 2026-12-12: a parent and a teacher have no apology, no late apology and no "Change lesson
/// time", so none of them is in the menu -- and a ticket of those names from an older server is not believed.
void main() {
  final now = DateTime(2026, 10, 24, 14, 30);
  LessonTicket t(LessonTicketKind kind, String lessonId, Duration fromNow, {String learner = 'yahya'}) => LessonTicket(
        kind: kind,
        lessonId: lessonId,
        learnerId: learner,
        learnerName: learner,
        startsAt: now.add(fromNow),
        endsAt: now.add(fromNow + const Duration(minutes: 30)),
      );
  String names(LessonMenu m) => m.tickets.map((x) => '${x.kind.name}:${x.lessonId}').join(', ');

  test('past unreported lessons: the most recent report, the others counted', () {
    final m = lessonMenu([
      t(LessonTicketKind.report, 'oct20', const Duration(days: -4)),
      t(LessonTicketKind.absence, 'oct20', const Duration(days: -4)),
      t(LessonTicketKind.report, 'oct22', const Duration(days: -2, hours: -3)),
      t(LessonTicketKind.absence, 'oct22', const Duration(days: -2, hours: -3)),
    ]);
    expect(names(m), 'report:oct22');
    expect(m.otherUnreported, 1);
  });

  test('a lesson in progress is the one to report', () {
    final m = lessonMenu([
      t(LessonTicketKind.report, 'oct20', const Duration(days: -4)),
      t(LessonTicketKind.report, 'now', const Duration(minutes: -10)),
      t(LessonTicketKind.absence, 'now', const Duration(minutes: -10)),
    ]);
    expect(names(m), 'report:now');
    expect(m.otherUnreported, 1);
  });

  test('nothing offered: nothing shown', () {
    final m = lessonMenu(const []);
    expect(m.tickets, isEmpty);
    expect(m.otherUnreported, 0);
  });

  test('each child of a family group gets its own relevant lesson', () {
    final m = lessonMenu([
      t(LessonTicketKind.report, 'aya-now', const Duration(minutes: -10), learner: 'aya'),
      t(LessonTicketKind.bookMakeup, 'nader-owed', const Duration(days: -1), learner: 'nader'),
      t(LessonTicketKind.bookMakeup, 'nader-older', const Duration(days: -3), learner: 'nader'),
    ]);
    expect(names(m), 'report:aya-now, bookMakeup:nader-older');
  });

  group('a parent', () {
    final makeups = [
      t(LessonTicketKind.bookMakeup, 'oct21-1441', const Duration(days: -3), learner: 'adam'),
      t(LessonTicketKind.bookMakeup, 'oct21-1641', const Duration(days: -3, hours: 2), learner: 'adam'),
    ];

    test('one make-up, the rest one tap further', () {
      final m = lessonMenu(makeups);
      expect(names(m), 'bookMakeup:oct21-1441');
      expect(m.more.map((x) => '${x.kind.name}:${x.lessonId}'), ['bookMakeup:oct21-1641']);
      expect(m.otherUnreported, 0);
    });

    test('the same lesson offered twice is one entry', () {
      final m = lessonMenu([makeups.first, makeups.first]);
      expect(names(m), 'bookMakeup:oct21-1441');
      expect(m.more, isEmpty);
    });
  });

  test('a ticket for an apology, a late apology or a change of lesson time is not a kind this build knows', () {
    for (final raw in ['apology', 'teacher_apology', 'late_apology', 'change_lesson_time', 'request_schedule_change', 'move_lesson']) {
      expect(LessonTicketKind.parse(raw), isNull, reason: raw);
    }
    expect(LessonTicketKind.values.map((k) => k.name).toSet(), {'report', 'absence', 'bookMakeup'});
  });
}
