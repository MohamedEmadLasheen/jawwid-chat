import 'package:flutter_test/flutter_test.dart';
import 'package:jawwid_chat/features/schedule/domain/calendar_models.dart';
import 'package:jawwid_chat/features/schedule/domain/lesson_style.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_board_model.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_issues.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_summary.dart';
import 'package:jawwid_chat/features/schedule/domain/schedule_view_state.dart';
import 'package:jawwid_chat/features/schedule_views/domain/saved_schedule_view.dart';

import 'schedule_fixtures.dart';

void main() {
  group('the academy day is Cairo\'s', () {
    test('23:30 UTC on the 25th is already the 26th in Cairo', () {
      expect(academyToday(DateTime.utc(2026, 10, 25, 23, 30)), '2026-10-26');
    });

    test('places an instant on the Cairo clock of a day, clamped to that day', () {
      // Before the clock change (29 Oct) Cairo is UTC+3; after it, UTC+2.
      expect(CairoStamp.minuteOn('2026-10-26T09:00:00Z', '2026-10-26'), 12 * 60);
      expect(CairoStamp.minuteOn('2026-10-31T10:00:00Z', '2026-10-31'), 12 * 60);
      expect(CairoStamp.minuteOn('2026-10-26T21:00:00Z', '2026-10-26'), 1440);
      expect(CairoStamp.minuteOn('2026-10-25T20:00:00Z', '2026-10-26'), 0);
    });
  });

  group('ranges', () {
    test('a week runs Saturday to Friday, or from the day a person chose', () {
      expect(weekStartOf('2026-10-24'), '2026-10-24');
      expect(weekStartOf('2026-10-25'), '2026-10-24');
      expect(weekStartOf('2026-10-30'), '2026-10-24');
      expect(weekStartOf('2026-10-28', 7), '2026-10-25');
      expect(weekStartOf('2026-10-24', 1), '2026-10-19');
      final s = ScheduleViewState(view: ScheduleViewMode.week, date: '2026-10-28');
      expect(s.apiQuery(), {'from': '2026-10-24', 'to': '2026-10-31'});
      expect(s.apiQuery(7), {'from': '2026-10-25', 'to': '2026-11-01'});
    });

    test('a day, a month, and the days between', () {
      expect(ScheduleViewState(date: '2026-10-31').range().to, '2026-11-01');
      final m = ScheduleViewState(view: ScheduleViewMode.month, date: '2026-02-14').range();
      expect((m.from, m.to), ('2026-02-01', '2026-03-01'));
      expect(daysOf('2026-02-27', '2026-03-02'), ['2026-02-27', '2026-02-28', '2026-03-01']);
    });

    test('steps by the view', () {
      expect(ScheduleViewState(date: '2026-10-31').step(1), '2026-11-01');
      expect(ScheduleViewState(view: ScheduleViewMode.week, date: '2026-10-31').step(-1), '2026-10-24');
      expect(ScheduleViewState(view: ScheduleViewMode.month, date: '2026-01-31').step(1), '2026-02-01');
    });

    test('asks the API for the view\'s days and exactly the filters set', () {
      final s = ScheduleViewState(view: ScheduleViewMode.week, date: '2026-10-28', lists: {'categories': ['full_shift']}, scalars: {'emptyMinutesGte': '120'});
      expect(s.apiQuery(), {'from': '2026-10-24', 'to': '2026-10-31', 'categories': 'full_shift', 'emptyMinutesGte': '120'});
      expect(s.cleared().apiQuery(), {'from': '2026-10-24', 'to': '2026-10-31'});
      expect(s.activeFilterCount, 2);
      // "Only matching" is a setting, not a filter.
      expect(s.withScalar('onlyMatching', 'false').activeFilterCount, 2);
    });
  });

  group('saved views', () {
    test('open on today with their kind and filters; a saved view never holds a date', () {
      const v = SavedScheduleView(id: 'v', name: 'Hourly', kind: ScheduleViewKind.week, lists: {'categories': ['hourly'], 'bogus': ['x']}, scalars: {'timeFrom': '09:00'});
      final s = applySavedView(v, '2026-10-26');
      expect(s.view, ScheduleViewMode.week);
      expect(s.date, '2026-10-26');
      expect(s.lists, {'categories': ['hourly']});
      expect(s.scalars, {'timeFrom': '09:00'});
    });

    test('the current filters are what is saved, the students mode as a day', () {
      final s = ScheduleViewState(view: ScheduleViewMode.students, date: '2026-10-26', lists: {'teacherIds': ['t1']});
      final v = viewToSave(s, 'Mine');
      expect(v.kind, ScheduleViewKind.day);
      expect(v.toWire()['lists'], {'teacherIds': ['t1']});
    });
  });

  group('span arithmetic and free time (the red)', () {
    final shift = [[at('12:00'), at('19:00')]];
    test('merges overlaps and takes one set out of another', () {
      expect(mergeSpans([(10, 20), (15, 30), (40, 50)]), [(10, 30), (40, 50)]);
      expect(subtractSpans([(0, 100)], [(10, 20), (50, 60)]), [(0, 10), (20, 50), (60, 100)]);
      expect(subtractSpans([(0, 100)], [(0, 100)]), isEmpty);
    });

    test('hourly: the whole day less what is booked, paused or on leave; a moved lesson takes no time', () {
      final lessons = [lesson('t', '17:00', '18:00')];
      expect(freeSpans(ScheduleCategory.hourly, dayOf('t'), lessons, day), [(0, 17 * 60), (18 * 60, 1440)]);
      expect(freeSpans(ScheduleCategory.hourly, dayOf('t'), [lesson('t', '09:00', '10:00', status: 'paused')], day), [(0, 9 * 60), (10 * 60, 1440)]);
      expect(freeSpans(ScheduleCategory.hourly, dayOf('t', leave: [[at('00:00'), at('12:00')]]), [], day), [(12 * 60, 1440)]);
      expect(freeSpans(ScheduleCategory.hourly, dayOf('t'), [lesson('t', '09:00', '10:00', status: 'moved')], day), [(0, 1440)]);
    });

    test('full and part time: the server\'s own empty time; unset: none', () {
      final empty = [[at('12:00'), at('17:00')], [at('18:00'), at('19:00')]];
      expect(freeSpans(ScheduleCategory.fullShift, dayOf('t', shift: shift, empty: empty), [lesson('t', '17:00', '18:00')], day), [(720, 1020), (1080, 1140)]);
      expect(freeSpans(ScheduleCategory.unset, dayOf('t'), [], day), isEmpty);
    });

    test('outside the shift is grey; an hourly teacher has none', () {
      expect(outsideSpans(ScheduleCategory.fullShift, dayOf('t', shift: shift), day), [(0, 720), (1140, 1440)]);
      expect(outsideSpans(ScheduleCategory.hourly, dayOf('t'), day), isEmpty);
      expect(outsideSpans(ScheduleCategory.unset, dayOf('t', shift: []), day), [(0, 1440)]);
    });
  });

  group('groups and the per-slot count', () {
    test('full, part, hourly, unset; by name inside a group; empty groups left out', () {
      final ts = [teacher('1', 'Zed', 'hourly'), teacher('2', 'Bea', 'full_shift'), teacher('3', 'Amy', 'full_shift'), teacher('4', 'Cy', 'unset'), teacher('5', 'Di', 'part_shift')];
      final groups = groupTeachers(ts, [], false);
      expect(groups.map((g) => g.category), [ScheduleCategory.fullShift, ScheduleCategory.partShift, ScheduleCategory.hourly, ScheduleCategory.unset]);
      expect(groups.first.teachers.map((t) => t.name), ['Amy', 'Bea']);
      expect(groupTeachers([ts[1]], [], false).map((g) => g.category), [ScheduleCategory.fullShift]);
    });

    test('hide empty drops the teachers with no lesson that day', () {
      final ts = [teacher('t', 'Busy', 'full_shift'), teacher('u', 'Idle', 'full_shift')];
      expect(groupTeachers(ts, [lesson('t', '13:00', '14:00')], true).first.teachers.map((t) => t.name), ['Busy']);
    });

    test('counts a lesson in every half hour it touches, including a :15 start', () {
      final slots = slotLessons([lesson('t', '17:15', '17:55', id: 'a'), lesson('t', '17:00', '17:30', id: 'b')], day);
      expect(slots[34].map((l) => l.id).toList()..sort(), ['a', 'b']);
      expect(slots[35].map((l) => l.id), ['a']);
      expect(slots[36], isEmpty);
      expect(slotLessons([lesson('t', '09:00', '10:00', status: 'moved')], day).every((s) => s.isEmpty), isTrue);
    });
  });

  group('what needs a person', () {
    test('a double booking is two live lessons that overlap; back to back is not one', () {
      final a = lesson('t-1', '18:00', '18:30', id: 'a');
      final b = lesson('t-1', '18:00', '19:00', id: 'b');
      final c = lesson('t-1', '19:00', '19:30', id: 'c');
      final groups = clashes([c, b, a]);
      expect(groups, hasLength(1));
      expect(groups.first.map((l) => l.id).toList()..sort(), ['a', 'b']);
    });

    test('a lesson moved away, paused or called off cannot clash', () {
      final a = lesson('t-1', '18:00', '18:30');
      expect(clashes([a, lesson('t-1', '18:00', '18:30', status: 'moved')]), isEmpty);
      expect(clashes([a, lesson('t-1', '18:00', '18:30', status: 'paused')]), isEmpty);
      expect(clashes([a, lesson('t-1', '18:00', '18:30', outcome: 'admin_cancelled')]), isEmpty);
    });

    test('clashing lessons sit in half-height lanes, every other lesson keeps the full height', () {
      final a = lesson('t-1', '18:00', '18:30', id: 'a');
      final b = lesson('t-1', '18:15', '19:00', id: 'b');
      final c = lesson('t-1', '20:00', '20:30', id: 'c');
      final lanes = laneMap([a, b, c]);
      expect((lanes['a']!.lane, lanes['a']!.of), (0, 2));
      expect((lanes['b']!.lane, lanes['b']!.of), (1, 2));
      expect((lanes['c']!.lane, lanes['c']!.of), (0, 1));
    });

    test('reads clash, absence, payment, outside, each from the loaded window only', () {
      final clashA = lesson('t-1', '18:00', '18:30', id: 'cA');
      final clashB = lesson('t-1', '18:00', '19:00', id: 'cB');
      final in1 = lesson('t-2', '18:00', '18:30', id: 'i1');
      final in2 = lesson('t-2', '19:00', '19:30', id: 'i2');
      final held = lesson('t-3', '17:00', '17:30', id: 'h', suspendedFor: 'payment');
      final late1 = lesson('t-3', '21:00', '21:30', id: 'l1', outsideShift: true);
      final late2 = lesson('t-3', '21:30', '22:00', id: 'l2', outsideShift: true);
      final found = findIssues(windowOf(
        days: [dayOf('t-1'), dayOf('t-2', leave: [[at('13:00'), at('21:00')]]), dayOf('t-3')],
        lessons: [late2, held, in2, clashB, late1, in1, clashA],
      ));
      expect(found.issues.map((i) => i.kind), [IssueKind.conflict, IssueKind.absent, IssueKind.payment, IssueKind.outside]);
      expect(found.issues[1].lessons.map((l) => l.id), ['i1', 'i2']);
      expect(found.issues[3].lessons.map((l) => l.id), ['l1', 'l2']);
      expect(found.clashing, {'cA', 'cB'});
      expect(found.uncovered, {'i1', 'i2'});
      expect(found.absent.contains('t-2|$day'), isTrue);
      expect(found.byCell['t-3|$day'], {IssueKind.outside, IssueKind.payment});
    });

    test('leave with no lesson asks nothing; another supervisor\'s child is never named but still clashes', () {
      final anon = lesson('t-1', '18:00', '18:30', anonymous: true);
      expect(anon.learnerName, isNull);
      final mine = lesson('t-1', '18:15', '18:45');
      final found = findIssues(windowOf(days: [dayOf('t-1'), dayOf('t-2', leave: [[at('13:00'), at('21:00')]])], lessons: [anon, mine]));
      expect(found.issues.map((i) => i.kind), [IssueKind.conflict]);
      expect(found.absent, isEmpty);
    });

    test('a student of a group busy elsewhere draws the clash ring (PD-94)', () {
      final g = lesson('t-1', '18:00', '18:30', kind: 'group', extra: {'group': true, 'groupId': 'g', 'groupName': 'Fiqh', 'studentCount': 6, 'studentClash': true});
      final found = findIssues(windowOf(lessons: [g]));
      expect(found.clashing, {g.id});
      expect(found.issues.single.kind, IssueKind.conflict);
    });
  });

  group('the phone week\'s hours', () {
    test('run from the earliest working hour to the latest end plus half an hour, and never clip a lesson', () {
      final r = hourRange([dayOf('t-1'), dayOf('t-2', shift: [], work: [[at('12:30'), at('20:00')]])], []);
      expect((r.lo, r.hi), (12 * 60, 21 * 60 + 30));
      final r2 = hourRange([dayOf('t-1')], [lesson('t-1', '22:00', '22:30', outsideShift: true)]);
      expect((r2.lo, r2.hi), (13 * 60, 23 * 60));
      final r3 = hourRange([], []);
      expect((r3.lo, r3.hi), (12 * 60, 21 * 60));
    });
  });

  group('a lesson says what it is', () {
    test('a lesson nobody teaches is named by its outcome and is not live', () {
      final l = lesson('t', '13:00', '14:00', outcome: 'teacher_no_show');
      expect(notTaught(l), isTrue);
      expect(isLive(l), isFalse);
      expect(undelivered(lesson('t', '13:00', '14:00', outcome: 'rescheduled')), isTrue);
      expect(undelivered(lesson('t', '13:00', '14:00', outcome: 'held')), isFalse);
    });

    test('group lessons come flat from /calendar and nested from /me/calendar (PD-94)', () {
      final flat = lesson('t', '13:00', '14:00', kind: 'group', extra: {'learner': null, 'group': true, 'groupId': 'g1', 'groupName': 'Tajweed', 'studentCount': 4});
      expect((flat.isGroup, flat.groupName, flat.studentCount), (true, 'Tajweed', 4));
      expect(flat.learnerName, isNull);
      final nested = lesson('t', '13:00', '14:00', kind: 'group', extra: {'group': {'id': 'g2', 'name': 'Fiqh', 'studentCount': 6}});
      expect((nested.groupId, nested.groupName, nested.studentCount), ('g2', 'Fiqh', 6));
    });

    test('another supervisor\'s child carries time and colour only, never a name or state that could reveal it', () {
      final a = lesson('t', '13:00', '14:00', anonymous: true, colorKey: 'sky', outcome: 'held', suspendedFor: 'payment');
      expect(a.learnerName, isNull);
      expect(a.outcome, isNull);
      expect((a.suspendedForPayment, a.isPrivate), (false, false));
    });
  });

  group('the summary', () {
    test('counts live lessons, hours given and the split by supervisor and teacher; paused and moved are told apart', () {
      final sups = [const ScheduleSupervisor(id: 's1', name: 'Sup One', role: 'supervisor', colorKey: 'sky')];
      final data = windowOf(
        teachers: [teacher('t1', 'Amy', 'full_shift'), teacher('t2', 'Bea', 'full_shift')],
        days: [dayOf('t1', work: [[at('13:00'), at('20:00')]]), dayOf('t2', work: [[at('13:00'), at('20:00')]])],
        lessons: [
          lesson('t1', '13:00', '14:00', colorKey: 'sky'),
          lesson('t1', '14:00', '14:30', colorKey: 'sky', outcome: 'student_apology'),
          lesson('t1', '15:00', '16:00', status: 'paused'),
          lesson('t1', '16:00', '17:00', status: 'moved'),
        ],
      );
      final s = summarize(data, sups, DateTime.utc(2026, 11, 28, 12, 30), isToday: true);
      expect((s.lessons, s.minutes, s.deliveredMinutes, s.heldBack), (2, 90, 60, 2));
      expect(s.supervisors.single.name, 'Sup One');
      expect(s.teachers.single.name, 'Amy');
      expect((s.working, s.workingIdle), (2, 1));
      expect((s.passed, s.upcoming), (2, 0));
      expect(summarize(data, sups, DateTime.utc(2026, 11, 28, 12, 30), isToday: false).passed, isNull);
      expect(hoursText(90), '1.5');
      expect(hoursText(600), '10');
    });
  });
}
