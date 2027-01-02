/// What needs a person on the loaded days, read from the lessons and intervals the server sent -- nothing is fetched or
/// counted anew (web `issues.ts`). The server has no conflict flag: a double booking is two lessons of one teacher whose
/// times overlap, found among the lessons on screen only.
///
///   conflict  two (or more) lessons of one teacher overlap
///   absent    a teacher's leave covers lessons that are still booked
///   payment   a lesson is suspended until the family pays
///   outside   lessons booked outside the teacher's working hours
library;

import 'calendar_models.dart';
import 'lesson_style.dart';

enum IssueKind { conflict, absent, payment, outside }

/// The order the attention list reads in: what breaks a lesson first.
const issueOrder = <IssueKind>[IssueKind.conflict, IssueKind.absent, IssueKind.payment, IssueKind.outside];

class ScheduleIssue {
  const ScheduleIssue({required this.kind, required this.key, required this.teacherId, required this.day, required this.lessons});
  final IssueKind kind;
  final String key;
  final String teacherId;
  final String day;

  /// The lessons the issue is about, earliest first.
  final List<CalendarLesson> lessons;
}

class ScheduleFindings {
  const ScheduleFindings({
    this.issues = const [],
    this.clashing = const {},
    this.uncovered = const {},
    this.absent = const {},
    this.byCell = const {},
  });

  final List<ScheduleIssue> issues;

  /// Lessons drawn with the conflict outline.
  final Set<String> clashing;

  /// Lessons inside their teacher's leave: drawn as ghosts that need a substitute.
  final Set<String> uncovered;

  /// Teachers whose lane is hatched as absent on a day: `teacherId|day`.
  final Set<String> absent;
  final Map<String, Set<IssueKind>> byCell;

  static const none = ScheduleFindings();
}

bool _overlaps(int aStart, int aEnd, int bStart, int bEnd) => aStart < bEnd && bStart < aEnd;

/// Groups of a teacher-day's live lessons that overlap one another (each group has two or more).
List<List<CalendarLesson>> clashes(List<CalendarLesson> lessons) {
  final live = lessons.where(isLive).toList()..sort((a, b) => a.startsAt.compareTo(b.startsAt));
  final groups = <List<CalendarLesson>>[];
  var group = <CalendarLesson>[];
  var end = '';
  for (final l in live) {
    if (group.isNotEmpty && l.startsAt.compareTo(end) < 0) {
      group.add(l);
      if (l.endsAt.compareTo(end) > 0) end = l.endsAt;
    } else {
      if (group.length > 1) groups.add(group);
      group = [l];
      end = l.endsAt;
    }
  }
  if (group.length > 1) groups.add(group);
  return groups;
}

/// Every issue on the loaded window, in the order the attention list reads.
ScheduleFindings findIssues(CalendarWindow data) {
  final byTeacherDay = <String, List<CalendarLesson>>{};
  for (final l in data.lessons) {
    (byTeacherDay['${l.teacherId}|${l.day}'] ??= []).add(l);
  }
  final intervals = {for (final d in data.days) '${d.teacherId}|${d.day}': d};
  final issues = <ScheduleIssue>[];
  final clashing = <String>{};
  final uncovered = <String>{};
  final absent = <String>{};
  final byCell = <String, Set<IssueKind>>{};
  final outsideByTeacher = <String, List<CalendarLesson>>{};
  void mark(String k, IssueKind kind) => (byCell[k] ??= {}).add(kind);

  for (final e in byTeacherDay.entries) {
    final k = e.key;
    final lessons = e.value;
    final bar = k.indexOf('|');
    final teacherId = k.substring(0, bar);
    final day = k.substring(bar + 1);
    for (final group in clashes(lessons)) {
      for (final l in group) {
        clashing.add(l.id);
      }
      issues.add(ScheduleIssue(kind: IssueKind.conflict, key: 'conflict|$k|${group.first.id}', teacherId: teacherId, day: day, lessons: group));
      mark(k, IssueKind.conflict);
    }
    // PD-94: a group is ONE lesson of the teacher; the server also says when a STUDENT of the group is busy at the same
    // time, which draws the same orange ring.
    for (final l in lessons) {
      if (!l.anonymous && l.studentClash && isLive(l) && !clashing.contains(l.id)) {
        clashing.add(l.id);
        issues.add(ScheduleIssue(kind: IssueKind.conflict, key: 'conflict|student|${l.id}', teacherId: teacherId, day: day, lessons: [l]));
        mark(k, IssueKind.conflict);
      }
    }
    final leave = intervals[k]?.leave ?? const <CalendarInterval>[];
    if (leave.isNotEmpty) {
      final leaveSpans = [for (final i in leave) (DateTime.parse(i.from).millisecondsSinceEpoch, DateTime.parse(i.to).millisecondsSinceEpoch)];
      final inLeave = lessons.where((l) => isLive(l) && leaveSpans.any((s) => _overlaps(l.startMs, l.endMs, s.$1, s.$2))).toList()
        ..sort((a, b) => a.startsAt.compareTo(b.startsAt));
      if (inLeave.isNotEmpty) {
        for (final l in inLeave) {
          uncovered.add(l.id);
        }
        absent.add(k);
        issues.add(ScheduleIssue(kind: IssueKind.absent, key: 'absent|$k', teacherId: teacherId, day: day, lessons: inLeave));
        mark(k, IssueKind.absent);
      }
    }
    for (final l in lessons) {
      if (!l.anonymous && l.suspendedForPayment && l.status != CalendarStatus.moved) {
        issues.add(ScheduleIssue(kind: IssueKind.payment, key: 'payment|${l.id}', teacherId: teacherId, day: day, lessons: [l]));
        mark(k, IssueKind.payment);
      }
    }
    final outside = lessons.where((l) => l.outsideShift && isLive(l)).toList();
    if (outside.isNotEmpty) {
      // One item per teacher for the whole window: a week of late lessons is one fact, not seven.
      (outsideByTeacher[teacherId] ??= []).addAll(outside);
      mark(k, IssueKind.outside);
    }
  }
  for (final e in outsideByTeacher.entries) {
    final list = e.value..sort((a, b) => a.startsAt.compareTo(b.startsAt));
    issues.add(ScheduleIssue(kind: IssueKind.outside, key: 'outside|${e.key}', teacherId: e.key, day: list.first.day, lessons: list));
  }
  issues.sort((a, b) {
    final byKind = issueOrder.indexOf(a.kind).compareTo(issueOrder.indexOf(b.kind));
    if (byKind != 0) return byKind;
    final byDay = a.day.compareTo(b.day);
    if (byDay != 0) return byDay;
    return a.lessons.first.startsAt.compareTo(b.lessons.first.startsAt);
  });
  return ScheduleFindings(issues: issues, clashing: clashing, uncovered: uncovered, absent: absent, byCell: byCell);
}
