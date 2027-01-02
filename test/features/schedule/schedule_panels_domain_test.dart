import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_attention.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_find_free.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_issues.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_search.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_view_state.dart';

CalendarOptions options() => CalendarOptions.fromWire({
  'zone': 'Africa/Cairo',
  'viewer': {'staffId': 's', 'scope': 'academy'},
  'teachers': [
    {'id': 't1', 'name': 'أحمد المعلم', 'category': 'full_shift'},
    {'id': 't2', 'name': 'Sara Teacher', 'category': 'hourly'},
  ],
  'supervisors': [],
  'learners': [
    {'id': 'l1', 'name': 'Omar Kid', 'teacherId': 't2', 'familyName': 'Family Nile'},
    {'id': 'l2', 'name': 'Layla Kid', 'teacherId': 't1', 'familyName': 'Family Nile'},
    {'id': 'l3', 'name': 'Zed Solo', 'teacherId': null, 'familyName': null},
  ],
});

void main() {
  group('search box', () {
    test('an empty query or no options finds nothing', () {
      expect(searchHits(options(), '  '), isEmpty);
      expect(searchHits(null, 'omar'), isEmpty);
    });

    test('folds Arabic the way the app searches (alef with hamza, tashkeel)', () {
      final hits = searchHits(options(), 'احمد');
      expect(hits.map((h) => h.key), ['t-t1']);
      expect(hits.single.kind, SearchHitKind.teacher);
    });

    test('a student shows his teacher; a family shows how many children and adds them all', () {
      final kid = searchHits(options(), 'omar').single;
      expect(kid.kind, SearchHitKind.student);
      expect(kid.sub, 'Sara Teacher');
      final fam = searchHits(options(), 'nile').single;
      expect(fam.kind, SearchHitKind.family);
      expect(fam.sub, '2');
      final s = fam.applyTo(ScheduleViewState(date: '2026-11-28'));
      expect(s.list('learnerIds'), ['l1', 'l2']);
    });

    test('applying a hit keeps what was chosen and never doubles an id', () {
      final base = ScheduleViewState(date: '2026-11-28').withList('teacherIds', ['t2']);
      final once = searchHits(options(), 'sara').single.applyTo(base);
      expect(once.list('teacherIds'), ['t2']);
      final more = searchHits(options(), 'أحمد').single.applyTo(base);
      expect(more.list('teacherIds'), ['t2', 't1']);
    });

    test('at most twelve hits', () {
      final many = CalendarOptions.fromWire({
        'viewer': {},
        'teachers': [for (var i = 0; i < 30; i++) {'id': 't$i', 'name': 'Teacher $i', 'category': 'hourly'}],
        'supervisors': [],
        'learners': [],
      });
      expect(searchHits(many, 'teacher'), hasLength(searchHitLimit));
    });
  });

  group('find a free teacher', () {
    test('the end of a slot, past midnight too', () {
      expect(slotEnd('15:00', 45), '15:45');
      expect(slotEnd('23:30', 60), '00:30');
    });

    test('ready needs a day, a start and 10 to 240 minutes', () {
      expect(findFreeReady({6}, '15:00', '30'), isTrue);
      expect(findFreeReady({}, '15:00', '30'), isFalse);
      expect(findFreeReady({6}, '3pm', '30'), isFalse);
      expect(findFreeReady({6}, '15:00', '9'), isFalse);
      expect(findFreeReady({6}, '15:00', '241'), isFalse);
      expect(findFreeReady({6}, '15:00', 'abc'), isFalse);
    });

    test('the query sorts the weekdays', () {
      expect(findFreeQuery({1, 6, 7}, '15:00', '45'), {'weekdays': '1,6,7', 'start': '15:00', 'minutes': '45'});
    });

    test('open calendar lands on the teacher\'s first free date', () {
      final r = FindFreeResult.fromWire({
        'start': '15:00',
        'minutes': 30,
        'weeks': 4,
        'weekdays': [6, 7],
        'occurrences': {'6': ['2026-12-05', '2026-12-12'], '7': ['2026-12-06']},
        'teachers': [
          {'id': 'a', 'name': 'A', 'category': 'hourly', 'freeAll': false, 'freeCount': 1, 'total': 2, 'freeWeekdays': [7], 'busyDates': [], 'leaveDates': []},
        ],
      });
      expect(firstFreeDate(r, r.teachers.single), '2026-12-06');
    });
  });

  group('needs attention', () {
    ScheduleIssue issue(IssueKind k, String day) => ScheduleIssue(kind: k, key: '$k$day', teacherId: 't', day: day, lessons: const []);

    test('clash, leave and payment hold are urgent; after hours is not', () {
      final list = [issue(IssueKind.conflict, 'a'), issue(IssueKind.outside, 'a'), issue(IssueKind.payment, 'a'), issue(IssueKind.absent, 'a')];
      expect(urgentCount(list), 3);
    });

    test('a day is one group; a week is grouped by day in date order', () {
      final list = [issue(IssueKind.conflict, '2026-11-29'), issue(IssueKind.absent, '2026-11-28'), issue(IssueKind.outside, '2026-11-29')];
      expect(groupIssues(list, byDay: false).single.$1, isNull);
      final week = groupIssues(list, byDay: true);
      expect(week.map((g) => g.$1), ['2026-11-28', '2026-11-29']);
      expect(week.last.$2.map((i) => i.kind), [IssueKind.conflict, IssueKind.outside]);
    });
  });
}
