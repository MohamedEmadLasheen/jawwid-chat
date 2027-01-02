/// The day summary's arithmetic (web `summaryModel.ts`). It reads the lessons already loaded for the view (so it follows
/// the day or week and every filter) and invents nothing.
library;

import 'calendar_models.dart';
import 'lesson_style.dart';
import 'schedule_board_model.dart';

bool inScope(CalendarLesson l, bool lessonFilter) => !(lessonFilter && !l.matches);

bool _counts(CalendarLesson l) => l.status == CalendarStatus.active || l.status == CalendarStatus.trial;

/// A state in the breakdown: an outcome key, else the calendar status (`active` / `trial`).
class StateKey {
  const StateKey(this.isOutcome, this.key);
  final bool isOutcome;
  final String key;
}

StateKey stateOf(CalendarLesson l) =>
    !l.anonymous && l.outcome != null ? StateKey(true, l.outcome!) : StateKey(false, l.status == CalendarStatus.trial ? 'trial' : 'active');

class PersonLoad {
  PersonLoad(this.id, this.name, this.colorKey);
  final String id;
  final String name;
  final String? colorKey;
  int lessons = 0;
  int minutes = 0;
}

class SlotPeak {
  const SlotPeak(this.date, this.minute, this.lessons);
  final String date;
  final int minute;
  final int lessons;
}

class DaySummary {
  const DaySummary({
    required this.lessons,
    required this.minutes,
    required this.deliveredMinutes,
    required this.states,
    required this.makeup,
    required this.heldBack,
    required this.supervisors,
    required this.teachers,
    required this.peak,
    required this.working,
    required this.workingIdle,
    required this.passed,
    required this.upcoming,
  });
  final int lessons;
  final int minutes;
  final int deliveredMinutes;
  final List<(StateKey, int)> states;
  final int makeup;
  final int heldBack;
  final List<PersonLoad> supervisors;
  final List<PersonLoad> teachers;
  final SlotPeak? peak;
  final int working;
  final int workingIdle;
  final int? passed;
  final int? upcoming;
}

int _busiest(PersonLoad a, PersonLoad b) {
  final m = b.minutes.compareTo(a.minutes);
  if (m != 0) return m;
  final l = b.lessons.compareTo(a.lessons);
  return l != 0 ? l : a.name.compareTo(b.name);
}

DaySummary summarize(CalendarWindow data, List<ScheduleSupervisor> supervisors, DateTime now, {required bool isToday}) {
  final inRange = data.lessons.where((l) => inScope(l, data.lessonFilter)).toList();
  final live = inRange.where(_counts).toList();
  final teacherName = {for (final t in data.teachers) t.id: t.name};
  final states = <String, (StateKey, int)>{};
  final perTeacher = <String, PersonLoad>{};
  final perSupervisor = <String, PersonLoad>{};
  final slots = <String, SlotPeak>{};
  var minutes = 0;
  var delivered = 0;
  var makeup = 0;
  var passed = 0;
  var upcoming = 0;
  final nowMs = now.millisecondsSinceEpoch;
  ScheduleSupervisor? supervisorOf(String? key) {
    if (key == null) return null;
    for (final s in supervisors) {
      if (s.colorKey == key) return s;
    }
    return null;
  }

  for (final l in live) {
    final mins = ((l.endMs - l.startMs) / 60000).round().clamp(0, 1 << 30);
    minutes += mins;
    if (!undelivered(l)) delivered += mins;
    if (l.kind == LessonKind.makeup) makeup++;
    final st = stateOf(l);
    final sk = '${st.isOutcome ? 'outcome' : 'status'}:${st.key}';
    final cur = states[sk];
    states[sk] = (st, (cur?.$2 ?? 0) + 1);
    final t = perTeacher.putIfAbsent(l.teacherId, () => PersonLoad(l.teacherId, teacherName[l.teacherId] ?? '', null));
    t.lessons++;
    t.minutes += mins;
    final sup = supervisorOf(l.colorKey);
    final s = perSupervisor.putIfAbsent(sup?.id ?? '', () => PersonLoad(sup?.id ?? '', sup?.name ?? '', sup?.colorKey));
    s.lessons++;
    s.minutes += mins;
    if (l.endMs <= nowMs) {
      passed++;
    } else {
      upcoming++;
    }
    final a = l.start.minute;
    final b = l.end.day.compareTo(l.start.day) > 0 ? 1440 : l.end.minute;
    for (var m = (a ~/ slotMinutes) * slotMinutes; m < b; m += slotMinutes) {
      final k = '${l.start.day}|$m';
      final p = slots[k];
      slots[k] = SlotPeak(l.start.day, m, (p?.lessons ?? 0) + 1);
    }
  }
  final peaks = slots.values.toList()
    ..sort((x, y) {
      final n = y.lessons.compareTo(x.lessons);
      if (n != 0) return n;
      final d = x.date.compareTo(y.date);
      return d != 0 ? d : x.minute.compareTo(y.minute);
    });
  final workingIds = {
    for (final d in data.days)
      if (d.work.isNotEmpty) d.teacherId,
  };
  final stateList = states.values.toList()..sort((x, y) => y.$2.compareTo(x.$2));
  return DaySummary(
    lessons: live.length,
    minutes: minutes,
    deliveredMinutes: delivered,
    states: stateList,
    makeup: makeup,
    heldBack: inRange.length - live.length,
    supervisors: perSupervisor.values.toList()..sort(_busiest),
    teachers: perTeacher.values.toList()..sort(_busiest),
    peak: peaks.isEmpty ? null : peaks.first,
    working: workingIds.length,
    workingIdle: workingIds.where((id) => !perTeacher.containsKey(id)).length,
    passed: isToday ? passed : null,
    upcoming: isToday ? upcoming : null,
  );
}

/// Minutes as hours for a person: 600 -> "10", 90 -> "1.5", 45 -> "0.75".
String hoursText(int minutes) {
  final h = (minutes / 60 * 100).round() / 100;
  return h == h.roundToDouble() ? h.round().toString() : h.toString();
}
